import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { annonceDesChoix, type CarteChoix, memeQuestion, RELIRE_SUITE_MS, suiteDuChoix } from "@/lib/clone-choix";
import { envoisRetrouves, fusionnerBulles } from "@/lib/clone-fil";
import { TC } from "@/lib/textes-clone";

// La suite d'une demande après un choix (conversation.tsx) : elle arrive une fois, et la question répondue n'est à l'écran qu'une
// fois, même quand la relecture d'après l'envoi du message a échoué et que ses bulles sont restées locales. Le vrai code de la
// conversation est extrait et joué avec un état et une porte simulés.

type Bulle = { id: number | string; auteur: string; texte: string; choix?: CarteChoix[]; cartes?: unknown[] };
const question = (etat: CarteChoix["etat"], choisie?: number): CarteChoix => ({ genre: "choix", tache: "t1", rang: 0, question: "Quel devis ?", options: ["Mars", "Avril"], etat, ...(choisie ? { choisie } : {}) });

const SOURCE = readFileSync(join(__dirname, "../src/app/clone/(logiciel)/conversation.tsx"), "utf8");
const DEBUT = SOURCE.indexOf("  /**\n   * Les envois en attente retrouvés dans la page relue");
const FIN = SOURCE.indexOf("  /**\n   * Un message à la porte : celui du champ");
const CODE = ts.transpileModule(SOURCE.slice(DEBUT, FIN), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;

/** La conversation après un message dont la réponse pose une question ; `porte` : ce que la porte rend à chaque relecture. */
function banc(vues: Bulle[], enAttente: [string, { t: string; n: number; connu: number; pieces: string[] }][], porte: { page: Bulle[] | null; reponse?: unknown }) {
  const e = { vues, suite: false, erreur: null as string | null, annonces: [] as string[], rendues: [] as string[], attente: new Map(enAttente), signalees: 0, incertain: { current: enAttente.length > 0 } };
  const dependances: Record<string, unknown> = {
    RELIRE_SUITE_MS, TC, annonceDesChoix, memeQuestion, suiteDuChoix, envoisRetrouves, fusionnerBulles,
    agent: null,
    echanges: vues,
    suiteDe: { current: null },
    envois: { current: 1 },
    incertain: e.incertain,
    enAttente: { current: e.attente },
    fichiers: { current: new Map() },
    rendre: (l: string[]) => e.rendues.push(...l),
    setSuite: (v: boolean) => (e.suite = v),
    setAnnonce: (v: string) => e.annonces.push(v),
    setErreur: (v: unknown) => (e.erreur = typeof v === "function" ? v(e.erreur) : v),
    setEchanges: (f: (l: Bulle[]) => Bulle[]) => (e.vues = f(e.vues)),
    lirePage: async () => (porte.page ? { l: porte.page } : null),
    relireEtats: async () => {},
    signalerReponse: () => e.signalees++,
    poster: async () => porte.reponse ?? { ok: true, corps: { ok: true } },
  };
  const noms = Object.keys(dependances);
  const choisir = new Function(...noms, `${CODE}; return choisir;`)(...noms.map((n) => dependances[n])) as (c: CarteChoix, option: number) => Promise<string | null>;
  return { e, choisir };
}
const lues = (l: Bulle[]) => l.map((x) => `${x.id} ${x.texte || `[${x.choix?.[0]?.etat}]`}`);

const AVANT: Bulle = { id: 10, auteur: "clone", texte: "Avant" };
const DEMANDE: Bulle = { id: 11, auteur: "titulaire", texte: "Envoie" };
const POSEE: Bulle = { id: 12, auteur: "clone", texte: "", choix: [question("choisie", 1)] };
const SUITE: Bulle = { id: 13, auteur: "clone", texte: "C'est parti." };

describe("la suite d'un choix, dans la conversation", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("le code extrait est bien celui de la conversation", () => {
    expect(DEBUT).toBeGreaterThan(0);
    expect(FIN).toBeGreaterThan(DEBUT);
  });

  it("la relecture d'après l'envoi a réussi : la suite arrive, une fois", async () => {
    const porte = { page: [AVANT, DEMANDE, POSEE] as Bulle[] };
    const { e, choisir } = banc([AVANT, DEMANDE, { ...POSEE, choix: [question("attend")] }], [], porte);
    expect(await choisir(question("attend"), 1)).toBeNull();
    expect(e.suite).toBe(true);
    await vi.advanceTimersByTimeAsync(4_000);
    // La question relue n'est pas sa propre suite : l'attente continue.
    expect(e.suite).toBe(true);
    porte.page = [AVANT, DEMANDE, POSEE, SUITE];
    await vi.advanceTimersByTimeAsync(130_000);
    expect(lues(e.vues)).toEqual(["10 Avant", "11 Envoie", "12 [choisie]", "13 C'est parti."]);
    expect([e.suite, e.erreur, e.signalees, e.annonces.at(-1)]).toEqual([false, null, 1, "C'est parti."]);
  });

  it("elle a échoué : la suite arrive quand même, la question reste seule, les bulles locales s'en vont", async () => {
    const porte = { page: [AVANT, DEMANDE, POSEE] as Bulle[] };
    const { e, choisir } = banc(
      [AVANT, { id: "local-1", auteur: "titulaire", texte: "Envoie" }, { id: "local-1-r", auteur: "clone", texte: "", choix: [question("attend")] }],
      [["local-1", { t: "Envoie", n: 0, connu: 10, pieces: ["image"] }]],
      porte,
    );
    await choisir(question("attend"), 1);
    await vi.advanceTimersByTimeAsync(4_000);
    expect(e.suite).toBe(true);
    porte.page = [AVANT, DEMANDE, POSEE, SUITE];
    await vi.advanceTimersByTimeAsync(130_000);
    expect(lues(e.vues)).toEqual(["10 Avant", "11 Envoie", "12 [choisie]", "13 C'est parti."]);
    expect([e.suite, e.erreur, e.signalees]).toEqual([false, null, 1]);
    // Tout est relu : l'échec d'un message suivant se vérifiera de nouveau à la porte.
    expect(e.incertain.current).toBe(false);
    // L'envoi retrouvé n'est plus en attente, et ses pièces sont rendues.
    expect([e.attente.size, e.rendues]).toEqual([0, ["image"]]);
  });

  it("rien n'arrive en deux minutes : l'attente s'arrête et le dit, la question reste à l'écran", async () => {
    const { e, choisir } = banc([DEMANDE, { ...POSEE, choix: [question("attend")] }], [], { page: null });
    await choisir(question("attend"), 2);
    await vi.advanceTimersByTimeAsync(180_000);
    expect([e.suite, e.erreur]).toEqual([false, TC.sansReponse]);
    expect(e.vues.at(-1)?.choix?.[0]).toMatchObject({ etat: "choisie", choisie: 2 });
  });

  it("refusé et toujours ouverte : le souci se dit, rien n'est attendu", async () => {
    const { e, choisir } = banc([DEMANDE, { ...POSEE, choix: [question("attend")] }], [], { page: [DEMANDE, { ...POSEE, choix: [question("attend")] }], reponse: { ok: false, corps: { erreur: "En pause." } } });
    expect(await choisir(question("attend"), 1)).toBe("En pause.");
    expect([e.suite, e.vues.at(-1)?.choix?.[0].etat]).toEqual([false, "attend"]);
  });
});

