// Le script de relevé (outils/releve-structures.mjs) : le choix des outils appelés, les arguments d'essai, l'appel, et surtout
// que le fichier produit ne porte aucune valeur d'une réponse. Tout tourne sur des réponses simulées : aucun réseau, aucun
// compte, aucune clé réelle (les « clés » d'ici sont des marqueurs).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ErreurForme, anonymiser } from "./anonymisation.mjs";
import { URL_API } from "./garde-gestes.mjs";
import {
  API,
  ErreurEcriture,
  decider,
  ecrireReleve,
  essaiAnonymisation,
  executer,
  fabriquerArguments,
  genreDe,
  interpreter,
  jetons,
  principal,
  reduireSchema,
  relever,
  verifierReleve,
  verifierSchema,
} from "./releve-structures.mjs";

const V = "20261211_00";
const CLE = "zqxcle0123456789";
const UTILISATEUR = "u_zqxutilisateur01";
const COMPTE = "zqxcompte01";
const dossier = () => mkdtempSync(join(tmpdir(), "releve-"));

/** Un outil tel que la liste du fournisseur le rend. */
const outil = (slug, proprietes = {}, requis = [], tags = [], plus = {}) => ({
  slug,
  name: slug,
  version: V,
  is_deprecated: false,
  tags,
  input_parameters: { type: "object", properties: proprietes, required: requis, description: "Une description du fournisseur", default: {} },
  ...plus,
});

// ---- le choix des outils -------------------------------------------------------------------------------------------------

test("les mots d'un nom d'outil, sans le nom de l'application", () => {
  assert.deepEqual(jetons("HUBSPOT_LIST_DEALS", "hubspot"), ["list", "deals"]);
  assert.deepEqual(jetons("GOOGLECALENDAR_CREATE_EVENT", "google_calendar"), ["create", "event"]);
  assert.deepEqual(jetons("listDeals", "hubspot"), ["list", "deals"]);
  assert.deepEqual(jetons("SEND_GRID_LIST_CONTACTS", "send_grid"), ["list", "contacts"]);
});

test("le plancher : supprimer, envoyer, signer, payer, campagne, masse, geste qui atteint une personne : jamais appelés", () => {
  const exclus = [
    "HUBSPOT_DELETE_CONTACT",
    "HUBSPOT_REMOVE_OWNER",
    "GMAIL_SEND_EMAIL",
    "GMAIL_SEND_DRAFT",
    "OUTLOOK_SENDEMAIL",
    "GMAIL_DELETES_A_MESSAGE",
    "GMAIL_BATCHDELETE",
    "XERO_PAYS_INVOICE",
    "DOCUSIGN_CREATE_ENVELOPE",
    "DOCUSIGN_SIGN_DOCUMENT",
    "TWILIO_CREATE_MESSAGE",
    "TWILIO_SEND_SMS",
    "SLACK_INVITE_USER",
    "SLACK_CHAT_POST_MESSAGE",
    "SLACK_SENDS_A_MESSAGE_TO_A_SLACK_CHANNEL",
    "LINKEDIN_CREATE_LINKED_IN_POST",
    "GMAIL_REPLY_TO_THREAD",
    "GMAIL_FORWARD_MESSAGE",
    "GITHUB_MERGE_PULL_REQUEST",
    "GITHUB_DISPATCH_WORKFLOW",
    "GITHUB_CREATE_ISSUE_COMMENT",
    "STRIPE_CANCEL_SUBSCRIPTION",
    "STRIPE_FINALIZE_INVOICE",
    "STRIPE_CREATE_PAYMENT_INTENT",
    "STRIPE_CREATE_CHARGE",
    "STRIPE_CREATE_REFUND",
    "STRIPE_CAPTURE_PAYMENT",
    "STRIPE_CREATE_PAYOUT",
    "SLACK_ARCHIVE_CHANNEL",
    "NOTION_ARCHIVE_PAGE",
    "JIRA_TRANSITION_ISSUE",
    "JIRA_DISABLE_USER",
    "X_REVOKE_TOKEN",
    "X_DEACTIVATE_ACCOUNT",
    "X_TRIGGER_AUTOMATION",
    "X_NOTIFY_TEAM",
    "MAILCHIMP_CREATE_CAMPAIGN",
    "MAILCHIMP_SEND_CAMPAIGN",
    "BREVO_CREATE_NEWSLETTER",
    "X_BULK_UPDATE_CONTACTS",
    "XERO_BATCH_CREATE_INVOICES",
    "X_MASS_ASSIGN",
    "X_BLAST_OUT",
    "X_BROADCAST_NOW",
    "X_PURGE_CACHE",
    "X_ERASE_RECORDS",
    "X_TRASH_ITEM",
    "X_SEARCH_AND_DELETE",
    "X_QUERY_AND_ARCHIVE",
    "GMAIL_LIST_AND_TRASH",
    "X_TRANSFER_FUNDS",
    "X_WITHDRAW_BALANCE",
    "X_REFUND_PAYMENT",
    // Une lecture dont le nom porte une racine du plancher : dans le doute, au plancher.
    "STRIPE_LIST_PAYMENTS",
    "STRIPE_GET_CHARGE",
    "MAILCHIMP_LIST_CAMPAIGNS",
    "X_GET_DELETED_ITEMS",
  ];
  for (const slug of exclus) assert.equal(genreDe({ slug }, slug.split("_")[0].toLowerCase()), "plancher", slug);
  assert.equal(genreDe({ slug: "X_GET_ITEM", tags: ["destructiveHint"] }, "x"), "plancher");
  // Les indications de l'outil ne sortent jamais un outil du plancher.
  assert.equal(genreDe({ slug: "GMAIL_REPLY_TO_THREAD", tags: ["readOnlyHint"] }, "gmail"), "plancher");
  assert.equal(genreDe({ slug: "SLACK_CHAT_POST_MESSAGE", tags: ["readOnlyHint"] }, "slack"), "plancher");
});

