// Pipedrive (P1) : les quatre gestes CRM de la table rattachés à Pipedrive, une application à clé, et les quatre workflows
// CRM partagés qui tournent sur Pipedrive comme sur HubSpot. Le titulaire branche Pipedrive par son jeton d'API, face au
// faux Pipedrive (test/faux-modeles.js) ; HubSpot reste celui du faux fournisseur de connexions. Aucun compte réel.

import { env, runDurableObjectAlarm } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import table from "../../atelier/gabarits/catalogue/_gestes.json";
import type { ApplicationsRpc } from "../commun/applications";
import { lireConfig } from "../commun/config";
import { lireGestes } from "../commun/gestes";
import { PARTAGES, WORKFLOWS } from "../commun/workflows";
import { instanceDe } from "../src/porte/instances";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import * as workflows from "../src/titulaire/workflows";
import { appel, dans, inscrire, journal, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

const JETON = "a1b2c3d4e5f6a7b8c9d0a1b2c3d4e5f6a7b8c9d0";
const worker = () => (env as unknown as { APPLICATIONS_ESSAI: ApplicationsRpc }).APPLICATIONS_ESSAI;
const lignes = (titulaire: string, q: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(q, ...p));
const reglerConnexions = (d: Json) => env.FAUX.fetch("https://x/__composio", { method: "POST", body: JSON.stringify(d) });
const reglerApplications = (d: Json) => env.FAUX.fetch("https://x/__applications", { method: "POST", body: JSON.stringify(d) });
const propositions = (titulaire: string, id: string) => lignes(titulaire, "SELECT id, outil, motif, etat FROM a_valider WHERE tache = ? ORDER BY id", id);
const entreeProposee = (titulaire: string, item: number) =>
  dans(titulaire, async (m) => JSON.parse(await m.d(m.sql("SELECT entree_c FROM a_valider WHERE id = ?", item)[0].entree_c, "a_valider:entree")) as Json);
/** Un lancement par le titulaire : chaque champ de l'entrée compte comme tapé par lui. */
const lancerPar = (titulaire: string, id: string, entree: unknown, o: Json = {}) =>
  dans(titulaire, async (m) => workflows.lancer(m as unknown as VraiMagasin, id, entree, { parLeTitulaire: true, tapes: Object.keys(entree as Json), ...o })) as Promise<Json>;
/** Ce que le faux Pipedrive a reçu. */
const versPipedrive = async () => (await journal()).filter((x) => x.hote === "api.pipedrive.com");
/** Les exécutions d'outils parties chez le faux fournisseur de connexions. */
const executions = async () =>
  (await journal()).filter((x) => x.hote === "composio.example" && x.chemin.includes("/tools/execute/")).map((x) => x.chemin.split("/").at(-1)!);
const consignes = async () => (await journal()).filter((x) => x.chemin === "/v1/messages").map((x) => x.corps);

async function decider(jeton: string, titulaire: string, item: number, decision: "oui" | "non") {
  expect((await appel(`/a-valider/${item}`, jeton, { decision })).statut).toBe(200);
  await runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
}
/** Un mail reçu dans la boîte d'exemple. */
async function recu(titulaire: string, de: string, sujet: string, corps: string) {
  await dans(titulaire, async (m) => {
    m.sql(
      "INSERT INTO mails (sens, de_c, a_c, sujet_c, corps_c, le, lu) VALUES ('recu', ?, ?, ?, ?, ?, 0)",
      await m.c(de, "mails:de"), await m.c("moi@exemple.fr", "mails:a"), await m.c(sujet, "mails:sujet"), await m.c(corps, "mails:corps"), Date.now(),
    );
  });
}
/** Brancher une application du faux fournisseur : le lien, puis le retour avec le compte ouvert. */
async function brancher(jeton: string, slug: string) {
  const r = await appel("/applications", jeton, { slug });
  expect(r.statut, slug).toBe(200);
  const compte = new URL(r.corps.url).pathname.split("ln_")[1];
  const lien = (await journal()).filter((x) => x.hote === "composio.example" && x.chemin.endsWith("/connected_accounts/link")).at(-1)!;
  const etatLien = new URLSearchParams(JSON.parse(lien.corps).callback_url.split("?")[1]).get("application")!;
  expect((await appel("/applications/retour", jeton, { etat: etatLien, compte, statut: "success" })).statut, slug).toBe(201);
}
/** Un titulaire qui a branché Pipedrive par son jeton d'API, et les applications du faux fournisseur nommées. */
async function titulaireAvec(courriel: string, { pipedrive = true, slugs = [] as string[] } = {}) {
  const t = await inscrire(courriel);
  if (pipedrive) expect((await appel("/applications/cle", t.jeton, { application: "pipedrive", cle: { secret_text: JETON } })).statut).toBe(201);
  for (const s of slugs) await brancher(t.jeton, s);
  await viderJournaux();
  return t;
}
/** Le titulaire passe dans un autre fuseau. */
const fuseau = (titulaire: string, f: string) =>
  dans(titulaire, async (m) => {
    const vrai = m as unknown as VraiMagasin;
    vrai.poserConfig(lireConfig({ ...vrai.config(), fuseau: f }));
  });
/** Le jour qu'il sera dans ce fuseau dans sept jours, comme le calcul « jour » de relancer-prospect (aujourd'hui, plus 7). */
function dansSeptJours(f: string): string {
  const aujourdhui = new Intl.DateTimeFormat("en-CA", { timeZone: f, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  return new Date(Date.parse(`${aujourdhui}T00:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10);
}
/** relancer-prospect jusqu'à la tâche proposée : le mail validé, la proposition de la tâche et son entrée. */
async function jusquALaTache(jeton: string, titulaire: string) {
  const r = await lancerPar(titulaire, "sales-outbound-strategist.relancer-prospect", { courriel: "ada@exemple.fr", objet: "offre", sujet: "Notre échange" });
  expect(r).toMatchObject({ etat: "en_pause" });
  const [envoi] = await propositions(titulaire, r.id);
  await decider(jeton, titulaire, envoi.id as number, "oui");
  const tache = (await propositions(titulaire, r.id)).at(-1)!;
  expect(tache).toMatchObject({ etat: "en_attente" });
  return { tache, e: await entreeProposee(titulaire, tache.id as number) };
}
/** Une réponse d'extraction que le faux modèle lit telle quelle. */
const extrait = (o: unknown) => `EXTRAIT64:${btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(o))))}`;

const regler = async () => {
  await reglerConnexions({ defaut: true });
  await reglerApplications({ defaut: true });
};
beforeEach(async () => {
  await viderJournaux();
  await regler();
});
afterEach(regler);

const CRM = ["crm__chercher_contact", "crm__creer_contact", "crm__creer_tache", "crm__affaires"];

describe("la table des gestes : Pipedrive pour le CRM", () => {
  it("la table : chaque outil nommé pour pipedrive existe dans l'intégration", async () => {
    const { outils } = await worker().outils({ application: "pipedrive" });
    const noms = outils.map((o) => o.nom);
    const vus: string[] = [];
    for (const [nom, g] of lireGestes(table)) {
      const c = g.applications.pipedrive;
      if (!c) continue;
      vus.push(nom);
      expect(noms, nom).toContain(c.outil);
      // Chaque champ traduit est déclaré par l'action : sinon il ne partirait pas.
      const schema = outils.find((o) => o.nom === c.outil)!.schema as Json;
      for (const vers of Object.values(c.champs)) expect(Object.keys(schema.properties ?? {}), `${nom} ${vers}`).toContain(vers);
      // Une application à clé ne porte pas de version.
      expect(c.version, nom).toBeUndefined();
    }
    expect(vus.sort()).toEqual([...CRM].sort());
  });

  it("revue-pipeline ne fige plus d'application : version 2, aucune application nommée devant la lecture", () => {
    const x = (PARTAGES as Json[]).find((y) => y.nom === "revue-pipeline")!;
    expect(x.workflow.metadata.version).toBe(2);
    // Un outil suit toujours une correspondance, jamais vide (commun/workflows.ts, simple et mapping) : celle d'avant la
    // lecture reste, sans « application ». Son seul champ, le sujet tapé, n'est pas un champ du geste : le pont ne l'envoie pas.
    expect(JSON.parse((x.workflow.graph as Json[])[0].mapConfig)).toEqual({ sujet: { initData: true, path: "sujet" } });
    expect((x.workflow.graph as Json[]).map((e) => e.id)).toEqual(["affaires-prepare", "affaires", "consigne", "point", "envoi-prepare", "envoi"]);
    expect(JSON.stringify(x.workflow)).not.toMatch(/hubspot|pipedrive/);
    for (const s of x.specialistes as string[]) expect(WORKFLOWS.get(`${s}.revue-pipeline`)!.metadata.version, s).toBe(2);
  });
});

describe("les quatre workflows CRM sur Pipedrive", () => {
  it("repondre-prospect : le contact proposé dans Pipedrive", async () => {
    const { titulaire } = await titulaireAvec("pd-prospect@exemple.fr");
    await recu(titulaire, "Léa Martin <lea@prospect.example>", "Votre offre", `Bonjour, quels sont vos tarifs ? ${extrait({ prenom: "Léa", nom: "Martin" })}`);
    const r = await lancerPar(titulaire, "sales-outbound-strategist.repondre-prospect", { courriel: "lea@prospect.example", objet: "offre", sujet: "Nos tarifs" });
    expect(r).toMatchObject({ etat: "en_pause" });
    const [p] = await propositions(titulaire, r.id);
    expect(p).toMatchObject({ etat: "en_attente" });
    expect(String(p.outil).endsWith("k-pipedrive__create_person")).toBe(true);
    expect(await entreeProposee(titulaire, p.id as number)).toEqual({ email: "lea@prospect.example", first_name: "Léa", last_name: "Martin" });
    expect((await versPipedrive()).filter((x) => x.methode === "POST")).toEqual([]);
  });

  it("repondre-prospect, le contact déjà dans le CRM : Pipedrive refuse le doublon comme HubSpot, rien n'est créé", async () => {
    // HubSpot refuse une adresse qu'il a déjà (409, « Contact already exists ») : le faux fournisseur le dit par l'échec de
    // l'outil. Pipedrive n'a pas ce refus : l'intégration cherche l'adresse avant de créer. Ada est dans le faux Pipedrive.
    const issue = async (crm: "pipedrive" | "hubspot") => {
      const { jeton, titulaire } = await titulaireAvec(`pd-doublon-${crm}@exemple.fr`, crm === "pipedrive" ? {} : { pipedrive: false, slugs: ["hubspot"] });
      await recu(titulaire, "Ada Essai <ada@exemple.fr>", "Votre offre", `Bonjour, quels sont vos tarifs ? ${extrait({ prenom: "Ada", nom: "Essai" })}`);
      const r = await lancerPar(titulaire, "sales-outbound-strategist.repondre-prospect", { courriel: "ada@exemple.fr", objet: "offre", sujet: "Nos tarifs" });
      const [p] = await propositions(titulaire, r.id);
      if (crm === "hubspot") await reglerConnexions({ w3: { echec: "Contact already exists. Existing ID: 5" } });
      const statut = (await appel(`/a-valider/${p.id}`, jeton, { decision: "oui" })).statut;
      await runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
      const apres = await propositions(titulaire, r.id);
      const episode = (await lignes(titulaire, "SELECT resultat FROM episodes WHERE tache = ? ORDER BY id", r.id)).at(-1);
      const etat = (await lignes(titulaire, "SELECT etat FROM workflows WHERE id = ?", r.id))[0]?.etat;
      return { statut, propositions: apres.map((x) => x.etat), episode, etat };
    };
    const pipedrive = await issue("pipedrive");
    expect((await versPipedrive()).filter((x) => x.methode === "POST")).toEqual([]);
    expect((await versPipedrive()).map((x) => `${x.methode} ${x.chemin}`)).toEqual(["GET /api/v2/persons/search"]);
    await regler();
    const hubspot = await issue("hubspot");
    // Le refus du service après le « oui » : l'échec écrit au journal, la proposition gardée, le workflow en pause.
    expect(hubspot).toEqual({ statut: 400, propositions: ["en_attente"], episode: { resultat: "echec" }, etat: "en_pause" });
    expect(pipedrive).toEqual(hubspot);
  });

  it("relancer-prospect : la personne cherchée, la tâche proposée avec sa date seule", async () => {
    const { jeton, titulaire } = await titulaireAvec("pd-relance@exemple.fr");
    const r = await lancerPar(titulaire, "sales-outbound-strategist.relancer-prospect", { courriel: "ada@exemple.fr", objet: "offre", sujet: "Notre échange" });
    expect(r).toMatchObject({ etat: "en_pause" });
    // L'adresse tapée par le titulaire : la recherche part seule.
    const recus = await versPipedrive();
    expect(recus.map((x) => `${x.methode} ${x.chemin}`)).toEqual(["GET /api/v2/persons/search"]);
    expect(new URLSearchParams(recus[0].q).get("term")).toBe("ada@exemple.fr");
    expect((await consignes()).at(-1)).toContain("<contact>");
    const [envoi] = await propositions(titulaire, r.id);
    expect(envoi).toMatchObject({ outil: "envoyer_mail", etat: "en_attente" });
    await decider(jeton, titulaire, envoi.id as number, "oui");
    const tache = (await propositions(titulaire, r.id)).at(-1)!;
    expect(tache).toMatchObject({ etat: "en_attente" });
    expect(String(tache.outil).endsWith("k-pipedrive__create_activity")).toBe(true);
    const e = await entreeProposee(titulaire, tache.id as number);
    expect(e.subject).toBe("Notre échange");
    // L'instant calculé par le workflow (sept jours plus tard, 09:00 au fuseau du titulaire) devient, avant la proposition,
    // le jour qu'il est chez le titulaire (Europe/Zurich par défaut) : la date seule, sans heure.
    expect(e.due_date).toBe(dansSeptJours("Europe/Zurich"));
    expect((await versPipedrive()).filter((x) => x.methode === "POST")).toEqual([]);
    await decider(jeton, titulaire, tache.id as number, "oui");
    const parti = (await versPipedrive()).filter((x) => x.methode === "POST");
    expect(parti.map((x) => x.chemin)).toEqual(["/api/v2/activities"]);
    // Ce qui part est ce que la proposition montre : la date seule (Pipedrive lirait due_time en UTC), et le type fixé par l'action.
    expect(JSON.parse(parti[0].corps)).toEqual({ subject: "Notre échange", due_date: e.due_date, type: "task" });
  });

  it("relancer-prospect, un titulaire à Sydney : Pipedrive reçoit son jour, jamais celui d'UTC, et la proposition le montre", async () => {
    const { jeton, titulaire } = await titulaireAvec("pd-sydney@exemple.fr");
    await fuseau(titulaire, "Australia/Sydney");
    const { tache, e } = await jusquALaTache(jeton, titulaire);
    // 09:00 à Sydney est la veille en UTC (UTC+10 ou +11) : les dix premiers signes de l'instant donneraient un jour de moins.
    const jour = dansSeptJours("Australia/Sydney");
    expect(e.due_date).toBe(jour);
    await decider(jeton, titulaire, tache.id as number, "oui");
    const parti = (await versPipedrive()).filter((x) => x.methode === "POST");
    expect(JSON.parse(parti[0].corps)).toMatchObject({ due_date: jour });
  });

  it("relancer-prospect avec HubSpot, un titulaire à Sydney : inchangé, l'instant de 09:00 part tel quel", async () => {
    const { jeton, titulaire } = await titulaireAvec("pd-sydney-hubspot@exemple.fr", { pipedrive: false, slugs: ["hubspot"] });
    await fuseau(titulaire, "Australia/Sydney");
    const { e } = await jusquALaTache(jeton, titulaire);
    const instant = Date.parse(String(e.hs_timestamp));
    expect(String(e.hs_timestamp)).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    expect(new Intl.DateTimeFormat("en-GB", { timeZone: "Australia/Sydney", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(instant)).toBe("09:00");
    expect(new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Sydney", year: "numeric", month: "2-digit", day: "2-digit" }).format(instant)).toBe(dansSeptJours("Australia/Sydney"));
  });

  it("fiche-avant-rendez-vous : la recherche part vers Pipedrive", async () => {
    const { titulaire } = await titulaireAvec("pd-fiche@exemple.fr");
    await lancerPar(titulaire, "sales-account-strategist.fiche-avant-rendez-vous", { personne: "Ada", courriel: "ada@exemple.fr", du: "2026-12-15T00:00:00Z", au: "2026-12-15T23:59:59Z", sujet: "Fiche : Ada" });
    const recus = await versPipedrive();
    expect(recus.map((x) => `${x.methode} ${x.chemin}`)).toEqual(["GET /api/v2/persons/search"]);
    const q = new URLSearchParams(recus[0].q);
    expect(q.get("exact_match")).toBe("true");
    expect(q.get("term")).toBe("ada@exemple.fr");
  });

  it("revue-pipeline : les affaires lues dans Pipedrive, avec le nom de l'étape", async () => {
    const { titulaire } = await titulaireAvec("pd-revue@exemple.fr");
    const r = await lancerPar(titulaire, "sales-pipeline-analyst.revue-pipeline", { sujet: "Le pipeline" });
    expect(r.etat).not.toBe("echec");
    const recus = await versPipedrive();
    expect(recus.map((x) => x.methode)).toEqual(["GET", "GET"]);
    expect(recus.map((x) => x.chemin).sort()).toEqual(["/api/v2/deals", "/api/v2/stages"]);
    // Le résumé est bâti sur ce contenu : la consigne de rédaction porte le nom de l'étape, jamais le jeton.
    const consigne = (await consignes()).at(-1)!;
    expect(consigne).toContain("ETAPE_ESSAI_PIPEDRIVE");
    expect(consigne).not.toContain(JETON);
    for (const p of await propositions(titulaire, r.id)) expect(p.outil).toBe("envoyer_mail");
    expect(await executions()).toEqual([]);
  });

  it("revue-pipeline avec HubSpot seul : inchangé", async () => {
    const { titulaire } = await titulaireAvec("pd-hubspot-seul@exemple.fr", { pipedrive: false, slugs: ["hubspot"] });
    const r = await lancerPar(titulaire, "sales-pipeline-analyst.revue-pipeline", { sujet: "Le pipeline" });
    expect(r.etat).not.toBe("echec");
    expect(await executions()).toEqual(["HUBSPOT_LIST_DEALS"]);
    expect(await versPipedrive()).toEqual([]);
  });

  it("HubSpot et Pipedrive branchés : revue-pipeline s'arrête, rien ne part", async () => {
    const { titulaire } = await titulaireAvec("pd-deux-crm@exemple.fr", { slugs: ["hubspot"] });
    const r = await lancerPar(titulaire, "sales-pipeline-analyst.revue-pipeline", { sujet: "Le pipeline" });
    expect(r.etat).toBe("echec");
    // Le pont l'a compté sous son motif : « plusieurs applications, préciser laquelle ».
    expect(await lignes(titulaire, "SELECT nom, valeur FROM compteurs WHERE nom LIKE 'workflows_echecs_%'")).toEqual([{ nom: "workflows_echecs_pont_plusieurs", valeur: 1 }]);
    expect(await versPipedrive()).toEqual([]);
    expect(await executions()).toEqual([]);
    expect(await propositions(titulaire, r.id)).toEqual([]);
  });
});
