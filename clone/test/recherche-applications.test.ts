// La recherche d'une application par son nom (docs/clone-agent/27-applications-a-cle.md) : le modèle donne l'application
// telle que le titulaire la nomme, la recherche rend l'application et sa voie. Essayés ici : la fonction pure (nom exact,
// casse et accents, point ou espace, id, application à clé, ordre des sources, choix, inconnue, boîtes mail par leur nom,
// voie fermée, texte refusé), puis le chemin réel dans l'instance (carte posée sans appel réseau quand la copie suffit,
// recherche en direct en dernier, voie fermée, choix sans carte).
//
// La copie du catalogue des applications à bouton (commun/applications-bouton.json) part vide : ces essais y ajoutent un
// jeu d'essai le temps d'un essai, puis le retirent.

import { env, runInDurableObject, SELF } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { APPLICATIONS_CLE } from "../commun/applications";
import { APPLICATIONS_BOUTON, chercherApplication, demande, normaliser, texteDeRecherche, type ApplicationBouton, type Sources } from "../commun/recherche-applications";
import { CATALOGUE } from "../commun/tiers";
import { instanceDe } from "../src/porte/instances";
import type { Magasin } from "../src/titulaire/magasin";

type Json = Record<string, any>;

const JEU: ApplicationBouton[] = [
  { slug: "bexio", nom: "Bexio" },
  { slug: "google_sheets", nom: "Google Sheets" },
  { slug: "monday", nom: "Monday" },
  { slug: "hubspot", nom: "HubSpot" },
  { slug: "zeta_crm", nom: "Zeta CRM" },
  { slug: "zetacrm", nom: "Zeta CRM" },
  // Portées ailleurs : jamais une seconde connexion, jamais une boîte mail par cette voie.
  { slug: "notion", nom: "Notion" },
  { slug: "cal", nom: "Cal.com" },
  { slug: "gmail", nom: "Gmail" },
  { slug: "outlook", nom: "Outlook" },
];

const sansCles = (catalogue = CATALOGUE): Sources => ({ catalogue, cles: [], bouton: JEU });
const voie = (texte: unknown, s: Sources) => {
  const t = chercherApplication(texte, s);
  switch (t.voie) {
    case "catalogue":
      return `catalogue:${t.serveur.id}`;
    case "cle":
      return `cle:${t.application.id}`;
    case "bouton":
      return `bouton:${t.application.slug}`;
    case "choix":
      return `choix:${t.choix.join("|")}`;
    default:
      return t.voie;
  }
};