test("une lecture : un verbe de lecture et aucun autre mot d'écriture, d'action ou de geste", () => {
  for (const slug of ["HUBSPOT_LIST_DEALS", "HUBSPOT_SEARCH_CONTACTS_BY_CRITERIA", "X_RETRIEVE_PIPELINE_STAGES", "X_FETCH_ITEM", "GMAIL_LIST_MESSAGES", "GMAIL_FETCH_EMAILS", "GITHUB_LIST_COMMENTS", "X_LIST_POSTS"])
    assert.equal(genreDe({ slug, tags: ["readOnlyHint"] }, slug.split("_")[0].toLowerCase()), "lecture", slug);
  for (const [slug, genre] of [
    ["HUBSPOT_SEARCH_AND_UPDATE_CONTACTS", "ecriture"],
    ["HUBSPOT_GET_OR_CREATE_CONTACT", "ecriture"],
    ["GMAIL_FETCH_AND_MARK_READ", "ecriture"],
    ["GITHUB_CHECK_RUN_RERUN", "ambigu"],
    ["X_LIST_AND_EXPORT", "ambigu"],
    ["X_GET_AND_SYNC", "ambigu"],
  ])
    assert.equal(genreDe({ slug, tags: ["readOnlyHint"] }, slug.split("_")[0].toLowerCase()), genre === "ecriture" ? "ambigu" : genre, slug);
  // Sans l'indication de lecture seule : le genre du nom.
  assert.equal(genreDe({ slug: "HUBSPOT_SEARCH_AND_UPDATE_CONTACTS" }, "hubspot"), "ecriture");
  assert.equal(genreDe({ slug: "GMAIL_FETCH_AND_MARK_READ" }, "gmail"), "ecriture");
  assert.equal(genreDe({ slug: "X_LIST_ITEMS", tags: ["createHint"] }, "x"), "ambigu");
  // Ni un verbe inconnu ni une action ne deviennent une lecture par une indication.
  assert.equal(genreDe({ slug: "X_FROBNICATE", tags: ["readOnlyHint"] }, "x"), "ambigu");
  assert.equal(genreDe({ slug: "X_RUN_REPORT", tags: ["readOnlyHint"] }, "x"), "ambigu");
});

test("écritures et ambigus ; les indications qui se contredisent : ambigu", () => {
  for (const slug of ["HUBSPOT_CREATE_CONTACT", "X_UPDATE_DEAL", "X_ADD_NOTE", "X_UPSERT_ROW", "X_APPEND_VALUES", "GOOGLECALENDAR_CREATE_EVENT", "STRIPE_CREATE_INVOICE", "MAILCHIMP_ADD_MEMBER"])
    assert.equal(genreDe({ slug }, slug.split("_")[0].toLowerCase()), "ecriture", slug);
  for (const slug of ["X_FROBNICATE", "X_RUN_REPORT", "X_UNSUBSCRIBE_CONTACT", "OUTLOOK_SENT_ITEMS", "X_SYNC_DATA", "X_EXPORT_ALL"]) assert.equal(genreDe({ slug }, slug.split("_")[0].toLowerCase()), "ambigu", slug);
  assert.equal(genreDe({ slug: "X_CREATE_ITEM", tags: ["readOnlyHint"] }, "x"), "ambigu");
  assert.equal(genreDe({ slug: "X_FROBNICATE", tags: ["updateHint"] }, "x"), "ecriture");
});

test("la décision : le plancher ne se lève jamais ; une écriture ou un ambigu ne s'appelle que nommé dans --autoriser, une à une", () => {
  const lire = { slug: "X_LIST_ITEMS" };
  const ecrire = { slug: "X_CREATE_ITEM" };
  const ambigu = { slug: "X_FROBNICATE" };
  const sup = { slug: "X_DELETE_ITEM" };
  const envoi = { slug: "X_SEND_MAIL" };
  assert.deepEqual(decider(lire, "x"), { appeler: true, genre: "lecture" });
  assert.deepEqual(decider(ecrire, "x"), { appeler: false, genre: "ecriture", raison: "ecriture_non_nommee" });
  assert.deepEqual(decider(ecrire, "x", { ecritures: true }), { appeler: false, genre: "ecriture", raison: "ecriture_non_nommee" });
  assert.deepEqual(decider(ecrire, "x", { autoriser: ["X_CREATE_ITEM"] }), { appeler: true, genre: "ecriture" });
  assert.equal(decider({ slug: "X_CREATE_OTHER" }, "x", { autoriser: ["X_CREATE_ITEM"] }).appeler, false);
  assert.deepEqual(decider(ambigu, "x"), { appeler: false, genre: "ambigu", raison: "ambigue" });
  assert.deepEqual(decider(ambigu, "x", { autoriser: ["X_FROBNICATE"] }), { appeler: true, genre: "ambigu" });
  for (const x of [sup, envoi]) {
    assert.equal(decider(x, "x", { autoriser: [x.slug], seulement: [x.slug] }).appeler, false);
    assert.equal(decider(x, "x", { autoriser: [x.slug] }).raison, "exclue_plancher");
  }
  // --seulement : rien d'autre n'est appelé, et une écriture ou un ambigu doit être aussi dans --autoriser.
  assert.deepEqual(decider(lire, "x", { seulement: ["X_GET_ITEM"] }), { appeler: false, genre: "lecture", raison: "non_autorisee" });
  assert.deepEqual(decider(lire, "x", { seulement: ["X_LIST_ITEMS"] }), { appeler: true, genre: "lecture" });
  assert.deepEqual(decider(ecrire, "x", { seulement: ["X_CREATE_ITEM"] }), { appeler: false, genre: "ecriture", raison: "ecriture_non_nommee" });
  assert.deepEqual(decider(ambigu, "x", { seulement: ["X_FROBNICATE"] }), { appeler: false, genre: "ambigu", raison: "ambigue" });
  assert.equal(decider(ecrire, "x", { seulement: ["X_CREATE_ITEM"], autoriser: ["X_CREATE_ITEM"] }).appeler, true);
  // Le nom exact : la casse compte.
  assert.equal(decider(ambigu, "x", { autoriser: ["x_frobnicate"] }).appeler, false);
});

// ---- le schéma et les arguments -----------------------------------------------------------------------------------------

test("le schéma d'entrée réduit : la forme, ni description, ni exemple, ni valeur par défaut", () => {
  const s = {
    type: "object",
    title: "Titre",
    description: "Texte du fournisseur",
    properties: {
      email: { type: "string", format: "email", description: "d", default: "jean@reel.ch", examples: ["jean@reel.ch"] },
      statut: { type: "string", enum: ["ouvert", "ferme"] },
      "mauvais nom": { type: "string" },
      lignes: { type: "array", items: { type: "object", properties: { n: { type: "integer", minimum: 1, maximum: 9 } }, required: ["n"] } },
      choix: { anyOf: [{ type: "string" }, { type: "integer" }] },
    },
    required: ["email", "mauvais nom"],
    additionalProperties: false,
    "x-interne": { secret: "zqx" },
  };
  const r = reduireSchema(s);
  assert.doesNotThrow(() => verifierSchema(r));
  const texte = JSON.stringify(r);
  for (const absent of ["Titre", "Texte du fournisseur", "jean@reel.ch", "zqx", "mauvais nom", "description", "default", "examples"]) assert.ok(!texte.includes(absent), absent);
  assert.deepEqual(r.required, ["email"]);
  assert.equal(r.properties.statut.enum.length, 2);
  assert.deepEqual(r.properties.lignes.items.properties.n, { type: "integer", minimum: 1, maximum: 9 });
  assert.deepEqual(r.properties.statut.enum, ["ouvert", "ferme"]);
  assert.equal(reduireSchema("pas un schéma"), null);
  assert.throws(() => verifierSchema({ type: "object", default: "x" }));
  assert.throws(() => verifierSchema({ properties: { "a b": {} } }));
  assert.throws(() => verifierSchema({ enum: ["x".repeat(101)] }));
});

