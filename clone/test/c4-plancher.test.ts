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
import { auPlancherOdoo } from "../commun/odoo";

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

// Odoo (choix de Julien du 13.12.2026) : le plancher d'odoo_call_method, odoo_create_record et odoo_update_records se lit dans
// leurs arguments, par une seule règle (commun/odoo.ts, auPlancherOdoo) : la carte d'À valider, le « oui » à la porte. Les
// e-mails d'Odoo se lisent seulement.
describe("Odoo : le plancher lu dans les arguments", () => {
  const ODOO = { base_url: "https://odoo.exemple.ch", database: "essai_sa", username: "ada@exemple.ch", api_key: "CleEssaiOdooA1cafe" };
  const workerB = () => (env as unknown as { APPLICATIONS_ESSAI_B: ApplicationsRpc }).APPLICATIONS_ESSAI_B;
  const modele = (action: string) => `t_k-odoo__${action}`;
  // Le faux Odoo (test/faux-modeles.js) accepte la clé d'essai.
  beforeEach(async () => {
    await env.FAUX.fetch("https://x/__applications", { method: "POST", body: JSON.stringify({ defaut: true }) });
  });

  it("la règle : la comptabilité, les commandes, le stock, avec leurs lignes ; toute méthode hors d'une liste fermée ; jamais une lecture", () => {
    const au = (action: string, args: Json) => auPlancherOdoo("odoo", action, args);
    const AU_PLANCHER = [
      "account.move", "account.move.line", "account.move.reversal", "account.partial.reconcile", "account.bank.statement.line", "account.payment.term", "account.tax", "account.moves", "account.analytic.account", "account.analytic.plan", "account.analytic.lines",
      "sale.order", "sale.order.line", "sale.order.cancel", "sale.order.template", "purchase.order", "purchase.order.line",
      "stock.picking", "stock.picking.type", "stock.move", "stock.move.line", "stock.return.picking", "stock.return.picking.line",
      "res.partner.bank", "Res.Partner.Bank ",
      "pos.order", "pos.order.line", "pos.payment", "pos.session", "POS.Order ", "stock.valuation.layer", "stock.valuation.layer.revaluation", "res.currency", "res.currency.rate", "Res.Currency.Rate ", "res.company", " RES.COMPANY",
      " Account.Move ", "SALE.ORDER", "account. move", "Sale.Order.Line",
    ];
    for (const model of AU_PLANCHER) {
      expect(au("odoo_create_record", { model, values: "{}" }), model).toBe(true);
      expect(au("odoo_update_records", { model, ids: [1], values: "{}" }), model).toBe(true);
      for (const method of ["action_archive", "toggle_active", "message_subscribe", "action_set_won"]) expect(au("odoo_call_method", { model, method }), `${model} ${method}`).toBe(true);
    }
    // Hors des modèles au plancher : les contacts, le CRM, les projets, les produits s'écrivent sans preuve.
    const LIBRES = ["res.partner", "crm.lead", "project.project", "project.task", "product.template", "product.product", "sale.report", "stock.quant", "stock.valuation", "post.office", "position.x", "res.country", "res.partner.industry", "accounting.note", "purchase.requisition", "account.analytic.line", " Account.Analytic.Line"];
    for (const model of LIBRES) {
      expect(au("odoo_create_record", { model, values: "{}" }), model).toBe(false);
      expect(au("odoo_update_records", { model, ids: [1], values: "{}" }), model).toBe(false);
    }
    // odoo_call_method : au plancher quel que soit le modèle, sauf la liste fermée, hors des modèles au plancher.
    for (const model of LIBRES)
      for (const method of ["action_archive", "action_unarchive", "toggle_active", "message_subscribe", "message_unsubscribe", " ACTION_ARCHIVE", "Toggle_Active\n"])
        expect(au("odoo_call_method", { model, method }), `${model} ${method}`).toBe(false);
    // Suivre : hors du plancher pour soi, sans autre argument nommé que subtype_ids ; avec partner_ids, quelle qu'en soit la
    // valeur, ou des arguments illisibles, au plancher. Ne plus suivre reste hors du plancher.
    const POUR_SOI: unknown[] = [undefined, null, "", "{}", {}, "[]", { subtype_ids: [1] }, '{"subtype_ids": [1, 2]}', { subtype_ids: [] }];
    const POUR_D_AUTRES: unknown[] = [{ partner_ids: [7] }, '{"partner_ids": [7]}', { partner_ids: [] }, { partner_ids: null }, { partner_ids: [7], subtype_ids: [1] }, '{"partner_ids": []}', "{pas du JSON", "[1]", "5", { "partner_ids ": [7] }, { channel_ids: [2] }];
    for (const model of LIBRES) {
      for (const kwargs of POUR_SOI) expect(au("odoo_call_method", { model, method: "message_subscribe", kwargs }), `${model} ${JSON.stringify(kwargs)}`).toBe(false);
      for (const kwargs of POUR_D_AUTRES) expect(au("odoo_call_method", { model, method: "message_subscribe", kwargs }), `${model} ${JSON.stringify(kwargs)}`).toBe(true);
      expect(au("odoo_call_method", { model, method: " Message_Subscribe ", kwargs: { partner_ids: [7] } }), model).toBe(true);
      expect(au("odoo_call_method", { model, method: "message_unsubscribe", kwargs: { partner_ids: [7] } }), model).toBe(false);
    }
    for (const method of ["action_set_won", "action_set_lost", " Action_Set_Won "]) {
      expect(au("odoo_call_method", { model: "crm.lead", method }), method).toBe(false);
      for (const model of ["res.partner", "project.task", "crm.stage", "crm.lead.lost", "sale.order"]) expect(au("odoo_call_method", { model, method }), `${model} ${method}`).toBe(true);
    }
    for (const method of ["action_cancel", "action_confirm", "action_post", "button_validate", "action_send_mail", "action_done", "action_set_won_2", "action_archived", "message_post", "", null, 42])
      for (const model of ["res.partner", "crm.lead", "project.task", "product.template"]) expect(au("odoo_call_method", { model, method }), `${model} ${JSON.stringify(method)}`).toBe(true);
    for (const args of [{ method: "action_archive" }, { model: "", method: "action_archive" }, { model: 42, method: "action_archive" }, { model: "res.partner" }, {}])
      expect(au("odoo_call_method", args), JSON.stringify(args)).toBe(true);
    expect(auPlancherOdoo("odoo", "odoo_call_method", undefined)).toBe(true);
    expect(auPlancherOdoo("odoo", "odoo_create_record", undefined)).toBe(false);
    // Une lecture, une autre application : hors de ce plancher.
    for (const action of ["odoo_search_records", "odoo_get_records", "odoo_count_records", "odoo_name_search"]) expect(au(action, { model: "account.move", method: "action_post" }), action).toBe(false);
    expect(auPlancherOdoo("invoiceninja", "odoo_call_method", { model: "account.move", method: "action_post" })).toBe(false);
    // Les factures et les commandes par leurs actions à elles : déclarées au plancher.
    // Et un message posté sur un enregistrement, quels que soient le modèle et le genre, et un fichier joint.
    for (const nom of ["odoo_create_invoice", "odoo_post_invoice", "odoo_create_sale_order", "odoo_confirm_sale_order", "odoo_post_message", "odoo_attach_file"]) expect(auPlancherDeclare("odoo", nom), nom).toBe(true);
    for (const nom of ["odoo_create_partner", "odoo_create_lead", "odoo_create_task", "odoo_mark_lead_won"]) expect(auPlancherDeclare("odoo", nom), nom).toBe(false);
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
    ];
    const libres: [string, Json][] = [
      ["odoo_call_method", { model: "res.partner", method: "message_subscribe", ids: [1], kwargs: { subtype_ids: [1] } }],
      ["odoo_call_method", { model: "res.partner", method: "message_subscribe", ids: [1] }],
      ["odoo_call_method", { model: "res.partner", method: "message_unsubscribe", ids: [1], kwargs: { partner_ids: [7] } }],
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

  it("la règle : les participants d'un événement, tout participant, l'étape d'une tâche ou d'un ticket ; sans eux, libre ; illisible, au plancher", () => {
    const ecrire = (model: string, values: unknown) => [auPlancherOdoo("odoo", "odoo_create_record", { model, values }), auPlancherOdoo("odoo", "odoo_update_records", { model, ids: [1], values })];
    const EVENEMENTS = ["calendar.event", "Calendar.Event", " calendar.event ", "CALENDAR. EVENT"];
    for (const model of EVENEMENTS) {
      for (const values of ['{"name": "Réunion", "partner_ids": [[6, 0, [7]]]}', { attendee_ids: [[0, 0, { partner_id: 7 }]] }, { partner_ids: [] }, { partner_ids: false }, { " Partner_IDS": [[4, 7]] }, "{pas du JSON", "[1]", "5", '"texte"'])
        expect(ecrire(model, values), `${model} ${JSON.stringify(values)}`).toEqual([true, true]);
      for (const values of ['{"name": "Pour soi", "start": "2026-12-15 09:00:00"}', { name: "Pour soi", user_id: 2 }, "{}", {}, "", null, undefined])
        expect(ecrire(model, values), `${model} ${JSON.stringify(values)}`).toEqual([false, false]);
    }
    for (const model of ["calendar.attendee", "Calendar.Attendee", " calendar.attendee"])
      for (const values of ['{"state": "accepted"}', "{}", "", undefined, "{pas du JSON"]) expect(ecrire(model, values), `${model} ${JSON.stringify(values)}`).toEqual([true, true]);
    for (const model of ["project.task", "Project.Task", "helpdesk.ticket", " HELPDESK.TICKET "]) {
      for (const values of ['{"stage_id": 3}', { name: "Relance", stage_id: 3 }, { stage_id: false }, { Stage_Id: 3 }, "{pas du JSON", "[]"]) expect(ecrire(model, values), `${model} ${JSON.stringify(values)}`).toEqual([true, true]);
      for (const values of ['{"name": "Relance"}', { name: "Relance", user_ids: [[4, 2]] }, "{}", "", undefined]) expect(ecrire(model, values), `${model} ${JSON.stringify(values)}`).toEqual([false, false]);
    }
    // Le prix de revient, la catégorie d'un produit, la méthode de coût et la valorisation d'une catégorie.
    for (const model of ["product.template", "Product.Product", " product.template "]) {
      for (const values of ['{"standard_price": 0.01}', { name: "Bureau", categ_id: 4 }, { Standard_Price: 12 }, "{pas du JSON"]) expect(ecrire(model, values), `${model} ${JSON.stringify(values)}`).toEqual([true, true]);
      for (const values of ['{"name": "Bureau", "list_price": 120}', { taxes_id: [[6, 0, [1]]] }, "{}", undefined]) expect(ecrire(model, values), `${model} ${JSON.stringify(values)}`).toEqual([false, false]);
    }
    for (const values of [{ property_cost_method: "fifo" }, '{"property_valuation": "real_time"}']) expect(ecrire("product.category", values), JSON.stringify(values)).toEqual([true, true]);
    expect(ecrire("product.category", { name: "Mobilier" })).toEqual([false, false]);
    // Sur un autre modèle, ces champs ne disent rien ; une lecture n'est jamais au plancher.
    for (const model of ["res.partner", "crm.lead", "project.project", "calendar.event.type", "helpdesk.stage", "product.pricelist"])
      expect(ecrire(model, { stage_id: 3, partner_ids: [[4, 7]], attendee_ids: [], standard_price: 1, categ_id: 2, property_valuation: "real_time" }), model).toEqual([false, false]);
    expect(auPlancherOdoo("odoo", "odoo_search_records", { model: "calendar.event", values: '{"partner_ids": [[4, 7]]}' })).toBe(false);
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