describe("la recherche par nom (fonction pure)", () => {
  it("la forme comparée : minuscules, sans accents, espaces, points, tirets ni « _ »", () => {
    expect(normaliser("Google Sheets")).toBe("googlesheets");
    expect(normaliser("google_sheets")).toBe("googlesheets");
    expect(normaliser("Café-Crème.app")).toBe("cafecremeapp");
  });

  it("le nom exact, la casse et les accents, un point ou une espace", () => {
    const s = sansCles();
    expect(voie("Bexio", s)).toBe("bouton:bexio");
    expect(voie("BEXIO", s)).toBe("bouton:bexio");
    expect(voie("  bexio ", s)).toBe("bouton:bexio");
    expect(voie("Bëxio", s)).toBe("bouton:bexio");
    expect(voie("Google Sheets", s)).toBe("bouton:google_sheets");
    expect(voie("google-sheets", s)).toBe("bouton:google_sheets");
    expect(voie("googlesheets", s)).toBe("bouton:google_sheets");
    expect(voie("monday.com", s)).toBe("bouton:monday");
    expect(voie("Hub Spot", s)).toBe("bouton:hubspot");
  });

  it("un id du catalogue, son nom, son nom court ailleurs, préfixé ou non", () => {
    const s = sansCles();
    expect(voie("notion", s)).toBe("catalogue:notion");
    expect(voie("Notion", s)).toBe("catalogue:notion");
    expect(voie("c-notion", s)).toBe("catalogue:notion");
    expect(voie("calcom", s)).toBe("catalogue:calcom");
    expect(voie("Cal.com", s)).toBe("catalogue:calcom");
    expect(voie("cal", s)).toBe("catalogue:calcom");
    expect(voie("Atlassian", s)).toBe("catalogue:atlassian");
    // Une application à bouton du même nom qu'un serveur du catalogue n'est jamais rendue.
    expect(voie("c-cal", s)).toBe("catalogue:calcom");
  });

  it("une application à clé, par son nom ou par son id, quand le catalogue ne la porte pas", () => {
    const catalogue = CATALOGUE.filter((c) => !["stripe", "notion"].includes(c.id));
    const s: Sources = { catalogue, cles: APPLICATIONS_CLE, bouton: JEU };
    expect(voie("Stripe", s)).toBe("cle:stripe");
    expect(voie("k-stripe", s)).toBe("cle:stripe");
    expect(voie("NOTION", s)).toBe("cle:notion");
  });

  it("l'ordre : le catalogue avant une application à clé du même nom, qui passe avant une application à bouton", () => {
    expect(voie("Notion", { catalogue: CATALOGUE, cles: APPLICATIONS_CLE, bouton: JEU })).toBe("catalogue:notion");
    expect(voie("k-notion", { catalogue: CATALOGUE, cles: APPLICATIONS_CLE, bouton: JEU })).toBe("catalogue:notion");
    expect(voie("Notion", { catalogue: [], cles: APPLICATIONS_CLE, bouton: JEU })).toBe("cle:notion");
    expect(voie("Notion", { catalogue: [], cles: [], bouton: JEU })).toBe("bouton:notion");
  });

  it("plusieurs à égalité : un choix, sans carte ; l'id exact le tranche", () => {
    const s = sansCles();
    expect(voie("Zeta CRM", s)).toBe("choix:Zeta CRM (zeta_crm)|Zeta CRM (zetacrm)");
    expect(voie("zeta_crm", s)).toBe("bouton:zeta_crm");
    expect(voie("c-zetacrm", s)).toBe("bouton:zetacrm");
  });

  it("inconnue, vide, trop longue ou d'une forme étrangère : aucune", () => {
    const s = sansCles();
    for (const texte of ["Inconnue", "", "   ", "...", "a".repeat(61), "../bexio", "bexio/x", "bexio?x=1", "<b>", 42, null]) expect(voie(texte, s)).toBe("aucune");
  });

  it("les boîtes mail et les agendas, par leur nom ou leur nom court : jamais une carte", () => {
    const s = sansCles();
    for (const texte of ["Gmail", "gmail", "c-gmail", "Google Agenda", "Google Calendar", "Google Kalender", "Google Calendario", "Outlook Kalender", "google_calendar", "Outlook", "outlook.com", "Microsoft Outlook"]) expect(voie(texte, s)).toBe("directe");
  });

  it("la voie à bouton fermée : sa copie n'est pas lue", () => {
    expect(voie("Bexio", { catalogue: CATALOGUE, cles: [], bouton: null })).toBe("aucune");
    expect(voie("Notion", { catalogue: CATALOGUE, cles: [], bouton: null })).toBe("catalogue:notion");
  });

  it("le préfixe d'id choisit sa voie : « k- » jamais un bouton, « c- » jamais une clé ; le catalogue passe d'abord", () => {
    const catalogue = CATALOGUE.filter((c) => !["stripe", "notion"].includes(c.id));
    const s: Sources = { catalogue, cles: APPLICATIONS_CLE, bouton: JEU };
    expect(voie("k-hubspot", s)).toBe("aucune");
    expect(voie("c-stripe", s)).toBe("aucune");
    expect(voie("k-stripe", s)).toBe("cle:stripe");
    expect(voie("c-hubspot", s)).toBe("bouton:hubspot");
    expect(voie("c-notion", sansCles())).toBe("catalogue:notion");
    expect(voie("k-notion", { catalogue: CATALOGUE, cles: APPLICATIONS_CLE, bouton: JEU })).toBe("catalogue:notion");
  });

  it("une parenthèse finale est retirée avant la recherche", () => {
    const s = sansCles();
    expect(voie("Bexio (CH)", s)).toBe("bouton:bexio");
    expect(voie("Hub Spot (EU)", s)).toBe("bouton:hubspot");
    expect(voie("Zeta CRM (zeta_crm)", s)).toBe("choix:Zeta CRM (zeta_crm)|Zeta CRM (zetacrm)");
    for (const texte of ["(bexio)", "Bexio (CH", "Bexio (a (b))"]) expect(voie(texte, s), texte).toBe("aucune");
  });

  it("la recherche en direct ne reçoit qu'un texte qui a la tête d'un nom d'application", () => {
    const t = (x: string) => {
      const d = demande(x);
      return d ? texteDeRecherche(d) : "refusée";
    };
    expect(t("Notes")).toBe("notes");
    expect(t("monday.com")).toBe("monday");
    expect(t("Zoho CRM Plus")).toBe("zoho crm plus");
    expect(t("Zoho CRM (EU)")).toBe("zoho crm");
    expect(t("c-notes")).toBe("notes");
    // Plus de trois mots, plus de 40 caractères, une suite de trois chiffres, une application à clé : rien ne part.
    for (const x of ["envoie la facture à Acme", "facture 12345", "client 0791234567", "Zoho CRM Plus Suite", "a".repeat(41), "k-notes"]) expect(t(x), x).toBeNull();
    // Un « @ » n'est pas même une demande.
    expect(t("ada@exemple.ch")).toBe("refusée");
  });

  it("la copie gardée dans le dépôt est lisible, et chaque entrée a un nom court valable", () => {
    for (const a of APPLICATIONS_BOUTON) expect(a.slug).toMatch(/^(?=.{1,40}$)[a-z0-9]+(?:_[a-z0-9]+)*$/);
    // La copie livrée : une application courante s'y trouve par son nom ; une boîte mail et un service du catalogue, jamais.
    const livree: Sources = { catalogue: CATALOGUE, cles: [], bouton: APPLICATIONS_BOUTON };
    expect(voie("HubSpot", livree)).toBe("bouton:hubspot");
    expect(voie("Slack", livree)).toBe("bouton:slack");
    expect(voie("Gmail", livree)).toBe("directe");
    expect(voie("Notion", livree)).toBe("catalogue:notion");
  });
});