test("les énumérations et les bornes qui ressemblent à une donnée sont retirées ; les mots de code restent", () => {
  const r = reduireSchema({
    type: "object",
    properties: {
      owner: { type: "string", enum: ["jean.dupont@acme.ch", "Tania Example"] },
      nom: { type: "string", enum: ["Tania"] },
      id_long: { type: "string", enum: ["12345678901234"] },
      statut: { type: "string", enum: ["open", "CLOSED", "in_progress", "inProgress"] },
      niveau: { type: "integer", enum: [1, 2, 3] },
      grand: { type: "integer", enum: [7340291] },
      x: { type: "integer", minimum: 7340291, maximum: 9 },
      "alice.martin@exemple-reel.ch": { type: "string" },
      "cus_Nf3kLm9xYz": { type: "string" },
    },
    required: ["owner", "cus_Nf3kLm9xYz"],
  });
  const t = JSON.stringify(r);
  for (const absent of ["jean", "Tania", "dupont", "alice", "12345678901234", "7340291", "Nf3k"]) assert.ok(!t.includes(absent), absent);
  assert.equal(r.properties.owner.enum, undefined);
  assert.equal(r.properties.nom.enum, undefined);
  assert.deepEqual(r.properties.statut.enum, ["open", "CLOSED", "in_progress", "inProgress"]);
  assert.deepEqual(r.properties.niveau.enum, [1, 2, 3]);
  assert.deepEqual(r.properties.x, { type: "integer", maximum: 9 });
  assert.deepEqual(r.required, ["owner"]);
  // La vérification de forme du fichier applique les mêmes contrôles.
  for (const mauvais of [{ enum: ["jean@acme.ch"] }, { enum: ["Tania Example"] }, { minimum: 7340291 }, { properties: { "alice.martin@exemple-reel.ch": {} } }, { required: ["cus_Nf3kLm9xYz"] }])
    assert.throws(() => verifierSchema(mauvais), (e) => e instanceof ErreurForme);
});

test("les arguments d'essai : faits du seul schéma, évidents, marqués releve-megga", () => {
  const schema = reduireSchema({
    type: "object",
    properties: {
      name: { type: "string" },
      email: { type: "string" },
      contact_email: { type: "string" },
      site_url: { type: "string" },
      phone_number: { type: "string" },
      when: { type: "string", format: "date-time" },
      n: { type: "integer", minimum: 3, maximum: 9 },
      limit: { type: "integer" },
      tags: { type: "array", items: { type: "string" } },
      adresse: { type: "object", properties: { ville: { type: "string" }, facultative: { type: "string" } }, required: ["ville"] },
      subject: { type: "string" },
      libre: { type: "string" },
    },
    required: ["email", "when", "n", "tags", "adresse", "site_url", "phone_number"],
  });
  assert.deepEqual(fabriquerArguments(schema, "lecture"), {
    arguments: {
      email: "releve-megga@exemple.test",
      when: "2026-01-01T00:00:00Z",
      n: 3,
      tags: ["releve-megga"],
      adresse: { ville: "releve-megga" },
      site_url: "https://exemple.test/releve-megga",
      phone_number: "+10000000000",
      limit: 1,
    },
    indevinable: false,
  });
  const ecriture = fabriquerArguments(schema, "ecriture");
  assert.equal(ecriture.arguments.name, "releve-megga");
  assert.equal(ecriture.arguments.subject, "releve-megga");
  assert.equal(ecriture.arguments.libre, undefined);
  assert.equal(ecriture.indevinable, false);
  assert.deepEqual(fabriquerArguments(null, "lecture"), { arguments: {}, indevinable: false });
  assert.deepEqual(fabriquerArguments(schema, "lecture"), fabriquerArguments(schema, "lecture"));
});

test("une écriture dont un champ requis est une énumération ou un booléen n'est pas devinée ; une lecture, si", () => {
  const enumRequis = { type: "object", properties: { status: { type: "string", enum: ["sent", "draft"] }, to: { type: "string" } }, required: ["status", "to"] };
  const boolRequis = { type: "object", properties: { draft: { type: "boolean" } }, required: ["draft"] };
  const imbrique = { type: "object", properties: { lignes: { type: "array", items: { type: "object", properties: { etat: { enum: ["a", "b"] } }, required: ["etat"] } } }, required: ["lignes"] };
  const choix = { type: "object", properties: { c: { anyOf: [{ type: "string", enum: ["x"] }, { type: "integer" }] } }, required: ["c"] };
  const facultatif = { type: "object", properties: { status: { type: "string", enum: ["sent"] }, ok: { type: "boolean" } } };
  for (const sch of [enumRequis, boolRequis, imbrique, choix]) {
    assert.equal(fabriquerArguments(sch, "ecriture").indevinable, true);
    assert.equal(fabriquerArguments(sch, "ambigu").indevinable, true);
    assert.equal(fabriquerArguments(sch, "lecture").indevinable, false);
  }
  assert.equal(fabriquerArguments(facultatif, "ecriture").indevinable, false);
  assert.deepEqual(fabriquerArguments(facultatif, "ecriture").arguments, {});
});

// ---- l'appel -------------------------------------------------------------------------------------------------------------

/** Un faux fetch : note ce qu'il reçoit, répond par `reponses[outil]` (un objet, ou une fonction de la requête). */
function fauxFetch(reponses) {
  const recus = [];
  const f = async (url, init) => {
    const outil = String(url).slice(API.chemin("").length);
    const corps = API.lire(JSON.parse(init.body));
    recus.push({ url: String(url), outil, entetes: init.headers, corps, redirect: init.redirect });
    const r = typeof reponses[outil] === "function" ? reponses[outil](corps) : reponses[outil];
    if (r instanceof Error) throw r;
    if (r === undefined) return new Response("{}", { status: 404 });
    return new Response(typeof r.corps === "string" ? r.corps : JSON.stringify(r.corps), { status: r.statut ?? 200 });
  };
  f.recus = recus;
  return f;
}

test("l'appel : le chemin, le compte, les arguments et la version partent comme chez le relais", async () => {
  const fetch = fauxFetch({ X_LIST_ITEMS: { corps: { successful: true, data: { a: 1 } } } });
  const r = await executer(CLE, { outil: "X_LIST_ITEMS", version: V, utilisateur: UTILISATEUR, compte: COMPTE, arguments: { limit: 1 } }, { fetch });
  assert.deepEqual(r, { statut: 200, corps: { successful: true, data: { a: 1 } } });
  const [q] = fetch.recus;
  assert.equal(q.url, API.chemin("X_LIST_ITEMS"));
  assert.deepEqual(q.corps, { utilisateur: UTILISATEUR, compte: COMPTE, arguments: { limit: 1 }, version: V });
  assert.equal(q.entetes[API.entete], CLE);
  assert.equal(q.redirect, "error");
  await assert.rejects(() => executer(CLE, { outil: "X/../Y", utilisateur: UTILISATEUR, compte: COMPTE, arguments: {} }, { fetch }));
  await assert.rejects(() => executer(CLE, { outil: "X_A", utilisateur: "mauvais utilisateur", compte: COMPTE, arguments: {} }, { fetch }));
  await assert.rejects(() => executer(CLE, { outil: "X_A", utilisateur: UTILISATEUR, compte: "pas un compte", arguments: {} }, { fetch }));
});

