// La console et la porte (C1.4b) : les comptes des titulaires vivent dans la console (mot de passe, double
// authentification) ; la porte fait naître le titulaire et lui ouvre une session sur la demande de la console seule.

import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import porte from "../src/index";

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

  it("le secret seul, sans « Bearer », ne passe pas ; un pays fermé met en liste d'attente", async () => {
    const r = await SELF.fetch("https://clone.megga.ai/interne/titulaires", { method: "POST", headers: { authorization: JETON }, body: JSON.stringify(corps("x@exemple.fr")) });
    expect(r.status).toBe(401);
    const attente = await interne("/interne/titulaires", { ...corps("japon@exemple.jp"), pays: "JP" });
    expect(attente.status).toBe(202);
    expect(((await attente.json()) as { liste_attente: boolean }).liste_attente).toBe(true);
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