describe("les échanges neufs", () => {
  it("la suite est ce que le clone écrit après la question, jamais la question ni ce qui la précède", () => {
    const carte = question("choisie", 1);
    expect(suiteDuChoix([AVANT, DEMANDE, POSEE], carte, 0)).toEqual([]);
    expect(suiteDuChoix([AVANT, DEMANDE, POSEE, SUITE], carte, 0)).toEqual([SUITE]);
    expect(suiteDuChoix([AVANT, DEMANDE, POSEE, SUITE], carte, 13)).toEqual([]);
    // Un message du titulaire n'en est pas une ; une autre question du clone, si.
    const autre: Bulle = { id: 15, auteur: "clone", texte: "", choix: [{ ...question("attend"), rang: 1 }] };
    expect(suiteDuChoix([POSEE, { id: 14, auteur: "titulaire", texte: "Alors ?" }, autre], carte, 0)).toEqual([autre]);
  });

  it("un envoi se reconnaît à son texte et à ses pièces, après ce qui était connu", () => {
    const attente = new Map([["local-1", { t: "Envoie", n: 1, connu: 10 }]]);
    const relu = { ...DEMANDE, pieces: [{}] };
    expect([...envoisRetrouves(attente, [relu])]).toEqual([["local-1", 11]]);
    for (const l of [[DEMANDE], [{ ...relu, id: 10 }], [{ ...relu, texte: "Autre" }], [{ ...relu, auteur: "clone" }], [{ ...relu, id: "local-2" }]]) expect(envoisRetrouves(attente, l).size, JSON.stringify(l)).toBe(0);
  });
});