test("l'appel : une panne réseau, un corps trop grand, un corps illisible : une classe, jamais le contenu", async () => {
  const fetch = fauxFetch({
    X_PANNE: new TypeError("fetch failed zqxsecret"),
    X_GROS: { corps: JSON.stringify({ successful: true, data: "zqx".repeat(5000) }) },
    X_ILLISIBLE: { corps: "<html>zqxpage</html>" },
  });
  const d = (o) => ({ outil: o, utilisateur: UTILISATEUR, compte: COMPTE, arguments: {} });
  assert.deepEqual(await executer(CLE, d("X_PANNE"), { fetch }), { classe: "reseau" });
  assert.deepEqual(await executer(CLE, d("X_GROS"), { fetch, plafond: 1024 }), { statut: 200, classe: "trop_grande" });
  assert.deepEqual(await executer(CLE, d("X_ILLISIBLE"), { fetch }), { statut: 200, classe: "illisible" });
});

test("ce que dit un appel : des données, une raison de ne pas relever, ou l'arrêt (clé, compte)", () => {
  const ok = { statut: 200, corps: { successful: true, data: { a: 1 } } };
  assert.deepEqual(interpreter(ok), { donnees: { a: 1 } });
  assert.deepEqual(interpreter({ statut: 200, corps: { successful: true } }), { donnees: null });
  assert.deepEqual(interpreter({ statut: 200, corps: { successful: false, error: "zqx" } }), { raison: "erreur_outil" });
  assert.deepEqual(interpreter({ statut: 400, corps: {} }), { raison: "erreur_arguments" });
  assert.deepEqual(interpreter({ statut: 422, corps: {} }), { raison: "erreur_arguments" });
  assert.deepEqual(interpreter({ statut: 429, corps: {} }), { raison: "erreur_reseau" });
  assert.deepEqual(interpreter({ statut: 502, corps: {} }), { raison: "erreur_reseau" });
  assert.deepEqual(interpreter({ classe: "reseau" }), { raison: "erreur_reseau" });
  assert.deepEqual(interpreter({ statut: 200, classe: "trop_grande" }), { raison: "trop_grande" });
  assert.deepEqual(interpreter({ statut: 404, corps: {} }), { raison: "erreur_outil" });
  assert.throws(() => interpreter({ statut: 401, corps: {} }), (e) => e.code === "cle_refusee");
  assert.throws(() => interpreter({ statut: 403, corps: {} }), (e) => e.code === "cle_refusee");
  assert.throws(() => interpreter({ statut: 422, corps: { error: { code: 1824 } } }), (e) => e.code === "compte");
  assert.throws(() => interpreter({ statut: 404, corps: { error: { code: 1810 } } }), (e) => e.code === "compte");
  assert.throws(() => interpreter({ statut: 403, corps: { error: { code: 1812 } } }), (e) => e.code === "cle_refusee");
});

// ---- le relevé et son fichier -------------------------------------------------------------------------------------------

/** Des réponses simulées, pleines de marqueurs. */
const REPONSES = {
  CRM_LIST_CONTACTS: {
    corps: {
      successful: true,
      data: {
        results: [
          { id: "zqx0001a", email: "zqx0002@zqx0002.test", name: "Zqx Dupont", phone: "+41790001234", amount: 7340291.5, url: "https://zqx0003.test/p" },
          { id: "zqx0004b", email: "zqx0005@zqx0005.test", description: null, tags: ["zqxrouge", "zqxbleu"] },
        ],
        next_cursor: "eyJ6cXgifQ0123zqx",
      },
      log_id: "log_zqx0007",
    },
  },
  CRM_GET_PIPELINE: { corps: { successful: true, data: { stages: [{ name: "zqxStage", n: 1 }] } } },
  CRM_LIST_OWNERS: { corps: { successful: true, data: { "zqx0006@zqx0006.test": { vu: "zqxhier" }, Dupont: { vu: "zqxavant" }, total: 2 } } },
  CRM_CREATE_CONTACT: { corps: { successful: true, data: { id: "zqx0008c", created: true } } },
  CRM_FROBNICATE: { corps: { successful: true, data: { zqx: 1 } } },
  CRM_SEARCH_HISTORY: { corps: { successful: false, error: "zqxmessage d'erreur avec jean@zqx.test" } },
  CRM_LIST_TASKS: { statut: 400, corps: { error: { message: "zqxrefus" } } },
};
const OUTILS = [
  outil("CRM_LIST_CONTACTS", { limit: { type: "integer" } }, [], ["readOnlyHint"]),
  outil("CRM_GET_PIPELINE", { pipelineId: { type: "string" } }, ["pipelineId"], ["readOnlyHint"], { output_parameters: { type: "object", properties: { stages: { type: "array", items: { type: "object", properties: { n: { type: "integer" }, nom_perso: { type: "string" } } } } } } }),
  outil("CRM_LIST_OWNERS", {}, [], ["readOnlyHint"]),
  outil("CRM_CREATE_CONTACT", { email: { type: "string" }, name: { type: "string" } }, ["email"], ["createHint"]),
  outil("CRM_CREATE_TASK", { status: { type: "string", enum: ["open", "done"] } }, ["status"], ["createHint"]),
  outil("CRM_DELETE_CONTACT", { id: { type: "string" } }, ["id"], ["destructiveHint"]),
  outil("CRM_SEND_EMAIL", { to: { type: "string" } }, ["to"]),
  outil("CRM_REPLY_TO_THREAD", { id: { type: "string" } }, ["id"], ["readOnlyHint"]),
  outil("CRM_CREATE_CAMPAIGN", { name: { type: "string" } }),
  outil("CRM_FROBNICATE", {}),
  outil("CRM_SEARCH_HISTORY", { q: { type: "string" } }, ["q"]),
  outil("CRM_LIST_TASKS", {}),
  outil("CRM_OLD_LIST", {}, [], [], { is_deprecated: true }),
];

function dependances(extra = {}) {
  const fetch = fauxFetch(REPONSES);
  const sorties = [];
  const erreurs = [];
  return {
    fetch,
    sorties,
    erreurs,
    deps: {
      cle: () => CLE,
      liste: async () => OUTILS,
      compte: () => ({ utilisateur: UTILISATEUR, compte: COMPTE }),
      essai: () => true,
      executer: (cle, d, o) => executer(cle, d, { ...o, fetch }),
      log: (l) => sorties.push(l),
      erreur: (l) => erreurs.push(l),
      ...extra,
    },
  };
}

const MARQUEURS = ["zqx", "Dupont", "7340291", "jean@", "4179000", "eyJ6cXg"];
const sansMarqueur = (texte, ou) => {
  for (const m of MARQUEURS) assert.ok(!texte.includes(m), `${ou} : « ${m} » ressort`);
  for (const secret of [CLE, UTILISATEUR, COMPTE]) assert.ok(!texte.includes(secret), `${ou} : un identifiant du compte ressort`);
};

