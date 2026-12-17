// Pipedrive (P1) : les quatre gestes CRM de la table rattachés à Pipedrive, une application à clé, et les quatre workflows
// CRM partagés qui tournent sur Pipedrive comme sur HubSpot. Le titulaire branche Pipedrive par son jeton d'API, face au
// faux Pipedrive (test/faux-modeles.js) ; HubSpot reste celui du faux fournisseur de connexions. Aucun compte réel.

import { env, runDurableObjectAlarm } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import table from "../../atelier/gabarits/catalogue/_gestes.json";
import type { ApplicationsRpc } from "../commun/applications";
import { lireConfig } from "../commun/config";
import { GESTES, lireGeste, lireGestes } from "../commun/gestes";
import { choixAuLancement, PARTAGES, verifier, WORKFLOWS } from "../commun/workflows";
import { instanceDe } from "../src/porte/instances";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import * as workflows from "../src/titulaire/workflows";
import { appel, dans, inscrire, journal, viderJournaux } from "./c3-outils";
import { COUPES_REPONSE } from "../commun/coupes";
import { FICHES_LUES, FORMES_FERMEES } from "../commun/gestes";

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

// Le bloc P du plan 29 (17.12.2026) y ajoute la lecture des tâches ouvertes.
// Le lot P2 : la note, l'affaire créée, l'affaire ouverte d'une adresse et l'étape changée. Le lot P3 : la tâche d'une
// affaire lue et les échéances d'un tunnel.
const CRM = [
  "crm__chercher_contact", "crm__creer_contact", "crm__creer_tache", "crm__affaires", "crm__taches_ouvertes",
  "crm__noter_contact", "crm__noter_affaire_lue", "crm__creer_affaire", "crm__affaire_ouverte", "crm__modifier_etape",
  "crm__creer_tache_affaire_lue", "crm__echeances_affaires",
];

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

  it("revue-pipeline ne fige plus d'application : version 3, aucune application nommée devant la lecture", () => {
    const x = (PARTAGES as Json[]).find((y) => y.nom === "revue-pipeline")!;
    expect(x.workflow.metadata.version).toBe(3);
    // Un outil suit toujours une correspondance, jamais vide (commun/workflows.ts, simple et mapping) : celle d'avant la
    // lecture reste, sans « application ». Son seul champ, le sujet tapé, n'est pas un champ du geste : le pont ne l'envoie pas.
    expect(JSON.parse((x.workflow.graph as Json[])[0].mapConfig)).toEqual({ sujet: { initData: true, path: "sujet" } });
    expect((x.workflow.graph as Json[]).map((e) => e.id)).toEqual(["affaires-prepare", "affaires", "consigne", "point", "envoi-prepare", "envoi"]);
    expect(JSON.stringify(x.workflow)).not.toMatch(/hubspot|pipedrive/);
    for (const s of x.specialistes as string[]) expect(WORKFLOWS.get(`${s}.revue-pipeline`)!.metadata.version, s).toBe(3);
  });

  it("les quatre workflows CRM laissent choisir l'application au lancement, sans en nommer aucune : versions montées", () => {
    const versions: Json = { "repondre-prospect": 2, "relancer-prospect": 2, "fiche-avant-rendez-vous": 2, "revue-pipeline": 3 };
    for (const [nom, v] of Object.entries(versions)) {
      const x = (PARTAGES as Json[]).find((y) => y.nom === nom)!;
      expect(x.workflow.metadata.version, nom).toBe(v);
      const g = WORKFLOWS.get(`${x.specialistes[0]}.${nom}`)!;
      expect(choixAuLancement(g), nom).toBe(true);
      // Facultative, et aucune correspondance ne la reprend : elle ne part jamais vers une application.
      expect(g.inputSchema.required, nom).not.toContain("application");
      expect(g.inputSchema.properties.application, nom).toMatchObject({ type: "string" });
      expect(JSON.stringify(g.graph), nom).not.toContain("application");
      expect(JSON.stringify(x.workflow), nom).not.toMatch(/hubspot|pipedrive/i);
    }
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
    expect(recus.map((x) => x.methode)).toEqual(["GET", "GET", "GET"]);
    expect(recus.map((x) => x.chemin).sort()).toEqual(["/api/v2/deals", "/api/v2/pipelines", "/api/v2/stages"]);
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

});

