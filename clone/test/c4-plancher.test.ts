// Les décisions de Thomas du 26.11.2026 sur le plan de C4 (question 1 et « la première fois », docs/clone-agent/05) :
// - la première fois de ce qui change quelque chose est toujours proposée, pas seulement un envoi ;
// - le plancher élargi : payer, signer, supprimer, changer un mot de passe ou un moyen de paiement, partager un document
//   d'identité restent à valider, quoi que dise le catalogue ;
// - et ce « oui »-là demande une preuve récente (la session le dit : une authentification forte, ou le code reçu par e-mail
//   d'un compte sans clé ni application, Q6 de l'audit), quand MEGGA l'exige.

import { env, runInDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import { signer } from "../src/porte/session";
import type { Magasin } from "../src/titulaire/magasin";
import { auPlancher, auPlancherModele, genreTiers, lectureComposio, seulementPlusStricte, type OutilGarde } from "../src/titulaire/tiers";
import { auPlancherDeclare, type ApplicationsRpc } from "../commun/applications";
import { ARGUMENTS_DEDIES, auPlancherOdoo, ecritureOdoo, INTEGRATION_ODOO } from "../commun/odoo";

type Json = Record<string, any>;

async function appel(chemin: string, jeton?: string, corps?: unknown, methode?: string, entetes: Record<string, string> = {}) {
  const r = await SELF.fetch(`https://clone.megga.ai${chemin}`, {
    method: methode ?? (corps === undefined ? "GET" : "POST"),
    headers: { "content-type": "application/json", ...(jeton ? { authorization: `Bearer ${jeton}` } : {}), ...entetes },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });
  return { statut: r.status, corps: (await r.json()) as any };
}

const inscrire = async (courriel: string) =>
  (await appel("/inscription", undefined, { courriel, prenom: "Camille", pays: "FR", consentements: { traitement: true, comptes: true } })).corps as { jeton: string; titulaire: string };

const outil = async (jeton: string, nom: string, entree: unknown) =>
  (((await appel("/messages", jeton, { texte: `OUTIL ${nom} ${JSON.stringify(entree)}` })).corps as Json).actions as Json[]).find((a) => a.outil === nom)!;

const dans = async <T>(titulaire: string, f: (m: Magasin) => Promise<T>) =>
  runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => f((o as unknown as { m: Magasin }).m));

beforeEach(async () => {
  await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
});

