import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as lire, POST as arreter } from "@/app/api/clone/taches/route";
import { oublierSessions } from "@/lib/clone";
import { tacheEnCoursDe } from "@/lib/clone-taches";

// Le Journal, « Fait » (P4, pièce 3c) : la tâche qui tourne chez le clone, relue champ par champ, et la route qui l'arrête.
// Rien ne tourne : le clone répond 204, la route rend null. La porte est simulée.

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
      return porte.statut === 204 ? new Response(null, { status: 204 }) : Response.json(porte.reponse, { status: porte.statut });
    }),
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const ecrit = (corps?: unknown, origine = "https://app.megga.ai") =>
  new Request("https://app.megga.ai/api/clone/taches", { method: "POST", headers: { "content-type": "application/json", origin: origine }, ...(corps === undefined ? {} : { body: JSON.stringify(corps) }) });

describe("la tâche en cours relue", () => {
  it("garde l'identifiant, l'agent et ce qu'elle fait, sur une ligne ; rien d'autre", () => {
    expect(tacheEnCoursDe({ tache: "a1-b2", agent: 1, genre: "demande", quoi: "Trier\nles devis", arret: true })).toEqual({ tache: "a1-b2", agent: 1, quoi: "Trier les devis" });
    expect(tacheEnCoursDe({ tache: "a1", agent: 4, quoi: "x".repeat(300) })?.quoi.length).toBeLessThanOrEqual(48);
  });

  it("sans texte, ou mal formée : aucune ligne", () => {
    for (const v of [
      null,
      [],
      "a1",
      { tache: "a1", agent: 1 },
      { tache: "a1", agent: 1, quoi: "  " },
      { tache: "a/1", agent: 1, quoi: "x" },
      { tache: "a".repeat(101), agent: 1, quoi: "x" },
      { tache: "a1", agent: 0, quoi: "x" },
      { tache: "a1", agent: 1.5, quoi: "x" },
      { tache: "a1", agent: "1", quoi: "x" },
      { tache: "a1", agent: 1, quoi: 3 },
    ])
      expect(tacheEnCoursDe(v), JSON.stringify(v)).toBeNull();
  });
});

describe("la route de la tâche en cours", () => {
  it("lire : la tâche relue, sans cache ; null quand rien ne tourne (204)", async () => {
    porte.reponse = { tache: "t-1", agent: 1, genre: "routine", quoi: "Trier les devis" };
    const r = await lire(new Request("https://app.megga.ai/api/clone/taches"));
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(await r.json()).toEqual({ tache: "t-1", agent: 1, quoi: "Trier les devis" });
    expect(porte.appels).toEqual([{ methode: "GET", chemin: "/taches/en-cours", corps: undefined }]);

    porte.statut = 204;
    expect(await (await lire(new Request("https://app.megga.ai/api/clone/taches"))).json()).toBeNull();
  });

  it("lire : sans session 401, une panne 503", async () => {
    porte.statut = 500;
    expect((await lire(new Request("https://app.megga.ai/api/clone/taches"))).status).toBe(503);
    etat.titulaire = null;
    expect((await lire(new Request("https://app.megga.ai/api/clone/taches"))).status).toBe(401);
  });

  it("arrêter : l'identifiant seul part, relu avant la porte ; « finie » quand le clone n'a plus rien à arrêter", async () => {
    porte.reponse = { etat: "arretee", annules: 1 };
    const r = await arreter(ecrit({ tache: "t-1", autre: true }));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ etat: "arretee" });
    expect(porte.appels).toEqual([{ methode: "POST", chemin: "/taches/arreter", corps: { tache: "t-1" } }]);

    porte.statut = 404;
    porte.reponse = { erreur: "introuvable" };
    expect(await (await arreter(ecrit({ tache: "t-1" }))).json()).toEqual({ etat: "finie" });
    porte.statut = 500;
    expect((await arreter(ecrit({ tache: "t-1" }))).status).toBe(503);
  });

  it("arrêter : refusé hors de l'origine, sans session, ou avec un identifiant mal formé, sans appeler la porte", async () => {
    expect((await arreter(ecrit({ tache: "t-1" }, "https://ailleurs.test"))).status).toBe(403);
    for (const tache of [undefined, "", "a/b", "a".repeat(101), 3, ["t-1"]]) expect((await arreter(ecrit({ tache }))).status, String(tache)).toBe(400);
    expect((await arreter(ecrit())).status).toBe(400);
    etat.titulaire = null;
    expect((await arreter(ecrit({ tache: "t-1" }))).status).toBe(401);
    expect(porte.appels).toEqual([]);
  });
});
