// La porte (C1.2) : le débit compté avant tout réveil d'une instance, par adresse puis par titulaire ; une instance
// jamais créée hors de sa juridiction en production.

import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";

const poster = (chemin: string, corps: unknown, entetes: Record<string, string> = {}) =>
  SELF.fetch(`https://clone.megga.ai${chemin}`, { method: "POST", headers: { "content-type": "application/json", ...entetes }, body: JSON.stringify(corps) });

describe("le débit", () => {
  it("par adresse : la 21e requête de la minute est refusée, une autre adresse passe", async () => {
    const statuts = [];
    for (let i = 0; i < 21; i++) statuts.push((await poster("/inscription", {}, { "cf-connecting-ip": "203.0.113.9" })).status);
    expect(statuts.slice(0, 20).every((s) => s === 400)).toBe(true);
    expect(statuts[20]).toBe(429);
    expect((await poster("/inscription", {}, { "cf-connecting-ip": "203.0.113.10" })).status).toBe(400);
  });

  it("par titulaire : la 61e requête de la minute est refusée, sans toucher un autre titulaire", async () => {
    const inscrire = async (courriel: string) =>
      ((await (await poster("/inscription", { courriel, prenom: "Ana", pays: "FR", consentements: { traitement: true, comptes: true } })).json()) as { jeton: string }).jeton;
    const [a, b] = [await inscrire("debit-a@exemple.fr"), await inscrire("debit-b@exemple.fr")];
    const moi = (jeton: string) => SELF.fetch("https://clone.megga.ai/moi", { headers: { authorization: `Bearer ${jeton}` } });
    const statuts = [];
    for (let i = 0; i < 61; i++) statuts.push((await moi(a)).status);
    expect(statuts.slice(0, 60).every((s) => s === 200)).toBe(true);
    expect(statuts[60]).toBe(429);
    expect((await moi(b)).status).toBe(200);
  });
});

describe("les juridictions", () => {
  it("en production, une instance n'est jamais créée hors de sa juridiction", async () => {
    // Le moteur local ne connaît pas les juridictions : hors essai, la porte refuse au lieu de s'en passer.
    await expect(instanceDe({ ...env, MODE: "production" }, "t_juridiction", "europe")).rejects.toThrow();
    await expect(instanceDe(env, "t_juridiction", "suisse")).rejects.toThrow(/zone inconnue/);
  });
});