test("un relevé complet sur des réponses simulées : le fichier ne porte aucune valeur, et le plancher n'est jamais appelé", async () => {
  const sortie = dossier();
  const { deps, fetch, sorties, erreurs } = dependances();
  const code = await principal(["--application", "crm", "--autoriser", "CRM_CREATE_CONTACT,CRM_CREATE_TASK,CRM_DELETE_CONTACT,CRM_SEND_EMAIL", "--pause", "0", "--sortie", sortie], deps);
  assert.equal(code, 0, erreurs.join("\n"));
  const appeles = fetch.recus.map((q) => q.outil).sort();
  assert.deepEqual(appeles, ["CRM_CREATE_CONTACT", "CRM_GET_PIPELINE", "CRM_LIST_CONTACTS", "CRM_LIST_OWNERS", "CRM_LIST_TASKS", "CRM_SEARCH_HISTORY"]);
  const texte = readFileSync(join(sortie, "crm.json"), "utf8");
  sansMarqueur(texte, "fichier");
  sansMarqueur(sorties.join("\n"), "sortie");
  sansMarqueur(erreurs.join("\n"), "erreurs");
  const f = JSON.parse(texte);
  assert.doesNotThrow(() => verifierReleve(f));
  assert.equal(f.format, 2);
  assert.equal(f.version_outils, V);
  assert.deepEqual(Object.keys(f.outils), [
    "CRM_CREATE_CAMPAIGN",
    "CRM_CREATE_CONTACT",
    "CRM_CREATE_TASK",
    "CRM_DELETE_CONTACT",
    "CRM_FROBNICATE",
    "CRM_GET_PIPELINE",
    "CRM_LIST_CONTACTS",
    "CRM_LIST_OWNERS",
    "CRM_LIST_TASKS",
    "CRM_REPLY_TO_THREAD",
    "CRM_SEARCH_HISTORY",
    "CRM_SEND_EMAIL",
  ]);
  for (const nom of ["CRM_DELETE_CONTACT", "CRM_SEND_EMAIL", "CRM_CREATE_CAMPAIGN", "CRM_REPLY_TO_THREAD"]) {
    assert.deepEqual(f.outils[nom].reponse, { non_relevee: "exclue_plancher" }, nom);
    assert.equal(f.outils[nom].cles_fabriquees, null);
  }
  assert.deepEqual(f.outils.CRM_FROBNICATE.reponse, { non_relevee: "ambigue" });
  assert.deepEqual(f.outils.CRM_CREATE_TASK.reponse, { non_relevee: "arguments_indevinables" });
  assert.deepEqual(f.outils.CRM_SEARCH_HISTORY.reponse, { non_relevee: "erreur_outil" });
  assert.deepEqual(f.outils.CRM_LIST_TASKS.reponse, { non_relevee: "erreur_arguments" });
  // Le schéma d'entrée d'un outil exclu est gardé.
  assert.equal(f.outils.CRM_DELETE_CONTACT.entree.properties.id.type, "string");
  assert.equal(f.outils.CRM_DELETE_CONTACT.genre, "plancher");
  // La structure de la réponse d'une lecture, dont les clés sont dans la liste fermée.
  const liste = f.outils.CRM_LIST_CONTACTS.reponse;
  assert.equal(liste.t, "objet");
  assert.equal(f.outils.CRM_LIST_CONTACTS.cles_fabriquees, 0);
  assert.deepEqual(Object.keys(liste.champs), ["next_cursor", "results"]);
  assert.equal(liste.champs.results.element.champs.email.classe, "email");
  assert.equal(liste.champs.results.element.champs.description.facultatif, true);
  assert.equal(liste.champs.results.element.champs.amount.t, "decimal");
  // Les noms du schéma de sortie sont gardés avec leur schéma.
  assert.equal(f.outils.CRM_GET_PIPELINE.sortie.properties.stages.type, "array");
  assert.deepEqual(Object.keys(f.outils.CRM_GET_PIPELINE.reponse.champs.stages.element.champs).sort(), ["n", "name"]);
  // Des clés hors liste : un dictionnaire, et leur nombre.
  assert.equal(f.outils.CRM_LIST_OWNERS.reponse.t, "dictionnaire");
  assert.equal(f.outils.CRM_LIST_OWNERS.cles_fabriquees, 4);
  assert.match(sorties.join("\n"), /CRM_LIST_OWNERS : relevée, 4 clés fabriquées/);
  assert.match(sorties.join("\n"), /\d+ clés? fabriquées? : une clé hors des schémas/);
  // Les arguments d'essai sont ceux du schéma, et l'écriture est marquée.
  const ecrit = fetch.recus.find((q) => q.outil === "CRM_CREATE_CONTACT").corps;
  assert.deepEqual(ecrit.arguments, { email: "releve-megga@exemple.test", name: "releve-megga" });
  assert.equal(ecrit.version, V);
  assert.equal(fetch.recus.find((q) => q.outil === "CRM_LIST_CONTACTS").corps.arguments.limit, 1);
});

