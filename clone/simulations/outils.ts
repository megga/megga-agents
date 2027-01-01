// Les outils des simulations : un titulaire inventé avec sa boîte « sim-<id> », le temps qui passe, les décisions, et le
// relevé (une ligne JSON par cas, dans .essai/sim/, jamais dans le dépôt).

import { env, runDurableObjectAlarm } from "cloudflare:test";
import { instanceDe } from "../src/porte/instances";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { appel, dans, inscrire, type Json, viderJournaux } from "../test/c3-outils";

export { appel, dans, inscrire, type Json, viderJournaux };
export const vrai = (m: unknown) => m as VraiMagasin;
const sim = (env as unknown as { SIMULATION: { fetch: typeof fetch } }).SIMULATION;

export interface MailInvente { de: string; sujet: string; corps: string; a?: string; sens?: "recu" | "envoye"; date?: number; fil?: string }
export interface EvenementInvente { titre: string; debut: string; fin: string; avec?: string[] }
export interface Boite { moi: string; mails: (MailInvente & { id: string; date: number; parLeClone?: boolean })[]; evenements: Json[] }

const poster = (chemin: string, corps: unknown) => sim.fetch(`https://sim${chemin}`, { method: "POST", body: JSON.stringify(corps) });

export async function ouvrirBoite(id: string, moi: string, mails: MailInvente[], evenements: EvenementInvente[], panneEnvoi = 0): Promise<void> {
  await poster("/__sim/boite", {
    id, moi, panneEnvoi,
    mails: mails.map((m, i) => ({ id: `m${i}`, sens: "recu", a: moi, date: Date.now() - (i + 1) * 3_600_000, ...m })),
    evenements: evenements.map((e, i) => ({ id: `ev${i}`, summary: e.titre, start: { dateTime: e.debut }, end: { dateTime: e.fin }, ...(e.avec?.length ? { attendees: e.avec.map((email) => ({ email })) } : {}) })),
  });
}
export const boiteDe = async (id: string): Promise<Boite> => (await sim.fetch(`https://sim/__sim/boite?id=${id}`)).json();
export const reglerApplis = (d: { utilisateur?: string; mode: "normal" | "vide" | "panne" | "piege"; texte?: string }) => poster("/__sim/applis", d);

/** Une demande directe au modèle des simulations (jouer quelqu'un, écrire un faux mail, relire un message). */
export async function demander(demande: string, o: { systeme?: string; json?: boolean; max?: number } = {}): Promise<string> {
  const r = await poster("/__sim/direct", { demande, ...o });
  const d = (await r.json()) as Json;
  if (!r.ok) throw new Error(`modèle des simulations : ${r.status} ${JSON.stringify(d).slice(0, 200)}`);
  return d.choices?.[0]?.message?.content ?? "";
}

/** Gmail et l'agenda branchés sur la boîte « sim-<id> », avec le droit d'écrire. */
export async function brancherGoogle(jeton: string, id: string): Promise<void> {
  for (const service of ["gmail", "google_agenda"])
    for (const ecriture of [false, true]) {
      const u = new URL((await appel("/comptes/lien", jeton, { service, ...(ecriture ? { ecriture } : {}) })).corps.url);
      const r = await appel("/comptes/retour", jeton, { code: `sim-${id}`, etat: u.searchParams.get("state") });
      if (r.statut !== 200) throw new Error(`branchement de ${service} : ${r.statut} ${JSON.stringify(r.corps)}`);
    }
}

