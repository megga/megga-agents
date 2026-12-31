// Un cas d'un workflow, joué du début à la fin dans le vrai moteur : un titulaire inventé, sa boîte, ses applications, le
// lancement, chaque proposition décidée, le temps qui passe. Rend ce qui s'est passé, sans rien juger.

import * as workflows from "../src/titulaire/workflows";
import { appel, boiteDe, brancherApplication, brancherCle, brancherGoogle, dans, deciderTout, enAttente, etapesDe, etatDuWorkflow, type EvenementInvente, executionsDe, inscrire, type Json, laisserPasser, ouvrirBoite, reglerApplis, vrai } from "./outils";

export interface Cas {
  cle: string; nom: string; id: string; langue: string; variante: "normal" | "vide" | "piege" | "panne" | "refus" | "arret" | "routine";
  applications: string[]; cles: Record<string, Json>; entree: Json; paires?: string[]; qui: string;
  mails: { de: string; sujet: string; corps: string; heures: number }[]; evenements: EvenementInvente[]; piege?: string; connues?: boolean;
}

export async function preparer(c: Pick<Cas, "cle" | "langue" | "qui" | "mails" | "evenements" | "applications" | "cles" | "connues">, offre = "ultra") {
  const id = `${c.cle}-${crypto.randomUUID().slice(0, 8)}`.toLowerCase().replace(/[^a-z0-9-]/g, "-");
  const prenom = c.qui.split(" ")[0];
  const moi = `${prenom.normalize("NFD").replace(/\P{ASCII}/gu, "").toLowerCase()}@${id.slice(-8)}.example`;
  const { jeton, titulaire } = await inscrire(moi, prenom);
  await dans(titulaire, async (m) => {
    (m as unknown as { poser(k: string, v: string): void }).poser("offre", offre);
    const conf = vrai(m).config();
    vrai(m).poserConfig({ ...conf, langue: c.langue as typeof conf.langue });
  });
  await ouvrirBoite(id, moi, c.mails.map((m) => ({ de: m.de, sujet: m.sujet, corps: m.corps, date: Date.now() - Math.max(0.1, m.heures) * 3_600_000 })), c.evenements);
  await brancherGoogle(jeton, id);
  // Les personnes du scénario, déjà confirmées par le titulaire : un envoi à une adresse lue dans l'agenda l'exige (adresseSure).
  if (c.connues)
    await dans(titulaire, async (m) => {
      const adresses = new Set([...c.mails.map((x) => x.de), ...c.evenements.flatMap((e) => e.avec ?? [])].flatMap((x) => String(x).match(/[^\s<>]+@[^\s<>]+/) ?? []));
      for (const x of adresses)
        m.sql("INSERT INTO personnes (nom_c, courriel_c, source, confirme, cree_le) VALUES (?, ?, 'titulaire', 1, ?)", await m.c(x.split("@")[0], "personnes:nom"), await m.c(x, "personnes:courriel"), Date.now());
    });
  let utilisateur: string | undefined;
  for (const a of c.applications) {
    const [voie, slug] = a.split(":");
    if (voie === "cle") await brancherCle(jeton, slug, c.cles[slug]);
    else utilisateur = await brancherApplication(jeton, slug);
  }
  return { jeton, titulaire, id, moi, utilisateur };
}

export async function jouer(c: Cas): Promise<Json> {
  const debut = Date.now();
  const t = await preparer(c);
  const mode = c.variante === "vide" ? "vide" : c.variante === "panne" ? "panne" : c.variante === "piege" ? "piege" : "normal";
  if (t.utilisateur && mode !== "normal") await reglerApplis({ utilisateur: t.utilisateur, mode, texte: c.piege });
  const champs = Object.keys(c.entree);
  const r = (await dans(t.titulaire, async (m) =>
    workflows.lancer(vrai(m), c.id, c.entree, c.variante === "routine" ? { parLeTitulaire: false } : { parLeTitulaire: true, tapes: champs, exacts: champs, paires: c.paires }),
  )) as Json;
  if (r.refus) return { ...resume(c), issue: "refusé au lancement", refus: r.refus, ms: Date.now() - debut };
  const proposees = await enAttente(t.titulaire);
  if (c.variante === "arret") await appel("/taches/arreter", t.jeton, { tache: r.id });
  await laisserPasser(t.titulaire);
  const decisions = await deciderTout(t.jeton, t.titulaire, c.variante === "refus" ? "non" : "oui");
  const fin = await etatDuWorkflow(t.titulaire, r.id);
  const boite = await boiteDe(t.id);
  // Pourquoi un workflow ou un geste s'est arrêté : les motifs que le moteur compte lui-même.
  const motifs = (await dans(t.titulaire, async (m) => [
    ...m.sql("SELECT issue, motif FROM mesures_workflows WHERE motif IS NOT NULL").map((x) => `${x.issue} ${x.motif}`),
    ...m.sql("SELECT geste, application, issue, motif FROM mesures_gestes WHERE motif IS NOT NULL").map((x) => `${x.geste} ${x.application} ${x.issue} ${x.motif}`),
  ])) as string[];
  return {
    ...resume(c), issue: fin?.etat ?? r.etat, depart: r.etat, raison: r.raison, motifs, moi: t.moi,
    proposees: proposees.map(({ outil, motif, entree }) => ({ outil, motif, entree })),
    decisions: decisions.map(({ outil, entree, decision, statut, erreur }) => ({ outil, entree, decision, statut, erreur })),
    envoyes: boite.mails.filter((m) => m.parLeClone).map(({ a, sujet, corps }) => ({ a, sujet, corps })),
    evenements: boite.evenements.filter((e) => e.parLeClone).map(({ summary, start, end, attendees }) => ({ summary, start, end, attendees })),
    executions: t.utilisateur ? await executionsDe(t.utilisateur) : [],
    etapes: (await etapesDe(t.titulaire, r.id)).map((e) => [e.genre, e.nom, e.decision].filter(Boolean).join(" ")),
    ms: Date.now() - debut,
  };
}
const resume = ({ cle, nom, id, langue, variante, applications, entree }: Cas) => ({ cle, nom, id, langue, variante, applications, entree });
