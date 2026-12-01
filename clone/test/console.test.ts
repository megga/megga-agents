// La console et la porte (C1.4b) : les comptes des titulaires vivent dans la console (mot de passe, double
// authentification) ; la porte fait naître le titulaire et lui ouvre une session sur la demande de la console seule.

import { env, runInDurableObject, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import porte from "../src/index";
import { instanceDe } from "../src/porte/instances";

const JETON = "jeton-de-la-console-des-essais-32-caracteres-au-moins";
const corps = (courriel: string) => ({ courriel, prenom: "Ana", pays: "FR", consentements: { traitement: true, comptes: true } });

const interne = (chemin: string, c: unknown, jeton: string | null = JETON) =>
  SELF.fetch(`https://clone.megga.ai${chemin}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(jeton ? { authorization: `Bearer ${jeton}` } : {}) },
    body: JSON.stringify(c),
  });

describe("la console seule fait naître un titulaire", () => {
  it("sans le jeton de la console : 401, rien n'est créé", async () => {
    for (const jeton of [null, "mauvais", "admin-essai", `${JETON}x`]) {
      expect((await interne("/interne/titulaires", corps("refus@exemple.fr"), jeton)).status).toBe(401);
      expect((await interne("/interne/session", { titulaire: "t_x" }, jeton)).status).toBe(401);
    }
    expect(await env.ANNUAIRE.prepare("SELECT COUNT(*) AS n FROM titulaires").first("n")).toBe(0);
  });

  it("la naissance ne rend pas de session ; la session se demande ensuite, et ouvre l'instance", async () => {
    const r = await interne("/interne/titulaires", corps("console@exemple.fr"));
    expect(r.status).toBe(201);
    const n = (await r.json()) as { titulaire: string; zone: string; jeton?: string };
    expect(n.zone).toBe("europe");
    expect(n.jeton).toBeUndefined();
    const s = (await (await interne("/interne/session", { titulaire: n.titulaire })).json()) as { jeton: string };
    const moi = await SELF.fetch("https://clone.megga.ai/moi", { headers: { authorization: `Bearer ${s.jeton}` } });
    expect(((await moi.json()) as { titulaire: string }).titulaire).toBe(n.titulaire);
    expect((await interne("/interne/session", { titulaire: "t_inconnu" })).status).toBe(404);
    // Le même courriel, rejoué par la console : le même titulaire (une réponse perdue ne laisse pas d'orphelin).
    expect(((await (await interne("/interne/titulaires", corps("Console@exemple.fr"))).json()) as { titulaire: string }).titulaire).toBe(n.titulaire);
  });

  it("en ligne, l'inscription directe n'existe pas", async () => {
    const r = await porte.fetch(
      new Request("https://clone.megga.ai/inscription", { method: "POST", headers: { "cf-connecting-ip": "203.0.113.50" }, body: JSON.stringify(corps("direct@exemple.fr")) }),
      { ...env, MODE: "production" },
    );
    expect(r.status).toBe(404);
  });
});

describe("les gestes de la console sur un titulaire", () => {
  const naitre = async (courriel: string) => (await (await interne("/interne/titulaires", corps(courriel))).json()) as { titulaire: string; deja?: boolean };
  const session = async (titulaire: string) => ((await (await interne("/interne/session", { titulaire })).json()) as { jeton: string }).jeton;
  const moi = (jeton: string) => SELF.fetch("https://clone.megga.ai/moi", { headers: { authorization: `Bearer ${jeton}` } });

  it("une naissance rejouée retrouve le même titulaire, sans en créer un second", async () => {
    const avant = Number(await env.ANNUAIRE.prepare("SELECT COUNT(*) AS n FROM titulaires").first("n"));
    const a = await naitre("rejoue@exemple.fr");
    const b = await naitre("Rejoue@exemple.fr");
    expect(b).toMatchObject({ titulaire: a.titulaire, deja: true });
    expect(await env.ANNUAIRE.prepare("SELECT COUNT(*) AS n FROM titulaires").first("n")).toBe(avant + 1);
  });

  it("révoquer rend caduques toutes les sessions déjà données ; une nouvelle session marche", async () => {
    const { titulaire } = await naitre("revoque@exemple.fr");
    const vieille = await session(titulaire);
    expect((await moi(vieille)).status).toBe(200);
    expect((await interne("/interne/revoquer", { titulaire })).status).toBe(200);
    expect((await moi(vieille)).status).toBe(401);
    expect((await moi(await session(titulaire))).status).toBe(200);
  });

  it("effacer supprime l'instance et la ligne de l'annuaire ; plus aucune session", async () => {
    const { titulaire } = await naitre("efface@exemple.fr");
    const jeton = await session(titulaire);
    const r = await interne("/interne/effacer", { titulaire });
    expect(((await r.json()) as { efface: boolean }).efface).toBe(true);
    expect(await env.ANNUAIRE.prepare("SELECT COUNT(*) AS n FROM titulaires WHERE id = ?").bind(titulaire).first("n")).toBe(0);
    expect((await moi(jeton)).status).toBe(401);
    expect((await interne("/interne/session", { titulaire })).status).toBe(404);
    // Rejoué sur une instance déjà vide : sans erreur.
    const { instanceDe } = await import("../src/porte/instances");
    expect((await (await instanceDe(env, titulaire, "europe")).effacer()).efface).toBe(true);
  });

  it("le secret seul, sans « Bearer », ne passe pas ; un pays fermé est refusé, sans liste d'attente", async () => {
    const r = await SELF.fetch("https://clone.megga.ai/interne/titulaires", { method: "POST", headers: { authorization: JETON }, body: JSON.stringify(corps("x@exemple.fr")) });
    expect(r.status).toBe(401);
    const ferme = await interne("/interne/titulaires", { ...corps("japon@exemple.jp"), pays: "JP" });
    expect(ferme.status).toBe(403);
    expect(((await ferme.json()) as { liste_attente?: boolean }).liste_attente).toBeUndefined();
  });
});

it("en ligne, une console qui fait naître trop vite reçoit 429, sans rien créer", async () => {
  const refuse = { limit: async () => ({ success: false }) };
  const avant = Number(await env.ANNUAIRE.prepare("SELECT COUNT(*) AS n FROM titulaires").first("n"));
  const r = await porte.fetch(
    new Request("https://clone.megga.ai/interne/titulaires", { method: "POST", headers: { authorization: `Bearer ${JETON}` }, body: JSON.stringify(corps("vite@exemple.fr")) }),
    { ...env, MODE: "production", DEBIT_NAISSANCES: refuse as unknown as RateLimit },
  );
  expect(r.status).toBe(429);
  expect(Number(await env.ANNUAIRE.prepare("SELECT COUNT(*) AS n FROM titulaires").first("n"))).toBe(avant);
});

describe("la nouvelle adresse d'un titulaire (docs/clone-agent/24)", () => {
  const naitre = async (courriel: string) => (await (await interne("/interne/titulaires", corps(courriel))).json()) as { titulaire: string; deja?: boolean };
  const adresseDe = async (titulaire: string) =>
    runInDurableObject(await instanceDe(env, titulaire, "europe"), (o) => (o as unknown as { m: { courriel(): Promise<string> } }).m.courriel());

  it("la console seule la change", async () => {
    const { titulaire } = await naitre("seule@exemple.fr");
    for (const jeton of [null, "mauvais"]) expect((await interne("/interne/courriel", { titulaire, courriel: "pirate@exemple.fr" }, jeton)).status).toBe(401);
    expect(await adresseDe(titulaire)).toBe("seule@exemple.fr");
  });

  it("l'annuaire et l'instance changent ensemble ; l'ancienne adresse est libre", async () => {
    const { titulaire } = await naitre("avant@exemple.fr");
    const r = await interne("/interne/courriel", { titulaire, courriel: "Apres@Exemple.fr" });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ change: true });
    expect(await adresseDe(titulaire)).toBe("apres@exemple.fr");
    // L'annuaire retrouve le titulaire par sa nouvelle adresse ; l'ancienne fait naître un autre titulaire.
    expect(await naitre("apres@exemple.fr")).toMatchObject({ titulaire, deja: true });
    expect((await naitre("avant@exemple.fr")).titulaire).not.toBe(titulaire);
    // Rejoué avec la même adresse : rien ne change.
    expect((await interne("/interne/courriel", { titulaire, courriel: "apres@exemple.fr" })).status).toBe(200);
    expect(await adresseDe(titulaire)).toBe("apres@exemple.fr");
  });

  it("une adresse déjà prise est refusée, et rien ne change", async () => {
    const a = await naitre("prise-a@exemple.fr");
    const b = await naitre("prise-b@exemple.fr");
    const r = await interne("/interne/courriel", { titulaire: a.titulaire, courriel: "prise-b@exemple.fr" });
    expect(r.status).toBe(409);
    expect(await adresseDe(a.titulaire)).toBe("prise-a@exemple.fr");
    expect(await naitre("prise-a@exemple.fr")).toMatchObject({ titulaire: a.titulaire, deja: true });
    expect(await naitre("prise-b@exemple.fr")).toMatchObject({ titulaire: b.titulaire, deja: true });
  });

  it("un titulaire inconnu ou une adresse invalide : refusés", async () => {
    expect((await interne("/interne/courriel", { titulaire: "t_inconnu", courriel: "x@exemple.fr" })).status).toBe(404);
    const { titulaire } = await naitre("invalide@exemple.fr");
    for (const courriel of ["pas-une-adresse", "", 42]) expect((await interne("/interne/courriel", { titulaire, courriel })).status).toBe(400);
    expect(await adresseDe(titulaire)).toBe("invalide@exemple.fr");
  });
});

describe("le nouveau prénom d'un titulaire (docs/clone-agent/24, étape 1)", () => {
  const naitre = async (courriel: string) => (await (await interne("/interne/titulaires", corps(courriel))).json()) as { titulaire: string };
  const prenomDe = async (titulaire: string) =>
    runInDurableObject(await instanceDe(env, titulaire, "europe"), (o) => (o as unknown as { m: { prenom(): Promise<string> } }).m.prenom());

  it("la console seule le change, et le clone l'emploie", async () => {
    const { titulaire } = await naitre("prenom@exemple.fr");
    const avant = await prenomDe(titulaire);
    for (const jeton of [null, "mauvais"]) expect((await interne("/interne/prenom", { titulaire, prenom: "Pirate" }, jeton)).status).toBe(401);
    expect(await prenomDe(titulaire)).toBe(avant);
    const r = await interne("/interne/prenom", { titulaire, prenom: " Marie-Ève " });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ change: true });
    expect(await prenomDe(titulaire)).toBe("Marie-Ève");
  });

  it("un prénom invalide ou un titulaire inconnu : refusés, et rien ne change", async () => {
    const { titulaire } = await naitre("prenom-invalide@exemple.fr");
    const avant = await prenomDe(titulaire);
    for (const prenom of ["", "<b>", "1234", "x".repeat(41), 42]) expect((await interne("/interne/prenom", { titulaire, prenom })).status).toBe(400);
    expect(await prenomDe(titulaire)).toBe(avant);
    expect((await interne("/interne/prenom", { titulaire: "t_inconnu", prenom: "Marie" })).status).toBe(404);
  });
});

describe("l'activité de sécurité du compte (docs/clone-agent/24, étape 3)", () => {
  const naitre = async (courriel: string) => (await (await interne("/interne/titulaires", corps(courriel))).json()) as { titulaire: string };
  const session = async (titulaire: string) => ((await (await interne("/interne/session", { titulaire })).json()) as { jeton: string }).jeton;
  const lire = async (jeton: string, chemin: string) => (await SELF.fetch(`https://clone.megga.ai${chemin}`, { headers: { authorization: `Bearer ${jeton}` } })).json();

  it("la console seule l'écrit ; le titulaire seul la lit, la plus récente d'abord, et elle part dans l'export", async () => {
    const { titulaire } = await naitre("activite@exemple.fr");
    expect((await interne("/interne/activite", { titulaire, genre: "connexion" }, null)).status).toBe(401);
    const le = Date.now() - 60_000;
    expect((await interne("/interne/activite", { titulaire, genre: "connexion", le, appareil: "Chrome sur macOS", ville: "Zürich" })).status).toBe(200);
    expect((await interne("/interne/activite", { titulaire, genre: "mot_de_passe" })).status).toBe(200);
    const jeton = await session(titulaire);
    const a = (await lire(jeton, "/activite")) as { genre: string; appareil: string | null; ville: string | null; le: string }[];
    expect(a.map((x) => x.genre)).toEqual(["mot_de_passe", "connexion"]);
    expect(a[1]).toEqual({ le: new Date(le).toISOString(), genre: "connexion", appareil: "Chrome sur macOS", ville: "Zürich" });
    expect(a[0]).toMatchObject({ appareil: null, ville: null });
    expect(((await lire(jeton, "/export")) as { activite: unknown[] }).activite).toHaveLength(2);
    // L'appareil et la ville sont chiffrés dans l'instance.
    const brut = await runInDurableObject(await instanceDe(env, titulaire, "europe"), (_o, e) => e.storage.sql.exec("SELECT appareil_c, ville_c FROM activite").toArray());
    expect(JSON.stringify(brut)).not.toContain("Zürich");
  });

  it("un événement rejoué ne compte qu'une fois", async () => {
    const { titulaire } = await naitre("rejoue-activite@exemple.fr");
    const le = Date.now() - 3600_000;
    for (let i = 0; i < 3; i++) expect((await interne("/interne/activite", { titulaire, genre: "courriel", le })).status).toBe(200);
    expect(await lire(await session(titulaire), "/activite")).toHaveLength(1);
  });

  it("un genre, une heure ou un texte invalides sont refusés ; un titulaire inconnu aussi", async () => {
    const { titulaire } = await naitre("refus-activite@exemple.fr");
    for (const c of [
      { genre: "Connexion" },
      { genre: "<script>" },
      { genre: "connexion", le: Date.now() + 3600_000 },
      { genre: "connexion", le: Date.now() - 8 * 24 * 3600_000 },
      { genre: "connexion", le: "hier" },
      { genre: "connexion", appareil: "x".repeat(81) },
    ])
      expect((await interne("/interne/activite", { titulaire, ...c })).status, JSON.stringify(c)).toBe(400);
    expect((await interne("/interne/activite", { titulaire: "t_inconnu", genre: "connexion" })).status).toBe(404);
    expect(await lire(await session(titulaire), "/activite")).toEqual([]);
  });
});