// ---------- Le chemin réel, dans l'instance ----------

async function appel(chemin: string, jeton?: string, corps?: unknown) {
  const r = await SELF.fetch(`https://clone.megga.ai${chemin}`, {
    method: corps === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", ...(jeton ? { authorization: `Bearer ${jeton}` } : {}) },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });
  return { statut: r.status, corps: (await r.json()) as any };
}

const inscrire = async (courriel: string) =>
  (await appel("/inscription", undefined, { courriel, prenom: "Camille", pays: "FR", consentements: { traitement: true, comptes: true } })).corps as { jeton: string; titulaire: string };

const message = async (jeton: string, entree: unknown) => (await appel("/messages", jeton, { texte: `OUTIL proposer_connexion ${JSON.stringify(entree)}` })).corps as Json;

const dans = async <T>(titulaire: string, f: (m: Magasin) => Promise<T>) =>
  runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => f((o as unknown as { m: Magasin }).m));

type Ligne = { methode: string; hote: string; chemin: string };
const journal = async () => (await (await env.FAUX.fetch("https://x/__journal")).json()) as Ligne[];
const chezFournisseur = async () => (await journal()).filter((x) => x.hote === "composio.example").map((x) => `${x.methode} ${x.chemin.replace(/^\/api\/v3\.1/, "")}`);

beforeEach(async () => {
  await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
  await env.FAUX.fetch("https://x/__composio", { method: "POST", body: JSON.stringify({ defaut: true }) });
  // Seulement ce que la copie livrée n'a pas déjà : une application en double serait un choix, pas une carte.
  const deja = new Set(APPLICATIONS_BOUTON.map((a) => a.slug));
  APPLICATIONS_BOUTON.push(...JEU.filter((a) => !deja.has(a.slug)));
});
afterEach(() => {
  APPLICATIONS_BOUTON.splice(0, APPLICATIONS_BOUTON.length, ...APPLICATIONS_BOUTON.filter((a) => !JEU.includes(a)));
});

describe("proposer de connecter une application par son nom", () => {
  it("dans la copie : la carte du bouton, son logo, sans aucun appel au fournisseur", async () => {
    const { jeton } = await inscrire("recherche-copie@exemple.fr");
    for (const service of ["Bexio", "bexio", "BEXIO"]) {
      const r = await message(jeton, { service });
      expect(r.actions).toEqual([{ outil: "proposer_connexion", decision: "lu" }]);
      expect(r.cartes).toEqual([{ genre: "connexion", service: "c-bexio", nom: "Bexio", logo: "https://logos.composio.dev/api/bexio", chezApplication: true }]);
    }
    expect((await message(jeton, { service: "monday.com" })).cartes).toEqual([
      { genre: "connexion", service: "c-monday", nom: "Monday", logo: "https://logos.composio.dev/api/monday", chezApplication: true },
    ]);
    expect(await chezFournisseur()).toEqual([]);
  });

  it("un serveur du catalogue par son nom : sa carte, jamais celle du bouton du même nom", async () => {
    const { jeton } = await inscrire("recherche-catalogue@exemple.fr");
    const r = await message(jeton, { service: "Cal.com" });
    expect(r.cartes).toEqual([expect.objectContaining({ service: "calcom", nom: "Cal.com", chezApplication: true })]);
    expect(await chezFournisseur()).toEqual([]);
  });

  it("hors de la copie : la recherche en direct en dernier, comparée de la même façon", async () => {
    const { jeton } = await inscrire("recherche-direct@exemple.fr");
    const r = await message(jeton, { service: "NOTES" });
    expect(r.cartes).toEqual([{ genre: "connexion", service: "c-notes", nom: "Notes", logo: "https://logos.example/notes.png", chezApplication: true }]);
    expect(await chezFournisseur()).toEqual(["GET /toolkits"]);
    // La demande relue part encodée dans la recherche, jamais le texte du modèle tel quel.
    const q = new URLSearchParams(((await journal()).find((x) => x.hote === "composio.example") as Ligne & { q: string }).q);
    expect(q.get("search")).toBe("notes");
  });

  it("plusieurs à égalité : aucune carte, et la courte liste rendue au modèle", async () => {
    const { jeton, titulaire } = await inscrire("recherche-choix@exemple.fr");
    const r = await message(jeton, { service: "Zeta CRM" });
    expect(r.actions).toEqual([{ outil: "proposer_connexion", decision: "lu" }]);
    expect(r.cartes).toBeUndefined();
    const texte = await dans(titulaire, async (m) => (await import("../src/titulaire/tiers")).proposerConnexion(m, "Zeta CRM"));
    expect(texte).toBe("Several apps match: Zeta CRM (zeta_crm); Zeta CRM (zetacrm). Ask the user which one, then call proposer_connexion again with its id.");
    expect(await chezFournisseur()).toEqual([]);
  });

  it("une inconnue est refusée ; un texte d'une forme étrangère ne part nulle part", async () => {
    const { jeton } = await inscrire("recherche-inconnue@exemple.fr");
    const r = await message(jeton, { service: "Inconnue" });
    expect(r.actions[0]).toMatchObject({ outil: "proposer_connexion", decision: "refuser" });
    expect(r.cartes).toBeUndefined();
    expect(await chezFournisseur()).toEqual(["GET /toolkits"]);
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    for (const service of ["../bexio", "bexio?x=1", "<script>"]) expect((await message(jeton, { service })).cartes).toBeUndefined();
    expect(await chezFournisseur()).toEqual([]);
  });

  it("un texte qui n'a pas la tête d'un nom d'application ne part pas chez le fournisseur ; « k- » ne pose jamais la carte d'un bouton", async () => {
    const { jeton } = await inscrire("recherche-tete@exemple.fr");
    for (const service of ["facture du client 12345", "envoie la facture à Acme SA", "k-inconnue"]) {
      const r = await message(jeton, { service });
      expect(r.actions[0], service).toMatchObject({ outil: "proposer_connexion", decision: "refuser" });
      expect(r.cartes, service).toBeUndefined();
    }
    expect((await message(jeton, { service: "k-hubspot" })).cartes).toBeUndefined();
    expect(await chezFournisseur()).toEqual([]);
    // Un nom suivi d'une parenthèse : la carte de l'application, sans appel.
    expect((await message(jeton, { service: "Bexio (CH)" })).cartes).toEqual([expect.objectContaining({ service: "c-bexio", nom: "Bexio" })]);
    expect(await chezFournisseur()).toEqual([]);
  });

  it("les boîtes mail et les agendas par leur nom : jamais une carte, jamais le fournisseur", async () => {
    const { jeton, titulaire } = await inscrire("recherche-directe@exemple.fr");
    for (const service of ["Gmail", "Google Agenda", "Outlook", "Microsoft Outlook"]) expect((await message(jeton, { service })).cartes).toBeUndefined();
    expect(await dans(titulaire, async (m) => (await import("../src/titulaire/tiers")).proposerConnexion(m, "Google Agenda"))).toBe(
      "Email and calendar accounts are connected directly by the user in their accounts, not here.",
    );
    expect(await chezFournisseur()).toEqual([]);
  });

  it("la voie à bouton fermée à ce titulaire : ni la copie, ni la recherche en direct", async () => {
    const { jeton, titulaire } = await inscrire("recherche-fermee@exemple.fr");
    const regler = (valeur: string) =>
      dans(titulaire, async (m) => {
        (m.env as { COMPOSIO?: string }).COMPOSIO = valeur;
      });
    await regler("ferme");
    try {
      const r = await message(jeton, { service: "Bexio" });
      expect(r.actions[0]).toMatchObject({ outil: "proposer_connexion", decision: "refuser" });
      expect(r.cartes).toBeUndefined();
      expect((await message(jeton, { service: "Notion" })).cartes).toEqual([expect.objectContaining({ service: "notion" })]);
      expect(await chezFournisseur()).toEqual([]);
    } finally {
      await regler("ouvert");
    }
  });

  it("la description dit au modèle qu'il peut donner le nom tel que le titulaire le dit", async () => {
    const { titulaire } = await inscrire("recherche-description@exemple.fr");
    const d = await dans(titulaire, async (m) => (await import("../src/titulaire/tiers")).proposeur(m)?.description ?? "");
    expect(d).toContain("Pass the app's id, or its name as the user says it.");
  });
});
