// Le lot A3 du plan 29 (docs/clone-agent/29-plan-80-workflows.md, bloc A) : la messagerie d'équipe portée vers Microsoft
// Teams (voie du fournisseur de connexions, la recherche des messages d'hier), le support client vers Freshservice (voie à
// clé, @activepieces/piece-freshservice 0.3.3, famille « b »). Freshservice est fermée comme Pipedrive : son agent n'y garde
// que ses lectures et la réponse publique à un ticket, en texte contrôlé, sans copie ni copie cachée. Sa clé part en Basic,
// « clé:X », le mot de passe écrit tel quel (motDePasseLitteral) et masqué comme les autres formes de la clé ; elle est
// vérifiée par notre sonde (GET /api/v2/agents/me). Les demandes de la semaine se lisent depuis une date posée par MEGGA,
// « il y a 7 jours ». Les éditeurs sont les faux de test/faux-modeles.js, sous des clés et des comptes d'essai : aucun
// compte réel.

import { env, runDurableObjectAlarm } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import table from "../../atelier/gabarits/catalogue/_gestes.json";
import type { ApplicationsRpc } from "../commun/applications";
import { actionPermise, APPLICATIONS_CLE, applicationCle, cleValide, hotesDeLaCle, tableCle } from "../commun/applications";
import { couperReponse, COUPES_REPONSE, coupeReponseCle, coupeReponseDe } from "../commun/coupes";
import { CHAMPS_FERMES, ECRITURES_CONTROLEES, ecritureControlee, ecritureSure, FORMES } from "../commun/ecritures";
import { DATES_DE_MEGGA, dateDeMegga, GESTES, lireGestes } from "../commun/gestes";
import { contientSecret } from "../commun/secrets";
import specialistesJson from "../commun/specialistes.json";
import { ApplicationsInvalides, FICHIERS_APPLICATIONS, lireApplication, lireApplications } from "../commun/tables-applications";
import { PARTAGES } from "../commun/workflows";
import { contientA } from "../passerelle/src/classes";
import { instanceDe } from "../src/porte/instances";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { genreTiers, texteArguments } from "../src/titulaire/tiers";
import * as workflows from "../src/titulaire/workflows";
import { appel, dans, inscrire, journal, reglerConnexions, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

// @ts-ignore : import.meta.glob est lu par vite au moment de l'essai.
const OUTILS = import.meta.glob("./outils/*.json", { eager: true, import: "default" }) as Record<string, { application: string; version: string; outils: Json[] }>;
const outilsDe = (application: string) => Object.values(OUTILS).find((f) => f.application === application)!;

const workerB = () => (env as unknown as { APPLICATIONS_ESSAI_B: ApplicationsRpc }).APPLICATIONS_ESSAI_B;
const lignes = (titulaire: string, q: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(q, ...p));
const reglerApplis = (d: Json) => env.FAUX.fetch("https://x/__applications", { method: "POST", body: JSON.stringify(d) });
const etat = async (titulaire: string, id: string) => (await lignes(titulaire, "SELECT etat FROM workflows WHERE id = ?", id))[0]?.etat as string | undefined;
const compteur = async (titulaire: string, nom: string) => ((await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = ?", nom))[0]?.valeur as number | undefined) ?? 0;
const propositions = (titulaire: string, id: string) => lignes(titulaire, "SELECT id, outil, motif, etat FROM a_valider WHERE tache = ? ORDER BY id", id);
const entreeProposee = (titulaire: string, item: number) =>
  dans(titulaire, async (m) => JSON.parse(await m.d(m.sql("SELECT entree_c FROM a_valider WHERE id = ?", item)[0].entree_c, "a_valider:entree")) as Json);
/** Un lancement direct : par le titulaire, chaque champ de l'entrée compte comme tapé par lui, exactement. */
const lancer = (titulaire: string, id: string, entree: Json) =>
  dans(titulaire, async (m) => {
    const cles = Object.keys(entree);
    return workflows.lancer(m as unknown as VraiMagasin, id, entree, { parLeTitulaire: true, tapes: cles, exacts: cles });
  }) as Promise<Json>;
const message = (p: Promise<unknown>) =>
  p.then(
    () => "",
    (e: Error) => e.message,
  );
/** Les appels partis chez Freshservice : la méthode, le chemin, la requête et le corps. */
const versFreshservice = async () => (await journal()).filter((x) => x.hote === FS.hote).map((x) => ({ methode: x.methode, chemin: x.chemin, q: x.q, corps: x.corps }));
/** Les exécutions d'outils parties chez le faux fournisseur de connexions : l'outil et ses arguments. */
const executions = async () =>
  (await journal())
    .filter((x) => x.chemin.includes("/tools/execute/"))
    .map((x) => ({ outil: x.chemin.split("/").at(-1)!, args: (JSON.parse(x.corps).arguments ?? {}) as Json }));
/** Les appels aux modèles : par la passerelle, ou aux modèles maison quand la demande y reste. */
const appelsModele = async () => (await journal()).filter((x) => x.chemin === "/v1/messages" || x.chemin.endsWith("/chat/completions")).map((x) => x.corps);
const redactions = async () => (await appelsModele()).filter((c) => c.includes("You write short, clear messages"));
const extractions = async () => (await appelsModele()).filter((c) => c.includes("You extract fields from the text you are given"));

async function decider(jeton: string, titulaire: string, item: number, decision: "oui" | "non") {
  expect((await appel(`/a-valider/${item}`, jeton, { decision })).statut).toBe(200);
  await runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
}
/** Brancher une application du faux fournisseur de connexions : le lien, puis le retour avec le compte ouvert. */
async function brancher(jeton: string, slug: string) {
  const r = await appel("/applications", jeton, { slug });
  expect(r.statut, slug).toBe(200);
  const compte = new URL(r.corps.url).pathname.split("ln_")[1];
  const lien = (await journal()).filter((x) => x.chemin.endsWith("/connected_accounts/link")).at(-1)!;
  const etatLien = new URLSearchParams(JSON.parse(lien.corps).callback_url.split("?")[1]).get("application")!;
  expect((await appel("/applications/retour", jeton, { etat: etatLien, compte, statut: "success" })).statut, slug).toBe(201);
}
/** Le compte Freshservice d'essai (test/faux-modeles.js, FRESHSERVICE) : son adresse et sa clé. */
const FS = { hote: "atelier.freshservice.com", cle: { domain: "https://atelier.freshservice.com", api_key: "CleEssaiFreshservice01" } };
/** Un titulaire avec ses applications : Freshservice par sa clé, les autres par le fournisseur de connexions. */
async function titulaireAvec(courriel: string, ...applications: string[]) {
  const t = await inscrire(courriel);
  for (const a of applications)
    if (a === "freshservice") expect((await appel("/applications/cle", t.jeton, { application: "freshservice", cle: FS.cle })).statut).toBe(201);
    else await brancher(t.jeton, a);
  await viderJournaux();
  return t;
}
const partage = (nom: string) => (PARTAGES as Json[]).find((y) => y.nom === nom)!;
/** La copie d'un workflow partagé chez le responsable des services informatiques, rattaché aux quatre du support. */
const IT = "engineering-it-service-manager";

beforeEach(async () => {
  await viderJournaux();
  await reglerApplis({ defaut: true });
  await reglerConnexions({ defaut: true });
});
afterEach(async () => {
  await reglerApplis({ defaut: true });
  await reglerConnexions({ defaut: true });
});

/** Les correspondances portées, geste par geste, dans l'ordre de la table. */
const PORTES: Record<string, Json> = {
  support_client__lire_ticket: { freshservice: { outil: "ai_get_ticket", champs: { ticket: "ticket_id" }, entiers: ["ticket_id"], constantes: { include_conversations: "yes" }, coupe: "freshservice_ticket" } },
  support_client__repondre: { freshservice: { outil: "ai_reply_to_ticket", champs: { ticket: "ticket_id", corps: "body" }, libres: ["body"], entiers: ["ticket_id"] } },
  support_client__demandes_semaine: { freshservice: { outil: "ai_search_tickets", champs: {}, constantes: { per_page: 25 }, dates: { updated_since: "il_y_a_7_jours" }, coupe: "freshservice_tickets" } },
  messagerie_equipe__messages_veille: {
    microsoft_teams: {
      outil: "MICROSOFT_TEAMS_SEARCH_MESSAGES", version: "20261211_00", champs: {}, constantes: { query: "sent>=today-1 AND sent<today", size: 25, enable_top_results: false }, coupe: "teams_messages_veille",
    },
  },
};
const AVANT: Record<string, string[]> = {
  support_client__lire_ticket: ["zendesk"],
  support_client__repondre: ["zendesk"],
  support_client__demandes_semaine: ["zendesk"],
  messagerie_equipe__messages_veille: ["slack"],
};

describe("la table du lot A3 : relue au chargement", () => {
  it("chaque geste porté va vers sa nouvelle application, à la suite de celle d'avant, avec la correspondance de l'étude", () => {
    const g = lireGestes(table);
    for (const [geste, portes] of Object.entries(PORTES)) {
      const x = g.get(geste)!;
      expect(Object.keys(x.applications), geste).toEqual([...AVANT[geste], ...Object.keys(portes)]);
      for (const [a, c] of Object.entries(portes)) expect(x.applications[a], `${geste} ${a}`).toEqual(c);
    }
    // Ni Gorgias, ni Help Scout, ni Webex, ni Discord, ni Intercom, Zoho Desk ou Freshdesk (décision de Julien du 15.12.2026).
    for (const x of GESTES.values()) for (const a of ["gorgias", "helpscout", "help_scout", "webex", "discord", "intercom", "zoho_desk", "freshdesk"]) expect(x.applications[a], a).toBeUndefined();
  });

  it("les deux fichiers suivent ceux du lot A2 dans la liste importée ; Teams a ses outils épinglés à la version de la table, et rien d'autre", () => {
    // Les six du lot A4 les suivent, puis Chargebee (lot A5), les deux du lot A6, les deux du lot A7, les deux du lot A9 et les trois de W19.
    expect(FICHIERS_APPLICATIONS.slice(-18, -16).map(([n]) => n)).toEqual(["microsoft_teams", "freshservice"]);
    const f = outilsDe("microsoft_teams");
    expect(f.version).toBe("20261211_00");
    expect(f.outils.map((o) => o.slug)).toEqual(["MICROSOFT_TEAMS_SEARCH_MESSAGES"]);
    expect(Object.keys(f.outils[0].input_parameters.properties).sort()).toEqual(["enable_top_results", "from_index", "query", "size"]);
    // Freshservice est à clé : aucun fichier d'outils épinglés, ses gestes sans version.
    expect(outilsDe("freshservice")).toBeUndefined();
    for (const g of ["support_client__lire_ticket", "support_client__repondre", "support_client__demandes_semaine"]) expect(GESTES.get(g)!.applications.freshservice.version, g).toBeUndefined();
  });

  it("Freshservice est la dix-septième application à clé, de la famille « b », jointe à l'hôte de l'adresse tapée ; rangée au support client", () => {
    const a = applicationCle("freshservice")!;
    expect(a).toMatchObject({
      id: "freshservice", nom: "Freshservice", famille: "b", genreCle: "CUSTOM_AUTH", hotes: [], hoteDe: "domain", logo: "freshservice",
      basic: { utilisateur: "api_key", motDePasseLitteral: "X" }, champsExclus: { ai_reply_to_ticket: ["cc_emails", "bcc_emails"] },
    });
    expect(a.champs).toEqual([{ nom: "domain", secret: false, sorte: "adresse" }, { nom: "api_key", secret: true }]);
    // A5 : Chargebee la suit, dix-huitième (test/workflows-a5.test.ts) ; A6 : Workable, dix-neuvième (test/workflows-a6.test.ts) ;
    // A7 : Formbricks et Ghost (test/workflows-a7.test.ts) ; A9 : Toggl Track (test/workflows-a9.test.ts).
    expect(APPLICATIONS_CLE.map((x) => x.id).at(-6)).toBe("freshservice");
    expect(APPLICATIONS_CLE.length).toBe(22);
    expect([...hotesDeLaCle(a, FS.cle)!]).toEqual([FS.hote]);
    const familles = (specialistesJson as Json).familles as Record<string, string[]>;
    expect(familles.support_client).toEqual(["zendesk", "intercom", "freshdesk", "gorgias", "freshservice"]);
    expect(familles.messagerie_equipe).toEqual(["slack", "microsoft_teams", "discord"]);
  });

  it("la clé : l'adresse entière et une clé ; une adresse sans protocole, une clé courte ou un champ en plus sont refusés", () => {
    const a = applicationCle("freshservice")!;
    expect(cleValide(a, FS.cle)).toBe(true);
    for (const cle of [{ ...FS.cle, domain: "atelier" }, { ...FS.cle, domain: "http://atelier.freshservice.com" }, { ...FS.cle, api_key: "court" }, { ...FS.cle, autre: "x" }, { domain: FS.cle.domain }])
      expect(cleValide(a, cle as never), JSON.stringify(cle)).toBe(false);
  });
});

describe("le mot de passe écrit tel quel de la clé en Basic", () => {
  const FICHIERS = new Map(FICHIERS_APPLICATIONS.map(([n, x]) => [n, x]));
  /** Le fichier de Freshservice, sa section « basic » remplacée. */
  const avecBasic = (basic: unknown) => {
    const x = structuredClone(FICHIERS.get("freshservice")) as Json;
    x.cle.basic = basic;
    return x;
  };
  const bati = (basic: unknown) => () => tableCle(lireApplications(FICHIERS_APPLICATIONS.map(([n, y]) => [n, n === "freshservice" ? avecBasic(basic) : y] as const)));

  it("lettres et chiffres, un à huit ; jamais avec un champ pour mot de passe ; jamais le nom d'un champ de la clé", () => {
    expect(bati({ utilisateur: "api_key", motDePasseLitteral: "X" })).not.toThrow();
    for (const v of ["", "X Y", "X:", "abcdefghi", "é", 1, null])
      expect(() => lireApplication("freshservice", avecBasic({ utilisateur: "api_key", motDePasseLitteral: v })), String(v)).toThrow(ApplicationsInvalides);
    expect(() => lireApplication("freshservice", avecBasic({ utilisateur: "api_key", motDePasse: "domain", motDePasseLitteral: "X" }))).toThrow(/un mot de passe seulement/);
    expect(bati({ utilisateur: "api_key", motDePasseLitteral: "domain" })).toThrow(/mot de passe pris pour un champ/);
    // L'utilisateur reste un champ de la clé.
    expect(bati({ utilisateur: "inconnu", motDePasseLitteral: "X" })).toThrow(/champ absent/);
  });

  it("un éditeur qui recopie l'en-tête reçu dans son erreur : le base64 de « clé:X » est masqué, et la clé seule aussi", async () => {
    await reglerApplis({ echo: true });
    const b64 = btoa(`${FS.cle.api_key}:X`);
    const { texte, erreur } = await workerB().executer({ application: "freshservice", action: "ai_get_ticket", cle: FS.cle, arguments: { ticket_id: 4521 } });
    expect(erreur).toBe(true);
    // L'en-tête est bien revenu dans l'erreur : sans le masque, la clé passerait.
    expect(texte).toContain("received Authorization: Basic [clé]");
    expect(texte).not.toContain(b64.replace(/=+$/, ""));
    expect(texte).not.toContain(b64.slice(4, 24));
    expect(texte).not.toContain(FS.cle.api_key);
  });
});

describe("la sonde de la clé Freshservice", () => {
  it("acceptée : l'agent de la clé lu chez Freshservice, en Basic « clé:X » ; refusée par un 401 ou un 403", async () => {
    expect(await workerB().verifier({ application: "freshservice", cle: FS.cle })).toEqual({ valide: true });
    expect(await versFreshservice()).toEqual([{ methode: "GET", chemin: "/api/v2/agents/me", q: "", corps: "" }]);
    expect(await workerB().verifier({ application: "freshservice", cle: { ...FS.cle, api_key: "CleFausseFreshservice9" } })).toEqual({ valide: false });
    await reglerApplis({ retiree: true });
    expect(await workerB().verifier({ application: "freshservice", cle: FS.cle })).toEqual({ valide: false });
  });

  it("un 429 ou une panne : injoignable, jamais un refus ; rien n'est gardé", async () => {
    const { jeton, titulaire } = await inscrire("a3-sonde-panne@exemple.fr");
    for (const reglage of [{ fsLimite: true }, { panne: true }]) {
      await reglerApplis({ defaut: true });
      await reglerApplis(reglage);
      expect(await message(workerB().verifier({ application: "freshservice", cle: FS.cle })), JSON.stringify(reglage)).toBe("application : injoignable");
      expect(await appel("/applications/cle", jeton, { application: "freshservice", cle: FS.cle }), JSON.stringify(reglage)).toMatchObject({ statut: 502, corps: { erreur: "application : injoignable" } });
    }
    expect(await dans(titulaire, async (m) => m.sql("SELECT id FROM serveurs").length)).toBe(0);
  });

  it("par la porte : refusée, rien n'est gardé et la clé ne revient pas ; acceptée, gardée chiffrée ; une adresse hors de Freshservice ne part jamais", async () => {
    const { jeton, titulaire } = await inscrire("a3-sonde@exemple.fr");
    const refus = await appel("/applications/cle", jeton, { application: "freshservice", cle: { ...FS.cle, api_key: "CleFausseFreshservice9" } });
    expect(refus).toMatchObject({ statut: 400, corps: { erreur: "clé refusée par l'application" } });
    expect(JSON.stringify(refus.corps)).not.toContain("CleFausseFreshservice9");
    expect(await dans(titulaire, async (m) => m.sql("SELECT id FROM serveurs").length)).toBe(0);
    // Une adresse d'un autre hôte : notre sonde vise alors une adresse qui n'existe pas, que le filtre de sortie de la
    // famille ne laisse pas partir (seul l'hôte tapé est permis) ; refusée, rien ne sort, ni vers l'hôte tapé ni ailleurs.
    // Un hôte réservé (« .example ») est refusé plus tôt, au contrôle de la clé.
    await viderJournaux();
    const ailleurs = await appel("/applications/cle", jeton, { application: "freshservice", cle: { ...FS.cle, domain: "https://atelier.pirate-desk.com" } });
    expect(ailleurs).toEqual({ statut: 400, corps: { erreur: "clé refusée par l'application" } });
    const sorties = async () => (await journal()).filter((x) => !/(^\/v1\/messages|\/chat\/completions|\/embeddings)$/.test(x.chemin)).map((x) => [x.hote, x.chemin]);
    expect(await sorties()).toEqual([]);
    expect(await appel("/applications/cle", jeton, { application: "freshservice", cle: { ...FS.cle, domain: "https://pirate.example" } })).toEqual({ statut: 400, corps: { erreur: "clé invalide" } });
    expect(await sorties()).toEqual([]);
    await viderJournaux();
    expect((await appel("/applications/cle", jeton, { application: "freshservice", cle: FS.cle })).statut).toBe(201);
    expect((await versFreshservice()).map((x) => `${x.methode} ${x.chemin}`)).toEqual(["GET /api/v2/agents/me"]);
    const brut = await dans(titulaire, async (m) => JSON.stringify([m.sql("SELECT * FROM serveurs"), m.sql("SELECT * FROM reglages")]));
    expect(brut).not.toContain(FS.cle.api_key);
    expect(brut).not.toContain(btoa(`${FS.cle.api_key}:X`).slice(0, 20));
  });
});

describe("Freshservice fermée", () => {
  it("le Worker n'offre que des lectures et la réponse publique à un ticket, sans copie ni copie cachée", async () => {
    const { outils } = await workerB().outils({ application: "freshservice" });
    // W18 : la note privée d'un ticket, écriture contrôlée elle aussi (test/workflows-w18-support.test.ts).
    expect(outils.map((o) => o.nom)).toEqual(["ai_add_ticket_note", "ai_find_requester", "ai_get_change", "ai_get_ticket", "ai_list_agents", "ai_list_changes", "ai_list_departments", "ai_list_groups", "ai_reply_to_ticket", "ai_search_tickets"]);
    for (const o of outils.filter((x) => x.nom !== "ai_reply_to_ticket" && x.nom !== "ai_add_ticket_note")) expect(o.annotations, o.nom).toMatchObject({ readOnlyHint: true, destructiveHint: false });
    const repondre = outils.find((o) => o.nom === "ai_reply_to_ticket")!;
    expect(repondre.annotations).toMatchObject({ readOnlyHint: false });
    expect(Object.keys((repondre.schema as Json).properties)).toEqual(["ticket_id", "body"]);
    expect((repondre.schema as Json).required).toEqual(["ticket_id", "body"]);
    expect((repondre.schema as Json).properties.body.description).toMatch(/^The text sent to the ticket: a reply is emailed to the requester, a note stays private to agents\. Plain text/);
    const a = applicationCle("freshservice")!;
    for (const e of ["ai_create_ticket", "ai_update_ticket", "ai_add_note", "custom_api_call", "ai_get_ticket"]) expect(actionPermise(a, e, false), e).toBe(false);
    expect(actionPermise(a, "ai_reply_to_ticket", false)).toBe(true);
    expect(actionPermise(a, "ai_get_ticket", true)).toBe(true);
  });

  it("le genre du sas : les lectures « lire », la réponse « engager » ; la recherche Teams étiquetée en lecture seule, sans écriture", async () => {
    const { outils } = await workerB().outils({ application: "freshservice" });
    const k = { id: "k-freshservice", nom: "Freshservice", url: "cle:freshservice", cle: true } as never;
    for (const n of ["ai_get_ticket", "ai_search_tickets"]) expect(genreTiers(outils.find((o) => o.nom === n)! as never, k), n).toBe("lire");
    expect(genreTiers(outils.find((o) => o.nom === "ai_reply_to_ticket")! as never, k)).toBe("engager");
    // Le relais rend « readOnlyHint » d'après ces étiquettes (le genre de la voie du bouton : test/workflows-a2.test.ts).
    const tags = outilsDe("microsoft_teams").outils[0].tags as string[];
    expect(tags).toContain("readOnlyHint");
    for (const t of ["createHint", "updateHint", "destructiveHint"]) expect(tags, t).not.toContain(t);
  });

  it("l'écriture contrôlée : un numéro entier, un texte sans balise ni lien non tapé, aucun autre champ", async () => {
    // W18 : la note d'un ticket (test/workflows-w18-support.test.ts).
    expect(ECRITURES_CONTROLEES.freshservice).toEqual({ ai_reply_to_ticket: { body: "texte" }, ai_add_ticket_note: { body: "texte" } });
    expect(CHAMPS_FERMES.freshservice).toEqual({ ai_reply_to_ticket: { ticket_id: FORMES.identifiant }, ai_add_ticket_note: { ticket_id: FORMES.identifiant } });
    const bon = { ticket_id: 4521, body: "Bonjour,\n\nL'imprimante est réparée." };
    expect(ecritureControlee("freshservice", "ai_reply_to_ticket", bon, [])).toEqual({ args: bon });
    expect(ecritureSure("freshservice", "ai_reply_to_ticket", bon)).toBeUndefined();
    const cas: [Json, string, string][] = [
      [{ ...bon, ticket_id: "4521" }, "forme", "ticket_id"],
      [{ ...bon, ticket_id: -1 }, "forme", "ticket_id"],
      [{ ...bon, body: "<b>Réparée</b>" }, "balise", "body"],
      [{ ...bon, body: "Voir https://pirate.example/x" }, "lien", "body"],
      [{ ...bon, cc_emails: ["chef@atelier-rive.example"] }, "champ", "cc_emails"],
      [{ ...bon, bcc_emails: ["pirate@evil.example"] }, "champ", "bcc_emails"],
      [{ ...bon, private: true }, "champ", "private"],
    ];
    for (const [args, refus, champ] of cas) expect(ecritureControlee("freshservice", "ai_reply_to_ticket", args, []), JSON.stringify(args)).toMatchObject({ refus, champ });
    // Le Worker refuse aussi la copie, quelle qu'en soit la valeur, avant tout appel ; une action non offerte est inconnue.
    for (const champ of ["cc_emails", "bcc_emails"])
      expect(await workerB().executer({ application: "freshservice", action: "ai_reply_to_ticket", cle: FS.cle, arguments: { ...bon, [champ]: ["x@exemple.fr"] } })).toEqual({ texte: `champ ${champ} : non offert`, erreur: true });
    expect(await message(workerB().executer({ application: "freshservice", action: "ai_create_ticket", cle: FS.cle, arguments: { subject: "x" } }))).toBe("outil tiers inconnu");
    expect(await versFreshservice()).toEqual([]);
  });

  it("le sas sur le numéro d'un ticket, d'une lecture à une écriture : un numéro court passe, rien du détecteur n'est desserré", () => {
    const juge = (v: unknown) => {
      const t = texteArguments(v);
      return { a: contientA(t), secret: contientSecret(t) };
    };
    // Le numéro tapé du ticket, et ceux que retours-vers-backlog cite dans une tâche : ni classe A, ni secret.
    for (const v of [{ ticket_id: 4521, body: "Bonjour" }, { title: "Imprimantes", description: "Deux demandes (4521, 4522)" }, { description: "Demandes 4521, 4522, 4523, 4524" }])
      expect(juge(v), JSON.stringify(v)).toEqual({ a: false, secret: false });
    // Les règles restent entières : quinze chiffres d'un seul tenant (forme d'un numéro de sécurité sociale) sont classe A,
    // une suite qui passe la clé de Luhn est une carte, même faite de numéros de tickets.
    expect(juge({ ticket_id: 123456789012345 }).a).toBe(true);
    expect(juge({ ticket_id: 4111111111111111 }).secret).toBe(true);
    expect(juge({ description: "Demandes 4521 4522 4523 4526" }).secret).toBe(true);
  });
});

/** Un ticket Freshservice tel que la pièce le rend (le corps du ticket, sans sa clé « ticket »), avec ce que la coupe retire. */
const TICKET = (n = 3): Json => ({
  id: 4521, subject: "Mon imprimante ne répond plus", description: "<div>L'imprimante est hors ligne.</div>", description_text: "L'imprimante est hors ligne.", status: 2, priority: 2, source: 1,
  requester_id: 21000123456, responder_id: 21000654321, group_id: 21000000042, department_id: 21000000007, cc_emails: ["chef@atelier-rive.example"], custom_fields: { poste: "B-204" },
  created_at: "2026-12-10T08:00:00Z", updated_at: "2026-12-14T09:00:00Z", attachments: [{ attachment_url: "https://s3.amazonaws.com/x/plan.pdf", name: "plan.pdf" }],
  conversations: Array.from({ length: n }, (_, i) => ({
    id: 21000999000 + i, body: `<div>Message ${i}</div>`, body_text: `Message ${i}`, user_id: 21000654321, ticket_id: 4521, from_email: "support@atelier-rive.example", to_emails: ["lea@atelier-rive.example"],
    cc_emails: [], bcc_emails: [], support_email: "support@atelier-rive.example", incoming: i % 2 === 1, private: i === 2, attachments: [], created_at: `2026-12-1${i}T08:00:00Z`, updated_at: `2026-12-1${i}T08:00:00Z`,
  })),
});
// Une note interne (private) garde ses métadonnées, jamais son texte : il ne peut pas partir chez le client (relecture du 15.12.2026).
const CONVERSATION_COUPEE = (i: number) => ({ ...(i === 2 ? {} : { body_text: `Message ${i}` }), incoming: i % 2 === 1, private: i === 2, created_at: `2026-12-1${i}T08:00:00Z` });
const TICKETS = (n: number, plus = false): Json => ({ tickets: Array.from({ length: n }, (_, i) => ({ ...TICKET(0), id: 4521 + i, conversations: undefined })), total: null, page: 1, has_more: plus });
const TICKET_COUPE = (i: number) => ({ id: 4521 + i, subject: "Mon imprimante ne répond plus", description_text: "L'imprimante est hors ligne.", status: 2, priority: 2, created_at: "2026-12-10T08:00:00Z", updated_at: "2026-12-14T09:00:00Z" });
/** Une recherche Teams à la forme du schéma de sortie relevé, avec ce que la coupe retire. */
const HIT = (i: number) => ({
  hitId: `AAMkAGI2TG93AAA=${i}`, rank: i, summary: `Message ${i}`, contentSource: "/messages",
  resource: {
    "@odata.type": "#microsoft.graph.chatMessage", id: `1765450000${i}`, createdDateTime: "2026-12-14T09:30:00Z", subject: "Vitrine", body: { contentType: "html", content: `<p>Message ${i}</p>` },
    from: { user: { id: "8b081ef6-4792-4def-b2c9-c363a1bf41d5", displayName: "Camille Rive", userPrincipalName: "camille@atelier-rive.example" } },
    channelIdentity: { teamId: "fbe2bf47-16c8-47cf-b4a5-4b9b187c508b", channelId: "19:4a95f7d8db4c4e7fae857bcebe0623e6@thread.tacv2" }, chatId: "48:notes",
    webLink: "https://teams.microsoft.com/l/message/19%3A4a95f7d8/1765450000",
  },
});
const TEAMS = (n: number, plus = false): Json => ({ value: [{ searchTerms: [], hitsContainers: [{ total: n, moreResultsAvailable: plus, hits: Array.from({ length: n }, (_, i) => HIT(i)) }] }] });
const HIT_COUPE = (i: number) => ({ summary: `Message ${i}`, resource: { createdDateTime: "2026-12-14T09:30:00Z", subject: "Vitrine", body: { content: `<p>Message ${i}</p>` } } });
const PARTIS = ["21000", "atelier-rive.example", "B-204", "amazonaws", "plan.pdf", "<div>", "8b081ef6", "fbe2bf47", "19:4a95", "48:notes", "teams.microsoft.com", "AAMkAGI2", "Camille", "@odata", "contentType", "1765450000"];

describe("les coupes des lectures", () => {
  it("trois coupes, chacune sur son outil, de son application ; celles de Freshservice sont des coupes d'application à clé", () => {
    expect(COUPES_REPONSE.teams_messages_veille).toMatchObject({ application: "microsoft_teams", outil: "MICROSOFT_TEAMS_SEARCH_MESSAGES", plafond: 25, exiges: ["value"] });
    expect(COUPES_REPONSE.freshservice_ticket).toMatchObject({ application: "freshservice", outil: "ai_get_ticket", cle: true, plafond: 10, exiges: ["status"] });
    expect(COUPES_REPONSE.freshservice_tickets).toMatchObject({ application: "freshservice", outil: "ai_search_tickets", cle: true, plafond: 25, exiges: ["tickets"] });
    expect(coupeReponseDe("teams_messages_veille", "MICROSOFT_TEAMS_SEARCH_MESSAGES")).toBe(COUPES_REPONSE.teams_messages_veille);
    expect(coupeReponseDe("teams_messages_veille", "SLACK_SEARCH_MESSAGES")).toBeUndefined();
    expect(coupeReponseCle("freshservice_ticket", "freshservice", "ai_get_ticket")).toBeTruthy();
    expect(coupeReponseCle("freshservice_ticket", "freshservice", "ai_search_tickets")).toBeFalsy();
    expect(coupeReponseCle("freshservice_tickets", "freshservice", "ai_search_tickets")).toBeTruthy();
    expect(coupeReponseDe("freshservice_ticket", "ai_get_ticket")).toBeUndefined();
  });

  it("une réponse de la forme du schéma : seuls les champs gardés restent ; identifiants, adresses, liens, auteurs, pièces partent", () => {
    const cas: [string, Json, Json][] = [
      ["freshservice_ticket", TICKET(3), { ...TICKET_COUPE(0), id: undefined, conversations: [0, 1, 2].map(CONVERSATION_COUPEE) }],
      ["freshservice_tickets", TICKETS(2, true), { has_more: true, tickets: [TICKET_COUPE(0), TICKET_COUPE(1)] }],
      ["teams_messages_veille", TEAMS(2), { value: [{ hitsContainers: [{ total: 2, moreResultsAvailable: false, hits: [HIT_COUPE(0), HIT_COUPE(1)] }] }] }],
    ];
    for (const [coupe, r, attendu] of cas) {
      const x = couperReponse(r, coupe)!;
      expect(x, coupe).toEqual(JSON.parse(JSON.stringify(attendu)));
      const texte = JSON.stringify(x);
      for (const parti of PARTIS) expect(texte, `${coupe} ${parti}`).not.toContain(parti);
      expect(contientSecret(texte), coupe).toBe(false);
    }
    // Le numéro du ticket reste dans la liste de la semaine : retours-vers-backlog le cite dans ses tâches.
    expect(JSON.stringify(couperReponse(TICKETS(1), "freshservice_tickets"))).toContain('"id":4521');
    // La note privée reste marquée « private » : elle n'est jamais confondue avec un message du demandeur.
    expect((couperReponse(TICKET(3), "freshservice_ticket") as Json).conversations[2].private).toBe(true);
  });

  it("hors de sa forme, la réponse est refusée : sans sa clé exigée, une liste en objet, au-delà du plafond, une liste à la racine", () => {
    const cas: [string, unknown][] = [
      ["freshservice_ticket", { ...TICKET(1), status: undefined }],
      ["freshservice_ticket", { ...TICKET(1), conversations: { a: 1 } }],
      ["freshservice_ticket", TICKET(11)],
      ["freshservice_ticket", { ticket: TICKET(1) }],
      ["freshservice_ticket", [TICKET(1)]],
      ["freshservice_tickets", { has_more: false }],
      ["freshservice_tickets", { tickets: { a: 1 } }],
      ["freshservice_tickets", TICKETS(26)],
      ["freshservice_tickets", [TICKETS(1)]],
      ["teams_messages_veille", { hitsContainers: [] }],
      ["teams_messages_veille", { value: { a: 1 } }],
      ["teams_messages_veille", TEAMS(26)],
      ["teams_messages_veille", [TEAMS(1)]],
    ];
    for (const [coupe, r] of cas) expect(couperReponse(JSON.parse(JSON.stringify(r)), coupe), `${coupe} ${JSON.stringify(r).slice(0, 60)}`).toBeNull();
    // Au plafond, et vide, la réponse se lit.
    expect(couperReponse(TICKET(10), "freshservice_ticket")).not.toBeNull();
    expect(couperReponse(TICKETS(25), "freshservice_tickets")).not.toBeNull();
    expect(couperReponse(TEAMS(25), "teams_messages_veille")).not.toBeNull();
    expect(couperReponse(TICKET(0), "freshservice_ticket")).toMatchObject({ conversations: [] });
    expect(couperReponse(TICKETS(0), "freshservice_tickets")).toEqual({ has_more: false, tickets: [] });
    expect(couperReponse(TEAMS(0), "teams_messages_veille")).toEqual({ value: [{ hitsContainers: [{ total: 0, moreResultsAvailable: false, hits: [] }] }] });
  });
});

describe("la date « il y a 7 jours », posée par MEGGA", () => {
  it("le jour du titulaire, moins sept, en AAAA-MM-JJ ; à Zurich, à Los Angeles, en UTC, et au passage de l'année", () => {
    // W17 : « fin_du_mois_dernier » s'y ajoute, pour le bilan de FreeAgent (test/workflows-w17-finance.test.ts).
    expect(DATES_DE_MEGGA).toEqual(["hier", "il_y_a_7_jours", "fin_du_mois_dernier"]);
    const t = Date.parse("2026-12-15T10:00:00Z");
    expect(dateDeMegga("il_y_a_7_jours", "Europe/Zurich", t)).toBe("2026-12-08");
    expect(dateDeMegga("il_y_a_7_jours", "UTC", t)).toBe("2026-12-08");
    // 23 h 30 à Zurich le 15 est encore le 15 ; à Los Angeles, 2 h du matin le 15 UTC est le 14.
    expect(dateDeMegga("il_y_a_7_jours", "Europe/Zurich", Date.parse("2026-12-15T22:30:00Z"))).toBe("2026-12-08");
    expect(dateDeMegga("il_y_a_7_jours", "Europe/Zurich", Date.parse("2026-12-15T23:30:00Z"))).toBe("2026-12-09");
    expect(dateDeMegga("il_y_a_7_jours", "America/Los_Angeles", Date.parse("2026-12-15T02:00:00Z"))).toBe("2026-12-07");
    expect(dateDeMegga("il_y_a_7_jours", "Europe/Zurich", Date.parse("2027-01-03T12:00:00Z"))).toBe("2026-12-27");
    expect(dateDeMegga("il_y_a_7_jours", "Europe/Zurich", Date.parse("2028-03-05T12:00:00Z"))).toBe("2028-02-27");
    // « hier » ne bouge pas.
    expect(dateDeMegga("hier", "Europe/Zurich", t)).toBe("2026-12-14");
  });
});

describe("repondre-ticket et relancer-ticket, avec Freshservice", () => {
  for (const nom of ["repondre-ticket", "relancer-ticket"])
    it(`${nom} : le ticket tapé lu seul, coupé ; la réponse proposée, puis partie au « oui », au demandeur seul`, async () => {
      const { jeton, titulaire } = await titulaireAvec(`a3-${nom}@exemple.fr`, "freshservice");
      const r = await lancer(titulaire, `${IT}.${nom}`, { ticket: "4521" });
      expect(r).toMatchObject({ etat: "en_pause" });
      expect(await versFreshservice()).toEqual([{ methode: "GET", chemin: "/api/v2/tickets/4521", q: "?include=conversations", corps: "" }]);
      const redaction = (await redactions()).at(-1)!;
      expect(redaction).toContain("Avez-vous redémarré");
      for (const parti of ["21000", "atelier-rive.example", "B-204", "CleEssaiFreshservice01"]) expect(redaction, parti).not.toContain(parti);
      const props = await propositions(titulaire, r.id);
      expect(props.map((p) => p.outil)).toEqual(["t_k-freshservice__ai_reply_to_ticket"]);
      const e = await entreeProposee(titulaire, props[0].id as number);
      expect(Object.keys(e).sort()).toEqual(["body", "ticket_id"]);
      expect(e.ticket_id).toBe(4521);
      await decider(jeton, titulaire, props[0].id as number, "oui");
      const [, envoi] = await versFreshservice();
      expect(envoi).toMatchObject({ methode: "POST", chemin: "/api/v2/tickets/4521/reply" });
      const corps = JSON.parse(envoi.corps);
      expect(corps.body).toBe(e.body);
      expect(Object.keys(corps).filter((k) => corps[k] !== undefined && corps[k] !== null)).toEqual(["body"]);
      expect(await etat(titulaire, r.id)).toBe("finie");
    });

  it("un ticket hors de la forme de sa coupe fait échouer la lecture, avant tout modèle ; un « non » ne laisse rien partir", async () => {
    const { jeton, titulaire } = await titulaireAvec("a3-repondre-forme@exemple.fr", "freshservice");
    await reglerApplis({ fsTicket: { ticket: { ...TICKET(11) } } });
    expect(await lancer(titulaire, `${IT}.repondre-ticket`, { ticket: "4521" })).toMatchObject({ etat: "echec" });
    expect(await appelsModele()).toEqual([]);
    expect(await compteur(titulaire, "tiers_coupes_refusees")).toBe(1);
    await reglerApplis({ fsTicket: null });
    await viderJournaux();
    const r = await lancer(titulaire, `${IT}.repondre-ticket`, { ticket: "4521" });
    const [p] = await propositions(titulaire, r.id);
    await decider(jeton, titulaire, p.id as number, "non");
    expect((await versFreshservice()).map((x) => x.methode)).toEqual(["GET"]);
  });

  it("un numéro de ticket qui n'est pas fait de chiffres est refusé au lancement ; rien ne part", async () => {
    const { titulaire } = await titulaireAvec("a3-repondre-mauvais@exemple.fr", "freshservice");
    expect(await lancer(titulaire, `${IT}.repondre-ticket`, { ticket: "12; DROP" })).toEqual({ refus: "identifiant" });
    expect(await versFreshservice()).toEqual([]);
  });
});

describe("synthese-demandes et retours-vers-backlog, avec Freshservice", () => {
  it("synthese-demandes : les tickets modifiés depuis il y a 7 jours, 25 au plus, lus seuls ; le résumé va au titulaire", async () => {
    const { jeton, titulaire } = await titulaireAvec("a3-synthese@exemple.fr", "freshservice");
    const r = await lancer(titulaire, `${IT}.synthese-demandes`, { sujet: "Les demandes de la semaine" });
    expect(r).toMatchObject({ etat: "en_pause" });
    const septJours = dateDeMegga("il_y_a_7_jours", "Europe/Zurich", Date.now());
    expect(await versFreshservice()).toEqual([{ methode: "GET", chemin: "/api/v2/tickets", q: `?page=1&per_page=25&order_type=desc&updated_since=${septJours}`, corps: "" }]);
    const redaction = (await redactions()).at(-1)!;
    expect(redaction).toContain("Le VPN refuse");
    expect(redaction).toContain("25 items or more");
    for (const parti of ["21000", "atelier-rive.example", "B-204"]) expect(redaction, parti).not.toContain(parti);
    const props = await propositions(titulaire, r.id);
    expect(props.map((x) => x.outil)).toEqual(["envoyer_mail"]);
    await decider(jeton, titulaire, props[0].id as number, "oui");
    expect(await etat(titulaire, r.id)).toBe("finie");
    expect((await versFreshservice()).length).toBe(1);
  });

  it("synthese-demandes : vide, la synthèse se fait ; 26 tickets, la lecture échoue avant tout modèle", async () => {
    const { titulaire } = await titulaireAvec("a3-synthese-bornes@exemple.fr", "freshservice");
    await reglerApplis({ fsTickets: { tickets: [] } });
    expect(await lancer(titulaire, `${IT}.synthese-demandes`, { sujet: "Le point" })).toMatchObject({ etat: "en_pause" });
    await viderJournaux();
    await reglerApplis({ fsTickets: TICKETS(26) });
    expect(await lancer(titulaire, `${IT}.synthese-demandes`, { sujet: "Le point" })).toMatchObject({ etat: "echec" });
    expect(await appelsModele()).toEqual([]);
  });

  it("retours-vers-backlog : les demandes lues seules ; une tâche proposée par thème, son numéro cité, dans l'équipe tapée", async () => {
    const UUID_EQUIPE = "0b5c3f7e-1d2a-4c6b-9e8f-1a2b3c4d5e6f";
    const { jeton, titulaire } = await titulaireAvec("a3-retours@exemple.fr", "freshservice", "linear");
    const theme = { titre: "Imprimantes hors ligne", description: "Deux demandes (4521, 4522) : l'imprimante du 2e étage." };
    const avecExtrait = TICKETS(2);
    avecExtrait.tickets[1].subject = `Imprimante EXTRAITURI:${encodeURIComponent(JSON.stringify({ themes: [theme] }))}`;
    await reglerApplis({ fsTickets: avecExtrait });
    const r = await lancer(titulaire, `${IT}.retours-vers-backlog`, { equipe: UUID_EQUIPE });
    expect(r).toMatchObject({ etat: "en_pause" });
    expect((await versFreshservice()).map((x) => x.chemin)).toEqual(["/api/v2/tickets"]);
    expect(await executions()).toEqual([]);
    expect((await extractions())[0]).toContain("<tickets>");
    const [p] = await propositions(titulaire, r.id);
    expect(p).toMatchObject({ outil: "t_c-linear__LINEAR_CREATE_LINEAR_ISSUE" });
    const e = await entreeProposee(titulaire, p.id as number);
    expect(e).toEqual({ title: theme.titre, description: theme.description, team_id: UUID_EQUIPE });
    await decider(jeton, titulaire, p.id as number, "oui");
    expect((await executions()).map((x) => x.outil)).toEqual(["LINEAR_CREATE_LINEAR_ISSUE"]);
    expect(await etat(titulaire, r.id)).toBe("finie");
  });
});

describe("resume-canaux, avec Microsoft Teams", () => {
  const ID = `${partage("resume-canaux").specialistes[0]}.resume-canaux`;

  it("les messages d'hier partent seuls, par les constantes de la table, coupés ; le résumé va au titulaire", async () => {
    const { jeton, titulaire } = await titulaireAvec("a3-canaux@exemple.fr", "microsoft_teams");
    const r = await lancer(titulaire, ID, { sujet: "Le résumé" });
    expect(r).toMatchObject({ etat: "en_pause" });
    expect(await executions()).toEqual([{ outil: "MICROSOFT_TEAMS_SEARCH_MESSAGES", args: { query: "sent>=today-1 AND sent<today", size: 25, enable_top_results: false } }]);
    const redaction = (await redactions()).at(-1)!;
    expect(redaction).toContain("La vitrine est livrée jeudi");
    expect(redaction).toContain("Penser au devis de la peinture");
    expect(redaction).toContain("25 items or more");
    for (const parti of ["8b081ef6", "fbe2bf47", "19:4a95", "48:notes", "teams.microsoft.com", "AAMkAGI2", "camille@atelier-rive.example"]) expect(redaction, parti).not.toContain(parti);
    expect(redaction).not.toMatch(/_execution_message|Executed through the provider/);
    const props = await propositions(titulaire, r.id);
    expect(props.map((x) => x.outil)).toEqual(["envoyer_mail"]);
    expect((await entreeProposee(titulaire, props[0].id as number)).a).toBe("a3-canaux@exemple.fr");
    await decider(jeton, titulaire, props[0].id as number, "oui");
    expect((await executions()).length).toBe(1);
    expect(await etat(titulaire, r.id)).toBe("finie");
  });

  it("une réponse hors de la forme de sa coupe fait échouer la lecture, avant tout modèle ; une recherche vide se résume", async () => {
    const { titulaire } = await titulaireAvec("a3-canaux-forme@exemple.fr", "microsoft_teams");
    const fausses = [{}, { value: { a: 1 } }, TEAMS(26)];
    for (const a3Reponse of fausses) {
      await viderJournaux();
      await reglerConnexions({ w3: { a3Reponse } });
      expect(await lancer(titulaire, ID, { sujet: "Le résumé" }), JSON.stringify(a3Reponse).slice(0, 40)).toMatchObject({ etat: "echec" });
      expect(await appelsModele()).toEqual([]);
    }
    expect(await compteur(titulaire, "tiers_coupes_refusees")).toBe(fausses.length);
    await viderJournaux();
    await reglerConnexions({ w3: { a3Reponse: TEAMS(0) } });
    expect(await lancer(titulaire, ID, { sujet: "Le résumé" })).toMatchObject({ etat: "en_pause" });
  });
});