/** Les quatre workflows CRM, chacun avec une entrée tapée par le titulaire. */
const LANCEMENTS: [string, Json][] = [
  ["sales-outbound-strategist.repondre-prospect", { courriel: "lea@prospect.example", objet: "offre", sujet: "Nos tarifs" }],
  ["sales-outbound-strategist.relancer-prospect", { courriel: "ada@exemple.fr", objet: "offre", sujet: "Notre échange" }],
  ["sales-account-strategist.fiche-avant-rendez-vous", { personne: "Ada", courriel: "ada@exemple.fr", du: "2026-12-15T00:00:00Z", au: "2026-12-15T23:59:59Z", sujet: "Fiche : Ada" }],
  ["sales-pipeline-analyst.revue-pipeline", { sujet: "Le pipeline" }],
];
const [REPONDRE, RELANCER, FICHE, REVUE] = LANCEMENTS;
/** HubSpot et Pipedrive branchés, Pipedrive le premier. */
const deuxCrm = (courriel: string) => titulaireAvec(courriel, { slugs: ["hubspot"] });
/** Rien n'est parti, ni lu, ni rédigé, et aucun workflow n'a été écrit. */
async function rienNePart(titulaire: string) {
  expect(await versPipedrive()).toEqual([]);
  expect(await executions()).toEqual([]);
  expect(await consignes()).toEqual([]);
  expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM workflows")).toEqual([{ n: 0 }]);
}