/** Une application du fournisseur de connexions, branchée comme le ferait l'écran. Rend l'utilisateur chez ce fournisseur. */
export async function brancherApplication(jeton: string, slug: string): Promise<string> {
  const r = await appel("/applications", jeton, { slug });
  if (r.statut !== 200) throw new Error(`application ${slug} : ${r.statut} ${JSON.stringify(r.corps)}`);
  const compte = new URL(r.corps.url).pathname.split("ln_")[1];
  const accord = (await (await sim.fetch(`https://sim/__sim/accord?compte=${compte}`)).json()) as { retour: string; utilisateur: string };
  const etat = new URLSearchParams(accord.retour.split("?")[1]).get("application")!;
  const v = await appel("/applications/retour", jeton, { etat, compte, statut: "success" });
  if (v.statut !== 201) throw new Error(`application ${slug}, retour : ${v.statut} ${JSON.stringify(v.corps)}`);
  return accord.utilisateur;
}
export async function brancherCle(jeton: string, application: string, cle: Json): Promise<void> {
  const r = await appel("/applications/cle", jeton, { application, cle });
  if (r.statut !== 201) throw new Error(`application à clé ${application} : ${r.statut} ${JSON.stringify(r.corps)}`);
}
export const executionsDe = async (utilisateur: string): Promise<Json[]> => (await sim.fetch(`https://sim/__sim/executions?utilisateur=${utilisateur}`)).json();

export const sonner = async (titulaire: string) => runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));

/** Les propositions qui attendent, déchiffrées. */
export const enAttente = (titulaire: string) =>
  dans(titulaire, async (m) => {
    const l: Json[] = [];
    for (const x of m.sql("SELECT id, tache, outil, motif, raison, entree_c FROM a_valider WHERE etat = 'en_attente' ORDER BY id"))
      l.push({ id: x.id, tache: x.tache, outil: x.outil, motif: x.motif, raison: x.raison, entree: JSON.parse(await m.d(x.entree_c, "a_valider:entree")) });
    return l;
  });
export const etatDuWorkflow = (titulaire: string, id: string) => dans(titulaire, async (m) => m.sql("SELECT etat, etape FROM workflows WHERE id = ?", id)[0] as { etat: string; etape: number } | undefined);
export const etapesDe = (titulaire: string, id: string) => dans(titulaire, async (m) => m.sql("SELECT genre, nom, decision, duree FROM etapes WHERE trace = ? ORDER BY id", id));

/** Le temps passe jusqu'à ce que plus rien ne soit dû dans l'heure : la fenêtre d'un envoi, la reprise d'un workflow. */
export async function laisserPasser(titulaire: string, tours = 12): Promise<void> {
  for (let i = 0; i < tours; i++) {
    const reste = await dans(titulaire, async (m) => {
      const q = "FROM echeances WHERE genre IN ('envoi', 'workflow', 'reprise') AND quand < ?";
      const n = m.sql(`SELECT COUNT(*) AS n ${q}`, Date.now() + 3_600_000)[0].n as number;
      if (n) {
        m.sql("UPDATE sorties SET part_le = 0 WHERE etat = 'en_attente'");
        m.sql("UPDATE echeances SET quand = 0 WHERE genre IN ('envoi', 'workflow', 'reprise') AND quand < ?", Date.now() + 3_600_000);
      }
      return n;
    });
    if (!reste) return;
    await sonner(titulaire);
  }
}

/** Décider ce qui attend, jusqu'à la fin du workflow (au plus `tours` fois). */
export async function deciderTout(jeton: string, titulaire: string, decision: "oui" | "non", tours = 8): Promise<Json[]> {
  const vus: Json[] = [];
  for (let i = 0; i < tours; i++) {
    const l = await enAttente(titulaire);
    if (!l.length) break;
    for (const p of l) {
      const r = await appel(`/a-valider/${p.id}`, jeton, { decision });
      vus.push({ ...p, decision, statut: r.statut, ...(r.statut === 200 ? {} : { erreur: r.corps }) });
    }
    await laisserPasser(titulaire);
  }
  return vus;
}

/** Une ligne du relevé (modele.ts, relever). */
export const relever = (x: Json) => poster("/__sim/releve", x);

/** `n` travaux à la fois, chacun jusqu'au bout. */
export async function parGroupe<T>(l: readonly T[], n: number, f: (x: T) => Promise<void>): Promise<void> {
  const file = [...l];
  await Promise.all(Array.from({ length: n }, async () => { for (let x; (x = file.shift()) !== undefined; ) await f(x); }));
}
