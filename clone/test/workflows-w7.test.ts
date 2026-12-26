// Les workflows des spécialistes, sous-lot W7 (choix de Julien du 11.12.2026) : le rapport des positions et la synthèse d'une
// enquête. Une seule lecture d'application par workflow, la première, lancée par le titulaire seul ; chaque résultat va au
// titulaire par un e-mail proposé. Quatre formes fermées de plus pour les identifiants tapés (un fichier Google, un formulaire
// Typeform, une page Facebook, une propriété Search Console), le nom d'un outil coupé avec son empreinte au-delà de 64 signes
// (nomTiers), l'horloge comptée comme une valeur de MEGGA pour une lecture sans demande (calculDeMegga), et le lien d'une
// propriété Search Console tapée exactement compté comme donné par le titulaire (moteur.ts, liensDonnes). Les applications
// sont celles du faux fournisseur (test/faux-modeles.js), sous les noms et versions relevés le 11.12.2026 : aucun compte réel.
// L'alerte de budget, les classeurs et documents Google, et les pages Facebook sont laissés de côté : le sas ne les laisse pas
// passer (« laissés de côté »).

import { env, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import table from "../../atelier/gabarits/catalogue/_gestes.json";
import {
  FORMES_FERMEES, GESTES, gesteDe, GestesInvalides, lireGeste, lireGestes, NOM_TIERS_MAX, nomTiers, PREFIXE_TIERS_MAX, PROPRIETE_SEARCH_CONSOLE,
  TEXTE_LIBRE_PAR_APPLICATION,
} from "../commun/gestes";
import { calculDeMegga, copieDuClone, PARTAGES, reserveAuTitulaire, toutesLesEtapes, verifier, WORKFLOWS } from "../commun/workflows";
import { contientSecret } from "../commun/secrets";
import { contientA } from "../passerelle/src/classes";
import { nouvelleTable, pseudonymiser } from "../passerelle/src/pseudonymes";
import { instanceDe } from "../src/porte/instances";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { executerOutil } from "../src/titulaire/moteur";
import { sorte, sorteDeLOutil } from "../src/titulaire/noms-vus";
import { sansFournisseur } from "../commun/fournisseur";
import { noterLecon } from "../src/titulaire/apprendre";
import * as reprise from "../src/titulaire/reprise";
import { accepter, ANCIENS_NOMS, ANCIENS_NOMS_MS, anciensNoms, appeler as appelerTiers, couvre, empreinte, garder, gardesDe, nomBrutVu, outilTiers, VERSION_NOMS_TIERS } from "../src/titulaire/tiers";
import * as workflows from "../src/titulaire/workflows";
import { appel, dans, inscrire, jouer, journal, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

const lignes = (titulaire: string, q: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(q, ...p));
const regler = (d: Json) => env.FAUX.fetch("https://x/__composio", { method: "POST", body: JSON.stringify(d) });
const etat = async (titulaire: string, id: string) => (await lignes(titulaire, "SELECT etat, etape, attend FROM workflows WHERE id = ?", id))[0] as Json;
const propositions = (titulaire: string, id: string) => lignes(titulaire, "SELECT id, outil, motif, etat FROM a_valider WHERE tache = ? ORDER BY id", id);
const entreeProposee = (titulaire: string, item: number) =>
  dans(titulaire, async (m) => JSON.parse(await m.d(m.sql("SELECT entree_c FROM a_valider WHERE id = ?", item)[0].entree_c, "a_valider:entree")) as Json);
const compteur = async (titulaire: string, nom: string) => ((await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = ?", nom))[0]?.valeur as number | undefined) ?? 0;
/** Le refus d'un identifiant au lancement (relecture de W8), tel que le modèle le lit. */
const REFUS_IDENTIFIANT = { status: "refused", reason: "an identifier in the input has the wrong form or is not exactly what the user wrote: ask the user for the exact identifier" };
/** Un lancement direct : par le titulaire, chaque champ de l'entrée compte comme tapé par lui, exactement. */
const lancer = (titulaire: string, id: string, entree: unknown, parLeTitulaire = true) =>
  dans(titulaire, async (m) => {
    const cles = parLeTitulaire ? Object.keys(entree as Json) : [];
    return workflows.lancer(m as unknown as VraiMagasin, id, entree, { parLeTitulaire, tapes: cles, exacts: cles });
  }) as Promise<Json>;
/** Un lancement par le clone, depuis la demande du titulaire : seuls les champs que la demande porte comptent comme tapés. */
const parLeClone = (titulaire: string, id: string, entree: Json, demande: string) => {
  const tache = { origine: "titulaire", gamme: "standard", cout: 0, systeme: "", outils: [], nouveaux: [{ role: "titulaire", blocs: [{ type: "texte", texte: demande }] }], id: crypto.randomUUID() };
  return dans(titulaire, async (m) =>
    workflows.lanceur(m as unknown as VraiMagasin)!.executer(
      { type: "outil", id: "x", nom: "lancer_workflow", entree: { workflow: id, entree } }, tache as never, { aLu: false, aLuTiers: false } as never, undefined, 1,
    ),
  ) as Promise<Json>;
};
const derniere = async (titulaire: string) => ((await lignes(titulaire, "SELECT id, etat FROM workflows ORDER BY cree_le DESC, rowid DESC LIMIT 1")) as Json[])[0];
/** Les exécutions d'outils d'application parties chez le faux fournisseur : l'outil et ses arguments. */
const executions = async () =>
  (await journal())
    .filter((x) => x.chemin.includes("/tools/execute/"))
    .map((x) => ({ outil: x.chemin.split("/").at(-1)!, args: (JSON.parse(x.corps).arguments ?? {}) as Json }));
/** Les consignes envoyées à l'agent de rédaction, par la passerelle ou aux modèles maison. */
const redactions = async () =>
  (await journal()).filter((x) => x.chemin === "/v1/messages" || x.chemin.endsWith("/chat/completions")).map((x) => x.corps).filter((c) => c.includes("You write short, clear messages"));

async function decider(jeton: string, titulaire: string, item: number, decision: "oui" | "non") {
  expect((await appel(`/a-valider/${item}`, jeton, { decision })).statut).toBe(200);
  await runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
}
/** Brancher une application du faux fournisseur : le lien, puis le retour avec le compte ouvert. */
async function brancher(jeton: string, slug: string) {
  const r = await appel("/applications", jeton, { slug });
  expect(r.statut, slug).toBe(200);
  const compte = new URL(r.corps.url).pathname.split("ln_")[1];
  const lien = (await journal()).filter((x) => x.chemin.endsWith("/connected_accounts/link")).at(-1)!;
  const etatLien = new URLSearchParams(JSON.parse(lien.corps).callback_url.split("?")[1]).get("application")!;
  expect((await appel("/applications/retour", jeton, { etat: etatLien, compte, statut: "success" })).statut, slug).toBe(201);
  await viderJournaux();
}
async function titulaireAvec(courriel: string, ...slugs: string[]) {
  const t = await inscrire(courriel);
  for (const s of slugs) await brancher(t.jeton, s);
  return t;
}
/** Le résultat proposé au titulaire : un seul e-mail en attente, à sa propre adresse ; son « oui » l'envoie, rien d'autre ne part. */
async function resultatAuTitulaire(jeton: string, titulaire: string, courriel: string, id: string) {
  const props = (await propositions(titulaire, id)).filter((x) => x.etat === "en_attente");
  expect(props.map((x) => x.outil)).toEqual(["envoyer_mail"]);
  expect(props[0]).toMatchObject({ etat: "en_attente" });
  expect((await entreeProposee(titulaire, props[0].id as number)).a).toBe(courriel);
  const avant = (await executions()).length;
  await decider(jeton, titulaire, props[0].id as number, "oui");
  expect((await executions()).length).toBe(avant);
  expect((await etat(titulaire, id)).etat).toBe("finie");
}
/** Le jour de l'instance (UTC, à un jour près selon son fuseau), décalé de `j` jours. */
const autourDe = (j: number) => [-1, 0, 1].map((d) => new Date(Date.now() + (j + d) * 86_400_000).toISOString().slice(0, 10));

const W7 = ["rapport-positions", "synthese-enquete"];
const partage = (nom: string) => (PARTAGES as Json[]).find((y) => y.nom === nom)!;
const copie = (nom: string) => `${partage(nom).specialistes[0]}.${nom}`;
const POSITIONS = copie("rapport-positions");
const ENQUETE = copie("synthese-enquete");
/** Les outils d'un workflow, dans l'ordre du graphe. */
const outilsDe = (id: string) => toutesLesEtapes(WORKFLOWS.get(id)!).flatMap((e) => (e.type === "tool" ? [e.toolId as string] : []));

const SITE = "https://www.boulangerie.example/";
const FORMULAIRE = "aBc123XyZ";
const OUTIL_POSITIONS = "GOOGLE_SEARCH_CONSOLE_SEARCH_ANALYTICS_QUERY";

const SC = "c-google_search_console";
/** Le nom d'un outil tiers d'avant W7 : « t_<serveur>__<outil> » coupé à 64 signes, sans empreinte. */
const ancienNom = (serveur: string, outil: string) => `t_${serveur}__${outil.replace(/[^A-Za-z0-9_-]/g, "_")}`.slice(0, NOM_TIERS_MAX);
/**
 * Un serveur remis comme avant W7 : ses deux listes sous l'ancienne coupe, l'empreinte de la gardée refaite avec, les
 * propositions en attente sous les anciens noms, et le renommage pas encore fait. Rend les paires [nom d'aujourd'hui, ancien].
 */
const sousLAncienneCoupe = (titulaire: string, serveur: string) =>
  dans(titulaire, async (m) => {
    const vm = m as unknown as VraiMagasin;
    const noms: [string, string][] = [];
    for (const x of m.sql("SELECT liste, modele, outil FROM serveur_outils WHERE serveur = ?", serveur) as Json[]) {
      const o = JSON.parse(x.outil);
      const avant = ancienNom(serveur, o.nom);
      if (avant === x.modele) continue;
      m.sql("UPDATE serveur_outils SET modele = ?, outil = ? WHERE serveur = ? AND liste = ? AND modele = ?", avant, JSON.stringify({ ...o, modele: avant }), serveur, x.liste, x.modele);
      if (x.liste === "gardee") noms.push([x.modele, avant]);
    }
    m.sql("UPDATE serveurs SET empreinte = ? WHERE id = ?", await empreinte(gardesDe(vm, serveur)), serveur);
    m.sql("UPDATE serveurs SET attente = ? WHERE id = ? AND attente IS NOT NULL", await empreinte(gardesDe(vm, serveur, "attente")), serveur);
    for (const [apres, avant] of noms) m.sql("UPDATE a_valider SET outil = ? WHERE outil = ?", avant, apres);
    m.sql("DELETE FROM reglages WHERE cle = 'tiers_noms'");
    return noms;
  }) as Promise<[string, string][]>;

/**
 * Le réveil d'une instance : son constructeur (instance.ts) rejoué sur le même état, avec son blockConcurrencyWhile. La
 * requête suivante attend la fin du réveil (le verrou d'entrée du Durable Object).
 */
async function reveiller(titulaire: string): Promise<void> {
  await runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o, state) => {
    new (o.constructor as new (s: DurableObjectState, e: unknown) => unknown)(state, env);
  });
  await dans(titulaire, async () => undefined);
}
/** Un outil de plus dans la liste gardée d'un serveur, copié d'un autre : son nom pour le modèle, son nom chez le serveur. */
const ajouterGarde = (titulaire: string, serveur: string, modele: string, nom: string) =>
  dans(titulaire, async (m) => {
    const o = JSON.parse((m.sql("SELECT outil FROM serveur_outils WHERE serveur = ? AND liste = 'gardee' LIMIT 1", serveur) as Json[])[0].outil);
    m.sql("INSERT INTO serveur_outils (serveur, liste, modele, outil, important) VALUES (?, 'gardee', ?, ?, 0)", serveur, modele, JSON.stringify({ ...o, modele, nom }));
  });
/**
 * Une demande figée à la main avec ces outils trouvés (et peut-être la version des noms), aucun service ouvert (qui offrirait
 * ses outils de lui-même), puis reprise : les outils offerts au modèle à la reprise.
 */
async function reprendreAvec(jeton: string, titulaire: string, etat: { trouves: string[]; noms?: number }): Promise<string[]> {
  await appel("/messages", jeton, { texte: "Bonjour." });
  const tache = (await lignes(titulaire, "SELECT id FROM taches WHERE agent IS NULL ORDER BY cree_le DESC LIMIT 1"))[0].id as string;
  // Une demande que rien n'attend n'a plus son fil (choix de Julien du 22.12.2026) : un fil vide se pose, elle se fige à la main.
  await dans(titulaire, async (m) => void m.sql("UPDATE taches SET fil_c = ? WHERE id = ?", await m.c(JSON.stringify({ v: 1, route: null, classe: "C", table: nouvelleTable(), neutre: [], natif: [] }), `taches:${tache}`), tache));
  const fige = await dans(titulaire, (m) =>
    reprise.figer(m as unknown as VraiMagasin, {
      tache, demande: "Bonjour.", faites: 0, cartes: [{ genre: "connexion", service: "essai-oauth" } as never],
      r: { reponse: "", actions: [], credits: 0, etat: { tours: 1, depense: 0, ouverts: [], maison: false, ...etat } },
    }),
  );
  expect(fige).toBe(true);
  // Le service attendu revient : la reprise est prête, et planifiée (reprise.ts, prete).
  await dans(titulaire, async (m) => {
    m.sql("UPDATE reprises SET etat = 'prete', declencheur = 'connexion' WHERE tache = ?", tache);
    await (m as unknown as VraiMagasin).planifier("reprise", Date.now(), { tache });
  });
  await viderJournaux();
  await jouer(titulaire, "reprise");
  return (JSON.parse((await journal()).filter((x) => x.chemin === "/v1/messages").at(-1)!.corps).tools as Json[]).map((t) => t.name as string);
}
/** Une proposition en attente sur un outil, posée à la main. */
const proposer = (titulaire: string, outil: string) =>
  dans(titulaire, async (m) => {
    m.sql("INSERT INTO a_valider (tache, domaine, genre, outil, entree_c, raison, cree_le, expire_le) VALUES ('w7-main', 'tiers', 'lire', ?, '', 'essai', ?, ?)", outil, Date.now(), Date.now() + 86_400_000);
    return m.dernier();
  });
const outilDe = async (titulaire: string, item: number) => (await lignes(titulaire, "SELECT outil FROM a_valider WHERE id = ?", item))[0].outil as string;

/**
 * Le geste des positions avec un filtre de page en plus (un champ tapé par le titulaire, sans forme fermée), et son
 * workflow, livrés le temps d'un essai.
 */
async function avecFiltre<T>(f: (id: string) => Promise<T>): Promise<T> {
  const nom = "referencement__positions_filtre";
  const def = structuredClone((table as Json).gestes.referencement__positions);
  def.entree.properties.filtre = { type: "string" };
  def.applications.google_search_console.champs.filtre = "dimension_filter_groups.0.filters.0.expression";
  GESTES.set(nom, lireGeste(nom, def));
  const g = structuredClone(WORKFLOWS.get(POSITIONS)!) as unknown as Json;
  g.id = `${g.metadata.specialiste}.positions-filtre-w7`;
  g.inputSchema.properties.filtre = { type: "string" };
  const prepare = (g.graph as Json[]).find((e) => e.id === "positions-prepare")!;
  prepare.mapConfig = JSON.stringify({ ...JSON.parse(prepare.mapConfig), filtre: { initData: true, path: "filtre" } });
  (g.graph as Json[]).find((e) => e.id === "positions")!.toolId = `geste_${nom}`;
  try {
    return await avec(g, f);
  } finally {
    GESTES.delete(nom);
  }
}

/** Un workflow vérifié, livré le temps d'un essai. */
async function avec<T>(g: Json, f: (id: string) => Promise<T>): Promise<T> {
  WORKFLOWS.set(g.id, verifier(g as never));
  try {
    return await f(g.id);
  } finally {
    WORKFLOWS.delete(g.id);
  }
}

beforeEach(async () => {
  await viderJournaux();
  await regler({ defaut: true });
});
afterEach(async () => {
  await regler({ defaut: true });
});

describe("la table de W7 : relue au chargement", () => {
  it("deux lectures, chacune à sa version relevée, ses constantes et la forme fermée de son identifiant tapé", () => {
    const g = lireGestes(table);
    const attendus: Record<string, [string[], Json]> = {
      referencement__positions: [
        ["site", "debut", "fin"],
        {
          google_search_console: {
            outil: OUTIL_POSITIONS, version: "20261116_00", champs: { site: "site_url", debut: "start_date", fin: "end_date" },
            constantes: { "dimensions.0": "query", row_limit: 25 }, proprietes_search_console: ["site_url"],
          },
        },
      ],
      formulaires_enquetes__reponses: [
        ["formulaire"],
        { typeform: { outil: "TYPEFORM_GET_FORM_RESPONSES", version: "20261201_00", champs: { formulaire: "form_id" }, constantes: { page_size: 25, "response_type.0": "completed" }, formulaires_typeform: ["form_id"], coupe: "typeform_reponses" },
          // Le lot A7 : Formbricks, et la coupe de Typeform (test/workflows-a7.test.ts).
          formbricks: { outil: "list_responses_ai", champs: { formulaire: "surveyId" }, constantes: { limit: 25, order: "desc" }, enquetes_formbricks: ["surveyId"], coupe: "formbricks_reponses" },
        },
      ],
    };
    for (const [n, [entree, applications]] of Object.entries(attendus)) {
      const x = g.get(n)!;
      expect(x.genre, n).toBe("lire");
      expect(Object.keys(x.entree.properties), n).toEqual(entree);
      expect(x.applications, n).toEqual(applications);
    }
  });

  it("aucun dossier Google, aucune page Facebook : laissés de côté (l'alerte de budget revient en W9) ; classeurs et documents par leur adresse (G)", () => {
    // Le bloc G : un classeur et un document Google reviennent par l'adresse que le titulaire donne, en lecture seulement
    // (test/workflows-g.test.ts) ; leur identifiant nu reste refusé, plus bas.
    expect(JSON.stringify(table)).not.toMatch(/GOOGLEDRIVE_|FACEBOOK_/);
    for (const n of ["reseaux_sociaux__resultats_page", "reseaux_sociaux__messages_page"]) expect(gesteDe(`geste_${n}`), n).toBeNull();
    const noms = (PARTAGES as Json[]).map((x) => x.nom);
    for (const n of ["ajouter-ligne-tableur", "rapport-tableur", "document-modele", "resultats-page", "brouillons-messages-page"])
      expect(noms, n).not.toContain(n);
    // Pourquoi. L'identifiant d'un classeur ou d'un document Google (44 lettres et chiffres) a la forme d'un secret : le sas
    // refuserait l'appel, le relais retirerait la réponse qui le porte. Sa forme fermée, qu'aucune correspondance ne nommait,
    // est sortie en S2b, comme celle d'une page Facebook.
    const fichier = "1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms";
    for (const f of ["fichiers_google", "pages_facebook"]) expect(Object.hasOwn(FORMES_FERMEES, f), f).toBe(false);
    expect(contientSecret(JSON.stringify({ spreadsheet_id: fichier, range: "A1:Z26" }))).toBe(true);
    // Un montant en micros (dès 1 franc, sept chiffres) est masqué avant le modèle : l'alerte ne pourrait comparer aucun
    // budget à aucune dépense. W9 les convertit en unités avant toute étape (CONVERSIONS_MICROS).
    const { texte } = pseudonymiser('{"amountMicros":"10000000","costMicros":"400000000"}', nouvelleTable(), []);
    expect(texte).not.toMatch(/\d{7}/);
    // Un numéro de page de quinze chiffres commençant par 1 a la forme d'un numéro de sécurité sociale : le sas refuserait
    // l'appel (tiers.filtre), pour la plupart des pages.
    const page = "100064523456789";
    expect(contientA(JSON.stringify({ page_id: page, metrics: "page_follows" }))).toBe(true);
  });

  it("les formes de W7 qui restent : la valeur entière, rien d'autre", () => {
    const cas: [RegExp, string[], string[]][] = [
      [FORMES_FERMEES.formulaires_typeform, [FORMULAIRE, "abcdef", "A1".repeat(8)], ["abcde", "a".repeat(17), "abc-123", "abc_1234", "abc 1234", "../forms", "ａbcdef"]],
      [
        PROPRIETE_SEARCH_CONSOLE,
        [SITE, "http://boulangerie.example/", "https://boulangerie.example/fr/blog/", "https://exemple.ch/fr", "https://exemple.ch/a..b/.c/", "sc-domain:boulangerie.example", "sc-domain:a-b.co.uk", "https://xn--bckerei-5wa.example/"],
        [
          "boulangerie.example", "https://boulangerie.example", "https://WWW.boulangerie.example/", "ftp://boulangerie.example/", "https://boulangerie.example:8080/",
          "https://boulangerie.example/?q=1", "https://boulangerie.example/#x", "https://user@boulangerie.example/", "sc-domain:Boulangerie.example", "sc-domain:boulangerie.example/",
          "sc-domain:-a.example", "https://boulangerie.example/ x", " sc-domain:boulangerie.example", "https://localhost/", "sc-domain:boulangerie", `https://a.example/${"x".repeat(300)}`,
          // Un chemin qui remonterait au-dessus de la propriété : un point encodé, deux barres, « .. » ou « . » seuls.
          "https://exemple.ch/%2e%2e/", "https://exemple.ch//x/", "https://exemple.ch/../x", "https://exemple.ch/x/..", "https://exemple.ch/./", "https://exemple.ch/a%20b/",
        ],
      ],
    ];
    for (const [forme, bonnes, mauvaises] of cas) {
      for (const v of bonnes) expect(forme.test(v), v).toBe(true);
      for (const v of mauvaises) expect(forme.test(v), v).toBe(false);
    }
    // W8 ajoute l'audience Mailchimp (test/workflows-w8.test.ts), W9 le compte et le dépôt GitHub, W11 les trois formes de
    // PandaDoc (test/workflows-w11.test.ts), W12 la base et la table Airtable (test/workflows-w12.test.ts). S2b : chacune dans
    // le fichier de son application, dans l'ordre des fichiers (FICHIERS_APPLICATIONS) puis de leurs clés.
    expect(Object.keys(FORMES_FERMEES)).toEqual([
      // N2 : la liste Brevo, le groupe, l'adresse et le nom d'expéditeur MailerLite d'un brouillon de campagne.
      "proprietaires_github", "depots_github", "uuids", "bases_airtable", "tables_airtable", "lignes_airtable", "listes_brevo", "groupes_mailerlite", "expediteurs_mailerlite", "noms_expediteur_mailerlite", "litiges", "audiences_mailchimp",
      "documents_pandadoc", "destinataires_pandadoc", "roles_pandadoc",
      // Le bloc P du plan 29 : la personne de Pipedrive, d'une fiche lue (test/workflows-pipedrive.test.ts).
      "personnes_pipedrive", "affaires_pipedrive",
      // W16 : la fiche, l'affaire et l'étape de HubSpot (test/workflows-w16-ventes.test.ts).
      "contacts_hubspot", "affaires_hubspot", "etapes_hubspot",
      "proprietes_search_console", "formulaires_typeform",
      // A1 : la liste, le projet, le tableau ou le plan d'une tâche (test/workflows-a1.test.ts).
      "listes_trello", "projets_asana", "listes_clickup", "projets_jira", "tableaux_monday", "plans_planner",
      // A1, les documents : la page Confluence, le document et la page Coda (test/workflows-a1-documents.test.ts).
      "pages_confluence", "documents_coda", "pages_coda",
      // W15 : la ligne Airtable modifiée ; la table et la ligne Coda (test/workflows-w15-tableurs.test.ts).
      "tables_coda", "lignes_coda",
      // W16 : la fiche et l'affaire de Salesforce, la fiche de Capsule, l'affaire de Dynamics 365.
      "fiches_salesforce", "affaires_salesforce", "fiches_capsule", "affaires_dynamics",
      // A2 : l'organisation de Zoho Books et de Zoho Invoice (test/workflows-a2.test.ts).
      "organisations_zoho",
      // A4 : la communauté Reddit, le tableau Pinterest, le compte Meta Ads et l'annonceur TikTok Ads (test/workflows-a4.test.ts).
      "communautes_reddit", "tableaux_pinterest", "comptes_meta_ads", "annonceurs_tiktok",
      // A6 : l'espace et le dépôt Bitbucket, le poste Workable (test/workflows-a6.test.ts).
      "espaces_bitbucket", "depots_bitbucket", "shortcodes_workable",
      // A7 : l'enquête Formbricks (test/workflows-a7.test.ts).
      "enquetes_formbricks",
      // W19 : l'établissement Google Business Profile (test/workflows-w19-*.test.ts).
      "etablissements_google_business",
      // G : l'adresse d'un classeur, le nom d'un onglet, l'adresse d'un document Google (test/workflows-g.test.ts).
      "classeurs_google", "onglets_google", "documents_google",
    ]);
  });

  it("chaque forme de W7 : sur le chemin d'une chaîne tapée du geste, une fois, jamais deux formes sur le même chemin", () => {
    const geste = (app: Json = {}) => () =>
      lireGeste("documents_notes__essai", {
        genre: "lire",
        entree: { type: "object", properties: { id: { type: "string" }, texte: { type: "string" } }, required: ["id"] },
        applications: { essai: { outil: "LIRE_ESSAI", champs: { id: "ident", texte: "corps" }, ...app } },
      });
    // Celles d'un fichier Google et d'une page Facebook, sorties en S2b : des clés inconnues. Deux formes d'avant W7 les
    // remplacent dans la boucle.
    for (const f of ["fichiers_google", "pages_facebook"]) expect(geste({ [f]: ["ident"] }), f).toThrow(GestesInvalides);
    for (const f of ["litiges", "formulaires_typeform", "audiences_mailchimp", "proprietes_search_console"]) {
      expect(geste({ [f]: ["ident"] }), f).not.toThrow();
      for (const v of [[], ["ident", "ident"], ["autre"], "ident"]) expect(geste({ [f]: v }), `${f} ${JSON.stringify(v)}`).toThrow(GestesInvalides);
      expect(geste({ [f]: ["ident"], uuids: ["ident"] }), f).toThrow(GestesInvalides);
      expect(geste({ [f]: ["ident"], entiers: ["ident"] }), f).toThrow(GestesInvalides);
      expect(geste({ [f]: ["corps"], libres: ["corps"] }), f).toThrow(GestesInvalides);
      // Une forme inconnue : refusée comme toute clé que la correspondance ne connaît pas.
      expect(geste({ [`${f}_x`]: ["ident"] }), f).toThrow(GestesInvalides);
    }
    // Une propriété Search Console compte comme un lien donné : jamais sur un geste qui engage ; les autres formes, si.
    const engager = (f: string) => () =>
      lireGeste("documents_notes__essai", {
        genre: "engager",
        entree: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
        applications: { essai: { outil: "ECRIRE_ESSAI", champs: { id: "ident" }, [f]: ["ident"] } },
      });
    expect(engager("proprietes_search_console")).toThrow(/proprietes_search_console hors d'une lecture/);
    for (const f of ["litiges", "formulaires_typeform", "audiences_mailchimp"]) expect(engager(f), f).not.toThrow();
  });

  it("les textes libres de W6 (et de W8, pour Mailchimp ; de W11, pour WordPress et PandaDoc) restent les seuls : un titre ou un corps de document Google, refusé", () => {
    expect(TEXTE_LIBRE_PAR_APPLICATION).toEqual({
      title: ["linear", "notion", "wordpress", "pipedrive", "microsoft_planner", "salesforce", "reddit", "pinterest", "ghost"], description: ["linear", "zendesk", "clickup", "jira", "capsule_crm", "dynamics365", "pinterest"], markdown: ["notion"], uncategorized_text: ["stripe"],
      settings__subject__line: ["mailchimp"], settings__preview__text: ["mailchimp"], settings__title: ["mailchimp"], message: ["pandadoc"],
      // N2 : le nom d'une campagne Brevo ou MailerLite, et le texte d'aperçu de Brevo.
      name: ["brevo", "mailerlite", "pandadoc", "trello", "asana", "clickup", "coda", "dynamics365"], preview_text: ["brevo"],
      // A1 : le titre et la description d'une tâche Trello, Asana, Jira ou monday (test/workflows-a1.test.ts).
      desc: ["trello"], notes: ["asana"], summary: ["jira"], item_name: ["monday"],
      // A2 : la tâche de Capsule et de Dynamics 365 ; chez Capsule, le sujet est « description », le corps « detail »
      // (test/workflows-a2.test.ts).
      detail: ["capsule_crm"],
      // W16 (test/workflows-w6.test.ts).
      dealname: ["hubspot"], note_text: ["dynamics365"],
      // A4 : le texte et le titre d'un post Reddit, la description et le titre d'une épingle (test/workflows-a4.test.ts).
      text: ["reddit"],
      // A7 : le corps d'un article Ghost (test/workflows-a7.test.ts).
      html: ["ghost"],
    });
    const geste = (libre: string) => () =>
      lireGeste("documents_notes__essai", {
        genre: "engager",
        entree: { type: "object", properties: { corps: { type: "string" } }, required: ["corps"] },
        applications: { googledocs: { outil: "GOOGLEDOCS_CREATE_DOCUMENT_MARKDOWN", champs: { corps: libre }, libres: [libre] } },
      });
    for (const libre of ["title", "markdown", "markdown_text"]) expect(geste(libre), libre).toThrow(/libre « .+ » invalide/);
  });
});

describe("le nom d'un outil tiers : le même pour l'instance et le pont", () => {
  it("64 signes ou moins : tel quel, au signe près ; au-delà, un début, puis l'empreinte du nom entier, en 64 signes", () => {
    expect(nomTiers("c-zendesk", "ZENDESK_REPLY_ZENDESK_TICKET")).toBe("t_c-zendesk__ZENDESK_REPLY_ZENDESK_TICKET");
    expect(nomTiers("notion", "notion-search")).toBe("t_notion__notion-search");
    expect(nomTiers("essai", "notes.creer")).toBe("t_essai__notes_creer");
    const juste = "x".repeat(NOM_TIERS_MAX - "t_c-essai__".length);
    expect(nomTiers("c-essai", juste)).toBe(`t_c-essai__${juste}`);
    const plein = `t_c-google_search_console__${OUTIL_POSITIONS}`;
    expect(plein.length).toBe(71);
    const coupe = nomTiers("c-google_search_console", OUTIL_POSITIONS);
    expect(coupe).toHaveLength(NOM_TIERS_MAX);
    expect(coupe).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(coupe.startsWith(plein.slice(0, NOM_TIERS_MAX - 14))).toBe(true);
    expect(coupe).toMatch(/_[0-9a-z]{13}$/);
    expect(nomTiers("c-google_search_console", OUTIL_POSITIONS)).toBe(coupe);
    // Deux noms au même début ne se confondent plus.
    expect(nomTiers("c-google_search_console", `${OUTIL_POSITIONS}_V2`)).not.toBe(coupe);
    expect(nomTiers("c-essai", `${"x".repeat(60)}A`)).not.toBe(nomTiers("c-essai", `${"x".repeat(60)}B`));
    // Le serveur le plus long d'une application (« c- » et 40 signes) garde son « t_<serveur>__ ».
    const serveur = `c-${"a".repeat(40)}`;
    expect(nomTiers(serveur, "B".repeat(80)).startsWith(`t_${serveur}__`)).toBe(true);
    // Un « t_<serveur>__ » de plus de 50 signes : refusé, il ne tiendrait pas dans le début gardé.
    expect(PREFIXE_TIERS_MAX).toBe(50);
    expect(nomTiers(`c-${"a".repeat(44)}`, "B".repeat(80)).startsWith(`t_c-${"a".repeat(44)}__`)).toBe(true);
    expect(() => nomTiers(`c-${"a".repeat(45)}`, "x")).toThrow(/trop long/);
  });

  it("deux outils au même nom pour le modèle : le premier dans l'ordre des noms est gardé, l'autre écarté et compté", () => {
    const outil = (nom: string) => ({ nom, description: "Read.", schema: { type: "object", properties: {} }, annotations: { readOnlyHint: true } });
    expect(nomTiers("essai", "notes.creer")).toBe(nomTiers("essai", "notes_creer"));
    const { gardes, ecart } = garder("essai", { id: "essai", nom: "Essai", url: "https://x.example" }, { outils: [outil("notes_lire"), outil("notes_creer"), outil("notes.creer")] });
    expect(gardes.map((x) => [x.nom, x.modele])).toEqual([["notes.creer", "t_essai__notes_creer"], ["notes_lire", "t_essai__notes_lire"]]);
    expect(ecart).toBe(1);
  });

  it("une liste gardée avec « a.b » : une relecture qui rend « a.b » et « a_b » ne met pas le serveur en pause", async () => {
    // Le relais du fournisseur refuse un point dans un nom d'outil : le cas vient d'un autre serveur. La relecture d'un appel
    // (comparerRelue) met en pause quand la liste relue ne couvre plus la liste gardée, et annonce des ajouts quand son
    // empreinte change.
    const outil = (nom: string) => ({ nom, description: "Read.", schema: { type: "object", properties: {} }, annotations: { readOnlyHint: true } });
    const c = { id: "essai", nom: "Essai", url: "https://x.example" };
    const gardee = garder("essai", c, { outils: [outil("a.b")] }).gardes;
    const relue = garder("essai", c, { outils: [outil("a_b"), outil("a.b")] });
    expect(relue.gardes.map((o) => [o.nom, o.modele])).toEqual([["a.b", "t_essai__a_b"]]);
    expect(relue.ecart).toBe(1);
    expect(couvre(gardee, relue.gardes)).toBe(true);
    expect(await empreinte(relue.gardes)).toBe(await empreinte(gardee));
  });

  it("l'outil gardé sous le nom du geste doit être celui de la table, au signe près ; sinon le pont échoue, rien n'est lu", async () => {
    const { titulaire } = await titulaireAvec("w7-pont-brut@exemple.fr", "google_search_console");
    await lignes(titulaire, "UPDATE serveur_outils SET outil = json_set(outil, '$.nom', ?) WHERE serveur = ? AND modele = ?", `${OUTIL_POSITIONS}_V2`, SC, nomTiers(SC, OUTIL_POSITIONS));
    const r = await lancer(titulaire, POSITIONS, { site: SITE, sujet: "Positions" });
    expect((await etat(titulaire, r.id)).etat).toBe("echec");
    expect(await compteur(titulaire, "workflows_echecs_pont_outil_absent")).toBe(1);
    expect(await executions()).toEqual([]);
  });

  it("l'identité du compte : la lecture gardée sous son nom doit être celle de la table, au signe près ; sinon l'étape échoue", async () => {
    const { titulaire } = await titulaireAvec("w7-identite-brut@exemple.fr", "linkedin");
    await lignes(titulaire, "UPDATE serveur_outils SET outil = json_set(outil, '$.nom', 'LINKEDIN_GET_MY_INFO_V2') WHERE serveur = 'c-linkedin' AND modele = ?", nomTiers("c-linkedin", "LINKEDIN_GET_MY_INFO"));
    const r = await lancer(titulaire, "marketing-linkedin-content-creator.rediger-post", { sujet: "Atelier" });
    expect((await etat(titulaire, r.id)).etat).toBe("echec");
    expect(await compteur(titulaire, "workflows_echecs_identite")).toBe(1);
    expect(await propositions(titulaire, r.id)).toEqual([]);
    expect(await executions()).toEqual([]);
  });

  it("la sorte d'un objet se lit dans le nom de l'outil chez le serveur : un nom coupé perd ses derniers mots", () => {
    const brut = "HUBSPOT_RETRIEVE_ALL_RECORDS_LINKED_TO_THE_SELECTED_SALES_PIPELINE";
    const modele = nomTiers("c-hubspot", brut);
    expect(modele).toHaveLength(NOM_TIERS_MAX);
    expect(sorteDeLOutil(brut)).toBe(sorte("pipeline"));
    expect(sorteDeLOutil(modele)).not.toBe(sorte("pipeline"));
  });
  it("l'instance garde le même nom ; deux outils au même début restent deux, quand la coupe d'avant n'en gardait qu'un", () => {
    const outil = (nom: string) => ({ nom, description: "Read.", schema: { type: "object", properties: {} }, annotations: { readOnlyHint: true } });
    const a = OUTIL_POSITIONS;
    const b = `${OUTIL_POSITIONS}_V2`;
    expect(`t_c-google_search_console__${a}`.slice(0, 64)).toBe(`t_c-google_search_console__${b}`.slice(0, 64));
    const { gardes } = garder("c-google_search_console", { id: "c-google_search_console", nom: "Search Console", url: "https://x.example" }, { outils: [outil(a), outil(b)] });
    expect(gardes.map((x) => [x.nom, x.modele])).toEqual([
      [a, nomTiers("c-google_search_console", a)],
      [b, nomTiers("c-google_search_console", b)],
    ]);
  });
});

describe("les noms d'avant W7 : renommés au réveil", () => {
  it("une liste gardée sous l'ancienne coupe, une action en attente : renommées sans rien demander ; le « oui » la fait partir, aucune pause", async () => {
    await avecFiltre(async (id) => {
      const { jeton, titulaire } = await titulaireAvec("w7-renomme@exemple.fr", "google_search_console");
      const r = await lancer(titulaire, id, { site: SITE, filtre: "https://autre.example/promo", sujet: "Positions" });
      const neuf = nomTiers(SC, OUTIL_POSITIONS);
      const ancien = ancienNom(SC, OUTIL_POSITIONS);
      expect(ancien).not.toBe(neuf);
      const [p] = await propositions(titulaire, r.id);
      expect(p).toMatchObject({ outil: neuf, etat: "en_attente" });
      expect(await sousLAncienneCoupe(titulaire, SC)).toEqual([[neuf, ancien]]);
      expect((await propositions(titulaire, r.id))[0].outil).toBe(ancien);
      // Le réveil de l'instance (instance.ts, constructeur), puis un second, qui ne refait rien.
      await reveiller(titulaire);
      expect(await compteur(titulaire, "tiers_renommes")).toBe(1);
      expect(await compteur(titulaire, "tiers_renommage_echecs")).toBe(0);
      expect(await dans(titulaire, async (m) => anciensNoms(m as unknown as VraiMagasin))).toEqual({ [ancien]: neuf });
      expect(await lignes(titulaire, "SELECT valeur FROM reglages WHERE cle = 'tiers_noms'")).toEqual([{ valeur: "1" }]);
      expect(await lignes(titulaire, "SELECT DISTINCT modele FROM serveur_outils WHERE serveur = ?", SC)).toEqual([{ modele: neuf }]);
      expect((await propositions(titulaire, r.id))[0].outil).toBe(neuf);
      expect(await lignes(titulaire, "SELECT etat, attente FROM serveurs WHERE id = ?", SC)).toEqual([{ etat: "actif", attente: null }]);
      expect(await lignes(titulaire, "SELECT texte_c FROM notifications")).toEqual([]);
      // Un second réveil ne refait rien : une ligne remise sous l'ancienne coupe reste telle quelle.
      await lignes(titulaire, "INSERT INTO serveur_outils (serveur, liste, modele, outil, important) SELECT serveur, 'attente', ?, outil, important FROM serveur_outils WHERE serveur = ? AND liste = 'gardee'", ancien, SC);
      await reveiller(titulaire);
      expect(await compteur(titulaire, "tiers_renommes")).toBe(1);
      expect(await lignes(titulaire, "SELECT modele FROM serveur_outils WHERE serveur = ? AND liste = 'attente'", SC)).toEqual([{ modele: ancien }]);
      await lignes(titulaire, "DELETE FROM serveur_outils WHERE serveur = ? AND liste = 'attente'", SC);
      // Le « oui » : l'appel relit la liste, de même empreinte ; la lecture part.
      await decider(jeton, titulaire, p.id as number, "oui");
      expect((await executions()).map((x) => x.outil)).toEqual([OUTIL_POSITIONS]);
      expect(await compteur(titulaire, "tiers_pauses")).toBe(0);
      expect(await lignes(titulaire, "SELECT etat FROM serveurs WHERE id = ?", SC)).toEqual([{ etat: "actif" }]);
      // La leçon de ce « oui » nomme l'outil par son nom chez le serveur, jamais par l'empreinte de son nom coupé.
      const situation = await dans(titulaire, async (m) => m.d((m.sql("SELECT situation_c FROM lecons ORDER BY id DESC LIMIT 1") as Json[])[0].situation_c, "lecons:situation"));
      expect(situation).toBe(`L'outil ${OUTIL_POSITIONS}`);
    });
  });

  it("deux outils renommés sur le même nom : rien de ce serveur n'est renommé, et sa relecture le met en pause", async () => {
    const { titulaire } = await titulaireAvec("w7-renomme-doublon@exemple.fr", "google_search_console");
    const ancien = ancienNom(SC, OUTIL_POSITIONS);
    await sousLAncienneCoupe(titulaire, SC);
    // « Z.Z » et « Z_Z » : le même nom une fois les signes remplacés.
    await ajouterGarde(titulaire, SC, `t_${SC}__a`, "Z.Z");
    await ajouterGarde(titulaire, SC, `t_${SC}__b`, "Z_Z");
    const item = await proposer(titulaire, ancien);
    await reveiller(titulaire);
    expect(await compteur(titulaire, "tiers_renommage_doublons")).toBe(1);
    expect(await compteur(titulaire, "tiers_renommes")).toBe(0);
    expect((await lignes(titulaire, "SELECT modele FROM serveur_outils WHERE serveur = ? ORDER BY modele", SC)).map((x) => x.modele)).toEqual([ancien, `t_${SC}__a`, `t_${SC}__b`].sort());
    expect(await outilDe(titulaire, item)).toBe(ancien);
    expect(await lignes(titulaire, "SELECT valeur FROM reglages WHERE cle = ?", ANCIENS_NOMS)).toEqual([]);
    const erreur = await dans(titulaire, async (m) =>
      appelerTiers(m as unknown as VraiMagasin, ancien, { site_url: SITE, start_date: "2026-11-01", end_date: "2026-12-01" }).then(() => "", (e: Error) => e.message),
    );
    expect(erreur).toMatch(/pause/);
    expect(await compteur(titulaire, "tiers_pauses")).toBe(1);
    expect(await executions()).toEqual([]);
  });

  it("une proposition ne suit jamais un autre outil : chacune reste sur l'outil qu'elle visait, même quand un nom passe de l'un à l'autre", async () => {
    const { titulaire } = await titulaireAvec("w7-renomme-croise@exemple.fr", "google_search_console");
    const neuf = nomTiers(SC, OUTIL_POSITIONS);
    const ancien = ancienNom(SC, OUTIL_POSITIONS);
    await sousLAncienneCoupe(titulaire, SC);
    // Un autre outil gardé sous le nom d'aujourd'hui de la lecture : renommé lui aussi, vers le sien.
    await ajouterGarde(titulaire, SC, neuf, "AUTRE_OUTIL");
    const vers = await proposer(titulaire, ancien);
    const autre = await proposer(titulaire, neuf);
    await reveiller(titulaire);
    expect(await compteur(titulaire, "tiers_renommes")).toBe(2);
    expect(await outilDe(titulaire, vers)).toBe(neuf);
    expect(await outilDe(titulaire, autre)).toBe(nomTiers(SC, "AUTRE_OUTIL"));
    const gardes = await dans(titulaire, async (m) => gardesDe(m as unknown as VraiMagasin, SC).map((o) => [o.modele, o.nom]));
    expect(gardes).toEqual([[nomTiers(SC, "AUTRE_OUTIL"), "AUTRE_OUTIL"], [neuf, OUTIL_POSITIONS]].sort());
  });

  it("des ajouts en attente sous l'ancienne coupe : renommés avec leur empreinte ; aucune seconde annonce, et l'accord passe", async () => {
    const { titulaire } = await titulaireAvec("w7-renomme-ajouts@exemple.fr", "google_search_console");
    await regler({ w3: { sitesEnPlus: true } });
    // La relecture d'un appel trouve un outil de plus : il attend l'accord, le titulaire est prévenu une fois.
    await lancer(titulaire, POSITIONS, { site: SITE, sujet: "Positions" });
    const annonces = async () => (await lignes(titulaire, "SELECT COUNT(*) AS n FROM notifications"))[0].n as number;
    expect(await lignes(titulaire, "SELECT etat, ajouts FROM serveurs WHERE id = ?", SC)).toEqual([{ etat: "actif", ajouts: 1 }]);
    expect(await annonces()).toBe(1);
    expect(await compteur(titulaire, "tiers_ajouts")).toBe(1);
    await sousLAncienneCoupe(titulaire, SC);
    await reveiller(titulaire);
    const attente = (await lignes(titulaire, "SELECT attente FROM serveurs WHERE id = ?", SC))[0].attente as string;
    expect(attente).toBe(await dans(titulaire, async (m) => empreinte(gardesDe(m as unknown as VraiMagasin, SC, "attente"))));
    expect((await lignes(titulaire, "SELECT modele FROM serveur_outils WHERE serveur = ? AND liste = 'attente' ORDER BY modele", SC)).map((x) => x.modele)).toEqual(
      [nomTiers(SC, OUTIL_POSITIONS), nomTiers(SC, "GOOGLE_SEARCH_CONSOLE_LIST_SITES")].sort(),
    );
    // Une seconde relecture : la même attente, rien n'est annoncé de nouveau.
    await lancer(titulaire, POSITIONS, { site: SITE, sujet: "Positions" });
    expect(await annonces()).toBe(1);
    expect(await compteur(titulaire, "tiers_ajouts")).toBe(1);
    expect(await compteur(titulaire, "tiers_pauses")).toBe(0);
    // L'accord porte sur l'empreinte montrée : la liste relue est la même, elle devient la liste gardée.
    const r = await dans(titulaire, (m) => accepter(m as unknown as VraiMagasin, SC, attente));
    expect(r.outils).toBe(2);
    expect(await lignes(titulaire, "SELECT etat, attente, ajouts FROM serveurs WHERE id = ?", SC)).toEqual([{ etat: "actif", attente: null, ajouts: 0 }]);
  });

  it("une tâche reprise qui avait trouvé l'outil sous l'ancien nom le retrouve sous le nouveau", async () => {
    const { jeton, titulaire } = await titulaireAvec("w7-renomme-reprise@exemple.fr", "google_search_console");
    const neuf = nomTiers(SC, OUTIL_POSITIONS);
    const ancien = ancienNom(SC, OUTIL_POSITIONS);
    await sousLAncienneCoupe(titulaire, SC);
    await reveiller(titulaire);
    // Une demande figée avant W7 : son état sans la version des noms, la lecture trouvée sous l'ancien nom.
    const offerts = await reprendreAvec(jeton, titulaire, { trouves: [ancien] });
    expect(offerts).toContain(neuf);
    expect(offerts).not.toContain(ancien);
  });

  it("une tâche figée après le renommage garde l'outil qu'elle avait trouvé, même quand son nom était l'ancien nom d'un autre", async () => {
    const { jeton, titulaire } = await titulaireAvec("w7-renomme-apres@exemple.fr", "google_search_console");
    const neuf = nomTiers(SC, OUTIL_POSITIONS);
    const autre = nomTiers(SC, "AUTRE_OUTIL");
    // Un autre outil gardé sous le nom d'aujourd'hui de la lecture : renommé vers le sien ; les anciens noms le disent.
    await sousLAncienneCoupe(titulaire, SC);
    await ajouterGarde(titulaire, SC, neuf, "AUTRE_OUTIL");
    await reveiller(titulaire);
    expect(await dans(titulaire, async (m) => anciensNoms(m as unknown as VraiMagasin)[neuf])).toBe(autre);
    // Figée après, à la version des noms : la lecture, jamais l'autre outil.
    const apres = await reprendreAvec(jeton, titulaire, { trouves: [neuf], noms: VERSION_NOMS_TIERS });
    expect(apres).toContain(neuf);
    expect(apres).not.toContain(autre);
    // Figée avant, sans la version : son nom d'alors désignait l'autre outil, qu'elle retrouve.
    const avant = await reprendreAvec(jeton, titulaire, { trouves: [neuf] });
    expect(avant).toContain(autre);
    expect(avant).not.toContain(neuf);
  });

  it("les anciens noms sont oubliés passé leur durée, ou illisibles ; une ligne abîmée écarte son serveur, sans arrêter les autres", async () => {
    const { titulaire } = await titulaireAvec("w7-renomme-abime@exemple.fr", "google_search_console", "typeform");
    const ancien = ancienNom(SC, OUTIL_POSITIONS);
    await sousLAncienneCoupe(titulaire, SC);
    const typeform = (await lignes(titulaire, "SELECT id FROM serveurs WHERE id != ?", SC))[0].id as string;
    await lignes(titulaire, "UPDATE serveur_outils SET outil = '{abîmé' WHERE serveur = ?", typeform);
    await lignes(titulaire, "INSERT INTO reglages (cle, valeur) VALUES (?, '{abîmé') ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur", ANCIENS_NOMS);
    await reveiller(titulaire);
    expect(await compteur(titulaire, "tiers_renommage_illisibles")).toBe(1);
    expect(await compteur(titulaire, "tiers_renommage_echecs")).toBe(0);
    expect(await compteur(titulaire, "tiers_renommes")).toBe(1);
    expect(await lignes(titulaire, "SELECT valeur FROM reglages WHERE cle = 'tiers_noms'")).toEqual([{ valeur: "1" }]);
    expect(await lignes(titulaire, "SELECT outil FROM serveur_outils WHERE serveur = ?", typeform)).toEqual([{ outil: "{abîmé" }]);
    // L'ancien réglage, illisible, est remplacé par les seuls noms de ce réveil.
    expect(await dans(titulaire, async (m) => anciensNoms(m as unknown as VraiMagasin))).toEqual({ [ancien]: nomTiers(SC, OUTIL_POSITIONS) });
    // Illisible à la lecture : aucun, et le réglage est ôté.
    await lignes(titulaire, "UPDATE reglages SET valeur = '[1' WHERE cle = ?", ANCIENS_NOMS);
    expect(await dans(titulaire, async (m) => anciensNoms(m as unknown as VraiMagasin))).toEqual({});
    expect(await lignes(titulaire, "SELECT valeur FROM reglages WHERE cle = ?", ANCIENS_NOMS)).toEqual([]);
    // Passé leur durée : aucun.
    const vieux = { le: Date.now() - ANCIENS_NOMS_MS - 1, noms: { [ancien]: nomTiers(SC, OUTIL_POSITIONS) } };
    await lignes(titulaire, "INSERT INTO reglages (cle, valeur) VALUES (?, ?)", ANCIENS_NOMS, JSON.stringify(vieux));
    expect(await dans(titulaire, async (m) => anciensNoms(m as unknown as VraiMagasin))).toEqual({});
    expect(await lignes(titulaire, "SELECT valeur FROM reglages WHERE cle = ?", ANCIENS_NOMS)).toEqual([]);
  });

  it("une leçon nomme l'outil par son nom chez le serveur, ses signes remplacés, sans le fournisseur ; plus gardé, par le nom du service", async () => {
    const { titulaire } = await titulaireAvec("w7-lecon-nom@exemple.fr", "google_search_console");
    await lancer(titulaire, POSITIONS, { site: SITE, sujet: "Positions" });
    // Le nom du fournisseur, lu de l'hôte qui a reçu l'appel : jamais écrit ici.
    const marque = (await journal()).find((x) => x.chemin.includes("/tools/execute/"))!.hote.split(".")[0];
    const brut = `Lire.les données ${marque} / rapport`;
    const modele = nomTiers(SC, brut);
    await ajouterGarde(titulaire, SC, modele, brut);
    const situation = (outil: string) =>
      dans(titulaire, async (m) => {
        await noterLecon(m as unknown as VraiMagasin, { domaine: "tiers", genre: "lire", outil, resultat: "valide", entree: {} });
        return m.d((m.sql("SELECT situation_c FROM lecons ORDER BY id DESC LIMIT 1") as Json[])[0].situation_c, "lecons:situation");
      });
    const vu = await situation(modele);
    expect(vu).toBe(`L'outil ${sansFournisseur(brut, 100).replace(/[^A-Za-z0-9_-]/g, "_")}`);
    expect(vu).toBe("L'outil Lire_les_donn_es_app___rapport");
    expect(vu.toLowerCase()).not.toContain(marque.toLowerCase());
    // Un nom court, comme avant W7 : la fin de son nom pour le modèle.
    await ajouterGarde(titulaire, SC, nomTiers(SC, "notes.creer"), "notes.creer");
    expect(await situation(nomTiers(SC, "notes.creer"))).toBe("L'outil notes_creer");
    // Un nom sans le fournisseur : le texte d'avant W7, au signe près (ni accent ni ligature rendus en lettres simples).
    for (const [nom, attendu] of [["créer_facture", "cr_er_facture"], ["ﬁchier_lire", "_chier_lire"]]) {
      await ajouterGarde(titulaire, SC, nomTiers(SC, nom), nom);
      expect(await situation(nomTiers(SC, nom))).toBe(`L'outil ${attendu}`);
      expect(await dans(titulaire, async (m) => nomBrutVu(m as unknown as VraiMagasin, nomTiers(SC, nom)))).toBe(attendu);
    }
    // Plus gardé, un nom non coupé : la fin de son nom pour le modèle, comme avant W7.
    expect(await situation(nomTiers(SC, "PLUS_GARDE"))).toBe("L'outil PLUS_GARDE");
    // Plus gardé, un nom coupé : le nom du service branché, jamais son identifiant.
    const service = (await lignes(titulaire, "SELECT nom FROM serveurs WHERE id = ?", SC))[0].nom as string;
    const coupe = nomTiers(SC, `PLUS_GARDE_${"X".repeat(80)}`);
    expect(coupe.length).toBe(NOM_TIERS_MAX);
    const repli = await situation(coupe);
    expect(repli).toBe(`Un outil de ${sansFournisseur(service, 60)}`);
    expect(repli).not.toContain(SC);
  });

  it("sans le renommage, la même liste mettait le serveur en pause au premier appel", async () => {
    const { titulaire } = await titulaireAvec("w7-sans-renommage@exemple.fr", "google_search_console");
    const ancien = ancienNom(SC, OUTIL_POSITIONS);
    await sousLAncienneCoupe(titulaire, SC);
    const erreur = await dans(titulaire, async (m) => {
      m.sql("INSERT OR REPLACE INTO reglages (cle, valeur) VALUES ('tiers_noms', '1')");
      return appelerTiers(m as unknown as VraiMagasin, ancien, { site_url: SITE, start_date: "2026-11-01", end_date: "2026-12-01" }).then(() => "", (e: Error) => e.message);
    });
    expect(erreur).toMatch(/pause/);
    expect(await compteur(titulaire, "tiers_pauses")).toBe(1);
    expect(await executions()).toEqual([]);
  });
});

describe("l'horloge, une valeur de MEGGA", () => {
  /** Le rapport des positions dont le début est calculé depuis une date de l'entrée. */
  const mixte = () => {
    const g = structuredClone(WORKFLOWS.get(POSITIONS)!) as unknown as Json;
    g.id = `${g.metadata.specialiste}.positions-essai-w7`;
    g.inputSchema.properties.depuis = { type: "string" };
    (g.graph as Json[]).find((e) => e.id === "debut")!.args.date = { initData: true, path: "depuis" };
    return g;
  };

  it("un calcul fait seulement de l'horloge et de constantes compte ; un calcul qui prend l'entrée, non ; une autre étape, non", () => {
    const g = WORKFLOWS.get(POSITIONS)!;
    expect(calculDeMegga(g, "debut")).toBe(true);
    expect(calculDeMegga(g, "fin")).toBe(true);
    expect(calculDeMegga(WORKFLOWS.get("finance-bookkeeper-controller.relancer-impaye")!, "jour")).toBe(true);
    for (const e of ["positions-prepare", "positions", "consigne", "rapport", "absente"]) expect(calculDeMegga(g, e), e).toBe(false);
    const m = verifier(mixte() as never);
    expect(calculDeMegga(m, "debut")).toBe(false);
    expect(calculDeMegga(m, "fin")).toBe(true);
  });

  it("le rapport des positions part sans demande, ses dates calculées par l'horloge ; un début tiré de l'entrée le fait proposer", async () => {
    const { titulaire } = await titulaireAvec("w7-horloge@exemple.fr", "google_search_console");
    const r = await lancer(titulaire, POSITIONS, { site: SITE, sujet: "Positions" });
    expect(r).toMatchObject({ etat: "en_pause" });
    const [x] = await executions();
    expect(x.outil).toBe(OUTIL_POSITIONS);
    expect(autourDe(-30)).toContain(x.args.start_date);
    expect(autourDe(-3)).toContain(x.args.end_date);
    await viderJournaux();
    // Le calcul du début prend une date tapée par le titulaire : sa valeur ne vient plus de MEGGA seul, la lecture est proposée.
    const proposee = await avec(mixte(), (id) => lancer(titulaire, id, { site: SITE, sujet: "Positions", depuis: "2026-12-01" }));
    expect(await executions()).toEqual([]);
    expect((await etat(titulaire, proposee.id)).etat).toBe("en_pause");
    expect((await propositions(titulaire, proposee.id)).map((p) => p.outil)).toEqual([nomTiers("c-google_search_console", OUTIL_POSITIONS)]);
  });
});

describe("les workflows de W7 : relus au chargement", () => {
  it("chacun recopié sous ses spécialistes, réservé au titulaire, lit en premier ; le premier spécialiste porte la copie du clone", () => {
    const specialistes: Record<string, string[]> = {
      // Le bloc RF du plan 29 retire marketing-agentic-search-optimizer.
      "rapport-positions": ["marketing-seo-specialist", "marketing-aeo-foundations"],
      // Un spécialiste rattaché en fin de liste (workflows-rattachements.test.ts).
      "synthese-enquete": ["product-feedback-synthesizer", "design-ux-researcher", "organizational-psychologist", "legal-client-intake"],
    };
    const lecture: Record<string, string> = {
      "rapport-positions": "geste_referencement__positions",
      "synthese-enquete": "geste_formulaires_enquetes__reponses",
    };
    for (const nom of W7) {
      const x = partage(nom);
      expect(x.specialistes, nom).toEqual(specialistes[nom]);
      expect(x.workflow.metadata, nom).toEqual({ version: 1, source: "MEGGA", parLeTitulaire: true });
      for (const [i, s] of (x.specialistes as string[]).entries()) {
        const g = WORKFLOWS.get(`${s}.${nom}`)!;
        expect(reserveAuTitulaire(g), g.id).toBe(true);
        expect(copieDuClone(g), g.id).toBe(i === 0);
        expect(outilsDe(g.id), g.id).toEqual([lecture[nom], "clone_envoyer_mail"]);
      }
    }
  });

  it("les consignes disent les bornes de chaque lecture : les 25 requêtes aux clics les plus nombreux, le total des réponses", () => {
    const texte = (nom: string) => JSON.stringify(partage(nom).workflow);
    expect(partage("rapport-positions").workflow.description).toContain("du jour − 30 au jour − 3");
    expect(texte("rapport-positions")).toContain("The rows are at most the 25 queries with the most clicks over the period, not all of them: write this in the report.");
    expect(texte("synthese-enquete")).toContain("The data gives total_items, the number of completed answers to the form");
    expect(texte("synthese-enquete")).not.toContain("holds 25");
    // Les bornes dites sont celles de la table : 25 lignes, par requête.
    expect((table as Json).gestes.referencement__positions.applications.google_search_console.constantes).toEqual({ "dimensions.0": "query", row_limit: 25 });
  });

  it("une adresse ou un identifiant tirés de la lecture sont refusés au chargement ; aucune rédaction ne s'arrête", () => {
    const casse = (id: string, etape: string, f: (c: Json) => Json) => {
      const x = structuredClone(WORKFLOWS.get(id)!) as unknown as Json;
      const e = (x.graph as Json[]).find((y) => y.id === etape)!;
      e.mapConfig = JSON.stringify(f(JSON.parse(e.mapConfig)));
      return () => verifier(x as never);
    };
    expect(casse(ENQUETE, "envoi-prepare", (c) => ({ ...c, a: { step: "reponses", path: "contenu" } }))).toThrow(/un contenu lu ne remplit pas/);
    expect(casse(POSITIONS, "envoi-prepare", (c) => ({ ...c, a: { step: "positions", path: "contenu" } }))).toThrow(/un contenu lu ne remplit pas/);
    for (const n of W7) expect(toutesLesEtapes(WORKFLOWS.get(copie(n))!).some((e) => e.type === "agent" && e.arret), n).toBe(false);
  });
});

describe("le rapport des positions", () => {
  it("la propriété tapée part telle quelle, par l'outil au nom coupé ; le rapport va au titulaire", async () => {
    const { jeton, titulaire } = await titulaireAvec("w7-positions@exemple.fr", "google_search_console");
    const r = await lancer(titulaire, POSITIONS, { site: SITE, sujet: "Positions" });
    const [x] = await executions();
    expect(x).toEqual({ outil: OUTIL_POSITIONS, args: { site_url: SITE, start_date: x.args.start_date, end_date: x.args.end_date, dimensions: ["query"], row_limit: 25 } });
    const [redaction] = await redactions();
    expect(redaction).toContain("boulangerie lausanne");
    expect(redaction).toContain(`<from>${x.args.start_date}</from>`);
    await resultatAuTitulaire(jeton, titulaire, "w7-positions@exemple.fr", r.id);
  });

  it("le site d'un autre domaine que le courriel du titulaire, tapé exactement : un lien qu'il a donné, la lecture part seule", async () => {
    const { titulaire } = await titulaireAvec("w7-positions-lien@exemple.fr", "google_search_console");
    // Par le clone, la propriété écrite telle quelle dans la demande.
    await parLeClone(titulaire, POSITIONS, { site: SITE, sujet: "Positions" }, `Fais-moi le rapport des positions de ${SITE} sur le dernier mois.`);
    const w = await derniere(titulaire);
    expect((await executions()).map((x) => [x.outil, x.args.site_url])).toEqual([[OUTIL_POSITIONS, SITE]]);
    expect((await propositions(titulaire, w.id)).map((x) => x.outil)).toEqual(["envoyer_mail"]);
    // Une propriété de domaine, de même.
    await viderJournaux();
    await parLeClone(titulaire, POSITIONS, { site: "sc-domain:boulangerie.example", sujet: "Positions" }, "Le rapport des positions de sc-domain:boulangerie.example, merci.");
    expect((await executions()).map((x) => x.args.site_url)).toEqual(["sc-domain:boulangerie.example"]);
    expect(await compteur(titulaire, "liens_inconnus")).toBe(0);
  });

  it("un second lien, tapé mais hors d'une forme fermée, dans les mêmes arguments : la lecture reste proposée, rien ne part", async () => {
    await avecFiltre(async (id) => {
      const { titulaire } = await titulaireAvec("w7-positions-second@exemple.fr", "google_search_console");
      const r = await lancer(titulaire, id, { site: SITE, filtre: "https://autre.example/promo", sujet: "Positions" });
      expect(await executions()).toEqual([]);
      const [p] = await propositions(titulaire, r.id);
      expect(p).toMatchObject({ outil: nomTiers(SC, OUTIL_POSITIONS), motif: "lien", etat: "en_attente" });
      expect(await compteur(titulaire, "liens_inconnus")).toBe(1);
      // Le lien du site lui-même, posé dans le filtre : lu comme toute autre valeur, il reste inconnu.
      const s2 = await lancer(titulaire, id, { site: SITE, filtre: SITE, sujet: "Positions" });
      expect((await propositions(titulaire, s2.id)).map((x) => x.motif)).toEqual(["lien"]);
      expect(await executions()).toEqual([]);
    });
  });

  it("lancé par un agent avec ses droits, le titulaire à l'origine et le site écrit exactement : le lien reste inconnu, la lecture est proposée", async () => {
    const { jeton, titulaire } = await titulaireAvec("w7-positions-agent@exemple.fr", "google_search_console");
    expect((await appel("/agents", jeton, { prenom: "Paul", specialite: { catalogue: "marketing-seo-specialist" }, outils: ["envoyer_mail"] })).statut).toBe(201);
    // Une copie sans la marque : un agent peut la lancer ; la garde de simple (workflows.ts, liensDonnes) seule le retient.
    const g = structuredClone(WORKFLOWS.get(POSITIONS)!) as unknown as Json;
    g.id = `${g.metadata.specialiste}.positions-agent-w7`;
    delete g.metadata.parLeTitulaire;
    const droits = { outils: ["envoyer_mail"], applications: ["google_search_console"], lecture: false };
    const r = (await avec(g, (id) =>
      dans(titulaire, async (m) =>
        workflows.lancer(m as unknown as VraiMagasin, id, { site: SITE, sujet: "Positions" }, { parLeTitulaire: true, agent: 2, droits, tapes: ["site", "sujet"], exacts: ["site", "sujet"] }),
      ),
    )) as Json;
    expect(await executions()).toEqual([]);
    const [p] = await propositions(titulaire, r.id);
    expect(p).toMatchObject({ outil: nomTiers(SC, OUTIL_POSITIONS), motif: "lien", etat: "en_attente" });
    expect(await compteur(titulaire, "liens_inconnus")).toBe(1);
  });

  it("le lien donné ne vaut que pour une lecture : le même chemin, sur un outil qui engage, reste lu", async () => {
    const { titulaire } = await titulaireAvec("w7-liens-genre@exemple.fr", "google_search_console");
    const nom = nomTiers(SC, OUTIL_POSITIONS);
    const inconnus = await dans(titulaire, async (m) => {
      const vm = m as unknown as VraiMagasin;
      const [def] = outilTiers(vm, nom);
      const compte = () => (m.sql("SELECT valeur FROM compteurs WHERE nom = 'liens_inconnus'") as Json[])[0]?.valeur ?? 0;
      const n: number[] = [];
      // Une lecture, un outil qui engage, puis une lecture dont la valeur n'a plus la forme fermée : relue dans le sas, elle reste lue.
      for (const [genre, site] of [["lire", SITE], ["engager", SITE], ["lire", "https://autre.example/x?y=1"], ["lire", "https://exemple.ch/%2e%2e/"]] as const) {
        const avant = compte();
        await executerOutil(
          vm, { type: "outil", id: crypto.randomUUID(), nom, entree: { site_url: site, start_date: "2026-11-01", end_date: "2026-12-01" } }, [{ ...def, genre }],
          "mission", "w7-genre", [], false, false, undefined, undefined, undefined, undefined, [{ chemin: "site_url", forme: "proprietes_search_console" }],
        );
        n.push(compte() - avant);
      }
      return n;
    });
    expect(inconnus).toEqual([0, 1, 1, 1]);
  });

  it("sans le titulaire (une routine) ni par un agent, la propriété ne compte jamais comme donnée : rien ne part", async () => {
    const { titulaire } = await titulaireAvec("w7-positions-routine@exemple.fr", "google_search_console");
    // La copie livrée : refusée à une routine et à un agent avant toute étape.
    expect(await lancer(titulaire, POSITIONS, { site: SITE, sujet: "Positions" }, false)).toEqual({ refus: "titulaire" });
    const parUnAgent = await dans(titulaire, async (m) =>
      workflows.lancer(m as unknown as VraiMagasin, POSITIONS, { site: SITE, sujet: "Positions" }, { parLeTitulaire: true, agent: 1, droits: { outils: ["envoyer_mail"], applications: ["google_search_console"], lecture: false } }),
    );
    expect(parUnAgent).toEqual({ refus: "titulaire" });
    // Une copie sans la marque, lancée comme une routine, la propriété donnée comme exacte : l'entrée d'une routine compte comme
    // un contenu reçu, et un contenu reçu ne remplit jamais un identifiant : refusée au lancement (relecture de W8), avant le sas.
    const g = structuredClone(WORKFLOWS.get(POSITIONS)!) as unknown as Json;
    g.id = `${g.metadata.specialiste}.positions-routine-w7`;
    delete g.metadata.parLeTitulaire;
    const r = (await avec(g, (id) =>
      dans(titulaire, async (m) => workflows.lancer(m as unknown as VraiMagasin, id, { site: SITE, sujet: "Positions" }, { parLeTitulaire: false, tapes: ["site"], exacts: ["site"] })),
    )) as Json;
    expect(r).toEqual({ refus: "identifiant" });
    expect(await lignes(titulaire, "SELECT id FROM workflows")).toEqual([]);
    expect(await lignes(titulaire, "SELECT id FROM a_valider")).toEqual([]);
    expect(await executions()).toEqual([]);
  });

  it("une propriété tapée : l'adresse entière qu'il a écrite, jamais son début ni un domaine plus court ; un point de fin de phrase la suit", () => {
    const tape = workflows.tapeExact;
    const blog = "Le rapport de https://exemple.ch/fr/blog/ pour décembre.";
    expect(tape("https://exemple.ch/fr", blog)).toBe(false);
    expect(tape("https://exemple.ch/fr/blog/", blog)).toBe(true);
    expect(tape("sc-domain:shop.exemple", "Les positions de sc-domain:shop.exemple.ch ce mois.")).toBe(false);
    expect(tape("sc-domain:shop.exemple.ch", "Les positions de sc-domain:shop.exemple.ch ce mois.")).toBe(true);
    for (const d of ["Le rapport de sc-domain:exemple.ch.", "Le rapport de sc-domain:exemple.ch. Merci.", "Le rapport de sc-domain:exemple.ch, merci.", "(sc-domain:exemple.ch)"])
      expect(tape("sc-domain:exemple.ch", d), d).toBe(true);
    for (const d of ["x.sc-domain:exemple.ch", "sc-domain:exemple.ch.fr", "sc-domain:exemple.ch/x", "sc-domain:exemple.ch%20", "/sc-domain:exemple.ch", "sc-domain:exemple.ch.x"])
      expect(tape("sc-domain:exemple.ch", d), d).toBe(false);
    // Les autres formes gardent leur règle : un point qui suit un formulaire ne compte pas comme un signe d'adresse. Depuis W9,
    // un point collé à un autre mot n'est plus un bord, pour aucune forme (« web » n'est pas écrit dans « site.web ») ; un
    // point de fin de phrase le reste.
    expect(tape(FORMULAIRE, `Le formulaire ${FORMULAIRE}.suite`)).toBe(false);
    expect(tape(FORMULAIRE, `Le formulaire ${FORMULAIRE}. Merci`)).toBe(true);
    expect(tape(FORMULAIRE, `Le formulaire ${FORMULAIRE}.`)).toBe(true);
  });

  it("une propriété de domaine passe aussi ; une propriété mal formée est refusée au lancement, avant toute lecture", async () => {
    const { titulaire } = await titulaireAvec("w7-positions-forme@exemple.fr", "google_search_console");
    await lancer(titulaire, POSITIONS, { site: "sc-domain:boulangerie.example", sujet: "Positions" });
    expect((await executions()).map((x) => x.args.site_url)).toEqual(["sc-domain:boulangerie.example"]);
    await viderJournaux();
    const formes = ["boulangerie.example", "https://boulangerie.example", "https://WWW.boulangerie.example/", "https://boulangerie.example/?q=1", "sc-domain:Boulangerie.example", "ftp://boulangerie.example/"];
    for (const site of formes) expect(await lancer(titulaire, POSITIONS, { site, sujet: "Positions" }), site).toEqual({ refus: "identifiant" });
    expect(await lignes(titulaire, "SELECT id FROM workflows")).toHaveLength(1);
    expect(await executions()).toEqual([]);
  });

  it("une propriété que la demande ne porte pas exactement : refusée au lancement ; écrite telle quelle, la lecture part", async () => {
    const { titulaire } = await titulaireAvec("w7-positions-tape@exemple.fr", "google_search_console");
    for (const demande of ["Fais-moi le rapport des positions de mon site.", "Fais-moi le rapport des positions de https://www.boulangerie.example"])
      expect(JSON.parse((await parLeClone(titulaire, POSITIONS, { site: SITE, sujet: "Positions" }, demande)).contenu), demande).toMatchObject(REFUS_IDENTIFIANT);
    expect(await compteur(titulaire, "workflows_refus_identifiant")).toBe(2);
    // Tapée mais pas exacte (un appel direct sans les champs exacts) : de même.
    const direct = await dans(titulaire, async (m) =>
      workflows.lancer(m as unknown as VraiMagasin, POSITIONS, { site: SITE, sujet: "Positions" }, { parLeTitulaire: true, tapes: ["site", "sujet"] }),
    );
    expect(direct).toEqual({ refus: "identifiant" });
    expect(await lignes(titulaire, "SELECT id FROM workflows")).toEqual([]);
    expect(await executions()).toEqual([]);
    await parLeClone(titulaire, POSITIONS, { site: SITE, sujet: "Positions" }, `Fais-moi le rapport des positions de ${SITE} sur le dernier mois.`);
    expect((await derniere(titulaire)).etat).toBe("en_pause");
    expect((await executions()).map((x) => x.outil)).toEqual([OUTIL_POSITIONS]);
  });
});

describe("la synthèse d'une enquête", () => {
  it("les réponses complètes du formulaire tapé partent seules ; la synthèse n'invente aucune question, elle va au titulaire", async () => {
    const { jeton, titulaire } = await titulaireAvec("w7-enquete@exemple.fr", "typeform");
    const r = await lancer(titulaire, ENQUETE, { formulaire: FORMULAIRE, sujet: "Enquête" });
    expect(await executions()).toEqual([{ outil: "TYPEFORM_GET_FORM_RESPONSES", args: { form_id: FORMULAIRE, page_size: 25, response_type: ["completed"] } }]);
    const [redaction] = await redactions();
    expect(redaction).toContain("never invent or guess a question");
    expect(redaction).toContain("Livraison trop lente");
    await resultatAuTitulaire(jeton, titulaire, "w7-enquete@exemple.fr", r.id);
  });

  it("un formulaire mal formé, ou que la demande ne porte pas exactement : refusé au lancement, rien n'est lu", async () => {
    const { titulaire } = await titulaireAvec("w7-enquete-forme@exemple.fr", "typeform");
    for (const formulaire of ["abc", "a".repeat(17), "abc-1234", "../forms", "abc 1234"])
      expect(await lancer(titulaire, ENQUETE, { formulaire, sujet: "Enquête" }), formulaire).toEqual({ refus: "identifiant" });
    for (const demande of ["Fais la synthèse de mon enquête de satisfaction.", `Fais la synthèse de mon enquête ${FORMULAIRE.toLowerCase()}.`])
      expect(JSON.parse((await parLeClone(titulaire, ENQUETE, { formulaire: FORMULAIRE, sujet: "Enquête" }, demande)).contenu), demande).toMatchObject(REFUS_IDENTIFIANT);
    expect(await compteur(titulaire, "workflows_refus_identifiant")).toBe(5 + 2);
    expect(await lignes(titulaire, "SELECT id FROM workflows")).toEqual([]);
    expect(await executions()).toEqual([]);
    await parLeClone(titulaire, ENQUETE, { formulaire: FORMULAIRE, sujet: "Enquête" }, `Fais la synthèse de mon enquête ${FORMULAIRE}.`);
    expect((await derniere(titulaire)).etat).toBe("en_pause");
    expect((await executions()).length).toBe(1);
  });
});


describe("les routines", () => {
  it("aucune routine ne se voit offrir un workflow de W7, ni ne le lance ; le titulaire les voit", async () => {
    const entrees: Record<string, Json> = {
      "rapport-positions": { site: SITE, sujet: "Positions" },
      "synthese-enquete": { formulaire: FORMULAIRE, sujet: "Enquête" },
    };
    const { titulaire } = await titulaireAvec("w7-routine@exemple.fr", "google_search_console", "typeform");
    const droits = { outils: ["envoyer_mail"], applications: ["google_search_console", "typeform"], lecture: false };
    const enumDe = (d: { outil: { schema: unknown } } | undefined) => (d ? ((d.outil.schema as Json).properties.workflow.enum as string[]) : []);
    const routine = { origine: "mission", cause: { genre: "routine" }, gamme: "standard", cout: 0, systeme: "", outils: [], nouveaux: [], id: crypto.randomUUID() };
    const ids = W7.map(copie);
    const r = await dans(titulaire, async (m) => {
      const v = m as unknown as VraiMagasin;
      const offerts = [
        ...enumDe(workflows.lanceur(v, undefined, undefined, { sansLeTitulaire: true })),
        ...W7.flatMap((n) => (partage(n).specialistes as string[]).flatMap((s) => [
          ...enumDe(workflows.lanceur(v, s, droits, { sansLeTitulaire: true })),
          ...enumDe(workflows.lanceur(v, s, droits)),
        ])),
      ];
      const actions = [];
      for (const n of W7)
        actions.push(...(await workflows.lanceur(v)!.executer(
          { type: "outil", id: "x", nom: "lancer_workflow", entree: { workflow: copie(n), entree: entrees[n] } }, routine as never, { aLu: false, aLuTiers: false } as never, undefined, 1,
        )).actions);
      return { offerts, titulaire: enumDe(workflows.lanceur(v)), actions };
    });
    const toutes = W7.flatMap((n) => (partage(n).specialistes as string[]).map((s) => `${s}.${n}`));
    expect(r.offerts.filter((x) => toutes.includes(x))).toEqual([]);
    for (const id of ids) expect(r.titulaire, id).toContain(id);
    expect(r.actions).toEqual(ids.map(() => ({ outil: "lancer_workflow", decision: "refuser", raison: "titulaire" })));
    expect(await executions()).toEqual([]);
  });
});
