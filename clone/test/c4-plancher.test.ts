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
import { auPlancher, genreTiers, lectureComposio, seulementPlusStricte, type OutilGarde } from "../src/titulaire/tiers";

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
