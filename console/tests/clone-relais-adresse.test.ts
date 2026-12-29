import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { adresseDuClient, auClone, auCloneDepuis, ENTETE_ADRESSE_CLIENT, ENTETE_ADRESSE_LE, ENTETE_ADRESSE_SIGNATURE, entetesAdresse, naitre, oublierSessions } from "@/lib/clone";

// L'adresse du visiteur relayée à la porte (clone/src/porte/debit.ts, adresseDe) : prise dans x-forwarded-for, que le Worker
// d'hébergement écrit seul, signée avec le jeton de la console, qui ne part jamais ; seulement par auCloneDepuis (la dictée) et naitre (la
// naissance). La porte est simulée.

const JETON = "jeton-de-la-console-des-essais-32-caracteres-au-moins";
const appels: { chemin: string; entetes: Headers }[] = [];

beforeEach(() => {
  oublierSessions();
  appels.length = 0;
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_JETON", JETON);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const chemin = new URL(url).pathname;
      appels.push({ chemin, entetes: new Headers(init.headers) });
      if (chemin === "/interne/session") return Response.json({ jeton: "session-du-titulaire" });
      if (chemin === "/interne/titulaires") return Response.json({ titulaire: "t1", zone: "europe" }, { status: 201 });
      return Response.json({ jeton: "sutkn_x", secondes: 300 });
    }),
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const derniere = () => appels[appels.length - 1];

describe("l'adresse du visiteur relayée à la porte", () => {
  it("posée depuis x-forwarded-for, signée, à côté de la session du titulaire ; le jeton de la console ne part pas", async () => {
    const corps = await auCloneDepuis<{ secondes: number }>("t1", "/dictee/jeton", {}, new Headers({ "x-forwarded-for": "198.51.100.7" }));
    expect(corps.secondes).toBe(300);
    const e = derniere();
    expect(e.chemin).toBe("/dictee/jeton");
    expect(e.entetes.get("authorization")).toBe("Bearer session-du-titulaire");
    expect(e.entetes.get(ENTETE_ADRESSE_CLIENT)).toBe("198.51.100.7");
    const le = e.entetes.get(ENTETE_ADRESSE_LE)!;
    expect(Math.abs(Date.now() - Number(le))).toBeLessThan(5_000);
    expect(e.entetes.get(ENTETE_ADRESSE_SIGNATURE)).toBe(createHmac("sha256", JETON).update(`dictee-adresse:198.51.100.7:${le}`).digest("hex"));
    for (const [, v] of e.entetes) expect(v).not.toContain(JETON);
    // La réponse rendue ne porte ni l'adresse ni le jeton.
    expect(JSON.stringify(corps)).not.toContain(JETON);
    expect(JSON.stringify(corps)).not.toContain("198.51.100.7");
  });

  it("absente quand l'hébergement n'en pose pas, ou mal formée : aucun des deux en-têtes", async () => {
    for (const entetes of [new Headers(), new Headers({ "x-forwarded-for": "" }), new Headers({ "x-forwarded-for": "pas-une-adresse" }), new Headers({ "x-forwarded-for": "1.2.3" })]) {
      await auCloneDepuis("t1", "/dictee/jeton", {}, entetes);
      expect(derniere().entetes.has(ENTETE_ADRESSE_CLIENT)).toBe(false);
      expect(derniere().entetes.has(ENTETE_ADRESSE_SIGNATURE)).toBe(false);
    }
  });

  it("la naissance relaie l'adresse donnée, signée ; sans adresse, aucun en-tête", async () => {
    const d = { courriel: "ondine@exemple.fr", prenom: "Ondine", pays: "FR", accordUe: true };
    await naitre({ ...d, adresse: "198.51.100.7" });
    const e = derniere();
    expect(e.chemin).toBe("/interne/titulaires");
    expect(e.entetes.get("authorization")).toBe(`Bearer ${JETON}`);
    expect(e.entetes.get(ENTETE_ADRESSE_CLIENT)).toBe("198.51.100.7");
    const le = e.entetes.get(ENTETE_ADRESSE_LE)!;
    expect(e.entetes.get(ENTETE_ADRESSE_SIGNATURE)).toBe(createHmac("sha256", JETON).update(`dictee-adresse:198.51.100.7:${le}`).digest("hex"));
    await naitre(d);
    expect(derniere().entetes.has(ENTETE_ADRESSE_CLIENT)).toBe(false);
    expect(derniere().entetes.has(ENTETE_ADRESSE_SIGNATURE)).toBe(false);
  });

  it("les trois inscriptions (par e-mail, par un fournisseur, depuis un compte) la donnent à la naissance", () => {
    for (const route of ["inscription", "inscription/fournisseur", "inscription/compte"]) {
      const source = readFileSync(new URL(`../src/app/api/clone/${route}/route.ts`, import.meta.url), "utf8");
      expect(source.match(/await naitre\(\{[^\n]*/g), route).toEqual([expect.stringMatching(/adresse: adresseDuClient\(/)]);
    }
  });

  it("les autres appels n'envoient jamais l'adresse ni le jeton de la console", async () => {
    await auClone("t1", "/moi");
    expect(derniere().entetes.has(ENTETE_ADRESSE_CLIENT)).toBe(false);
    expect(derniere().entetes.has(ENTETE_ADRESSE_SIGNATURE)).toBe(false);
    for (const [, v] of derniere().entetes) expect(v).not.toContain(JETON);
  });

  it("la signature porte l'adresse et l'instant ; sans jeton, aucun en-tête", () => {
    const a = entetesAdresse("203.0.113.9", { CLONE_JETON: JETON }, 1_000);
    expect(a).toEqual({
      [ENTETE_ADRESSE_CLIENT]: "203.0.113.9",
      [ENTETE_ADRESSE_LE]: "1000",
      [ENTETE_ADRESSE_SIGNATURE]: createHmac("sha256", JETON).update("dictee-adresse:203.0.113.9:1000").digest("hex"),
    });
    expect(entetesAdresse("203.0.113.9", { CLONE_JETON: JETON }, 2_000)[ENTETE_ADRESSE_SIGNATURE]).not.toBe(a[ENTETE_ADRESSE_SIGNATURE]);
    expect(entetesAdresse("203.0.113.9", {})).toEqual({});
  });

  it("la première valeur de x-forwarded-for, IPv4 ou IPv6", () => {
    expect(adresseDuClient(new Headers({ "x-forwarded-for": " 2001:db8::1 , 10.0.0.1" }))).toBe("2001:db8::1");
    expect(adresseDuClient(new Headers({ "x-forwarded-for": "203.0.113.9" }))).toBe("203.0.113.9");
    expect(adresseDuClient(new Headers({ "x-forwarded-for": "a".repeat(46) }))).toBeUndefined();
  });
});