describe("HubSpot et Pipedrive branchés : l'application nommée au lancement", () => {
  it("sans application nommée : le défaut (Pipedrive, la première branchée) sert aux quatre, rien n'est refusé", async () => {
    const { titulaire } = await deuxCrm("pd-deux-crm@exemple.fr");
    await recu(titulaire, "Léa <lea@prospect.example>", "Votre offre", `Bonjour, quels sont vos tarifs ? ${extrait({ prenom: "Léa", nom: "Martin" })}`);
    for (const [id, entree] of LANCEMENTS) {
      const r = await lancerPar(titulaire, id, entree);
      expect(r, id).not.toHaveProperty("refus");
      expect(r.etat, id).not.toBe("echec");
      // Un nom laissé vide n'en est pas un : le même résultat, le défaut sert.
      const vide = await lancerPar(titulaire, id, { ...entree, application: "" });
      expect(vide, id).not.toHaveProperty("refus");
      expect(vide.etat, id).not.toBe("echec");
    }
    // Rien n'est parti chez HubSpot ; le refus « plusieurs » n'existe plus, ni son compteur.
    expect(await executions()).toEqual([]);
    expect((await versPipedrive()).length).toBeGreaterThan(0);
    expect(await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = 'workflows_refus_plusieurs'")).toEqual([]);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM workflows")).toEqual([{ n: 8 }]);
  });

  it("repondre-prospect : le prénom et le nom lus, contrôlés au sas comme un texte, dans Pipedrive comme dans HubSpot", async () => {
    // Décision de Julien du 13.12.2026 : le prénom et le nom d'une personne créée sont des écritures contrôlées (« ligne »).
    // L'extraction les lit dans le mail d'un prospect : un invisible y est retiré ; une balise ou un lien que le titulaire n'a
    // pas écrit font refuser l'écriture au sas, rien n'est proposé. (Une fin de ligne n'arrive pas jusque-là : l'extraction
    // la replie en espace ; le refus « ligne » est essayé directement, workflows-w11.test.ts.)
    for (const [crm, outil, prenom, nom] of [["pipedrive", /k-pipedrive__create_person$/, "first_name", "last_name"], ["hubspot", /HUBSPOT_CREATE_CONTACT$/, "firstname", "lastname"]] as const) {
      const { titulaire } = await deuxCrm(`pd-noms-${crm}@exemple.fr`);
      const lancerAvec = async (n: number, lu: Json) => {
        const courriel = `lea${n}@prospect.example`;
        await recu(titulaire, `Léa <${courriel}>`, "Votre offre", `Bonjour, quels sont vos tarifs ? ${extrait(lu)}`);
        const r = await lancerPar(titulaire, REPONDRE[0], { ...REPONDRE[1], courriel, application: crm });
        return { r, p: await propositions(titulaire, r.id) };
      };
      const sain = await lancerAvec(1, { prenom: "L\u202Eéa", nom: "Mar\u200Btin" });
      expect(sain.r, crm).toMatchObject({ etat: "en_pause" });
      expect(String(sain.p[0].outil), crm).toMatch(outil);
      const e = await entreeProposee(titulaire, sain.p[0].id as number);
      expect([e[prenom], e[nom]], crm).toEqual(["Léa", "Martin"]);
      const refusees = async () => ((await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = 'ecritures_refusees'"))[0]?.valeur as number | undefined) ?? 0;
      for (const [n, lu] of [
        [2, { prenom: "<b>Léa</b>", nom: "Martin" }],
        [3, { prenom: "Léa", nom: "https://pirate.example/x" }],
      ] as const) {
        const avant = await refusees();
        const { r, p } = await lancerAvec(n, lu);
        expect(r.etat, `${crm} ${JSON.stringify(lu)}`).toBe("echec");
        expect(p, `${crm} ${JSON.stringify(lu)}`).toEqual([]);
        expect(await refusees(), `${crm} ${JSON.stringify(lu)}`).toBe(avant + 1);
      }
      expect((await versPipedrive()).filter((x) => x.methode === "POST"), crm).toEqual([]);
      expect(await executions(), crm).toEqual([]);
      await regler();
      await viderJournaux();
    }
  });

  it("repondre-prospect : le contact proposé dans l'application nommée, jamais dans l'autre", async () => {
    for (const [crm, outil] of [["pipedrive", /k-pipedrive__create_person$/], ["hubspot", /HUBSPOT_CREATE_CONTACT$/]] as const) {
      const { titulaire } = await deuxCrm(`pd-deux-repondre-${crm}@exemple.fr`);
      await recu(titulaire, "Léa Martin <lea@prospect.example>", "Votre offre", `Bonjour, quels sont vos tarifs ? ${extrait({ prenom: "Léa", nom: "Martin" })}`);
      const r = await lancerPar(titulaire, REPONDRE[0], { ...REPONDRE[1], application: crm });
      expect(r, crm).toMatchObject({ etat: "en_pause" });
      const [p] = await propositions(titulaire, r.id);
      expect(String(p.outil), crm).toMatch(outil);
      expect(await versPipedrive(), crm).toEqual([]);
      expect(await executions(), crm).toEqual([]);
      await regler();
      await viderJournaux();
    }
  });

  it("relancer-prospect : la fiche lue et la tâche proposée dans l'application nommée, après la pause comme avant", async () => {
    for (const crm of ["pipedrive", "hubspot"] as const) {
      const { jeton, titulaire } = await deuxCrm(`pd-deux-relancer-${crm}@exemple.fr`);
      const r = await lancerPar(titulaire, RELANCER[0], { ...RELANCER[1], application: crm });
      expect(r, crm).toMatchObject({ etat: "en_pause" });
      if (crm === "pipedrive") {
        expect((await versPipedrive()).map((x) => `${x.methode} ${x.chemin}`)).toEqual(["GET /api/v2/persons/search"]);
        expect(await executions()).toEqual([]);
      } else {
        expect(await executions()).toEqual(["HUBSPOT_SEARCH_CONTACTS_BY_CRITERIA"]);
        expect(await versPipedrive()).toEqual([]);
      }
      const [envoi] = await propositions(titulaire, r.id);
      await decider(jeton, titulaire, envoi.id as number, "oui");
      const tache = (await propositions(titulaire, r.id)).at(-1)!;
      expect(tache, crm).toMatchObject({ etat: "en_attente" });
      expect(String(tache.outil), crm).toMatch(crm === "pipedrive" ? /k-pipedrive__create_activity$/ : /HUBSPOT_CREATE_TASK$/);
      await regler();
      await viderJournaux();
    }
  });

  it("fiche-avant-rendez-vous et revue-pipeline : la lecture part vers l'application nommée seulement", async () => {
    for (const crm of ["pipedrive", "hubspot"] as const) {
      const { titulaire } = await deuxCrm(`pd-deux-lectures-${crm}@exemple.fr`);
      await lancerPar(titulaire, FICHE[0], { ...FICHE[1], application: crm });
      await lancerPar(titulaire, REVUE[0], { ...REVUE[1], application: crm });
      if (crm === "pipedrive") {
        expect((await versPipedrive()).map((x) => `${x.methode} ${x.chemin}`).sort()).toEqual(["GET /api/v2/deals", "GET /api/v2/persons/search", "GET /api/v2/pipelines", "GET /api/v2/stages"]);
        expect(await executions()).toEqual([]);
      } else {
        expect(await executions()).toEqual(["HUBSPOT_SEARCH_CONTACTS_BY_CRITERIA", "HUBSPOT_LIST_DEALS"]);
        expect(await versPipedrive()).toEqual([]);
      }
      await regler();
      await viderJournaux();
    }
  });

  it("un choix qui ne vient pas du titulaire, ou une application non branchée : refusé avant toute étape, pour chacun des quatre", async () => {
    const { titulaire } = await deuxCrm("pd-deux-refus@exemple.fr");
    for (const [id, entree] of LANCEMENTS) {
      // Tirée d'un contenu lu par le modèle, pas tapée dans la demande : « pas tapée » (application_tapee), distinct de
      // « non branchée » depuis le point 5 de la note du 13.12.2026.
      expect(await lancerPar(titulaire, id, { ...entree, application: "pipedrive" }, { tapes: Object.keys(entree) }), id).toEqual({ refus: "application_tapee" });
      // Lancé sans le titulaire (un mail, une routine) : son entrée est un contenu reçu. Les trois réservés au titulaire
      // sont refusés plus tôt.
      const sans = await dans(titulaire, async (m) => workflows.lancer(m as unknown as VraiMagasin, id, { ...entree, application: "pipedrive" }, { parLeTitulaire: false }));
      expect(sans, id).toEqual({ refus: id === REPONDRE[0] ? "application_tapee" : "titulaire" });
      // Une application qui n'est pas un CRM branché.
      expect(await lancerPar(titulaire, id, { ...entree, application: "zendesk" }), id).toEqual({ refus: "application" });
      // Tapée avec des espaces autour ou des majuscules : le même nom, sans les espaces (point 5).
      expect(await lancerPar(titulaire, id, { ...entree, application: " Zendesk " }), id).toEqual({ refus: "application" });
    }
    await rienNePart(titulaire);
    // Un CRM de la table qui n'est pas branché : refusé aussi.
    const seul = await titulaireAvec("pd-seul-refus@exemple.fr");
    for (const [id, entree] of LANCEMENTS) expect(await lancerPar(seul.titulaire, id, { ...entree, application: "hubspot" }), id).toEqual({ refus: "application" });
    await rienNePart(seul.titulaire);
  });

  it("par l'outil du modèle : sans nom, le défaut sert ; seule l'application que le titulaire a écrite passe", async () => {
    const { titulaire } = await deuxCrm("pd-deux-lanceur@exemple.fr");
    const lancerDepuis = (texte: string, entree: Json) =>
      dans(titulaire, async (m) => {
        const lance = workflows.lanceur(m as unknown as VraiMagasin)!;
        const tache = { origine: "titulaire" as const, gamme: "standard" as const, cout: 0, systeme: "", outils: [], nouveaux: [{ role: "titulaire", blocs: [{ type: "texte", texte }] }], workflow: lance, id: crypto.randomUUID() };
        const r = await lance.executer({ type: "outil", id: "x", nom: "lancer_workflow", entree: { workflow: REVUE[0], entree } }, tache as never, { aLu: false, aLuTiers: false, aLuDocuments: false });
        return JSON.parse(r.contenu) as Json;
      });
    // Sans nom : plus de refus, le défaut (Pipedrive) sert.
    expect(await lancerDepuis("Fais la revue du pipeline, sujet : Le pipeline", { sujet: "Le pipeline" })).toMatchObject({ status: "started" });
    expect((await versPipedrive()).map((x) => x.chemin).sort()).toEqual(["/api/v2/deals", "/api/v2/pipelines", "/api/v2/stages"]);
    expect(await executions()).toEqual([]);
    await viderJournaux();
    // Un nom que le titulaire n'a pas écrit : refusé.
    expect(await lancerDepuis("Fais la revue du pipeline, sujet : Le pipeline", { sujet: "Le pipeline", application: "hubspot" })).toMatchObject({ status: "refused", reason: expect.stringContaining("the user did not name this application") });
    expect(await versPipedrive()).toEqual([]);
    expect(await executions()).toEqual([]);
    // Un nom que le titulaire a écrit : HubSpot, malgré le défaut.
    expect(await lancerDepuis("Fais la revue du pipeline dans HubSpot, sujet : Le pipeline", { sujet: "Le pipeline", application: "hubspot" })).toMatchObject({ status: "started" });
    expect(await executions()).toEqual(["HUBSPOT_LIST_DEALS"]);
    expect(await versPipedrive()).toEqual([]);
    await viderJournaux();
    expect(await lancerDepuis("Fais la revue du pipeline dans Pipedrive, sujet : Le pipeline", { sujet: "Le pipeline", application: "pipedrive" })).toMatchObject({ status: "started" });
    expect((await versPipedrive()).map((x) => x.chemin).sort()).toEqual(["/api/v2/deals", "/api/v2/pipelines", "/api/v2/stages"]);
    expect(await executions()).toEqual([]);
    // Le nom tapé avec des espaces autour : comparé sans eux (point 5 de la note du 13.12.2026).
    await viderJournaux();
    expect(await lancerPar(titulaire, REVUE[0], { ...REVUE[1], application: " Pipedrive " })).toMatchObject({ etat: "en_pause" });
    expect((await versPipedrive()).map((x) => x.chemin).sort()).toEqual(["/api/v2/deals", "/api/v2/pipelines", "/api/v2/stages"]);
    // Sans le titulaire (quelque chose a été lu, une routine), les quatre ne vont jamais jusqu'au choix de l'application :
    // repondre-prospect est refusé plus tôt (reserveAuTitulaire), les trois autres sont à lui seul.
    const sans = await dans(titulaire, async (m) => {
      const lance = workflows.lanceur(m as unknown as VraiMagasin)!;
      const tache = { origine: "titulaire" as const, gamme: "standard" as const, cout: 0, systeme: "", outils: [], nouveaux: [{ role: "titulaire", blocs: [{ type: "texte", texte: "Réponds au prospect" }] }], workflow: lance, id: crypto.randomUUID() };
      const r = await lance.executer({ type: "outil", id: "x", nom: "lancer_workflow", entree: { workflow: REPONDRE[0], entree: REPONDRE[1] } }, tache as never, { aLu: true, aLuTiers: false, aLuDocuments: false });
      return JSON.parse(r.contenu) as Json;
    });
    expect(sans).toMatchObject({ status: "refused", reason: "only when the user asks for it, before anything is read" });
  });
});

describe("le lancement juge l'application qui servira, et la garde (points 1 et 3 de la note du 13.12.2026)", () => {
  it("un texte que l'application branchée refuserait : refusé au lancement, même si une autre application du geste l'accepterait", async () => {
    // Un geste d'essai à deux applications : Pipedrive contrôle le sujet (une ligne, sans balise), Zendesk, hors des écritures
    // contrôlées, l'accepte tel quel. Seul Pipedrive est branché : c'est lui qui servira, et lui seul est jugé.
    const NOM = "crm__essai_tache";
    GESTES.set(
      NOM,
      lireGeste(NOM, {
        genre: "engager",
        entree: { type: "object", properties: { sujet: { type: "string" } }, required: ["sujet"] },
        applications: {
          pipedrive: { outil: "create_activity", champs: { sujet: "subject" }, libres: ["subject"], constantes: { due_date: "2026-12-20" } },
          zendesk: { outil: "ZENDESK_REPLY_ZENDESK_TICKET", version: "20261208_00", champs: { sujet: "body" }, libres: ["body"], constantes: { ticket_id: 1 } },
        },
      }),
    );
    const g = {
      id: "sales-outbound-strategist.essai-tache",
      metadata: { specialiste: "sales-outbound-strategist", version: 1, source: "MEGGA" },
      inputSchema: { type: "object", properties: { sujet: { type: "string" } } },
      outputSchema: { type: "object" },
      graph: [
        { type: "mapping", id: "prepare", mapConfig: JSON.stringify({ sujet: { initData: true, path: "sujet" } }) },
        { type: "tool", id: "tache", toolId: `geste_${NOM}` },
      ],
    };
    WORKFLOWS.set(g.id, verifier(g));
    try {
      const { titulaire } = await titulaireAvec("pd-lancement-juge@exemple.fr");
      expect(await lancerPar(titulaire, g.id, { sujet: "<b>Rappeler</b> Ada" })).toEqual({ refus: "ecriture" });
      expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM workflows")).toEqual([{ n: 0 }]);
      // Un sujet que Pipedrive accepte : lancé, la tâche proposée.
      const r = await lancerPar(titulaire, g.id, { sujet: "Rappeler Ada" });
      expect(r).toMatchObject({ etat: "en_pause" });
      expect(String((await propositions(titulaire, r.id))[0].outil)).toMatch(/k-pipedrive__create_activity$/);
    } finally {
      WORKFLOWS.delete(g.id);
      GESTES.delete(NOM);
    }
  });

  it("relancer-prospect, un seul CRM au lancement : gardé ; retiré pendant la pause et remplacé par un autre, rien ne part dans l'autre", async () => {
    const { jeton, titulaire } = await titulaireAvec("pd-pause-crm@exemple.fr");
    const r = await lancerPar(titulaire, RELANCER[0], RELANCER[1]);
    expect(r).toMatchObject({ etat: "en_pause" });
    const [envoi] = await propositions(titulaire, r.id);
    // Pendant l'attente du « oui » : Pipedrive retiré, HubSpot branché.
    await dans(titulaire, async (m) => m.sql("DELETE FROM serveurs WHERE id = 'k-pipedrive'"));
    await brancher(jeton, "hubspot");
    await viderJournaux();
    await decider(jeton, titulaire, envoi.id as number, "oui");
    expect((await propositions(titulaire, r.id)).map((x) => String(x.outil)).filter((o) => o.includes("HUBSPOT"))).toEqual([]);
    expect((await lignes(titulaire, "SELECT etat FROM workflows WHERE id = ?", r.id))[0].etat).toBe("echec");
    expect(await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = 'workflows_echecs_pont_non_connectee'")).toEqual([{ valeur: 1 }]);
    expect(await executions()).toEqual([]);
  });
});

// Le lot P1 du bloc P du plan 29 (17.12.2026) : les deux lectures d'avant reçoivent leur coupe (I4 de la relecture du même
// jour), la recherche d'une personne sa fiche lue, et Pipedrive porte les tâches ouvertes.
describe("le bloc P : les coupes des gestes, la fiche lue, les tâches ouvertes", () => {
  const compteur = async (titulaire: string, nom: string) => ((await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = ?", nom))[0]?.valeur as number | undefined) ?? 0;
  const etat = async (titulaire: string, id: string) => (await lignes(titulaire, "SELECT etat FROM workflows WHERE id = ?", id))[0]?.etat;
  /** Un lancement par le titulaire dont chaque champ est écrit exactement par lui : ce qu'exige la fiche lue. */
  const lancerExact = (titulaire: string, id: string, entree: Json) => lancerPar(titulaire, id, entree, { exacts: Object.keys(entree) });
  const NOTER = { courriel: "ada@exemple.fr", sujet: "Rendez-vous du 12" };

  it("la table : les trois lectures nomment leur coupe, de la voie à clé ; la fiche lue relit la recherche par « has_more »", () => {
    for (const [geste, outil, coupe] of [["crm__chercher_contact", "search_persons", "pipedrive_personnes"], ["crm__affaires", "list_deals", "pipedrive_affaires"], ["crm__taches_ouvertes", "list_activities", "pipedrive_taches"]]) {
      expect(GESTES.get(geste)!.applications.pipedrive, geste).toMatchObject({ outil, coupe });
      expect(COUPES_REPONSE[coupe as keyof typeof COUPES_REPONSE], coupe).toMatchObject({ application: "pipedrive", outil, cle: true });
    }
    expect(GESTES.get("crm__taches_ouvertes")!.applications.pipedrive.champs).toEqual({ jusquau: "due_before" });
    expect(FICHES_LUES.pipedrive.crm__chercher_contact).toEqual({
      outil: "search_persons", coupe: "pipedrive_personnes", liste: "items", identifiant: "id", adresses: "emails[]", forme: "personnes_pipedrive", entiere: { encore: "has_more" },
    });
    expect(FORMES_FERMEES.personnes_pipedrive.test("5")).toBe(true);
    for (const v of ["", "5a", "-5", "1234567890123456"]) expect(FORMES_FERMEES.personnes_pipedrive.test(v), v).toBe(false);
  });

  it("revue-pipeline et fiche-avant-rendez-vous : la coupe faite, les identifiants et les coordonnées hors de la consigne", async () => {
    const { titulaire } = await titulaireAvec("pd-p-coupes@exemple.fr");
    const r = await lancerPar(titulaire, "sales-pipeline-analyst.revue-pipeline", { sujet: "Le pipeline" });
    expect(r.etat).not.toBe("echec");
    const revue = (await consignes()).at(-1)!;
    for (const t of ["Affaire essai", "ETAPE_ESSAI_PIPEDRIVE", "TUNNEL_ESSAI_PIPEDRIVE", "2027-01-15"]) expect(revue, t).toContain(t);
    expect(revue).not.toMatch(/stage_id|pipeline_id|person_id|org_id/);
    await viderJournaux();
    await lancerPar(titulaire, FICHE[0], FICHE[1]);
    const fiche = (await consignes()).join("\n");
    // Les noms partent masqués vers le modèle (le filtre des données personnelles) : la fiche se reconnaît à ses clés.
    for (const k of ["name", "emails", "organization"]) expect(fiche, k).toContain(`\\"${k}\\"`);
    expect(fiche).not.toMatch(/\+4121|champ perso|Note libre/);
    expect(await compteur(titulaire, "tiers_coupes_absentes")).toBe(0);
    expect(await compteur(titulaire, "tiers_coupes_refusees")).toBe(0);
  });

  it("une réponse plus longue que sa coupe : la lecture échoue, rien n'est rédigé ; un mot de passe dans un champ gardé : de même", async () => {
    const { titulaire } = await titulaireAvec("pd-p-forme@exemple.fr");
    // Vingt-six affaires : hors de la coupe. Les personnes n'y sont plus : la recherche n'en rend jamais plus de cinq.
    for (const [reglage, nom, lances] of [[{ n1HorsForme: true }, "tiers_coupes_refusees", [REVUE]], [{ n1Piege: true }, "tiers_coupes_secrets", [REVUE, FICHE]]] as [Json, string, (typeof REVUE)[]][]) {
      await regler();
      await reglerApplications(reglage);
      await viderJournaux();
      const avant = await compteur(titulaire, nom);
      for (const [id, entree] of lances) {
        const r = await lancerPar(titulaire, id, entree);
        expect(r, `${nom} ${id}`).toMatchObject({ etat: "echec" });
        expect(await propositions(titulaire, r.id)).toEqual([]);
      }
      expect(await compteur(titulaire, nom), nom).toBe(avant + lances.length);
      expect(await consignes(), nom).toEqual([]);
    }
  });

  it("taches-du-jour : les tâches de l'utilisateur du jeton, échues avant demain, résumées ; aucune d'un autre utilisateur", async () => {
    const { titulaire } = await titulaireAvec("pd-p-taches@exemple.fr");
    const r = await lancerPar(titulaire, "sales-outreach.taches-du-jour", { sujet: "Mes tâches" });
    expect(r.etat).not.toBe("echec");
    const recus = await versPipedrive();
    expect(recus.map((x) => `${x.methode} ${x.chemin}`)).toEqual(["GET /v1/users/me", "GET /api/v2/activities"]);
    expect(Object.fromEntries(new URLSearchParams(recus[1].q))).toEqual({ owner_id: "1", done: "false", sort_by: "due_date", sort_direction: "asc", limit: "500" });
    const consigne = (await consignes()).at(-1)!;
    for (const t of ["Rappel du vendeur", "2026-12-01", "Visite du bien"]) expect(consigne, t).toContain(t);
    // Ni la tâche de janvier 2099, ni celle sans échéance, ni celle d'un autre utilisateur ; ni identifiant, ni jeton.
    expect(consigne).not.toMatch(/Relance de janvier|Sans échéance|TACHE_D_UN_AUTRE|deal_id|Note de tâche/);
    expect(consigne).not.toContain(JETON);
    for (const p of await propositions(titulaire, r.id)) expect(p.outil).toBe("envoyer_mail");
  });

  it("taches-du-jour, aucune tâche échue : la lecture vide passe, rien n'échoue", async () => {
    const { titulaire } = await titulaireAvec("pd-p-taches-vide@exemple.fr");
    await reglerApplications({ pdActivites: [] });
    const r = await lancerPar(titulaire, "sales-outreach.taches-du-jour", { sujet: "Mes tâches" });
    expect(r.etat).not.toBe("echec");
    expect((await consignes()).at(-1)).toContain('\\"items\\":[]');
  });

  it("taches-du-jour, la limite du compte atteinte : le workflow échoue, rien n'est rédigé", async () => {
    const { titulaire } = await titulaireAvec("pd-p-taches-limite@exemple.fr");
    await reglerApplications({ limite: true });
    const r = await lancerPar(titulaire, "sales-outreach.taches-du-jour", { sujet: "Mes tâches" });
    expect(r).toMatchObject({ etat: "echec" });
    expect(await consignes()).toEqual([]);
  });

  it("noter-echange : le calcul de la fiche lue passe ; la note est proposée sur la personne (P2, test/workflows-p2-pipedrive.test.ts)", async () => {
    const { titulaire } = await titulaireAvec("pd-p-fiche@exemple.fr");
    await recu(titulaire, "ada@exemple.fr", "Rendez-vous du 12", "Merci pour l'échange, nous signons la semaine prochaine.");
    const r = await lancerExact(titulaire, "sales-outreach.noter-echange", NOTER);
    // Le calcul « fiche_lue » ne refuse plus : la recherche, sa relecture, les mails et la rédaction se font. Depuis P2, la
    // note est proposée par add_note, que Pipedrive porte ; rien n'est écrit avant le « oui ».
    expect(await compteur(titulaire, "workflows_echecs_reponse_refusee")).toBe(0);
    expect((await consignes()).at(-1)).toContain("<contact>");
    expect((await consignes()).at(-1)).toContain('\\"organization\\"');
    expect(await etat(titulaire, r.id)).toBe("en_pause");
    expect((await versPipedrive()).map((x) => `${x.methode} ${x.chemin}`)).toEqual(["GET /api/v2/persons/search"]);
    expect((await propositions(titulaire, r.id)).map((x) => String(x.outil).split("__").at(-1))).toEqual(["add_note"]);
  });

  it("noter-echange : deux personnes à la même adresse, une suite annoncée ou aucune personne : la fiche lue refuse, rien n'est rédigé", async () => {
    const { titulaire } = await titulaireAvec("pd-p-fiche-refus@exemple.fr");
    let n = 0;
    for (const [reglage, entree] of [[{ pdHomonyme: true }, NOTER], [{ pdSuite: ["/api/v2/persons/search"] }, NOTER], [{}, { ...NOTER, courriel: "inconnue@exemple.fr" }]] as [Json, Json][]) {
      await regler();
      await reglerApplications(reglage);
      await viderJournaux();
      const r = await lancerExact(titulaire, "sales-outreach.noter-echange", entree);
      expect(await etat(titulaire, r.id), JSON.stringify(reglage)).toBe("echec");
      expect(await compteur(titulaire, "workflows_echecs_reponse_refusee"), JSON.stringify(reglage)).toBe(++n);
      expect(await consignes()).toEqual([]);
    }
  });
});
