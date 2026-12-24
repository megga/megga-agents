// La porte (C1.2) : le débit compté avant tout réveil d'une instance, par adresse puis par titulaire ; une instance
// jamais créée hors de sa juridiction en production.

import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { cleAdresse } from "../src/porte/debit";
import { instanceDe } from "../src/porte/instances";

const poster = (chemin: string, corps: unknown, entetes: Record<string, string> = {}) =>
  SELF.fetch(`https://clone.megga.ai${chemin}`, { method: "POST", headers: { "content-type": "application/json", ...entetes }, body: JSON.stringify(corps) });

/**
 * À appeler juste avant une rafale dont le refus est attendu : le compteur d'essai repart de zéro à chaque minute de
 * l'horloge, et une rafale à cheval sur deux minutes n'est jamais refusée. S'il reste moins de 5 s, attend la minute suivante.
 * L'horloge du compteur est hors de portée des essais (un Durable Object de miniflare).
 */
async function minuteEntiere(): Promise<void> {
  const reste = 60_000 - (Date.now() % 60_000);
  if (reste < 5_000) await new Promise((fini) => setTimeout(fini, reste + 50));
}

describe("le débit", () => {
  it("par adresse : la 21e requête de la minute est refusée, une autre adresse passe", async () => {
    await minuteEntiere();
    const statuts = [];
    for (let i = 0; i < 21; i++) statuts.push((await poster("/inscription", {}, { "cf-connecting-ip": "203.0.113.9" })).status);
    expect(statuts.slice(0, 20).every((s) => s === 400)).toBe(true);
    expect(statuts[20]).toBe(429);
    expect((await poster("/inscription", {}, { "cf-connecting-ip": "203.0.113.10" })).status).toBe(400);
  });

  it("IPv6 : tout un préfixe /64 compte pour une seule adresse", async () => {
    expect(cleAdresse("2001:db8:1:2::abcd")).toBe(cleAdresse("2001:0db8:0001:0002:ffff:1:2:3"));
    expect(cleAdresse("2001:db8:1:3::1")).not.toBe(cleAdresse("2001:db8:1:2::1"));
    expect(cleAdresse("::ffff:1.2.3.4")).toBe("1.2.3.4");
    expect(cleAdresse("64:ff9b::5.6.7.8")).toBe("5.6.7.8");
    expect(cleAdresse("::ffff:1.2.3.4")).not.toBe(cleAdresse("::ffff:5.6.7.8"));
    await minuteEntiere();
    const statuts = [];
    for (let i = 0; i < 21; i++) statuts.push((await poster("/inscription", {}, { "cf-connecting-ip": `2001:db8:9:9::${i + 1}` })).status);
    expect(statuts[20]).toBe(429);
  });

  it("Stripe n'est pas compté : ses rafales passent, sa signature fait la garde", async () => {
    const statuts = [];
    for (let i = 0; i < 25; i++) statuts.push((await poster("/stripe", {}, { "cf-connecting-ip": "198.51.100.7" })).status);
    expect(statuts.every((s) => s === 401)).toBe(true);
  });

  it("les relevés de MEGGA sont comptés par adresse", async () => {
    await minuteEntiere();
    const statuts = [];
    for (let i = 0; i < 21; i++)
      statuts.push((await SELF.fetch("https://clone.megga.ai/interne/releves", { headers: { authorization: "Bearer faux", "cf-connecting-ip": "198.51.100.8" } })).status);
    expect(statuts.slice(0, 20).every((s) => s === 401)).toBe(true);
    expect(statuts[20]).toBe(429);
  });

  it("par titulaire : la 61e requête de la minute est refusée, sans toucher un autre titulaire", async () => {
    const inscrire = async (courriel: string) =>
      ((await (await poster("/inscription", { courriel, prenom: "Ana", pays: "FR", consentements: { traitement: true, comptes: true } })).json()) as { jeton: string }).jeton;
    const [a, b] = [await inscrire("debit-a@exemple.fr"), await inscrire("debit-b@exemple.fr")];
    const moi = (jeton: string) => SELF.fetch("https://clone.megga.ai/moi", { headers: { authorization: `Bearer ${jeton}` } });
    await minuteEntiere();
    const statuts = [];
    for (let i = 0; i < 61; i++) statuts.push((await moi(a)).status);
    expect(statuts.slice(0, 60).every((s) => s === 200)).toBe(true);
    expect(statuts[60]).toBe(429);
    expect((await moi(a)).headers.get("retry-after")).toBe("60");
    expect((await moi(b)).status).toBe(200);
  });
});

describe("les juridictions", () => {
  it("hors essai, la porte ne se rabat jamais sur une instance sans juridiction", async () => {
    // Le moteur local ne connaît pas les juridictions : hors essai, la porte refuse au lieu de s'en passer. Que
    // l'instance naisse bien dans l'UE se vérifie au déploiement (README, « Déployer »).
    await expect(instanceDe({ ...env, MODE: "production" }, "t_juridiction", "europe")).rejects.toThrow();
    await expect(instanceDe(env, "t_juridiction", "suisse")).rejects.toThrow(/zone inconnue/);
  });
});
