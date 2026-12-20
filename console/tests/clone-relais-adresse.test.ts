import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { adresseDuClient, auClone, auCloneDepuis, ENTETE_ADRESSE_CLIENT, ENTETE_JETON_CONSOLE, oublierSessions } from "@/lib/clone";

// L'adresse du visiteur relayée à la porte (clone/src/porte/debit.ts, adresseDe) : prise dans x-forwarded-for, que le Worker
// d'hébergement écrit seul, avec le jeton de la console à côté ; seulement par auCloneDepuis. La porte est simulée.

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
  it("posée depuis x-forwarded-for, avec le jeton de la console, à côté de la session du titulaire", async () => {
    const corps = await auCloneDepuis<{ secondes: number }>("t1", "/dictee/jeton", {}, new Headers({ "x-forwarded-for": "198.51.100.7" }));
    expect(corps.secondes).toBe(300);
    const e = derniere();
    expect(e.chemin).toBe("/dictee/jeton");
    expect(e.entetes.get("authorization")).toBe("Bearer session-du-titulaire");
    expect(e.entetes.get(ENTETE_ADRESSE_CLIENT)).toBe("198.51.100.7");
    expect(e.entetes.get(ENTETE_JETON_CONSOLE)).toBe(JETON);
    // La réponse rendue ne porte ni l'adresse ni le jeton.
    expect(JSON.stringify(corps)).not.toContain(JETON);
    expect(JSON.stringify(corps)).not.toContain("198.51.100.7");
  });

  it("absente quand l'hébergement n'en pose pas, ou mal formée : aucun des deux en-têtes", async () => {
    for (const entetes of [new Headers(), new Headers({ "x-forwarded-for": "" }), new Headers({ "x-forwarded-for": "pas-une-adresse" }), new Headers({ "x-forwarded-for": "1.2.3" })]) {
      await auCloneDepuis("t1", "/dictee/jeton", {}, entetes);
      expect(derniere().entetes.has(ENTETE_ADRESSE_CLIENT)).toBe(false);
      expect(derniere().entetes.has(ENTETE_JETON_CONSOLE)).toBe(false);
    }
  });

  it("les autres appels n'envoient jamais l'adresse ni le jeton de la console", async () => {
    await auClone("t1", "/moi");
    expect(derniere().entetes.has(ENTETE_ADRESSE_CLIENT)).toBe(false);
    expect(derniere().entetes.has(ENTETE_JETON_CONSOLE)).toBe(false);
  });

  it("la première valeur de x-forwarded-for, IPv4 ou IPv6", () => {
    expect(adresseDuClient(new Headers({ "x-forwarded-for": " 2001:db8::1 , 10.0.0.1" }))).toBe("2001:db8::1");
    expect(adresseDuClient(new Headers({ "x-forwarded-for": "203.0.113.9" }))).toBe("203.0.113.9");
    expect(adresseDuClient(new Headers({ "x-forwarded-for": "a".repeat(46) }))).toBeUndefined();
  });
});
