import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/clone/agents/[id]/savoir-faire/route";
import { POST as file } from "@/app/api/clone/a-valider/route";
import { oublierSessions } from "@/lib/clone";
import { demandeDe, familleEnMots, motsDe, savoirFaireDe, TSF } from "@/lib/clone-savoir-faire";
import { carte, type CarteLue } from "@/lib/clone-validation";
import { TC } from "@/lib/textes-clone";

// Ce qu'un agent sait faire, à l'écran (docs/clone-agent/30-workflows-a-l-ecran.md) : les mots de chaque workflow livré, la relecture de
// la réponse de la porte, et la validation groupée des cartes d'un même lancement. La porte est simulée.

const etat = vi.hoisted(() => ({ titulaire: "t_essai" as string | null }));
vi.mock("@/lib/clone-session", () => ({
  titulaireDe: async () => (etat.titulaire ? { utilisateur: "u1", lien: { titulaire: etat.titulaire, zone: "europe" } } : null),
  preuvePlancher: async () => undefined,
  facteursDuTitulaire: async () => ({ cle: true, code: false }),
}));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
const porte = { appels: [] as { methode: string; chemin: string; corps?: unknown }[], statut: 200, reponse: {} as unknown };

beforeEach(() => {
  oublierSessions();
  etat.titulaire = "t_essai";
  Object.assign(porte, { appels: [], statut: 200, reponse: {} });
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_JETON", "jeton-de-la-console-des-essais-32-caracteres-au-moins");
  vi.stubEnv("BETTER_AUTH_URL", "https://console.megga.ai");
  vi.stubEnv("APP_URL", "https://app.megga.ai");
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    const u = new URL(url);
    if (u.pathname === "/interne/session") return Response.json({ jeton: "session-porte" });
    porte.appels.push({ methode: init.method ?? "GET", chemin: u.pathname, corps: init.body ? JSON.parse(String(init.body)) : undefined });
    return Response.json(porte.reponse, { status: porte.statut });
  }));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const lire = (id: string) => GET(new Request(`https://app.megga.ai/api/clone/agents/${id}/savoir-faire`), { params: Promise.resolve({ id }) });
const ecrire = (corps: unknown, origin = "https://app.megga.ai") =>
  file(new Request("https://app.megga.ai/api/clone/a-valider", { method: "POST", headers: { "content-type": "application/json", origin }, body: JSON.stringify(corps) }));

