import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as lireBrouillons, POST as brouillons } from "@/app/api/clone/brouillons/route";
import { GET as lireQuestions, POST as questions } from "@/app/api/clone/questions/route";
import { GET as lireSources, POST as sources } from "@/app/api/clone/sources/route";
import { oublierSessions } from "@/lib/clone";
import { TC } from "@/lib/textes-clone";

// Mes sources, les brouillons du premier service et les questions (lot C3.4) : des routes qui parlent à la porte au nom du
// titulaire seul, depuis la console seule, avec des gestes connus. La porte est simulée.

const etat = vi.hoisted(() => ({ titulaire: "t_essai" as string | null }));
vi.mock("@/lib/clone-session", () => ({
  titulaireDe: async () => (etat.titulaire ? { utilisateur: "u1", lien: { titulaire: etat.titulaire, zone: "europe" } } : null),
}));

const porte = { appels: [] as { methode: string; chemin: string; corps?: unknown }[], statut: 200, reponse: {} as unknown };

beforeEach(() => {
  oublierSessions();
  etat.titulaire = "t_essai";
  porte.appels.length = 0;
  porte.statut = 200;
  porte.reponse = {};
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_JETON", "jeton-de-la-console-des-essais-32-caracteres-au-moins");
  vi.stubEnv("BETTER_AUTH_URL", "https://console.megga.ai");
  vi.stubEnv("APP_URL", "https://app.megga.ai");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const u = new URL(url);
      if (u.pathname === "/interne/session") return Response.json({ jeton: "session-porte" });
      porte.appels.push({ methode: init.method ?? "GET", chemin: u.pathname, corps: init.body ? JSON.parse(String(init.body)) : undefined });
      return Response.json(porte.reponse, { status: porte.statut });
    }),
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const lu = (chemin: string) => new Request(`https://app.megga.ai${chemin}`);
const ecrit = (chemin: string, corps: unknown, origine = "https://app.megga.ai") =>
  new Request(`https://app.megga.ai${chemin}`, { method: "POST", headers: { "content-type": "application/json", origin: origine }, body: JSON.stringify(corps) });

describe("les routes des sources, des brouillons et des questions", () => {
  it("au titulaire de la session seul, et une écriture seulement depuis la console", async () => {
    etat.titulaire = null;
    for (const r of [await lireSources(lu("/api/clone/sources")), await lireBrouillons(lu("/api/clone/brouillons")), await lireQuestions(lu("/api/clone/questions"))]) expect(r.status).toBe(401);
    etat.titulaire = "t_essai";
    expect((await sources(ecrit("/api/clone/sources", { geste: "lire", genre: "gmail_envoyes", mois: 12 }, "https://pirate.example"))).status).toBe(403);
    expect((await brouillons(ecrit("/api/clone/brouillons", { geste: "preparer" }, "https://pirate.example"))).status).toBe(403);
    expect((await questions(ecrit("/api/clone/questions", { id: 1, oui: true }, "https://pirate.example"))).status).toBe(403);
    expect(porte.appels).toEqual([]);
  });

  it("une source : lire sur une période connue, arrêter, effacer ; rien d'autre", async () => {
    porte.reponse = { sources: [], appris: {} };
    expect((await sources(ecrit("/api/clone/sources", { geste: "lire", genre: "gmail_envoyes", mois: 12 }))).status).toBe(200);
    expect(porte.appels[0]).toEqual({ methode: "PUT", chemin: "/sources", corps: { genre: "gmail_envoyes", mois: 12 } });
    porte.appels.length = 0;
    await sources(ecrit("/api/clone/sources", { geste: "effacer", genre: "gmail_recus" }));
    expect(porte.appels[0]).toEqual({ methode: "POST", chemin: "/sources/arreter", corps: { genre: "gmail_recus", effacer: true } });
    porte.appels.length = 0;
    for (const c of [{ geste: "lire", genre: "gmail_envoyes", mois: 7 }, { geste: "lire", genre: "drive", mois: 12 }, { geste: "vider", genre: "agenda" }])
      expect((await sources(ecrit("/api/clone/sources", c))).status).toBe(400);
    expect(porte.appels).toEqual([]);
  });

  it("un brouillon : préparer, garder avec sa correction, écarter ; jamais un autre geste", async () => {
    porte.reponse = { prepares: 2 };
    expect(await (await brouillons(ecrit("/api/clone/brouillons", { geste: "preparer" }))).json()).toEqual({ prepares: 2 });
    expect(porte.appels[0]).toMatchObject({ methode: "POST", chemin: "/brouillons" });
    porte.appels.length = 0;
    porte.reponse = { ok: true };
    await brouillons(ecrit("/api/clone/brouillons", { geste: "garde", id: 3, texte: "  Salut Julie  " }));
    await brouillons(ecrit("/api/clone/brouillons", { geste: "ecarte", id: 4, texte: "ignoré" }));
    expect(porte.appels).toEqual([
      { methode: "POST", chemin: "/brouillons/3", corps: { etat: "garde", texte: "Salut Julie" } },
      { methode: "POST", chemin: "/brouillons/4", corps: { etat: "ecarte" } },
    ]);
    expect((await brouillons(ecrit("/api/clone/brouillons", { geste: "envoyer", id: 3 }))).status).toBe(400);
    expect((await brouillons(ecrit("/api/clone/brouillons", { geste: "garde", id: -1 }))).status).toBe(400);
    porte.statut = 400;
    porte.reponse = { erreur: "valeur invalide : un secret n'est jamais retenu" };
    expect(await (await brouillons(ecrit("/api/clone/brouillons", { geste: "garde", id: 3, texte: "mdp" }))).json()).toEqual({ erreur: TC.erreurSecret });
  });

  it("une question : oui ou non, rien d'autre", async () => {
    porte.reponse = { ok: true };
    await questions(ecrit("/api/clone/questions", { id: 5, oui: false }));
    expect(porte.appels).toEqual([{ methode: "POST", chemin: "/questions/repondre", corps: { id: 5, oui: false } }]);
    expect((await questions(ecrit("/api/clone/questions", { id: 5, oui: "oui" }))).status).toBe(400);
  });
});