test("sans --autoriser : seules les lectures sont appelées ; --ecritures n'existe plus", async () => {
  const sortie = dossier();
  const { deps, fetch } = dependances();
  assert.equal(await principal(["--application", "crm", "--pause", "0", "--sortie", sortie], deps), 0);
  assert.ok(!fetch.recus.some((q) => q.outil === "CRM_CREATE_CONTACT"));
  const f = JSON.parse(readFileSync(join(sortie, "crm.json"), "utf8"));
  assert.deepEqual(f.outils.CRM_CREATE_CONTACT.reponse, { non_relevee: "ecriture_non_nommee" });
  const b = dependances();
  assert.equal(await principal(["--application", "crm", "--ecritures", "--sortie", dossier()], b.deps), 2);
  assert.match(b.erreurs[0], /--ecritures n'existe plus : nommer chaque écriture dans --autoriser/);
  assert.equal(b.fetch.recus.length, 0);
});

test("--autoriser appelle un ambigu ou une écriture nommés, jamais le plancher ; --seulement limite et n'appelle pas une écriture non nommée", async () => {
  const a = dependances();
  assert.equal(await principal(["--application", "crm", "--pause", "0", "--autoriser", "CRM_FROBNICATE,CRM_DELETE_CONTACT,CRM_REPLY_TO_THREAD", "--sortie", dossier()], a.deps), 0);
  assert.ok(a.fetch.recus.some((q) => q.outil === "CRM_FROBNICATE"));
  assert.ok(!a.fetch.recus.some((q) => q.outil === "CRM_DELETE_CONTACT" || q.outil === "CRM_REPLY_TO_THREAD"));
  const b = dependances();
  assert.equal(await principal(["--application", "crm", "--pause", "0", "--seulement", "CRM_GET_PIPELINE,CRM_SEND_EMAIL,CRM_CREATE_CONTACT", "--sortie", dossier()], b.deps), 0);
  assert.deepEqual(b.fetch.recus.map((q) => q.outil), ["CRM_GET_PIPELINE"]);
  const c = dependances();
  assert.equal(await principal(["--application", "crm", "--pause", "0", "--seulement", "CRM_CREATE_CONTACT", "--autoriser", "CRM_CREATE_CONTACT", "--sortie", dossier()], c.deps), 0);
  assert.deepEqual(c.fetch.recus.map((q) => q.outil), ["CRM_CREATE_CONTACT"]);
});

test("à blanc : rien n'est appelé, ni le compte lu ; le plan dit ce qui serait appelé et pourquoi pas le reste", async () => {
  const { deps, fetch, sorties } = dependances({
    compte: () => {
      throw new Error("le compte ne se lit pas à blanc");
    },
    executer: () => {
      throw new Error("rien ne s'appelle à blanc");
    },
  });
  const code = await principal(["--application", "crm", "--a-blanc", "--autoriser", "CRM_CREATE_CONTACT"], deps);
  assert.equal(code, 0);
  assert.equal(fetch.recus.length, 0);
  const plan = sorties.join("\n");
  assert.match(plan, /CRM_LIST_CONTACTS : appelé \(lecture\)/);
  assert.match(plan, /CRM_CREATE_CONTACT : appelé \(ecriture\)/);
  assert.match(plan, /CRM_CREATE_TASK : non appelé, ecriture \(ecriture_non_nommee\)/);
  assert.match(plan, /CRM_DELETE_CONTACT : non appelé, plancher \(exclue_plancher\)/);
  assert.match(plan, /CRM_REPLY_TO_THREAD : non appelé, plancher \(exclue_plancher\)/);
  assert.match(plan, /CRM_FROBNICATE : non appelé, ambigu \(ambigue\)/);
  assert.doesNotMatch(plan, /CRM_OLD_LIST/);
  assert.match(plan, /À blanc : 6 outils appelés, 6 exclus\. Rien n'a été appelé\./);
  sansMarqueur(plan, "plan");
});

test("à blanc avec une liste écrite à la main : aucune clé, aucun réseau ; --liste sans --a-blanc est refusé", async () => {
  const d = dossier();
  const fichier = join(d, "liste.json");
  writeFileSync(fichier, JSON.stringify(OUTILS));
  const a = dependances({
    cle: () => {
      throw new Error("pas de clé à blanc avec une liste");
    },
    liste: () => {
      throw new Error("pas de réseau");
    },
  });
  assert.equal(await principal(["--application", "crm", "--a-blanc", "--liste", fichier], a.deps), 0);
  assert.match(a.sorties.at(-1), /^À blanc : 5 outils appelés, 7 exclus/);
  const b = dependances();
  assert.equal(await principal(["--application", "crm", "--liste", fichier], b.deps), 2);
  assert.equal(b.fetch.recus.length, 0);
});

test("l'essai d'anonymisation pas vert : code 2, aucun appel, aucun fichier", async () => {
  const sortie = dossier();
  const { deps, fetch, erreurs } = dependances({ essai: () => false });
  assert.equal(await principal(["--application", "crm", "--pause", "0", "--sortie", sortie], deps), 2);
  assert.equal(fetch.recus.length, 0);
  assert.deepEqual(readdirSync(sortie), []);
  assert.match(erreurs[0], /l'essai d'anonymisation .* n'est pas vert\. Aucun appel n'a été fait\./);
});

test("l'essai d'anonymisation réel passe, et le script le lance avant tout appel", () => {
  assert.equal(essaiAnonymisation(), true);
});

test("une clé absente, un compte absent, des arguments faux : code 2, aucun appel", async () => {
  const cas = {
    "clé absente": [["--application", "crm"], { cle: () => "" }],
    "compte absent": [
      ["--application", "crm"],
      {
        compte: () => {
          throw new (class extends Error {})("compte");
        },
      },
    ],
    "application invalide": [["--application", "CRM/../x"], {}],
    "application manquante": [[], {}],
    "argument inconnu": [["--application", "crm", "--zqx", "1"], {}],
    "délai hors bornes": [["--application", "crm", "--delai", "5"], {}],
    "nom d'outil invalide": [["--application", "crm", "--autoriser", "A/B"], {}],
  };
  for (const [nom, [argv, extra]] of Object.entries(cas)) {
    const { deps, fetch, erreurs } = dependances(extra);
    assert.equal(await principal(argv, deps), 2, nom);
    assert.equal(fetch.recus.length, 0, nom);
    sansMarqueur(erreurs.join("\n"), nom);
  }
});

test("un fichier de comptes à droits larges, au mauvais format ou aux champs d'un autre type est refusé, sans afficher son contenu", async () => {
  const d = dossier();
  const ecrire = (nom, contenu, mode) => {
    const f = join(d, nom);
    writeFileSync(f, JSON.stringify(contenu), { mode });
    return f;
  };
  const essai = async (fichier) => {
    const x = dependances({ fichierComptes: fichier });
    delete x.deps.compte;
    const code = await principal(["--application", "crm", "--pause", "0", "--sortie", dossier()], x.deps);
    return { code, x };
  };
  const large = await essai(ecrire("large.json", { crm: { utilisateur: UTILISATEUR, compte: COMPTE } }, 0o644));
  assert.equal(large.code, 2);
  assert.match(large.x.erreurs[0], /droits trop larges/);
  assert.equal(large.x.fetch.recus.length, 0);
  sansMarqueur(large.x.erreurs.join("\n"), "droits");
  for (const [nom, contenu] of Object.entries({
    "mauvais format": { crm: { utilisateur: "mauvais utilisateur", compte: "zqx" } },
    "des nombres": { crm: { utilisateur: 12345, compte: 67890 } },
    "des tableaux": { crm: { utilisateur: [UTILISATEUR], compte: [COMPTE] } },
    "des objets": { crm: { utilisateur: { toString: 1 }, compte: COMPTE } },
    "un compte seul": { crm: { utilisateur: UTILISATEUR } },
  })) {
    const r = await essai(ecrire(`${nom}.json`, contenu, 0o600));
    assert.equal(r.code, 2, nom);
    assert.match(r.x.erreurs[0], /absent ou invalide/, nom);
    assert.equal(r.x.fetch.recus.length, 0, nom);
    sansMarqueur(r.x.erreurs.join("\n"), nom);
  }
  const bon = await essai(ecrire("bon.json", { crm: { utilisateur: UTILISATEUR, compte: COMPTE } }, 0o600));
  assert.equal(bon.code, 0);
  assert.equal(bon.x.fetch.recus[0].corps.utilisateur, UTILISATEUR);
  sansMarqueur(bon.x.sorties.join("\n"), "bon");
});

test("une clé refusée ou un compte à reconnecter arrête le relevé : code 2, rien d'écrit, rien d'affiché", async () => {
  for (const [r, texte] of [
    [{ statut: 401, corps: { error: { message: "zqx clé" } } }, /clé d'essai refusée/],
    [{ statut: 422, corps: { error: { code: 1824, message: "zqx compte" } } }, /à reconnecter/],
  ]) {
    const sortie = dossier();
    const { deps, erreurs, sorties } = dependances();
    deps.executer = async () => r;
    assert.equal(await principal(["--application", "crm", "--pause", "0", "--sortie", sortie], deps), 2);
    assert.match(erreurs[0], texte);
    assert.deepEqual(readdirSync(sortie), []);
    sansMarqueur(erreurs.join("\n") + sorties.join("\n"), "arrêt");
  }
});

test("une panne se retente une fois pour une lecture, jamais pour une écriture ; une limite de débit, une fois pour toutes", async () => {
  const essais = {};
  const fetch = async (url) => {
    const o = String(url).slice(API.chemin("").length);
    essais[o] = (essais[o] ?? 0) + 1;
    if (o === "CRM_LIST_CONTACTS" && essais[o] === 1) return new Response("{}", { status: 503 });
    if (o === "CRM_CREATE_CONTACT") return new Response("{}", { status: 503 });
    if (o === "CRM_GET_PIPELINE" && essais[o] === 1) return new Response("{}", { status: 429 });
    return new Response(JSON.stringify({ successful: true, data: { ok: true } }), { status: 200 });
  };
  const rendus = await relever({
    application: "crm",
    outils: OUTILS,
    options: { autoriser: ["CRM_CREATE_CONTACT"] },
    appeler: (o, a) => executer(CLE, { outil: o, utilisateur: UTILISATEUR, compte: COMPTE, arguments: a }, { fetch }),
  });
  assert.equal(essais.CRM_LIST_CONTACTS, 2);
  assert.equal(essais.CRM_CREATE_CONTACT, 1);
  assert.equal(essais.CRM_GET_PIPELINE, 2);
  assert.equal(rendus.CRM_LIST_CONTACTS.reponse.t, "dictionnaire");
  assert.deepEqual(rendus.CRM_CREATE_CONTACT.reponse, { non_relevee: "erreur_reseau" });
});

test("le plafond d'outils et la réponse trop grande ou trop profonde : une raison, jamais une troncature, et l'outil seul est refusé", async () => {
  const profond = (n) => {
    let v = "zqxfeuille";
    for (let i = 0; i < n; i++) v = { zqx: v };
    return v;
  };
  const dixSept = [null, true, 1, 1.5, "", "t", "a@b.ch", "https://x.ch", "00000000-0000-4000-8000-000000000000", "2024-01-01T00:00:00Z", "2024-01-01", "12", "1.5", "+41790000000", "true", "abc123def456ghi", {}, []];
  const lire = (n) => outil(`CRM_LIST_${n}`, {}, [], ["readOnlyHint"]);
  const reponses = {
    CRM_LIST_A: { statut: 200, corps: { successful: true, data: profond(40) } },
    CRM_LIST_B: { statut: 200, classe: "trop_grande" },
    CRM_LIST_C: { statut: 200, corps: { successful: true, data: { id: 1 } } },
    CRM_LIST_D: { statut: 200, corps: { successful: true, data: { id: 1 } } },
    CRM_LIST_E: { statut: 200, corps: { successful: true, data: { items: dixSept } } },
  };
  const rendus = await relever({ application: "crm", outils: ["A", "B", "C", "D", "E"].map(lire), options: {}, appeler: async (o) => reponses[o], maxOutils: 4 });
  assert.deepEqual(rendus.CRM_LIST_A.reponse, { non_relevee: "trop_grande" });
  assert.deepEqual(rendus.CRM_LIST_B.reponse, { non_relevee: "trop_grande" });
  assert.equal(rendus.CRM_LIST_C.reponse.t, "objet");
  assert.equal(rendus.CRM_LIST_D.reponse.t, "objet");
  assert.deepEqual(rendus.CRM_LIST_E.reponse, { non_relevee: "plafond" });
  assert.ok(!JSON.stringify(rendus).includes("zqx"));
  // Une union de plus de seize formes refuse l'outil seul : les autres sont relevés et le fichier s'écrit.
  const x = await relever({ application: "crm", outils: ["C", "E"].map(lire), options: {}, appeler: async (o) => reponses[o] });
  assert.deepEqual(x.CRM_LIST_E.reponse, { non_relevee: "trop_grande" });
  assert.equal(x.CRM_LIST_C.reponse.t, "objet");
  const d = dossier();
  assert.doesNotThrow(() => ecrireReleve({ application: "crm", rendus: x, dossier: d }));
});

// ---- le refus d'écrire ce qui n'est pas passé par l'anonymisation -------------------------------------------------------

test("le fichier ne s'écrit qu'à partir de la sortie d'anonymiser : une réponse brute, une copie, une forme trafiquée sont refusées", () => {
  const brute = { successful: true, data: { email: "zqx@zqx.test", n: 7340291 } };
  const rendu = (reponse) => ({ CRM_LIST_X: { genre: "lecture", entree: null, sortie: null, reponse } });
  const refus = (reponse, ou) => {
    const sortie = dossier();
    assert.throws(() => ecrireReleve({ application: "crm", rendus: rendu(reponse), dossier: sortie }), (e) => e instanceof ErreurEcriture, ou);
    assert.deepEqual(readdirSync(sortie), [], `${ou} : un fichier a été écrit`);
  };
  refus(brute, "réponse brute");
  refus(brute.data, "données brutes");
  refus("zqx@zqx.test", "chaîne");
  refus(null, "nul");
  refus(structuredClone(anonymiser(brute.data)), "copie d'une forme");
  refus(JSON.parse(JSON.stringify(anonymiser(brute.data))), "forme relue du JSON");
  refus({ ...anonymiser(brute.data) }, "forme étalée");
  refus({ non_relevee: "zqx raison libre" }, "raison hors de la liste");
  refus({ non_relevee: "ambigue", plus: brute }, "raison avec une valeur en plus");
  // Une forme d'anonymiser dont les clés ne sont pas dans la liste du fichier fini : refusée par la vérification de forme.
  const cles = { genre: "lecture", entree: null, sortie: null, reponse: anonymiser({ champ_perso: 1 }, { cles: new Set(["champ_perso"]) }) };
  const sortie = dossier();
  assert.throws(() => ecrireReleve({ application: "crm", rendus: { CRM_LIST_X: cles }, dossier: sortie }), (e) => e instanceof ErreurEcriture && /forme \(cle\)/.test(e.message));
  assert.deepEqual(readdirSync(sortie), []);
  // Une forme d'anonymiser, rangée avec un schéma qui cache une valeur : refusée.
  const cache = { genre: "lecture", entree: { type: "object", default: "zqx@zqx.test" }, sortie: null, reponse: anonymiser({ id: 1 }) };
  assert.throws(() => ecrireReleve({ application: "crm", rendus: { CRM_LIST_X: cache }, dossier: sortie }), (e) => e instanceof ErreurEcriture);
  assert.deepEqual(readdirSync(sortie), []);
  const hors = dossier();
  assert.throws(() => ecrireReleve({ application: "crm", rendus: { "X/../Y": { genre: "lecture", entree: null, sortie: null, reponse: anonymiser(1) } }, dossier: hors }), ErreurEcriture);
  assert.throws(() => ecrireReleve({ application: "../crm", rendus: {}, dossier: hors }), ErreurEcriture);
  assert.deepEqual(readdirSync(hors), []);
  // Une forme d'anonymiser est écrite, avec le nombre de clés fabriquées et sans leur nom.
  const bon = dossier();
  const { chemin } = ecrireReleve({ application: "crm", rendus: rendu(anonymiser({ id: 1, zqxcle: "zqx@zqx.test" })), dossier: bon });
  const texte = readFileSync(chemin, "utf8");
  assert.ok(texte.endsWith("\n"));
  assert.ok(!texte.includes("zqx"));
  const f = JSON.parse(texte);
  assert.equal(f.outils.CRM_LIST_X.cles_fabriquees, 1);
  assert.doesNotThrow(() => verifierReleve(f));
});

test("le fichier fini est vérifié sans l'anonymiseur : une clé hors de la liste fermée du fichier est refusée, une clé du schéma de sortie est admise", () => {
  const base = { format: 2, application: "crm", version_outils: null };
  const reponse = (k) => ({ t: "objet", champs: { [k]: { t: "null" } } });
  const outilFichier = (sortie, rep) => ({ CRM_LIST_A: { genre: "lecture", entree: null, sortie, reponse: rep, cles_fabriquees: 0 } });
  assert.doesNotThrow(() => verifierReleve({ ...base, outils: outilFichier(null, reponse("id")) }));
  for (const k of ["Alice", "jean.dupont", "acme-sa.ch", "PROJ-123", "U123ABC", "Clients_VIP", "hunter2pass", "cle_exemple_1"])
    assert.throws(() => verifierReleve({ ...base, outils: outilFichier(null, reponse(k)) }), ErreurForme, k);
  assert.doesNotThrow(() => verifierReleve({ ...base, outils: outilFichier({ type: "object", properties: { champ_perso: { type: "string" } } }, reponse("champ_perso")) }));
  assert.throws(() => verifierReleve({ ...base, outils: outilFichier({ type: "object", properties: { autre: { type: "string" } } }, reponse("champ_perso")) }), ErreurForme);
});

test("le fichier existant est relu et vérifié avant d'être gardé ; ce qui n'est plus dans la liste s'en va", () => {
  const d = dossier();
  const un = (nom) => ({ [nom]: { genre: "lecture", entree: null, sortie: null, reponse: anonymiser({ id: 1 }) } });
  ecrireReleve({ application: "crm", rendus: { ...un("CRM_LIST_A"), ...un("CRM_LIST_B") }, dossier: d });
  ecrireReleve({ application: "crm", rendus: un("CRM_LIST_C"), noms: ["CRM_LIST_A", "CRM_LIST_C"], dossier: d });
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(d, "crm.json"), "utf8")).outils), ["CRM_LIST_A", "CRM_LIST_C"]);
  // Un fichier existant qui porte une valeur : refusé, jamais fusionné ni réécrit.
  const sale = JSON.parse(readFileSync(join(d, "crm.json"), "utf8"));
  sale.outils.CRM_LIST_A.reponse = { t: "chaine", classe: "texte", exemple: "jean@reel.ch" };
  writeFileSync(join(d, "crm.json"), JSON.stringify(sale));
  assert.throws(() => ecrireReleve({ application: "crm", rendus: un("CRM_LIST_D"), dossier: d }), (e) => e instanceof ErreurEcriture);
  assert.ok(readFileSync(join(d, "crm.json"), "utf8").includes("jean@reel.ch"));
  // Le fichier d'une autre application.
  const autre = { format: 2, application: "autre", version_outils: null, outils: {} };
  mkdirSync(join(d, "x"));
  writeFileSync(join(d, "x", "crm.json"), JSON.stringify(autre));
  assert.throws(() => ecrireReleve({ application: "crm", rendus: {}, dossier: join(d, "x") }), ErreurEcriture);
});