describe("les mots de chaque workflow livré", () => {
  // Lus dans leurs fichiers : le code du moteur (clone/commun) ne se compile pas avec les réglages de la console.
  const dossier = join(__dirname, "../../atelier/gabarits/catalogue/_workflows");
  const json = (f: string) => JSON.parse(readFileSync(join(dossier, f), "utf8")) as unknown;
  const partages = readdirSync(join(dossier, "_partages")).filter((f) => f.endsWith(".json")).flatMap((f) => json(join("_partages", f)) as { nom: string }[]);
  // Un fichier par spécialiste, le nom après son point (« finance-bookkeeper-controller.relance-facture »).
  const propres = readdirSync(dossier).filter((f) => f.endsWith(".json")).flatMap((f) => json(f) as { id: string }[]);
  const livres = [...partages.map((x) => ({ nom: x.nom, texte: JSON.stringify(x) })), ...propres.map((x) => ({ nom: x.id.split(".")[1], texte: JSON.stringify(x) }))];
  it("chacun a son titre et sa phrase, en mots simples", () => {
    expect(livres.length).toBeGreaterThan(80);
    const titres = new Set<string>();
    for (const g of livres) {
      const m = motsDe(g.nom);
      expect(m, g.nom).not.toBeNull();
      expect(titres.has(m!.titre), m!.titre).toBe(false);
      titres.add(m!.titre);
      expect(m!.titre.length, m!.titre).toBeLessThanOrEqual(50);
      expect(m!.phrase.length, m!.phrase).toBeLessThanOrEqual(90);
      expect(`${m!.titre} ${m!.phrase}`).not.toMatch(/workflow|pipeline|courriel|branché|[·–—]| [?:!;»]/i);
    }
  });
  it("chaque famille d'un geste livré se dit en mots", () => {
    const familles = new Set(livres.flatMap((g) => [...g.texte.matchAll(/"toolId":"geste_([a-z_]+?)__/g)].map((x) => x[1])));
    expect(familles.size).toBeGreaterThan(15);
    for (const f of familles) expect(familleEnMots(f), f).not.toBeNull();
  });
  it("les textes de l'écran suivent la typographie", () => {
    for (const t of [TSF.titre, TSF.prix, TSF.souci, TSF.aConnecter(3), TSF.connecter("votre CRM"), TSF.credits(1, false), TSF.credits(23, true), demandeDe("Fixer un rendez-vous")]) expect(t).not.toMatch(/[·–—]| [?:!;»]/);
    expect([TSF.credits(1, false), TSF.credits(23, true)]).toEqual(["1\u00A0crédit", "jusqu'à 23\u00A0crédits"]);
  });
});

describe("la liste rendue par la porte", () => {
  const bon = { nom: "relance-facture", credits: 3, variable: false, manque: [] };
  it("les prêts d'abord ; un nom inconnu, un prix ou une famille illisible, un doublon sont écartés", () => {
    const l = savoirFaireDe([{ ...bon, nom: "revue-pipeline", manque: ["crm"] }, bon, bon, { ...bon, nom: "constructor" }, { ...bon, nom: "creer-tache", credits: "3" }, { ...bon, nom: "creer-page", manque: ["inconnue"] }, null, 3]);
    expect(l.map((x) => [x.nom, x.manque])).toEqual([["relance-facture", []], ["revue-pipeline", ["votre CRM"]]]);
    expect(savoirFaireDe({ nom: "x" })).toEqual([]);
  });
  it("la route : au titulaire seul, l'agent demandé, et ses refus", async () => {
    porte.reponse = [bon];
    const r = await lire("2");
    expect(await r.json()).toEqual([{ ...bon, ...motsDe("relance-facture") }]);
    expect(porte.appels).toEqual([{ methode: "GET", chemin: "/agents/2/workflows", corps: undefined }]);
    expect((await lire("x")).status).toBe(404);
    porte.statut = 404;
    expect((await lire("9")).status).toBe(404);
    etat.titulaire = null;
    expect((await lire("2")).status).toBe(401);
  });
});

describe("valider ensemble les cartes d'un même lancement", () => {
  const lue = { id: 4, domaine: "mails", genre: "envoyer", outil: "envoyer_mail", apercu: { outil: "envoyer_mail" }, cause: null, motif: "contenu", lot: false, cree: "", expire: "" } as unknown as CarteLue;
  it("la carte porte son lancement avec les mots de la console, jamais un nom inconnu ni un numéro mal formé", () => {
    expect(carte({ ...lue, lancement: { id: "a-1", nom: "rappel-rendez-vous", autre: 1 } }).lancement).toEqual({ id: "a-1", titre: motsDe("rappel-rendez-vous")!.titre });
    for (const x of [null, undefined, { id: "a/1", nom: "rappel-rendez-vous" }, { id: "a-1", nom: "inconnu" }, "x"]) expect(carte({ ...lue, lancement: x })).not.toHaveProperty("lancement");
  });
  it("la route passe le lancement et les cartes vues à la porte ; un corps mal formé n'y va pas", async () => {
    porte.reponse = { valides: [1, 2], ecartes: [3] };
    const r = await ecrire({ geste: "lancement", lancement: "a-1", ids: [1, 2, 3] });
    expect(await r.json()).toEqual({ valides: 2, ecartes: 1 });
    expect(porte.appels).toEqual([{ methode: "POST", chemin: "/a-valider/workflow", corps: { workflow: "a-1", ids: [1, 2, 3] } }]);
    porte.appels = [];
    for (const c of [{ lancement: "a/1", ids: [1] }, { lancement: "a-1", ids: [] }, { lancement: "a-1", ids: ["1"] }, { ids: [1] }, { lancement: "a-1", ids: Array.from({ length: 201 }, (_, i) => i + 1) }])
      expect((await ecrire({ geste: "lancement", ...c })).status).toBe(400);
    expect((await ecrire({ geste: "lancement", lancement: "a-1", ids: [1] }, "https://pirate.example")).status).toBe(403);
    expect(porte.appels).toEqual([]);
    porte.statut = 404;
    const perdu = await ecrire({ geste: "lancement", lancement: "a-1", ids: [1] });
    expect([perdu.status, (await perdu.json()).erreur]).toEqual([409, TC.dejaTraitee]);
  });
});