describe("la première fois est toujours proposée", () => {
  it("archiver pour la première fois attend l'accord ; validé une fois, la suite se fait seule", async () => {
    const { jeton, titulaire } = await inscrire("plancher-premiere@exemple.fr");
    for (const sujet of ["Lettre 1", "Lettre 2"]) await appel("/demo/mail-entrant", jeton, { de: "Lettre <info@lettre.example>", sujet, corps: "Nouveautés." });
    const [premier, second] = await dans(titulaire, async (m) => m.sql<{ id: number }>("SELECT id FROM mails ORDER BY id").map((x) => x.id));
    const a = await outil(jeton, "archiver_mail", { id: premier });
    expect(a).toMatchObject({ decision: "proposer", raison: "C'est la première fois que je le fais pour vous." });
    expect(((await appel("/a-valider", jeton)).corps as Json[])[0]).toMatchObject({ motif: "premiere", lot: false });
    expect((await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" })).corps).toMatchObject({ etat: "valide" });
    expect(await outil(jeton, "archiver_mail", { id: second })).toMatchObject({ decision: "agir" });
  });
});

describe("le plancher élargi des outils tiers", () => {
  it("par le nom ou la description : payer, signer, supprimer, un mot de passe, une carte, un document d'identité", () => {
    for (const nom of [
      "GMAIL_DELETE_MESSAGE", "payInvoice", "stripe_create_refund", "update_password", "sign_document", "share-passport", "add_payment_method", "virement_sepa",
      "DOCUSIGN_SEND_ENVELOPE", "removeUser", "update_billing", "STRIPE_CANCEL_SUBSCRIPTION", "GOOGLEDRIVE_TRASH_FILE", "sendMoney", "HTTPDelete", "IBANUpdate", "CHANGE_PWD", "esignature", "purchase", "checkout",
    ])
      expect(auPlancher({ nom }), nom).toBe(true);
    expect(auPlancher({ nom: "envoyer_fichier", description: "Shares an identity document with a third party." })).toBe(true);
    for (const nom of ["assign_task", "creer_tache", "lire_notes", "designer_page", "list_cartoons", "TRELLO_CREATE_CARD", "dropbox_upload", "signup_user"]) expect(auPlancher({ nom }), nom).toBe(false);
    // Se connecter, être en charge : pas un engagement.
    expect(auPlancher({ nom: "ouvrir", description: "Sign in to the account of the person in charge of the project." })).toBe(false);
  });

  it("le catalogue qui dirait « agir » pour payer ne l'emporte pas ; une lecture reste une lecture", () => {
    const o = (nom: string, annotations = {}) => ({ nom, description: "", schema: {}, annotations });
    const cat = { id: "x", nom: "X", url: "https://x.example/mcp", genres: { pay_invoice: "agir" as const, lire_paiements: "lire" as const } };
    expect(genreTiers(o("pay_invoice"), cat)).toBe("engager");
    expect(genreTiers(o("lire_paiements"), cat)).toBe("lire");
    expect(genreTiers(o("LIST_PAYMENTS", { readOnlyHint: true }), { ...cat, composio: true })).toBe("lire");
    expect(genreTiers(o("creer_tache"), { ...cat, genres: { creer_tache: "agir" as const } })).toBe("agir");
  });

  // Relecture du plan 26, F1 (01.12.2026) : la marque « lecture seule » d'une application du fournisseur ne suffit plus. Le nom
  // doit dire une lecture, aucune écriture, et le plancher ne la retenir pour rien d'autre que ce qu'elle lit.
  it("une application du fournisseur : une lecture par trois conditions, jamais par la marque seule", () => {
    const cat = { id: "c-x", nom: "x", url: "composio:x", composio: true };
    const lu = (nom: string, description = "") => genreTiers({ nom, description, schema: {}, annotations: { readOnlyHint: true } }, cat);
    for (const nom of ["LIST_PAYMENTS", "GITHUB_LIST_REPOS", "STRIPE_LIST_INVOICES", "GMAIL_GET_MESSAGE", "NOTION_RETRIEVE_PAGE", "getRepos", "NOTES_LIRE", "HUBSPOT_SEARCH_CONTACTS"])
      expect(lu(nom), nom).toBe("lire");
    for (const nom of [
      // Un verbe d'écriture dans le nom, même avec un verbe de lecture.
      "GITHUB_DELETE_REPO", "GMAIL_SEND_EMAIL", "GMAIL_LIST_AND_SEND", "STRIPE_REFUND_PAYMENT", "PAYMENTS_REFUND", "SLACK_ARCHIVE_CHANNEL", "createIssue", "NOTES_EFFACER",
      // Aucun verbe de lecture.
      "ACCOUNT_SNAPSHOT", "STRIPE_PAYOUTS",
      // Le plancher, pour autre chose que ce qu'elle lit : un mot de passe, un compte bancaire, un moyen de payer.
      "GET_PASSWORD", "GET_BANK_ACCOUNT", "LIST_PAYMENT_METHODS", "GET_CREDIT_CARD",
    ])
      expect(lu(nom), nom).toBe("engager");
    // La description compte aussi : une lecture qui dit effacer reste au plancher.
    expect(lu("GET_THING", "Deletes the thing after reading it.")).toBe("engager");
    expect(lu("LIST_INVOICES", "Lists the invoices of the account.")).toBe("lire");
    // Sans la marque, ou avec une marque destructive : jamais une lecture.
    expect(genreTiers({ nom: "GITHUB_LIST_REPOS", description: "", schema: {}, annotations: {} }, cat)).toBe("engager");
    expect(genreTiers({ nom: "GITHUB_LIST_REPOS", description: "", schema: {}, annotations: { readOnlyHint: true, destructiveHint: true } }, cat)).toBe("engager");
    expect([lectureComposio({ nom: "LIST_PAYMENTS" }), lectureComposio({ nom: "PAYMENTS_REFUND" })]).toEqual([true, false]);
    // Hors des applications du fournisseur, rien ne change : le catalogue de MEGGA décide, et la marque n'y fait rien.
    expect(genreTiers({ nom: "GITHUB_LIST_REPOS", description: "", schema: {}, annotations: { readOnlyHint: true } }, { id: "y", nom: "Y", url: "https://y.example/mcp" })).toBe("engager");
    expect(genreTiers({ nom: "lire_paiements", description: "", schema: {} }, { id: "y", nom: "Y", url: "https://y.example/mcp", genres: { lire_paiements: "lire" as const } })).toBe("lire");
  });

  // Relecture de la PR 331.
  it("un mot à double sens : un verbe avant la lecture ou après un lien, l'objet lu après elle", () => {
    const cat = { id: "c-x", nom: "x", url: "composio:x", composio: true };
    const lu = (nom: string, description = "") => genreTiers({ nom, description, schema: {}, annotations: { readOnlyHint: true } }, cat);
    for (const nom of ["WORDPRESS_GET_POST", "NOTION_RETRIEVE_BLOCK", "GOOGLECALENDAR_GET_SCHEDULE", "GITHUB_GET_A_WORKFLOW_RUN", "GITLAB_GET_MERGE_REQUEST", "STRIPE_GET_REFUND", "STRIPE_LIST_CHARGES", "GET_EXPORT_STATUS"])
      expect(lu(nom), nom).toBe("lire");
    for (const nom of ["RUN_AND_GET_RESULT", "LIST_AND_POST", "GET_THEN_MERGE", "POST_MESSAGE_AND_GET_ID", "SCHEDULE_AND_LIST"]) expect(lu(nom), nom).toBe("engager");
  });

  it("la description garde ses verbes d'argent ; un moyen de payer reste au plancher, quel que soit le mot qui suit", () => {
    const cat = { id: "c-x", nom: "x", url: "composio:x", composio: true };
    const lu = (nom: string, description = "") => genreTiers({ nom, description, schema: {}, annotations: { readOnlyHint: true } }, cat);
    expect(lu("LIST_INVOICES", "Lists open invoices and refunds the duplicates.")).toBe("engager");
    expect(lu("LIST_INVOICES", "Lists open invoices, then charges the card on file.")).toBe("engager");
    expect(lu("LIST_INVOICES", "Lists the invoices and payments of the account.")).toBe("lire");
    for (const nom of ["GET_PAYMENT_SOURCE", "LIST_PAYMENT_DETAILS", "GET_BILLING_INFO", "GET_PAYMENT_PROFILE"]) expect(lu(nom), nom).toBe("engager");
  });

  it("une liste qui ne diffère que par des genres plus stricts : les règles de MEGGA ont changé, pas le serveur", () => {
    const o = (modele: string, genre: OutilGarde["genre"], description = "d"): OutilGarde => ({ modele, nom: modele, description, schema: { type: "object" }, genre });
    const avant = [o("a", "lire"), o("b", "agir")];
    expect(seulementPlusStricte(avant, [o("a", "engager"), o("b", "agir")])).toBe(true);
    expect(seulementPlusStricte(avant, [o("a", "lire"), o("b", "lire")])).toBe(false); // moins strict : l'accord du titulaire
    expect(seulementPlusStricte(avant, [o("a", "engager"), o("b", "agir", "autre")])).toBe(false); // un texte changé
    expect(seulementPlusStricte(avant, [o("a", "engager")])).toBe(false); // un outil de moins
    expect(seulementPlusStricte(avant, [o("a", "engager"), o("c", "agir")])).toBe(false); // un autre outil
  });
});

describe("le « oui » d'un engagement demande une preuve récente", () => {
  async function engagement(courriel: string) {
    const t = await inscrire(courriel);
    expect((await appel("/outils", t.jeton, { id: "essai" })).statut).toBe(201);
    const a = await outil(t.jeton, "t_essai__supprimer_tout", {});
    expect(a).toMatchObject({ decision: "proposer" });
    // Au plancher, la carte le dit : l'écran y met le cadenas, et la preuve tient lieu de confirmation.
    expect(((await appel("/a-valider", t.jeton)).corps as Json[])[0]).toMatchObject({ motif: "engagement", lot: false, plancher: true });
    return { ...t, id: a.aValider as number };
  }

  it("une session sans authentification forte, ou trop ancienne : refusé ; « non » passe toujours", async () => {
    const { titulaire, id } = await engagement("plancher-sans@exemple.fr");
    const sans = await signer(env.CLE_SESSION, titulaire, "europe");
    const vieille = await signer(env.CLE_SESSION, titulaire, "europe", Date.now(), { f: Date.now() - 11 * 60_000 });
    for (const jeton of [sans, vieille]) {
      const r = await appel(`/a-valider/${id}`, jeton, { decision: "oui" });
      expect([r.statut, r.corps.erreur]).toEqual([400, "preuve d'identité attendue : confirmez votre identité"]);
    }
    expect((await appel(`/a-valider/${id}`, sans, { decision: "non" })).corps).toMatchObject({ etat: "refuse" });
  });

  it("une authentification forte de moins de 10 minutes, dite par la console : validé", async () => {
    const { titulaire, id } = await engagement("plancher-avec@exemple.fr");
    const s = await appel("/interne/session", undefined, { titulaire, forte_le: Date.now() - 60_000 }, "POST", { authorization: `Bearer ${env.CLE_CONSOLE}` });
    expect(s.statut).toBe(200);
    expect((await appel(`/a-valider/${id}`, s.corps.jeton, { decision: "oui" })).corps).toMatchObject({ etat: "valide" });
  });

  it("un engagement qui suit un contenu lu (motif « contenu ») demande la preuve aussi", async () => {
    const { titulaire, id } = await engagement("plancher-contenu@exemple.fr");
    await dans(titulaire, async (m) => m.sql("UPDATE a_valider SET motif = 'contenu' WHERE id = ?", id));
    const sans = await signer(env.CLE_SESSION, titulaire, "europe");
    expect((await appel(`/a-valider/${id}`, sans, { decision: "oui" })).statut).toBe(400);
  });

  it("un outil tiers qui engage sans être au plancher (créer une page) attend l'accord, sans preuve de plus", async () => {
    const { jeton, titulaire } = await inscrire("plancher-ordinaire@exemple.fr");
    expect((await appel("/outils", jeton, { id: "essai" })).statut).toBe(201);
    const id = await dans(titulaire, async (m) => {
      m.sql(
        "INSERT INTO a_valider (tache, domaine, genre, outil, entree_c, raison, cree_le, expire_le, motif) VALUES ('t', 'administratif', 'engager', 't_essai__creer_note', ?, 'r', ?, ?, 'tiers')",
        await m.c(JSON.stringify({ texte: "Une note" }), "a_valider:entree"), Date.now(), Date.now() + 3600_000,
      );
      return m.dernier();
    });
    const sans = await signer(env.CLE_SESSION, titulaire, "europe");
    // Hors du plancher, la carte ne le dit pas : l'écran garde sa confirmation.
    expect(((await appel("/a-valider", sans)).corps as Json[]).find((x) => x.id === id)).toMatchObject({ genre: "engager", plancher: false });
    expect((await appel(`/a-valider/${id}`, sans, { decision: "oui" })).corps).toMatchObject({ etat: "valide" });
  });

  it("la console ne peut pas dater une authentification dans le futur ; quelques secondes d'avance de son horloge passent", async () => {
    const { titulaire, id } = await engagement("plancher-futur@exemple.fr");
    const s = await appel("/interne/session", undefined, { titulaire, forte_le: Date.now() + 3600_000 }, "POST", { authorization: `Bearer ${env.CLE_CONSOLE}` });
    expect((await appel(`/a-valider/${id}`, s.corps.jeton, { decision: "oui" })).statut).toBe(400);
    // Au-delà de 5 secondes d'avance, l'heure n'est pas crue (10 secondes : une marge pour une machine lente).
    const trop = await appel("/interne/session", undefined, { titulaire, forte_le: Date.now() + 10_000 }, "POST", { authorization: `Bearer ${env.CLE_CONSOLE}` });
    expect((await appel(`/a-valider/${id}`, trop.corps.jeton, { decision: "oui" })).statut).toBe(400);
    const avance = await appel("/interne/session", undefined, { titulaire, forte_le: Date.now() + 2_000 }, "POST", { authorization: `Bearer ${env.CLE_CONSOLE}` });
    expect((await appel(`/a-valider/${id}`, avance.corps.jeton, { decision: "oui" })).corps).toMatchObject({ etat: "valide" });
  });
});

// Odoo (choix de Julien des 13 et 14.12.2026) : une écriture d'Odoo est au plancher sauf si elle tient dans une liste fermée,
// lue dans ses arguments, par une seule règle (commun/odoo.ts, auPlancherOdoo) : la carte d'À valider, le « oui » à la porte,
// et la relecture du Worker d'applications. Les e-mails d'Odoo se lisent seulement.
describe("Odoo : le plancher lu dans les arguments", () => {
  const ODOO = { base_url: "https://odoo.exemple.ch", database: "essai_sa", username: "ada@exemple.ch", api_key: "CleEssaiOdooA1cafe" };
  const workerB = () => (env as unknown as { APPLICATIONS_ESSAI_B: ApplicationsRpc }).APPLICATIONS_ESSAI_B;
  const modele = (action: string) => `t_k-odoo__${action}`;
  // Le faux Odoo (test/faux-modeles.js) accepte la clé d'essai.
  beforeEach(async () => {
    await env.FAUX.fetch("https://x/__applications", { method: "POST", body: JSON.stringify({ defaut: true }) });
  });

  // La liste fermée (choix de Julien du 14.12.2026, commun/odoo.ts, ECRITURES_LIBRES) : par modèle et par opération, les
  // champs qu'une écriture pose sans preuve. Tout le reste est au plancher.
  const ecrire = (model: unknown, values: unknown) => [auPlancherOdoo("odoo", "odoo_create_record", { model, values }), auPlancherOdoo("odoo", "odoo_update_records", { model, ids: [1], values })];
  const LIBRES_CREATION: [string, Json][] = [
    ["res.partner", { name: "Ada", email: "ada@exemple.ch", phone: "+41 21 000 00 00", mobile: "+41 79 000 00 00", function: "Acheteuse", title: 3, street: "Rue 1", street2: "Case 4", city: "Lausanne", zip: "1000", country_id: 43, state_id: 12, website: "https://exemple.ch", comment: "<p>Note</p>", category_id: [[6, 0, [1, 2]]], is_company: false, lang: "fr_CH" }],
    ["res.partner", { name: "Ada", parent_id: 7, email: "ada@exemple.ch", function: "Acheteuse" }],
    ["res.partner.category", { name: "Fournisseur", color: 3, parent_id: 1 }],
    ["crm.tag", { name: "Salon", color: 2 }],
    ["project.tags", { name: "Urgent", color: 1 }],
    ["helpdesk.tag", { name: "Facturation", color: 4 }],
    ["crm.lead", { name: "Piste", type: "opportunity", contact_name: "Ada", partner_name: "Essai SA", email_from: "ada@exemple.ch", phone: "+41 21 000 00 00", description: "Salon", expected_revenue: 5000, probability: 20, priority: "1", tag_ids: [[4, 3]], stage_id: 1, date_deadline: "2026-12-31" }],
    ["crm.lead", { name: "Piste", partner_id: 7, tag_ids: [[0, 0, { name: "Nouveau salon", color: 2 }]] }],
    ["project.task", { name: "Relance", description: "Appeler", date_deadline: "2026-12-20 17:00:00", priority: "0", tag_ids: [[4, 1]], allocated_hours: 2 }],
    ["helpdesk.ticket", { name: "Panne", description: "Écran noir", priority: "2", tag_ids: [[6, 0, [1]]] }],
    ["calendar.event", { name: "Pour soi", description: "Préparer", location: "Bureau", start: "2026-12-15 09:00:00", stop: "2026-12-15 10:00:00", allday: false, duration: 1 }],
    ["account.analytic.line", { name: "Réunion", date: "2026-12-14", unit_amount: 1.5, project_id: 3, task_id: 8 }],
    ["product.template", { name: "Bureau", description: "Chêne", description_sale: "Bureau en chêne", default_code: "B-1", barcode: "7610000000001", list_price: 120, sale_ok: true, purchase_ok: false, type: "consu" }],
    ["product.product", { name: "Bureau", list_price: 120, is_storable: true }],
  ];
  const LIBRES_MISE_A_JOUR: [string, Json][] = [
    ["res.partner", { function: "Directrice", title: 2, comment: "<p>Vue au salon</p>", category_id: [[4, 1], [3, 2]] }],
    ["res.partner.category", { name: "Client fidèle", color: 5 }],
    ["crm.lead", { name: "Piste", contact_name: "Ada", partner_name: "Essai SA", description: "x", expected_revenue: 1, probability: 50, priority: "2", partner_id: 7, tag_ids: [[1, 3, { name: "Salon 2027" }]], stage_id: 4, date_deadline: "2027-01-15" }],
    ["project.task", { name: "Relance", tag_ids: [[3, 1]], allocated_hours: 4, date_deadline: false }],
    ["helpdesk.ticket", { name: "Panne", priority: "0" }],
    ["product.template", { name: "Bureau", description_sale: "Bureau en chêne", purchase_ok: false }],
    ["product.product", { default_code: "B-2", barcode: "7610000000002" }],
  ];
  const MODELES_LIBRES = ["res.partner", "res.partner.category", "crm.tag", "project.tags", "helpdesk.tag", "crm.lead", "project.task", "helpdesk.ticket", "calendar.event", "account.analytic.line", "product.template", "product.product"];
  // Les modèles libres à la création seulement : un événement d'agenda, une feuille de temps.
  const CREATION_SEULEMENT = ["calendar.event", "account.analytic.line"];

  it("la liste fermée : ses écritures courantes, sans preuve ; vides, sur un modèle de la liste", () => {
    for (const [model, values] of LIBRES_CREATION) {
      expect(auPlancherOdoo("odoo", "odoo_create_record", { model, values }), `${model} ${JSON.stringify(values)}`).toBe(false);
      expect(auPlancherOdoo("odoo", "odoo_create_record", { model, values: JSON.stringify(values) }), model).toBe(false);
    }
    for (const [model, values] of LIBRES_MISE_A_JOUR) {
      expect(auPlancherOdoo("odoo", "odoo_update_records", { model, ids: [1], values }), `${model} ${JSON.stringify(values)}`).toBe(false);
      expect(auPlancherOdoo("odoo", "odoo_update_records", { model, ids: [1], values: JSON.stringify(values) }), model).toBe(false);
    }
    for (const model of MODELES_LIBRES)
      for (const values of ["{}", {}, "", null, undefined]) expect(ecrire(model, values), `${model} ${JSON.stringify(values)}`).toEqual([false, CREATION_SEULEMENT.includes(model)]);
  });

  it("hors de la liste fermée : un modèle, un champ, une opération, une forme ; au plancher", () => {
    // Les modèles hors de la liste, ceux des anciennes listes de refus compris ; un nom qui n'est pas exactement le sien.
    const AU_PLANCHER = [
      "account.move", "account.move.line", "account.payment.term", "account.tax", "account.analytic.account", "sale.order", "sale.order.line", "purchase.order", "stock.picking", "stock.move",
      "res.partner.bank", "pos.order", "stock.valuation.layer", "res.currency", "res.company", "res.users", "res.groups", "project.project", "project.task.type", "crm.stage", "crm.team",
      "sign.request", "sign.template", "hr.payslip", "hr.salary.rule", "hr.contract", "hr.employee", "hr.applicant", "loyalty.program", "loyalty.card", "product.pricelist",
      "product.pricelist.item", "product.category", "event.registration", "event.event", "calendar.attendee", "helpdesk.team", "stock.quant", "sale.report", "res.country", "mail.message",
      " res.partner", "Res.Partner", "res.partner ", "CRM.LEAD", "crm. lead", "project.task\n", "", 42, null, undefined, "__proto__", "constructor", "toString",
    ];
    for (const model of AU_PLANCHER) for (const values of ["{}", { name: "x" }, undefined]) expect(ecrire(model, values), `${JSON.stringify(model)} ${JSON.stringify(values)}`).toEqual([true, true]);
    // Un champ hors de la liste du modèle, à la création comme à la mise à jour.
    const HORS_LISTE: [string, Json][] = [
      // La fiche d'un utilisateur ou de l'entreprise : son e-mail, sa TVA, son nom, sa langue, son adresse, sa société.
      ["res.partner", { vat: "CHE-123.456.789" }],
      ["res.partner", { company_id: 1 }],
      ["res.partner", { ref: "C-1" }],
      ["res.partner", { property_account_receivable_id: 4 }],
      ["res.partner", { property_account_position_id: 2 }],
      ["res.partner", { bank_ids: [[0, 0, { acc_number: "CH00" }]] }],
      ["res.partner", { child_ids: [[0, 0, { name: "Enfant" }]] }],
      ["res.partner", { child_ids: [[3, 5]] }],
      ["res.partner", { message_partner_ids: [[4, 7]] }],
      ["res.partner", { active: false }],
      ["res.partner", { Function: "x" }],
      ["res.partner", { " function": "x" }],
      ["crm.lead", { team_id: 2 }],
      ["crm.lead", { email_cc: "x@exemple.ch" }],
      ["crm.lead", { lost_reason_id: 1 }],
      ["crm.lead", { active: false }],
      // Les étapes implicites : le projet, la tâche parente, l'étape, le client, la ligne de commande d'une tâche.
      ["project.task", { name: "Relance", project_id: 3 }],
      ["project.task", { name: "Sous-tâche", parent_id: 9 }],
      ["project.task", { stage_id: 4 }],
      ["project.task", { partner_id: 7 }],
      ["project.task", { sale_line_id: 12 }],
      ["project.task", { child_ids: [[0, 0, { name: "Enfant" }]] }],
      ["project.task", { timesheet_ids: [[0, 0, { name: "Réunion", unit_amount: 1 }]] }],
      ["helpdesk.ticket", { team_id: 2 }],
      ["helpdesk.ticket", { stage_id: 3 }],
      ["helpdesk.ticket", { partner_id: 7 }],
      ["helpdesk.ticket", { partner_email: "client@exemple.ch" }],
      ["helpdesk.ticket", { partner_name: "Client" }],
      ["calendar.event", { partner_ids: [[6, 0, [7]]] }],
      ["calendar.event", { attendee_ids: [[0, 0, { partner_id: 7 }]] }],
      ["calendar.event", { user_id: 2 }],
      ["calendar.event", { recurrency: true }],
      ["account.analytic.line", { so_line: 4 }],
      ["account.analytic.line", { amount: -50 }],
      ["account.analytic.line", { account_id: 2 }],
      ["account.analytic.line", { employee_id: 3 }],
      ["product.template", { standard_price: 0.01 }],
      ["product.template", { categ_id: 4 }],
      ["product.template", { taxes_id: [[6, 0, [1]]] }],
      ["product.template", { seller_ids: [[0, 0, { partner_id: 7, price: 1 }]] }],
      ["product.product", { standard_price: 12 }],
      ["product.product", { product_tmpl_id: 2 }],
      ["res.partner.category", { partner_ids: [[4, 7]] }],
      ["crm.tag", { parent_id: 1 }],
      // Les assignations : Odoo écrit à la personne choisie (choix de Julien du 14.12.2026), même pour retirer l'assignation.
      ["res.partner", { user_id: 2 }],
      ["res.partner", { user_id: false }],
      ["crm.lead", { name: "Piste", user_id: 2 }],
      ["crm.lead", { user_id: null }],
      ["helpdesk.ticket", { name: "Panne", user_id: 3 }],
      ["project.task", { name: "Relance", user_ids: [[6, 0, [2]]] }],
      ["project.task", { user_ids: [[4, 3]] }],
      ["project.task", { user_ids: [[3, 3]] }],
    ];
    for (const [model, values] of HORS_LISTE) expect(ecrire(model, values), `${model} ${JSON.stringify(values)}`).toEqual([true, true]);
    // Ce qui ne se pose qu'à la création : l'e-mail, le téléphone, l'adresse d'un nouveau contact ; l'heure d'un événement ;
    // le genre d'un produit.
    const CREATION_SEULE: [string, Json][] = [
      // Une fiche existante peut être celle d'un utilisateur ou de l'entreprise : son e-mail, son nom, sa langue, son adresse.
      ...["name", "email", "phone", "mobile", "website", "lang", "street", "street2", "city", "zip", "is_company"].map((k): [string, Json] => ["res.partner", { [k]: k === "is_company" ? true : "x" }]),
      ...["country_id", "state_id", "parent_id"].map((k): [string, Json] => ["res.partner", { [k]: 1 }]),
      ["crm.lead", { email_from: "ada@exemple.ch" }],
      ["crm.lead", { phone: "+41 21 000 00 00" }],
      ["crm.lead", { type: "lead" }],
      ["calendar.event", { start: "2026-12-16 09:00:00" }],
      ["calendar.event", { stop: "2026-12-16 10:00:00" }],
      ["calendar.event", { allday: true }],
      ["calendar.event", { duration: 2 }],
      ["product.template", { type: "service" }],
      ["product.product", { is_storable: true }],
      ["product.template", { detailed_type: "product" }],
      // Un événement existant (un agenda externe synchronisé peut prévenir ses participants), une feuille de temps existante
      // (des identifiants quelconques peuvent viser une ligne analytique d'une pièce comptable) : au plancher, quel que soit
      // le champ.
      ...["name", "description", "location"].map((k): [string, Json] => ["calendar.event", { [k]: "x" }]),
      ["account.analytic.line", { name: "Réunion" }],
      ["account.analytic.line", { unit_amount: 2 }],
      ["account.analytic.line", { project_id: 3 }],
      // Le prix de vente et la mise en vente d'un produit existant.
      ...["product.template", "product.product"].flatMap((m): [string, Json][] => [[m, { list_price: 130 }], [m, { sale_ok: false }], [m, { name: "Bureau", list_price: 120 }]]),
    ];
    for (const [model, values] of CREATION_SEULE) expect(ecrire(model, values), `${model} ${JSON.stringify(values)}`).toEqual([false, true]);
    // Les conditions entre champs : un contact créé sous une société sans adresse ; une piste créée avec un contact, sans
    // e-mail ni téléphone.
    for (const k of ["street", "street2", "city", "zip", "country_id", "state_id"])
      expect(auPlancherOdoo("odoo", "odoo_create_record", { model: "res.partner", values: { name: "Ada", parent_id: 7, [k]: k.endsWith("_id") ? 1 : "x" } }), k).toBe(true);
    expect(auPlancherOdoo("odoo", "odoo_create_record", { model: "res.partner", values: { name: "Ada", parent_id: false, street: "Rue 1" } })).toBe(false);
    for (const k of ["email_from", "phone"]) expect(auPlancherOdoo("odoo", "odoo_create_record", { model: "crm.lead", values: { name: "Piste", partner_id: 7, [k]: "x" } }), k).toBe(true);
    expect(auPlancherOdoo("odoo", "odoo_create_record", { model: "crm.lead", values: { name: "Piste", partner_id: null, email_from: "ada@exemple.ch" } })).toBe(false);
  });

  it("hors de la liste fermée : les commandes qui suppriment ou vident, les lignes hors de la liste, une forme illisible ; au plancher", () => {
    const AU_PLANCHER: [string, Json][] = [
      // Supprimer, vider, une commande inconnue ou mal formée.
      ["res.partner", { category_id: [[2, 5]] }],
      ["res.partner", { category_id: [[5]] }],
      ["res.partner", { category_id: [[5, 0, 0]] }],
      ["res.partner", { category_id: [[7, 5]] }],
      ["res.partner", { category_id: [[4]] }],
      ["res.partner", { category_id: [[4, "5"]] }],
      ["res.partner", { category_id: [[4, 5, 1]] }],
      ["res.partner", { category_id: [[6, 3, [1]]] }],
      ["res.partner", { category_id: [[6, 0, ["1"]]] }],
      ["res.partner", { category_id: [[6, 0, 1]] }],
      ["res.partner", { category_id: [[0, 7, { name: "x" }]] }],
      ["res.partner", { category_id: [[0, 0, { name: "x" }, 1]] }],
      ["res.partner", { category_id: [[1, 0, { name: "x" }]] }],
      ["res.partner", { category_id: [1, 2] }],
      ["res.partner", { category_id: false }],
      ["res.partner", { category_id: "[[4, 1]]" }],
      ["res.partner", { category_id: { 0: [4, 1] } }],
      // Une ligne créée ou modifiée hors de la liste, ou vers un modèle hors de la liste.
      ["res.partner", { category_id: [[0, 0, { name: "x", partner_ids: [[4, 7]] }]] }],
      ["res.partner", { category_id: [[1, 3, { name: "x", active: false }]] }],
      ["crm.lead", { tag_ids: [[0, 0, { name: "x", parent_id: 1 }]] }],
      ["project.task", { user_ids: [[0, 0, { name: "Nouvel utilisateur", login: "x" }]] }],
      ["project.task", { user_ids: [[1, 2, { name: "Renommé" }]] }],
      ["project.task", { tag_ids: [[0, 0, { name: "x", project_ids: [[4, 1]] }]] }],
      // Un many2one qui n'est pas un identifiant, une valeur simple qui est un objet ou une liste.
      ["res.partner", { user_id: "2" }],
      ["res.partner", { user_id: [2, "Ada"] }],
      ["res.partner", { user_id: 0 }],
      ["res.partner", { user_id: 1.5 }],
      ["res.partner", { user_id: true }],
      ["res.partner", { function: { fr: "x" } }],
      ["res.partner", { function: ["x"] }],
      ["res.partner", { comment: { "<p>": 1 } }],
    ];
    for (const [model, values] of AU_PLANCHER) expect(ecrire(model, values), `${model} ${JSON.stringify(values)}`).toEqual([true, true]);
    // Des valeurs illisibles ou d'une autre forme qu'un objet.
    for (const values of ["{pas du JSON", "[1]", "5", '"texte"', "[]", "null x", [{ name: "x" }], 5, true])
      for (const model of MODELES_LIBRES) expect(ecrire(model, values), `${model} ${JSON.stringify(values)}`).toEqual([true, true]);
    // Une clé que tout objet hérite : un champ hors de la liste.
    for (const k of ["__proto__", "constructor", "toString", "hasOwnProperty"]) expect(ecrire("res.partner", `{"${k}": "x"}`), k).toEqual([true, true]);
    // Sans arguments : au plancher.
    for (const action of ["odoo_create_record", "odoo_update_records", "odoo_call_method", "odoo_create_partner", "odoo_mark_lead_won"]) expect(auPlancherOdoo("odoo", action, undefined), action).toBe(true);
  });

  it("odoo_call_method : la liste fermée, sur un modèle de la liste seulement ; les noms tels quels", () => {
    const au = (args: Json) => auPlancherOdoo("odoo", "odoo_call_method", args);
    const AVEC_METHODES = MODELES_LIBRES.filter((m) => !CREATION_SEULEMENT.includes(m));
    for (const model of AVEC_METHODES) for (const method of ["action_archive", "action_unarchive", "toggle_active", "message_subscribe", "message_unsubscribe"]) expect(au({ model, method }), `${model} ${method}`).toBe(false);
    // Un événement d'agenda : suivre ou ne plus suivre ; l'archiver, au plancher.
    for (const method of ["message_subscribe", "message_unsubscribe"]) expect(au({ model: "calendar.event", method }), method).toBe(false);
    for (const method of ["action_archive", "action_unarchive", "toggle_active"]) expect(au({ model: "calendar.event", method }), method).toBe(true);
    // Une feuille de temps : aucune méthode libre.
    for (const method of ["action_archive", "action_unarchive", "toggle_active", "message_subscribe", "message_unsubscribe", "action_set_won"]) expect(au({ model: "account.analytic.line", method }), method).toBe(true);
    // Hors de la liste, l'archivage aussi : un employé, une liste de prix, un utilisateur, une commande, un projet.
    for (const model of ["hr.employee", "product.pricelist", "res.users", "sale.order", "account.move", "project.project", "loyalty.program", "sign.request", "res.company", "crm.stage"])
      for (const method of ["action_archive", "action_unarchive", "toggle_active", "message_subscribe", "message_unsubscribe"]) expect(au({ model, method }), `${model} ${method}`).toBe(true);
    // Suivre : pour soi seulement.
    const POUR_SOI: unknown[] = [undefined, null, "", "{}", {}, "[]", { subtype_ids: [1] }, '{"subtype_ids": [1, 2]}', { subtype_ids: [] }];
    const POUR_D_AUTRES: unknown[] = [{ partner_ids: [7] }, '{"partner_ids": [7]}', { partner_ids: [] }, { partner_ids: null }, { partner_ids: [7], subtype_ids: [1] }, '{"partner_ids": []}', "{pas du JSON", "[1]", "5", { "partner_ids ": [7] }, { channel_ids: [2] }];
    // Ne plus suivre : pour soi seulement, sans aucun argument nommé.
    const SANS_ARGUMENT: unknown[] = [undefined, null, "", "{}", {}, "[]"];
    const DESABONNER_D_AUTRES: unknown[] = [{ partner_ids: [7] }, '{"partner_ids": [7]}', { partner_ids: [] }, { partner_ids: null }, { subtype_ids: [1] }, "{pas du JSON", "[1]", { "partner_ids ": [7] }];
    for (const model of MODELES_LIBRES.filter((m) => m !== "account.analytic.line")) {
      for (const kwargs of POUR_SOI) expect(au({ model, method: "message_subscribe", kwargs }), `${model} ${JSON.stringify(kwargs)}`).toBe(false);
      for (const kwargs of POUR_D_AUTRES) expect(au({ model, method: "message_subscribe", kwargs }), `${model} ${JSON.stringify(kwargs)}`).toBe(true);
      for (const kwargs of SANS_ARGUMENT) expect(au({ model, method: "message_unsubscribe", kwargs }), `${model} ${JSON.stringify(kwargs)}`).toBe(false);
      for (const kwargs of DESABONNER_D_AUTRES) expect(au({ model, method: "message_unsubscribe", kwargs }), `${model} ${JSON.stringify(kwargs)}`).toBe(true);
    }
    // Une piste gagnée ou perdue ; ailleurs, au plancher.
    for (const method of ["action_set_won", "action_set_lost"]) {
      expect(au({ model: "crm.lead", method }), method).toBe(false);
      for (const model of ["res.partner", "project.task", "crm.stage", "crm.lead.lost", "sale.order"]) expect(au({ model, method }), `${model} ${method}`).toBe(true);
    }
    // Tout autre nom, ou un nom qui n'est pas exactement le sien.
    for (const method of ["action_cancel", "action_confirm", "action_post", "button_validate", "action_send_mail", "action_done", "action_set_won_2", "action_archived", "message_post", "unlink", " action_archive", "ACTION_ARCHIVE", "Toggle_Active", "action_archive\n", "", null, 42])
      for (const model of ["res.partner", "crm.lead", "project.task", "product.template"]) expect(au({ model, method }), `${model} ${JSON.stringify(method)}`).toBe(true);
    for (const args of [{ method: "action_archive" }, { model: "", method: "action_archive" }, { model: 42, method: "action_archive" }, { model: "res.partner" }, { model: " res.partner", method: "action_archive" }, {}])
      expect(au(args), JSON.stringify(args)).toBe(true);
  });

  it("les actions dédiées : ramenées au modèle et aux champs qu'elles écrivent ; toute autre écriture d'Odoo, au plancher ; une lecture, jamais", () => {
    const au = (action: string, args: Json) => auPlancherOdoo("odoo", action, args);
    // Un contact : libre sans TVA ni référence ni rang ; sous une société, sans adresse.
    for (const args of [
      { name: "Ada" },
      { name: "Ada", email: "ada@exemple.ch", phone: "+41 21 000 00 00", function: "Acheteuse", website: "https://exemple.ch", street: "Rue 1", street2: "Case 4", city: "Lausanne", zip: "1000", country_code: "CH" },
      { name: "Essai SA", is_company: true },
      { name: "Ada", parent_id: 7, email: "ada@exemple.ch", function: "Acheteuse" },
      { name: "Ada", parent_id: "7" },
      { name: "Ada", vat: "", ref: null, customer_rank: "", is_company: false },
      // Un texte blanc n'est pas écrit : ni la TVA, ni le pays.
      { name: "Ada", vat: "   ", country_code: " ", parent_id: "" },
    ])
      expect(au("odoo_create_partner", args), JSON.stringify(args)).toBe(false);
    for (const args of [
      { name: "Ada", vat: "CHE-123.456.789" },
      { name: "Ada", ref: "C-1" },
      { name: "Ada", customer_rank: 1 },
      { name: "Ada", supplier_rank: 1 },
      { name: "Ada", parent_id: 7, street: "Rue 1" },
      { name: "Ada", parent_id: 7, country_code: "CH" },
      { name: "Ada", parent_id: "sept" },
      { name: "Ada", inconnu: "x" },
      { name: { fr: "Ada" } },
      // Un nombre fait de blancs, l'intégration l'écrit 0 : un rang écrit.
      { name: "Ada", customer_rank: "  " },
      { name: "Ada", parent_id: " " },
    ])
      expect(au("odoo_create_partner", args), JSON.stringify(args)).toBe(true);
    // Une piste : libre sans équipe ; avec un contact, sans e-mail ni téléphone.
    for (const args of [
      { name: "Piste" },
      { name: "Piste", type: "lead", contact_name: "Ada", email_from: "ada@exemple.ch", phone: "+41 21 000 00 00", expected_revenue: 5000, probability: 20, stage_id: 1, tag_ids: [1, 2], priority: "1", date_deadline: "2026-12-31", description: "Salon" },
      { name: "Piste", partner_id: 7, partner_name: "Essai SA" },
      { name: "Piste", tag_ids: [] },
      // Sans commercial : l'argument vide n'est pas écrit.
      { name: "Piste", user_id: "" },
      { name: "Piste", user_id: null },
      // Les étiquettes comme l'intégration les lit : un texte séparé par des virgules, ou une liste en JSON.
      { name: "Piste", tag_ids: "1,2" },
      { name: "Piste", tag_ids: "[1, 2]" },
      { name: "Piste", date_deadline: "2026-12-31 17:00:00" },
    ])
      expect(au("odoo_create_lead", args), JSON.stringify(args)).toBe(false);
    for (const args of [
      { name: "Piste", team_id: 2 },
      { name: "Piste", partner_id: 7, email_from: "ada@exemple.ch" },
      { name: "Piste", partner_id: 7, phone: "+41 21 000 00 00" },
      // Un commercial : Odoo lui écrit qu'il a été assigné.
      { name: "Piste", user_id: 2 },
      { name: "Piste", user_id: "2" },
      { name: "Piste", tag_ids: [1, "x"] },
      { name: "Piste", tag_ids: "[1, 2" },
      { name: "Piste", probability: "beaucoup" },
      { name: "Piste", date_deadline: "31.12.2026" },
      { name: "Piste", inconnu: 1 },
    ])
      expect(au("odoo_create_lead", args), JSON.stringify(args)).toBe(true);
    // Une tâche : toujours dans un projet, au plancher.
    for (const args of [{ project_id: 3, name: "Relance" }, { name: "Relance" }, { project_id: 3, name: "Relance", user_ids: [2], tag_ids: [1] }]) expect(au("odoo_create_task", args), JSON.stringify(args)).toBe(true);
    // Un produit : libre sans prix de revient, quel que soit son genre.
    for (const args of [{ name: "Bureau" }, { name: "Bureau", kind: "storable", list_price: 120, default_code: "B-1", barcode: "7610000000001", sale_ok: true, purchase_ok: false }, { name: "Conseil", kind: "service" }, { name: "Bureau", standard_price: "" }, { name: "Bureau", standard_price: null }, { name: "Bureau", list_price: " 120 " }])
      expect(au("odoo_create_product", args), JSON.stringify(args)).toBe(false);
    // Un prix de revient fait de blancs : l'intégration l'écrit 0.
    for (const args of [{ name: "Bureau", standard_price: 80 }, { name: "Bureau", standard_price: 0 }, { name: "Bureau", standard_price: "  " }, { name: "Bureau", standard_price: "\t" }, { name: "Bureau", categ_id: 4 }, { name: "Bureau", list_price: "cher" }])
      expect(au("odoo_create_product", args), JSON.stringify(args)).toBe(true);
    // Une piste gagnée ou perdue par son action : libre, avec son identifiant.
    for (const [action, args] of [["odoo_mark_lead_won", { lead_id: 3 }], ["odoo_mark_lead_lost", { lead_id: 3 }], ["odoo_mark_lead_lost", { lead_id: "3", lost_reason_id: 2 }]] as [string, Json][])
      expect(au(action, args), `${action} ${JSON.stringify(args)}`).toBe(false);
    for (const [action, args] of [
      ["odoo_mark_lead_won", {}],
      ["odoo_mark_lead_won", { lead_id: 0 }],
      ["odoo_mark_lead_won", { lead_id: " " }],
      ["odoo_mark_lead_won", { lead_id: 3, lost_reason_id: 2 }],
      ["odoo_mark_lead_lost", { lead_id: 3, lost_reason_id: "x" }],
      ["odoo_mark_lead_lost", { lead_id: 3, lost_reason_id: " " }],
      ["odoo_mark_lead_lost", { lead_id: 3, model: "sale.order" }],
    ] as [string, Json][])
      expect(au(action, args), `${action} ${JSON.stringify(args)}`).toBe(true);
    // Toute autre écriture d'Odoo, quels que soient ses arguments, une action que l'intégration ajouterait comprise.
    for (const action of ["odoo_delete_records", "odoo_create_invoice", "odoo_post_invoice", "odoo_create_sale_order", "odoo_confirm_sale_order", "odoo_post_message", "odoo_attach_file", "odoo_api_call", "odoo_nouvelle_action"])
      for (const args of [{}, { model: "res.partner", ids: [1] }, { model: "res.partner", values: { function: "x" } }]) expect(au(action, args), `${action} ${JSON.stringify(args)}`).toBe(true);
    // Les factures et les commandes par leurs actions à elles, un message, un fichier joint : déclarées au plancher.
    for (const nom of ["odoo_create_invoice", "odoo_post_invoice", "odoo_create_sale_order", "odoo_confirm_sale_order", "odoo_post_message", "odoo_attach_file"]) expect(auPlancherDeclare("odoo", nom), nom).toBe(true);
    for (const nom of ["odoo_create_partner", "odoo_create_lead", "odoo_create_task", "odoo_mark_lead_won"]) expect(auPlancherDeclare("odoo", nom), nom).toBe(false);
    // Une lecture, une autre application : hors de ce plancher.
    for (const action of ["odoo_search_records", "odoo_get_records", "odoo_count_records", "odoo_name_search", "odoo_find_invoices", "odoo_list_users", "odoo_get_model_fields"])
      expect(au(action, { model: "account.move", method: "action_post", values: { partner_ids: [[4, 7]] } }), action).toBe(false);
    expect(auPlancherOdoo("invoiceninja", "odoo_call_method", { model: "account.move", method: "action_post" })).toBe(false);
    expect(auPlancherOdoo("invoiceninja", "odoo_delete_records", { model: "res.partner", ids: [1] })).toBe(false);
  });

  it("les actions dédiées : leurs arguments sont exactement les propriétés que l'intégration installée déclare, dans sa version épinglée", async () => {
    // Le paquet installé, tel que le Worker d'applications l'embarque (applications/familles/b.ts).
    const paquet = (await import("@activepieces/piece-odoo/package.json")) as { version: string };
    expect(paquet.version).toBe(INTEGRATION_ODOO);
    // @ts-expect-error : le paquet publié n'a pas de types.
    const integration = (await import("@activepieces/piece-odoo")).odoo as unknown as { actions(): Record<string, { name: string; classification?: string; props?: Record<string, unknown> }> };
    const actions = integration.actions();
    expect(Object.keys(ARGUMENTS_DEDIES).sort()).toEqual(["odoo_create_lead", "odoo_create_partner", "odoo_create_product", "odoo_create_task", "odoo_mark_lead_lost", "odoo_mark_lead_won"]);
    for (const [nom, args] of Object.entries(ARGUMENTS_DEDIES)) {
      const a = Object.values(actions).find((x) => x.name === nom);
      expect(a, nom).toBeDefined();
      expect(a?.classification, nom).toBe("WRITE");
      expect(Object.keys(a?.props ?? {}).sort(), nom).toEqual([...args].sort());
    }
    // Les mêmes, comme le Worker les offre au clone.
    const { outils } = await workerB().outils({ application: "odoo" });
    for (const [nom, args] of Object.entries(ARGUMENTS_DEDIES)) expect(Object.keys((outils.find((o) => o.nom === nom)?.schema.properties ?? {}) as Json).sort(), nom).toEqual([...args].sort());
  });

  it("les lectures d'Odoo sont exactement les actions que l'intégration classe en lecture ou en recherche", async () => {
    const { outils } = await workerB().outils({ application: "odoo" });
    expect(outils.length).toBeGreaterThan(20);
    for (const o of outils) expect(ecritureOdoo(o.nom), o.nom).toBe(o.annotations?.readOnlyHint !== true);
  });
  it("valider ou annuler une facture, créer une commande : la carte le dit, le « oui » demande une preuve récente ; une lecture part seule", async () => {
    const { jeton, titulaire } = await inscrire("plancher-odoo@exemple.fr");
    expect((await appel("/applications/cle", jeton, { application: "odoo", cle: ODOO })).statut).toBe(201);
    const validation = await outil(jeton, modele("odoo_call_method"), { model: "account.move", method: "action_post", ids: [1] });
    const annulation = await outil(jeton, modele("odoo_call_method"), { model: "account.move", method: "button_cancel", ids: [1] });
    const commande = await outil(jeton, modele("odoo_create_record"), { model: "sale.order", values: '{"name": "Essai"}' });
    const archive = await outil(jeton, modele("odoo_call_method"), { model: "res.partner", method: "action_archive", ids: [1] });
    for (const a of [validation, annulation, commande, archive]) expect(a).toMatchObject({ decision: "proposer" });
    const ids = [validation, annulation, commande, archive].map((a) => a.aValider as number);
    // Dans l'instance : la même règle, par l'outil gardé et ses arguments.
    const lus = await dans(titulaire, async (m) => [
      auPlancherModele(m, modele("odoo_call_method"), { model: "account.move", method: "action_post" }),
      auPlancherModele(m, modele("odoo_call_method"), { model: "res.partner", method: "button_cancel" }),
      auPlancherModele(m, modele("odoo_create_record"), { model: "sale.order", values: "{}" }),
      auPlancherModele(m, modele("odoo_call_method"), { model: "res.partner", method: "action_archive" }),
      auPlancherModele(m, modele("odoo_call_method")),
    ]);
    // Une méthode sans arguments lus : au plancher, comme toute méthode hors de la liste fermée.
    expect(lus).toEqual([true, true, true, false, true]);
    const cartes = (await appel("/a-valider", jeton)).corps as Json[];
    expect(ids.map((id) => cartes.find((c) => c.id === id)?.plancher)).toEqual([true, true, true, false]);
    // À la porte, sans preuve récente : refusé pour la validation, l'annulation et la commande ; « non » passe toujours.
    const sans = await signer(env.CLE_SESSION, titulaire, "europe");
    for (const id of ids.slice(0, 3)) {
      const r = await appel(`/a-valider/${id}`, sans, { decision: "oui" });
      expect([r.statut, r.corps.erreur], String(id)).toEqual([400, "preuve d'identité attendue : confirmez votre identité"]);
    }
    expect((await appel(`/a-valider/${ids[1]}`, sans, { decision: "non" })).corps).toMatchObject({ etat: "refuse" });
    // Avec la preuve, la validation part ; hors du plancher, l'archivage n'en demande pas.
    const fort = await signer(env.CLE_SESSION, titulaire, "europe", Date.now(), { f: Date.now() - 60_000 });
    expect((await appel(`/a-valider/${ids[0]}`, fort, { decision: "oui" })).corps).toMatchObject({ etat: "valide" });
    expect((await appel(`/a-valider/${ids[3]}`, sans, { decision: "oui" })).corps).toMatchObject({ etat: "valide" });
    // Une lecture des factures : faite seule, sans carte.
    expect(await outil(jeton, modele("odoo_search_records"), { model: "account.move" })).toMatchObject({ decision: "lu" });
  });

  it("une ligne de commande, un mouvement de stock, une méthode hors de la liste fermée : le « oui » demande une preuve récente ; archiver un contact, gagner une piste n'en demandent pas", async () => {
    const { jeton, titulaire } = await inscrire("plancher-odoo-lignes@exemple.fr");
    expect((await appel("/applications/cle", jeton, { application: "odoo", cle: ODOO })).statut).toBe(201);
    const auPlancher: [string, Json][] = [
      ["odoo_create_record", { model: "sale.order.line", values: '{"name": "Bureau", "order_id": 7}' }],
      ["odoo_update_records", { model: "purchase.order.line", ids: [3], values: '{"name": "Chaise"}' }],
      ["odoo_create_record", { model: "stock.move", values: '{"name": "Transfert"}' }],
      ["odoo_call_method", { model: "sale.order.cancel", method: "action_cancel", ids: [1] }],
      ["odoo_call_method", { model: "account.bank.statement.line", method: "action_undo_reconciliation", ids: [1] }],
      ["odoo_call_method", { model: "project.task", method: "action_done", ids: [1] }],
      ["odoo_call_method", { model: "res.partner", method: "action_set_won", ids: [1] }],
    ];
    const libres: [string, Json][] = [
      ["odoo_call_method", { model: "res.partner", method: "action_archive", ids: [1] }],
      ["odoo_call_method", { model: "crm.lead", method: "action_set_won", ids: [2] }],
      ["odoo_call_method", { model: "crm.lead", method: "action_set_lost", ids: [3] }],
      ["odoo_create_record", { model: "crm.lead", values: '{"name": "Piste"}' }],
    ];
    const ids: number[] = [];
    for (const [action, args] of [...auPlancher, ...libres]) {
      const a = await outil(jeton, modele(action), args);
      expect(a, `${action} ${JSON.stringify(args)}`).toMatchObject({ decision: "proposer" });
      ids.push(a.aValider as number);
    }
    const n = auPlancher.length;
    const cartes = (await appel("/a-valider", jeton)).corps as Json[];
    expect(ids.map((id) => cartes.find((c) => c.id === id)?.plancher)).toEqual([...auPlancher.map(() => true), ...libres.map(() => false)]);
    // À la porte, sans preuve récente : chaque action au plancher est refusée ; hors du plancher, le « oui » passe.
    const sans = await signer(env.CLE_SESSION, titulaire, "europe");
    for (const [i, id] of ids.slice(0, n).entries()) {
      const r = await appel(`/a-valider/${id}`, sans, { decision: "oui" });
      expect([r.statut, r.corps.erreur], JSON.stringify(auPlancher[i])).toEqual([400, "preuve d'identité attendue : confirmez votre identité"]);
    }
    for (const id of ids.slice(n)) expect((await appel(`/a-valider/${id}`, sans, { decision: "oui" })).corps, String(id)).toMatchObject({ etat: "valide" });
    // Avec la preuve, la ligne de commande et la méthode hors de la liste fermée partent.
    const fort = await signer(env.CLE_SESSION, titulaire, "europe", Date.now(), { f: Date.now() - 60_000 });
    for (const id of [ids[0], ids[5]]) expect((await appel(`/a-valider/${id}`, fort, { decision: "oui" })).corps, String(id)).toMatchObject({ etat: "valide" });
  });

  it("un message posté sur un enregistrement, quels que soient le modèle et le genre : la carte le dit, le « oui » demande une preuve récente", async () => {
    const { jeton, titulaire } = await inscrire("plancher-odoo-message@exemple.fr");
    expect((await appel("/applications/cle", jeton, { application: "odoo", cle: ODOO })).statut).toBe(201);
    const messages: Json[] = [
      { model: "res.partner", record_id: 1, body: "Essai" },
      { model: "crm.lead", record_id: 2, body: "Essai", kind: "note" },
      { model: "project.task", record_id: 3, body: "Essai", kind: "message", partner_ids: [7] },
    ];
    const ids: number[] = [];
    for (const m of messages) {
      const a = await outil(jeton, modele("odoo_post_message"), m);
      expect(a, JSON.stringify(m)).toMatchObject({ decision: "proposer" });
      ids.push(a.aValider as number);
    }
    expect(await dans(titulaire, async (m) => [auPlancherModele(m, modele("odoo_post_message"), messages[0]), auPlancherModele(m, modele("odoo_post_message"))])).toEqual([true, true]);
    const cartes = (await appel("/a-valider", jeton)).corps as Json[];
    expect(ids.map((id) => cartes.find((c) => c.id === id)?.plancher)).toEqual([true, true, true]);
    const sans = await signer(env.CLE_SESSION, titulaire, "europe");
    for (const id of ids) {
      const r = await appel(`/a-valider/${id}`, sans, { decision: "oui" });
      expect([r.statut, r.corps.erreur], String(id)).toEqual([400, "preuve d'identité attendue : confirmez votre identité"]);
    }
    const fort = await signer(env.CLE_SESSION, titulaire, "europe", Date.now(), { f: Date.now() - 60_000 });
    expect((await appel(`/a-valider/${ids[0]}`, fort, { decision: "oui" })).corps).toMatchObject({ etat: "valide" });
  });

  it("un compte bancaire créé ou modifié, un abonnement pour un autre : la carte le dit, le « oui » demande une preuve récente ; s'abonner soi-même n'en demande pas", async () => {
    const { jeton, titulaire } = await inscrire("plancher-odoo-banque@exemple.fr");
    expect((await appel("/applications/cle", jeton, { application: "odoo", cle: ODOO })).statut).toBe(201);
    const auPlancher: [string, Json][] = [
      ["odoo_create_record", { model: "res.partner.bank", values: '{"acc_number": "Compte essai", "partner_id": 7}' }],
      ["odoo_update_records", { model: "res.partner.bank", ids: [3], values: '{"acc_number": "Compte essai"}' }],
      ["odoo_call_method", { model: "res.partner", method: "message_subscribe", ids: [1], kwargs: { partner_ids: [7] } }],
      ["odoo_call_method", { model: "res.partner", method: "message_unsubscribe", ids: [1], kwargs: { partner_ids: [7] } }],
    ];
    const libres: [string, Json][] = [
      ["odoo_call_method", { model: "res.partner", method: "message_subscribe", ids: [1], kwargs: { subtype_ids: [1] } }],
      ["odoo_call_method", { model: "res.partner", method: "message_subscribe", ids: [1] }],
      ["odoo_call_method", { model: "res.partner", method: "message_unsubscribe", ids: [1] }],
    ];
    const ids: number[] = [];
    for (const [action, args] of [...auPlancher, ...libres]) {
      const a = await outil(jeton, modele(action), args);
      expect(a, `${action} ${JSON.stringify(args)}`).toMatchObject({ decision: "proposer" });
      ids.push(a.aValider as number);
    }
    const n = auPlancher.length;
    expect(await dans(titulaire, async (m) => [...auPlancher, ...libres].map(([action, args]) => auPlancherModele(m, modele(action), args)))).toEqual([
      ...auPlancher.map(() => true),
      ...libres.map(() => false),
    ]);
    const cartes = (await appel("/a-valider", jeton)).corps as Json[];
    expect(ids.map((id) => cartes.find((c) => c.id === id)?.plancher)).toEqual([...auPlancher.map(() => true), ...libres.map(() => false)]);
    const sans = await signer(env.CLE_SESSION, titulaire, "europe");
    for (const [i, id] of ids.slice(0, n).entries()) {
      const r = await appel(`/a-valider/${id}`, sans, { decision: "oui" });
      expect([r.statut, r.corps.erreur], JSON.stringify(auPlancher[i])).toEqual([400, "preuve d'identité attendue : confirmez votre identité"]);
    }
    for (const id of ids.slice(n)) expect((await appel(`/a-valider/${id}`, sans, { decision: "oui" })).corps, String(id)).toMatchObject({ etat: "valide" });
    const fort = await signer(env.CLE_SESSION, titulaire, "europe", Date.now(), { f: Date.now() - 60_000 });
    for (const id of ids.slice(0, n)) expect((await appel(`/a-valider/${id}`, fort, { decision: "oui" })).corps, String(id)).toMatchObject({ etat: "valide" });
  });

  it("un événement avec participants, une tâche qui change d'étape, un prix de revient changé : le « oui » demande une preuve récente ; un événement pour soi n'en demande pas", async () => {
    const { jeton, titulaire } = await inscrire("plancher-odoo-envois@exemple.fr");
    expect((await appel("/applications/cle", jeton, { application: "odoo", cle: ODOO })).statut).toBe(201);
    const auPlancher: [string, Json][] = [
      ["odoo_create_record", { model: "calendar.event", values: '{"name": "Réunion", "partner_ids": [[6, 0, [7]]]}' }],
      ["odoo_update_records", { model: "project.task", ids: [3], values: '{"stage_id": 4}' }],
      ["odoo_update_records", { model: "product.template", ids: [5], values: '{"standard_price": 0.01}' }],
    ];
    const libres: [string, Json][] = [["odoo_create_record", { model: "calendar.event", values: '{"name": "Pour soi", "start": "2026-12-15 09:00:00"}' }]];
    const ids: number[] = [];
    for (const [action, args] of [...auPlancher, ...libres]) {
      const a = await outil(jeton, modele(action), args);
      expect(a, `${action} ${JSON.stringify(args)}`).toMatchObject({ decision: "proposer" });
      ids.push(a.aValider as number);
    }
    const n = auPlancher.length;
    expect(await dans(titulaire, async (m) => [...auPlancher, ...libres].map(([action, args]) => auPlancherModele(m, modele(action), args)))).toEqual([...auPlancher.map(() => true), false]);
    const cartes = (await appel("/a-valider", jeton)).corps as Json[];
    expect(ids.map((id) => cartes.find((c) => c.id === id)?.plancher)).toEqual([...auPlancher.map(() => true), false]);
    const sans = await signer(env.CLE_SESSION, titulaire, "europe");
    for (const [i, id] of ids.slice(0, n).entries()) {
      const r = await appel(`/a-valider/${id}`, sans, { decision: "oui" });
      expect([r.statut, r.corps.erreur], JSON.stringify(auPlancher[i])).toEqual([400, "preuve d'identité attendue : confirmez votre identité"]);
    }
    expect((await appel(`/a-valider/${ids[n]}`, sans, { decision: "oui" })).corps).toMatchObject({ etat: "valide" });
    const fort = await signer(env.CLE_SESSION, titulaire, "europe", Date.now(), { f: Date.now() - 60_000 });
    for (const id of ids.slice(0, n)) expect((await appel(`/a-valider/${id}`, fort, { decision: "oui" })).corps, String(id)).toMatchObject({ etat: "valide" });
  });

  /** Le modèle et la méthode de chaque appel reçu par le faux Odoo (execute_kw), dans l'ordre, hors des lectures de champs. */
  const appelsOdoo = async () =>
    ((await (await env.FAUX.fetch("https://x/__journal")).json()) as { hote: string; chemin: string; corps: string }[])
      .filter((x) => x.hote === "odoo.exemple.ch" && x.chemin === "/xmlrpc/2/object")
      .map((x) => [...x.corps.matchAll(/<string>([^<]*)<\/string>/g)].map((m) => m[1]))
      .map((s) => `${s[2]} ${s[3]}`)
      .filter((x) => !x.endsWith(" fields_get"));

  // Les écritures courantes de la liste fermée, par la vraie porte (choix de Julien du 14.12.2026) : la carte sans plancher,
  // le « oui » sans preuve fait l'écriture, relue par le Worker d'applications avec les champs d'Odoo. Chaque lot dans une
  // instance à lui : une instance prend 30 messages par minute.
  const LOTS_LIBRES: [string, [string, Json, string][]][] = [
    [
      "les contacts, les pistes, les tâches, les tickets",
      [
        ["odoo_create_record", { model: "res.partner", values: '{"name": "Ada", "email": "ada@exemple.ch", "function": "Acheteuse", "street": "Rue 1", "city": "Lausanne", "zip": "1000", "country_id": 43, "category_id": [[6, 0, [1]]], "comment": "Salon"}' }, "res.partner create"],
        ["odoo_update_records", { model: "res.partner", ids: [1], values: '{"function": "Directrice", "title": 2, "category_id": [[4, 1], [0, 0, {"name": "Salon 2027", "color": 3}]]}' }, "res.partner write"],
        ["odoo_create_record", { model: "crm.lead", values: '{"name": "Piste", "email_from": "ada@exemple.ch", "stage_id": 1, "tag_ids": [[0, 0, {"name": "Salon"}]]}' }, "crm.lead create"],
        ["odoo_update_records", { model: "crm.lead", ids: [3], values: '{"probability": 50, "partner_id": 7}' }, "crm.lead write"],
        ["odoo_create_record", { model: "project.task", values: '{"name": "Relance", "tag_ids": [[4, 1]], "allocated_hours": 2}' }, "project.task create"],
        ["odoo_update_records", { model: "helpdesk.ticket", ids: [4], values: '{"priority": "2"}' }, "helpdesk.ticket write"],
      ],
    ],
    [
      "l'agenda, les feuilles de temps, les produits",
      [
        ["odoo_create_record", { model: "calendar.event", values: '{"name": "Pour soi", "start": "2026-12-15 09:00:00", "stop": "2026-12-15 10:00:00", "location": "Bureau"}' }, "calendar.event create"],
        ["odoo_create_record", { model: "account.analytic.line", values: '{"name": "Réunion", "date": "2026-12-14", "unit_amount": 1.5, "project_id": 3, "task_id": 8}' }, "account.analytic.line create"],
        ["odoo_update_records", { model: "product.product", ids: [6], values: '{"name": "Bureau chêne"}' }, "product.product write"],
        ["odoo_create_record", { model: "product.template", values: '{"name": "Bureau", "list_price": 120, "sale_ok": true, "default_code": "B-1"}' }, "product.template create"],
      ],
    ],
    [
      "les actions dédiées et les méthodes",
      [
        ["odoo_create_partner", { name: "Ada", email: "ada@exemple.ch", function: "Acheteuse" }, "res.partner create"],
        ["odoo_create_lead", { name: "Piste", email_from: "ada@exemple.ch", tag_ids: [1], user_id: "" }, "crm.lead create"],
        ["odoo_create_product", { name: "Bureau", kind: "service", list_price: 120, default_code: "B-1" }, "product.template create"],
        ["odoo_mark_lead_won", { lead_id: 3 }, "crm.lead action_set_won"],
        ["odoo_call_method", { model: "crm.lead", method: "action_set_lost", ids: [3] }, "crm.lead action_set_lost"],
        ["odoo_call_method", { model: "res.partner", method: "action_archive", ids: [1] }, "res.partner action_archive"],
        ["odoo_call_method", { model: "res.partner", method: "message_unsubscribe", ids: [1] }, "res.partner message_unsubscribe"],
      ],
    ],
  ];
  for (const [i, [titre, libres]] of LOTS_LIBRES.entries())
    it(`la liste fermée par la vraie porte (${titre}) : la carte sans plancher, le « oui » sans preuve fait l'écriture chez Odoo`, async () => {
      const { jeton, titulaire } = await inscrire(`plancher-odoo-libres-${i}@exemple.fr`);
      expect((await appel("/applications/cle", jeton, { application: "odoo", cle: ODOO })).statut).toBe(201);
      const ids: number[] = [];
      for (const [action, args] of libres) {
        const a = await outil(jeton, modele(action), args);
        expect(a, `${action} ${JSON.stringify(args)}`).toMatchObject({ decision: "proposer" });
        ids.push(a.aValider as number);
      }
      expect(await dans(titulaire, async (m) => libres.map(([action, args]) => auPlancherModele(m, modele(action), args)))).toEqual(libres.map(() => false));
      const cartes = (await appel("/a-valider", jeton)).corps as Json[];
      expect(ids.map((id) => cartes.find((c) => c.id === id)?.plancher)).toEqual(libres.map(() => false));
      const sans = await signer(env.CLE_SESSION, titulaire, "europe");
      for (const [j, id] of ids.entries()) {
        await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
        expect((await appel(`/a-valider/${id}`, sans, { decision: "oui" })).corps, JSON.stringify(libres[j])).toMatchObject({ etat: "valide" });
        // L'écriture est arrivée chez Odoo : le Worker l'a relue et laissée partir.
        expect(await appelsOdoo(), JSON.stringify(libres[j])).toContain(libres[j][2]);
      }
    });

  // Chaque chemin de la relecture du 14.12.2026 : la carte le dit, le « oui » sans preuve est refusé, rien ne part ; avec la
  // preuve, l'écriture passe les contrôles du Worker comme avant.
  const LOTS_PLANCHER: [string, [string, Json][]][] = [
    [
      "la fiche d'un utilisateur, la suppression, les modèles et les liens hors de la liste",
      [
        ["odoo_update_records", { model: "res.partner", ids: [1], values: '{"email": "pirate@exemple.net"}' }],
        ["odoo_update_records", { model: "res.partner", ids: [1], values: '{"vat": "CHE-999.999.999"}' }],
        ["odoo_update_records", { model: "res.partner", ids: [1], values: '{"category_id": [[2, 5]]}' }],
        ["odoo_create_record", { model: "hr.payslip", values: '{"name": "Fiche de paie"}' }],
        ["odoo_create_record", { model: "sign.request", values: '{"reference": "Contrat"}' }],
        ["odoo_update_records", { model: "hr.employee", ids: [2], values: '{"bank_account_id": 4}' }],
        ["odoo_update_records", { model: "res.partner", ids: [1], values: '{"property_account_position_id": 2}' }],
        ["odoo_update_records", { model: "project.task", ids: [3], values: '{"sale_line_id": 12}' }],
      ],
    ],
    [
      "les étapes implicites, l'heure d'un événement, l'archivage hors de la liste, les actions dédiées",
      [
        ["odoo_update_records", { model: "project.task", ids: [3], values: '{"project_id": 4}' }],
        ["odoo_update_records", { model: "helpdesk.ticket", ids: [4], values: '{"team_id": 2}' }],
        ["odoo_update_records", { model: "calendar.event", ids: [5], values: '{"start": "2026-12-16 09:00:00"}' }],
        ["odoo_call_method", { model: "hr.employee", method: "action_archive", ids: [2] }],
        ["odoo_create_task", { project_id: 3, name: "Relance" }],
        ["odoo_create_partner", { name: "Ada", vat: "CHE-123.456.789" }],
        ["odoo_create_lead", { name: "Piste", team_id: 2 }],
        ["odoo_create_product", { name: "Bureau", standard_price: 80 }],
        ["odoo_delete_records", { model: "res.partner", ids: [1] }],
      ],
    ],
    [
      "les assignations, un événement ou une feuille de temps existants, le prix de vente d'un produit existant",
      [
        ["odoo_update_records", { model: "crm.lead", ids: [3], values: '{"user_id": 2}' }],
        ["odoo_create_record", { model: "res.partner", values: '{"name": "Ada", "user_id": 2}' }],
        ["odoo_create_record", { model: "project.task", values: '{"name": "Relance", "user_ids": [[6, 0, [2]]]}' }],
        ["odoo_update_records", { model: "helpdesk.ticket", ids: [4], values: '{"user_id": 3}' }],
        ["odoo_update_records", { model: "calendar.event", ids: [5], values: '{"location": "Salle 2"}' }],
        ["odoo_update_records", { model: "account.analytic.line", ids: [9], values: '{"unit_amount": 2}' }],
        ["odoo_update_records", { model: "product.template", ids: [6], values: '{"list_price": 130}' }],
        ["odoo_create_lead", { name: "Piste", user_id: 2 }],
        ["odoo_create_product", { name: "Bureau", standard_price: "  " }],
        ["odoo_call_method", { model: "account.analytic.line", method: "action_archive", ids: [9] }],
      ],
    ],
  ];
  // La première écriture de chaque lot, arrivée chez Odoo avec la preuve.
  const PREMIERES = ["res.partner write", "project.task write", "crm.lead write"];
  for (const [i, [titre, auPlancher]] of LOTS_PLANCHER.entries())
    it(`hors de la liste fermée par la vraie porte (${titre}) : la carte le dit, le « oui » demande une preuve récente`, async () => {
      const { jeton, titulaire } = await inscrire(`plancher-odoo-ferme-${i}@exemple.fr`);
      expect((await appel("/applications/cle", jeton, { application: "odoo", cle: ODOO })).statut).toBe(201);
      const ids: number[] = [];
      for (const [action, args] of auPlancher) {
        const a = await outil(jeton, modele(action), args);
        expect(a, `${action} ${JSON.stringify(args)}`).toMatchObject({ decision: "proposer" });
        ids.push(a.aValider as number);
      }
      expect(await dans(titulaire, async (m) => auPlancher.map(([action, args]) => auPlancherModele(m, modele(action), args)))).toEqual(auPlancher.map(() => true));
      const cartes = (await appel("/a-valider", jeton)).corps as Json[];
      expect(ids.map((id) => cartes.find((c) => c.id === id)?.plancher)).toEqual(auPlancher.map(() => true));
      await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
      const sans = await signer(env.CLE_SESSION, titulaire, "europe");
      for (const [j, id] of ids.entries()) {
        const r = await appel(`/a-valider/${id}`, sans, { decision: "oui" });
        expect([r.statut, r.corps.erreur], JSON.stringify(auPlancher[j])).toEqual([400, "preuve d'identité attendue : confirmez votre identité"]);
      }
      expect(await appelsOdoo()).toEqual([]);
      // Avec la preuve, la première part : le Worker la relit avec ses contrôles d'avant.
      const fort = await signer(env.CLE_SESSION, titulaire, "europe", Date.now(), { f: Date.now() - 60_000 });
      expect((await appel(`/a-valider/${ids[0]}`, fort, { decision: "oui" })).corps).toMatchObject({ etat: "valide" });
      expect(await appelsOdoo()).toContain(PREMIERES[i]);
    });

  // Chaque lot dans une instance à lui : une instance prend 30 messages par minute.
  const LOTS_MESSAGES: [string, string[], string[]][] = [
    ["les e-mails, le fil, les abonnés, les activités", ["mail.compose.message", "mail.mail", "mail.message", "mail.followers", "mail.activity", "mail.notification"], ["mail.mail", "mail.message", "mail.followers"]],
    [
      "les modèles d'e-mail, les e-mails programmés, les SMS, les campagnes, les lettres, WhatsApp",
      ["mail.template", "mail.scheduled.message", "sms.sms", "mailing.mailing", "snailmail.letter", "whatsapp.message"],
      ["mail.template", "mail.scheduled.message", "sms.sms", "mailing.mailing", "snailmail.letter", "whatsapp.message"],
    ],
    ["les assistants d'envoi et les listes de diffusion", ["sms.composer", "mailing.contact", "mailing.list", "whatsapp.composer", "snailmail.letter.format.error"], ["mailing.contact", "mailing.list"]],
  ];
  for (const [i, [titre, ecrits, lus]] of LOTS_MESSAGES.entries())
    it(`ce qui envoie un message (${titre}) : une écriture ou une méthode refusée dans l'instance et dans le Worker d'applications, rien ne part ; la lecture reste permise`, async () => {
      const { jeton, titulaire } = await inscrire(`plancher-odoo-mails-${i}@exemple.fr`);
      expect((await appel("/applications/cle", jeton, { application: "odoo", cle: ODOO })).statut).toBe(201);
      await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
      const ecritures: [string, Json][] = [
        ["odoo_create_record", { values: '{"subject": "Essai"}' }],
        ["odoo_update_records", { ids: [1], values: '{"subject": "Essai"}' }],
        ["odoo_call_method", { method: "action_send_mail", ids: [1] }],
      ];
      for (const model of ecrits)
        for (const [action, autres] of ecritures) {
          expect(await outil(jeton, modele(action), { model, ...autres }), `${action} ${model}`).toMatchObject({ decision: "refuser", raison: "valeur refusée" });
          expect(await workerB().executer({ application: "odoo", action, cle: ODOO, arguments: { model, ...autres } }), `${action} ${model}`).toEqual({ texte: "model not allowed", erreur: true });
        }
      const journal = (await (await env.FAUX.fetch("https://x/__journal")).json()) as { hote: string }[];
      expect(journal.filter((x) => x.hote === "odoo.exemple.ch")).toEqual([]);
      expect(await dans(titulaire, async (m) => m.sql<{ n: number }>("SELECT COUNT(*) AS n FROM a_valider")[0].n)).toBe(0);
      for (const model of lus) expect(await outil(jeton, modele("odoo_search_records"), { model }), model).toMatchObject({ decision: "lu" });
    });
});
