// Connecter une application depuis la conversation : le clone propose de connecter le service dont la demande a besoin,
// par une carte gardée avec sa réponse (le titulaire se connecte lui-même, par le même lien que Mes comptes) ; une
// connexion perdue pendant un message pose aussi sa carte, pour la refaire sur place. Rien ne sort d'ici à la proposition.

import { env, runInDurableObject, SELF } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import type { Magasin } from "../src/titulaire/magasin";

type Json = Record<string, any>;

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

const message = async (jeton: string, nom: string, entree: unknown) => (await appel("/messages", jeton, { texte: `OUTIL ${nom} ${JSON.stringify(entree)}` })).corps as Json;

/** Les cartes de la dernière réponse du clone dans l'app, telles que l'app les lit (l'ouverture de l'accueil a son canal). */
const cartes = async (jeton: string) => ((await appel("/conversation", jeton)).corps as Json[]).filter((e) => e.auteur === "clone" && e.canal === "app").at(-1)?.cartes;

const dans = async <T>(titulaire: string, f: (m: Magasin) => Promise<T>) =>
  runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => f((o as unknown as { m: Magasin }).m));

type Ligne = { methode: string; hote: string; chemin: string; corps: string; q: string };
const journal = async () => (await (await env.FAUX.fetch("https://x/__journal")).json()) as Ligne[];
const regler = (d: Json) => env.FAUX.fetch("https://x/__composio", { method: "POST", body: JSON.stringify(d) });

beforeEach(async () => {
  await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
  await regler({ defaut: true });
});
afterEach(async () => {
  await regler({ defaut: true });
});

