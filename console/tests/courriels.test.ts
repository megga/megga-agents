import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as demanderCode } from "@/app/api/clone/code/route";
import { envoyerCourriel, momentCourriel } from "@/lib/courriel-modele";
import type { Base } from "@/lib/donnees/base";
import { baseEssai } from "./admin/aides";
import { codeAffiche, sujetDe, themeDe } from "./courriels-aides";

// Les e-mails de la console passent par le gabarit commun (lib/courriels-gabarit.ts) : la copie reste celle du clone, le code
// d'inscription part en clair, avec son code dans le HTML comme dans le texte, et rien de l'adresse ni du code ne passe au
// journal. Les e-mails de chaque route sont vérifiés dans les essais de la route (oubli, adresse, securite, activite,
// clone-donnees, admin/code-mail).

type Courriel = { a: string; sujet: string; texte: string; html: string };
const etat = vi.hoisted(() => ({ db: undefined as unknown as Base, courriels: [] as Courriel[], panne: false }));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => etat.db, donnees: () => etat.db }));
vi.mock("@/lib/courriel", async (original) => ({
  ...(await original<typeof import("@/lib/courriel")>()),
  envoyer: async (m: Courriel) => {
    if (etat.panne) throw new Error("envoi refusé : 502");
    etat.courriels.push(m);
  },
}));

describe("la copie du gabarit", () => {
  it("console/src/lib/courriels-gabarit.ts est clone/commun/courriels.ts, à l'octet près", () => {
    const source = fileURLToPath(new URL("../../clone/commun/courriels.ts", import.meta.url));
    const copie = fileURLToPath(new URL("../src/lib/courriels-gabarit.ts", import.meta.url));
    const egales = readFileSync(source).equals(readFileSync(copie));
    expect(
      egales,
      "console/src/lib/courriels-gabarit.ts diffère de clone/commun/courriels.ts : recopiez le gabarit du clone tel quel " +
        "(cp clone/commun/courriels.ts console/src/lib/courriels-gabarit.ts), sans le modifier dans la console.",
    ).toBe(true);
  });
});

describe("le code d'inscription (c-inscription)", () => {
  const journal: unknown[][] = [];
  beforeEach(async () => {
    etat.courriels.length = 0;
    etat.panne = false;
    journal.length = 0;
    vi.stubEnv("CLONE_URL", "http://porte.test");
    vi.stubEnv("CLONE_JETON", "jeton-de-la-console-des-essais-32-caracteres-au-moins");
    // Une porte qui dirait « sombre » : le code d'inscription part en clair quand même, sans la lui demander.
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ theme: "sombre" })));
    for (const niveau of ["log", "info", "warn", "error"] as const) vi.spyOn(console, niveau).mockImplementation((...a: unknown[]) => void journal.push(a));
    etat.db = await baseEssai();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  const demander = (courriel: string) =>
    demanderCode(new Request("http://localhost/api/clone/code", { method: "POST", headers: { origin: "http://localhost", "x-forwarded-for": "203.0.113.5" }, body: JSON.stringify({ courriel }) }));

  it("part en clair, le code dans le HTML et dans le texte ; la porte n'est pas consultée", async () => {
    expect((await demander("Ondine@Exemple.fr")).status).toBe(204);
    expect(etat.courriels).toHaveLength(1);
    const [m] = etat.courriels;
    expect(m).toMatchObject({ a: "ondine@exemple.fr", sujet: sujetDe("c-inscription") });
    const code = m.texte.match(/\d{6}/)![0];
    // Nouvelle mise en page (lot 1, 20.12.2026) : le code d'inscription s'affiche d'un seul tenant (un double clic le sélectionne).
    expect(m.html).toContain(`>${code}</span>`);
    expect(themeDe(m.html)).toBe("clair");
    expect(vi.mocked(fetch)).not.toHaveBeenCalled();
    expect(JSON.stringify(journal)).not.toContain("ondine");
    expect(JSON.stringify(journal)).not.toContain(code);
  });

  it("un envoi en panne : 503, et le journal ne dit ni l'adresse ni le code", async () => {
    etat.panne = true;
    expect((await demander("ondine@exemple.fr")).status).toBe(503);
    expect(journal.length).toBeGreaterThan(0);
    expect(JSON.stringify(journal)).not.toContain("ondine");
    expect(JSON.stringify(journal)).not.toMatch(/\d{6}/);
  });
});

describe("le rendu", () => {
  beforeEach(() => {
    etat.courriels.length = 0;
    etat.panne = false;
  });

  it("le thème demandé, le sujet, le HTML et le texte du gabarit vont tels quels à l'envoi", async () => {
    await envoyerCourriel("a@exemple.fr", { id: "c-preuve", code: "123456", sansMotDePasse: false }, "sombre");
    const [m] = etat.courriels;
    expect(m.sujet).toBe(sujetDe("c-preuve"));
    expect(themeDe(m.html)).toBe("sombre");
    expect(m.texte).toContain("123456");
    expect(m.html).toContain(codeAffiche("123456"));
  });

  it("le moment à l'heure de Zurich, comme l'écran Activité et appareils", () => {
    // 1er décembre 2026, 21:41 UTC : 22:41 à Zurich (heure d'hiver).
    expect(momentCourriel(new Date("2026-12-01T21:41:00Z"))).toEqual({ date: "1er décembre 2026", heure: "22:41" });
    // 31 décembre, 23:30 UTC : déjà le 1er janvier à Zurich.
    expect(momentCourriel(new Date("2026-12-31T23:30:00Z"))).toEqual({ date: "1er janvier 2027", heure: "00:30" });
  });
});