test("deux relevés identiques donnent le même fichier, octet pour octet", async () => {
  const a = dossier();
  const b = dossier();
  for (const d of [a, b]) assert.equal(await principal(["--application", "crm", "--autoriser", "CRM_CREATE_CONTACT", "--pause", "0", "--sortie", d], dependances().deps), 0);
  assert.equal(readFileSync(join(a, "crm.json"), "utf8"), readFileSync(join(b, "crm.json"), "utf8"));
});

test("la vérification du fichier refuse un format qui dévie", () => {
  const bon = { format: 2, application: "crm", version_outils: V, outils: { CRM_LIST_A: { genre: "lecture", entree: null, sortie: null, reponse: { non_relevee: "ambigue" }, cles_fabriquees: null } } };
  assert.doesNotThrow(() => verifierReleve(bon));
  const copie = () => structuredClone(bon);
  const mauvais = [
    (f) => (f.extra = 1),
    (f) => (f.format = 1),
    (f) => (f.application = "CRM"),
    (f) => (f.version_outils = "latest/../x"),
    (f) => (f.outils.CRM_LIST_A.genre = "autre"),
    (f) => (f.outils.CRM_LIST_A.note = "zqx"),
    (f) => (f.outils["a b"] = f.outils.CRM_LIST_A),
    (f) => (f.outils.CRM_LIST_A.reponse = { non_relevee: "ambigue", exemple: "x" }),
    (f) => (f.outils.CRM_LIST_A.reponse = { t: "entier", exemple: 3 }),
    (f) => (f.outils.CRM_LIST_A.cles_fabriquees = 0),
    (f) => (f.outils.CRM_LIST_A.reponse = { t: "null" }),
    (f) => (f.outils.CRM_LIST_A.sortie = { type: "object", default: "zqx" }),
  ];
  for (const m of mauvais) {
    const f = copie();
    m(f);
    assert.throws(() => verifierReleve(f));
  }
});

test("les fichiers nouveaux ne nomment pas le fournisseur de connexions : ni champ, ni chemin, ni erreur nommée hors du bloc API", () => {
  for (const nom of ["releve-structures.mjs", "anonymisation.mjs"]) {
    const texte = readFileSync(new URL(`./${nom}`, import.meta.url), "utf8");
    const hors = texte.replace(/export const API = Object\.freeze\(\{[\s\S]*?\n\}\);/, "");
    // Le nom du fournisseur, pris dans l'adresse de son API (garde-gestes.mjs), sans être écrit ici.
    const fournisseur = new RegExp(new URL(URL_API).hostname.split(".").at(-2), "i");
    for (const motif of [/connected_account/i, /tools\/execute/, /ActionExecute/, fournisseur, /user_id/]) assert.doesNotMatch(hors, motif, `${nom} : ${motif}`);
  }
});
