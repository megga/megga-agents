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
    // Un second compte au même courriel est refusé, comme à l'inscription.
    expect((await interne("/interne/titulaires", corps("Console@exemple.fr"))).status).toBe(409);
  });

  it("en ligne, l'inscription directe n'existe pas", async () => {
    const r = await porte.fetch(
      new Request("https://clone.megga.ai/inscription", { method: "POST", headers: { "cf-connecting-ip": "203.0.113.50" }, body: JSON.stringify(corps("direct@exemple.fr")) }),
      { ...env, MODE: "production" },
    );
    expect(r.status).toBe(404);
  });
});