describe("le clone propose de connecter une application", () => {
  it("un service du catalogue : sa carte avec la réponse, son logo officiel ; rien ne part chez l'éditeur", async () => {
    const { jeton } = await inscrire("connexion-catalogue@exemple.fr");
    const r = await message(jeton, "proposer_connexion", { service: "notion" });
    expect(r.actions).toEqual([{ outil: "proposer_connexion", decision: "lu" }]);
    const attendue = [{ genre: "connexion", service: "notion", nom: "Notion", logo: "/logos/notion.svg", chezApplication: true }];
    expect(r.cartes).toEqual(attendue);
    expect(await cartes(jeton)).toEqual(attendue);
    // Proposer n'ouvre aucune connexion : ni l'éditeur, ni Composio.
    expect((await journal()).every((x) => x.chemin === "/v1/messages" || x.chemin.endsWith("/chat/completions"))).toBe(true);
  });

  it("un service sans logo connu n'en a pas ; un service déjà branché : pas de carte, le modèle l'ouvre", async () => {
    const { jeton } = await inscrire("connexion-deja@exemple.fr");
    expect((await message(jeton, "proposer_connexion", { service: "essai" })).cartes).toEqual([{ genre: "connexion", service: "essai", nom: "Notes d'essai" }]);
    // Le serveur d'essai sans connexion se branche tout de suite.
    expect((await appel("/outils", jeton, { id: "essai" })).statut).toBe(201);
    const r = await message(jeton, "proposer_connexion", { service: "essai" });
    expect(r.cartes).toBeUndefined();
    expect(await cartes(jeton)).toBeUndefined();
  });

  it("une application de Composio : son vrai nom relu chez Composio, jamais son logo à lui (sous-lot 26.1) ; une inconnue est refusée", async () => {
    const { jeton } = await inscrire("connexion-composio@exemple.fr");
    // « notes » n'a pas de logo copié sur notre domaine : la carte montre l'initiale.
    expect((await message(jeton, "proposer_connexion", { service: "notes" })).cartes).toEqual([{ genre: "connexion", service: "c-notes", nom: "Notes", chezApplication: true }]);
    // Seulement une recherche dans le catalogue : aucun lien de connexion ouvert.
    const chez = (await journal()).filter((x) => x.hote === "composio.example");
    expect(chez.map((x) => `${x.methode} ${x.chemin.replace(/^\/api\/v3\.1/, "")}`)).toEqual(["GET /toolkits"]);
    const r = await message(jeton, "proposer_connexion", { service: "inconnue" });
    expect(r.actions[0]).toMatchObject({ outil: "proposer_connexion", decision: "refuser" });
    expect(r.cartes).toBeUndefined();
    expect((await message(jeton, "proposer_connexion", { service: "../notes" })).cartes).toBeUndefined();
  });

  it("un service en pause : sa carte, pour accepter sa nouvelle liste ; un service du catalogue par son nom chez Composio", async () => {
    const { jeton, titulaire } = await inscrire("connexion-pause@exemple.fr");
    expect((await appel("/outils", jeton, { id: "essai" })).statut).toBe(201);
    await dans(titulaire, async (m) => m.sql("UPDATE serveurs SET etat = 'pause' WHERE id = 'essai'"));
    expect((await message(jeton, "proposer_connexion", { service: "essai" })).cartes).toEqual([{ genre: "connexion", service: "essai", nom: "Notes d'essai" }]);
    // Notion par son nom chez Composio, ou préfixé : toujours la carte du catalogue, jamais une seconde connexion par Composio.
    for (const service of ["c-notion", "cal"]) {
      const r = await message(jeton, "proposer_connexion", { service });
      expect(r.cartes?.[0]).toMatchObject({ genre: "connexion", service: service === "cal" ? "calcom" : "notion", chezApplication: true });
    }
    expect((await journal()).some((x) => x.hote === "composio.example")).toBe(false);
  });

  it("une boîte mail ou un agenda : jamais par cette carte, ni par Composio", async () => {
    const { jeton } = await inscrire("connexion-directe@exemple.fr");
    for (const service of ["gmail", "c-gmail", "googlecalendar", "outlook"]) expect((await message(jeton, "proposer_connexion", { service })).cartes).toBeUndefined();
    expect((await journal()).some((x) => x.hote === "composio.example")).toBe(false);
  });

  it("sur WhatsApp, l'outil n'est pas offert : aucune carte n'y serait vue", async () => {
    const { titulaire } = await inscrire("connexion-whatsapp@exemple.fr");
    const r = await runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) =>
      (o as unknown as { message: (t: string, c: string) => Promise<Json> }).message('OUTIL proposer_connexion {"service":"notion"}', "whatsapp"),
    );
    expect(r.cartes).toBeUndefined();
    const offerts = (await journal()).filter((x) => x.chemin === "/v1/messages").flatMap((x) => (JSON.parse(x.corps).tools ?? []).map((o: Json) => o.name));
    expect(offerts).not.toContain("proposer_connexion");
  });

  it("niveau strict : l'outil n'est pas offert, aucune carte", async () => {
    const { jeton, titulaire } = await inscrire("connexion-strict@exemple.fr");
    await dans(titulaire, async (m) => {
      const { lireConfig } = await import("../commun/config");
      const c = m.config();
      m.poserConfig(lireConfig({ ...c, clone: { ...c.clone, niveau: "strict" } }));
    });
    const r = await message(jeton, "proposer_connexion", { service: "notion" });
    expect(r.cartes).toBeUndefined();
    expect(await cartes(jeton)).toBeUndefined();
    // En strict, le modèle est un modèle maison : appelé sans l'outil ; et l'outil lui-même refuse, s'il était appelé.
    const j = await journal();
    expect(j.some((x) => x.chemin.endsWith("/chat/completions"))).toBe(true);
    const offerts = j.flatMap((x) => { try { return (JSON.parse(x.corps).tools ?? []) as Json[]; } catch { return []; } }).map((o) => o.name ?? o.function?.name);
    expect(offerts).not.toContain("proposer_connexion");
    const erreur = await dans(titulaire, async (m) => (await import("../src/titulaire/faire")).faire(m, "proposer_connexion", { service: "notion" }).then(() => "", (e: Error) => e.message));
    expect(erreur).toBe("not available at the Strict level");
  });
});

describe("une connexion perdue pendant un message", () => {
  it("le compte n'est plus actif chez Composio : la carte pour la refaire arrive avec la réponse", async () => {
    const { jeton } = await inscrire("connexion-perdue@exemple.fr");
    const r = await appel("/applications", jeton, { slug: "notes" });
    const compte = new URL(r.corps.url).pathname.split("ln_")[1];
    const etat = new URLSearchParams(JSON.parse((await journal()).filter((x) => x.chemin.endsWith("/connected_accounts/link")).at(-1)!.corps).callback_url.split("?")[1]).get("application")!;
    expect((await appel("/applications/retour", jeton, { etat, compte, statut: "success" })).statut).toBe(201);
    await regler({ inactif: true });
    await message(jeton, "t_c-notes__NOTES_LIRE", { requete: "pain" });
    // Le nom gardé au branchement ; pas de logo connu pour une application de Composio hors du catalogue de MEGGA.
    expect(await cartes(jeton)).toEqual([{ genre: "connexion", service: "c-notes", nom: "Notes", chezApplication: true }]);
    expect(((await appel("/outils", jeton)).corps as Json[]).find((x) => x.id === "c-notes")).toMatchObject({ etat: "a_rebrancher" });
  });
});
