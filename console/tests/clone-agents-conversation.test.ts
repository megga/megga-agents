import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as lireConversationAgent } from "@/app/api/clone/agents/[id]/conversation/route";
import { GET as lireConversationClone } from "@/app/api/clone/conversation/route";
import { cleSaisie, oublierSaisie } from "@/components/clone/etats";
import { oublierSessions } from "@/lib/clone";
import { estConversation } from "@/lib/clone-agents";
import { type Carte, carte } from "@/lib/clone-validation";

// Le clone et les autres agents (docs/clones-et-agents.md, lot 2), côté console : la conversation de chaque agent se lit à sa
// propre adresse de la porte, jamais à celle d'un autre ; et une carte d'« À valider » garde qui l'a préparée. La porte est
// simulée.

const etat = vi.hoisted(() => ({ titulaire: "t_essai" as string | null }));
vi.mock("@/lib/clone-session", () => ({
  titulaireDe: async () => (etat.titulaire ? { utilisateur: "u1", lien: { titulaire: etat.titulaire, zone: "europe" } } : null),
}));

const porte = { appels: [] as { methode: string; chemin: string; requete: string }[], statut: 200, reponse: {} as unknown };

beforeEach(() => {
  oublierSessions();
  etat.titulaire = "t_essai";
  porte.appels.length = 0;
  porte.statut = 200;
  porte.reponse = [];
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_JETON", "jeton-de-la-console-des-essais-32-caracteres-au-moins");
  vi.stubEnv("BETTER_AUTH_URL", "https://console.megga.ai");
  vi.stubEnv("APP_URL", "https://app.megga.ai");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const u = new URL(url);
      if (u.pathname === "/interne/session") return Response.json({ jeton: "session-porte" });
      porte.appels.push({ methode: init.method ?? "GET", chemin: u.pathname, requete: u.search });
      return Response.json(porte.reponse, { status: porte.statut });
    }),
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const lire = (id: string, q = "") => lireConversationAgent(new Request(`https://app.megga.ai/api/clone/agents/${id}/conversation${q}`), { params: Promise.resolve({ id }) });

describe("la conversation d'un agent", () => {
  it("se lit à l'adresse de cet agent chez la porte, relue comme celle du clone", async () => {
    porte.reponse = [
      { id: 7, auteur: "titulaire", canal: "app", texte: "Où en sont les factures ?", le: "2026-12-22T08:00:00.000Z" },
      { id: 8, auteur: "clone", canal: "app", texte: "Trois sont en retard.", le: "2026-12-22T08:00:05.000Z", cartes: [{ genre: "choix", choix_c: "x" }] },
    ];
    const r = await lire("12", "?avant=40");
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(await r.json()).toEqual({
      echanges: [
        { id: 7, auteur: "titulaire", canal: "app", texte: "Où en sont les factures ?", le: "2026-12-22T08:00:00.000Z" },
        // Une carte que l'écran ne montre pas n'arrive pas au navigateur, comme pour le clone.
        { id: 8, auteur: "clone", canal: "app", texte: "Trois sont en retard.", le: "2026-12-22T08:00:05.000Z" },
      ],
    });
    expect(porte.appels).toEqual([{ methode: "GET", chemin: "/agents/12/conversation", requete: "?avant=40" }]);
  });

  it("le premier agent, le clone, n'est pas servi ici : sa conversation a sa seule adresse", async () => {
    expect((await lire("1")).status).toBe(404);
    expect(porte.appels).toEqual([]);
    await lireConversationClone(new Request("https://app.megga.ai/api/clone/conversation"));
    expect(porte.appels).toEqual([{ methode: "GET", chemin: "/conversation", requete: "" }]);
  });

  it("un identifiant qui n'en est pas un ne part jamais à la porte", async () => {
    for (const id of ["0", "-3", "01", "1.5", "abc", "12/../3", "9999999999", ""]) expect((await lire(id)).status, id).toBe(404);
    expect(porte.appels).toEqual([]);
  });

  it("sans session : 401, rien n'est demandé à la porte", async () => {
    etat.titulaire = null;
    expect((await lire("12")).status).toBe(401);
    expect(porte.appels).toEqual([]);
  });

  it("un agent que la porte ne connaît pas : 404, pour que l'écran le dise ; une panne reste une panne", async () => {
    porte.statut = 404;
    porte.reponse = { erreur: "agent introuvable" };
    expect((await lire("12")).status).toBe(404);
    porte.statut = 500;
    expect((await lire("12")).status).toBe(503);
  });
});

describe("l'adresse d'une conversation", () => {
  it("celle du clone, celle d'un autre agent, et rien d'autre", () => {
    for (const c of ["/clone", "/clone/agents/2", "/clone/agents/987654321"]) expect(estConversation(c), c).toBe(true);
    for (const c of ["/clone/", "/clone/agents", "/clone/agents/", "/clone/agents/0", "/clone/agents/02", "/clone/agents/2/fiche", "/clone/journal", "/clone/reglages", "/clone/agents/abc"]) expect(estConversation(c), c).toBe(false);
  });
});

describe("le message en cours d'une conversation", () => {
  it("se garde sous une clé par conversation : celle du clone, celle de chaque agent", () => {
    expect(cleSaisie()).toBe("clone-saisie");
    expect(cleSaisie(12)).toBe("clone-saisie:12");
    expect(cleSaisie(12)).not.toBe(cleSaisie(13));
  });

  it("la déconnexion les oublie tous, et ce qui attendait d'être remis au clone, sans toucher au reste de l'onglet", () => {
    const garde = new Map<string, string>([["clone-saisie", "a"], ["clone-saisie:12", "b"], ["clone-saisie:7", "c"], ["clone-cible", "d"], ["clone-saisies", "e"], ["autre", "f"]]);
    vi.stubGlobal("sessionStorage", {
      get length() {
        return garde.size;
      },
      key: (i: number) => [...garde.keys()][i] ?? null,
      removeItem: (k: string) => void garde.delete(k),
    });
    vi.stubGlobal("localStorage", { length: 0, key: () => null, removeItem: () => {}, getItem: () => null });
    oublierSaisie();
    expect([...garde.keys()].sort()).toEqual(["autre", "clone-saisies"]);
  });
});

describe("qui a préparé une action à valider", () => {
  const base = { id: 3, domaine: "mails", genre: "envoyer", outil: "envoyer_mail", apercu: { outil: "envoyer_mail" }, cause: null, motif: "reglage", lot: false, cree: "2026-12-22T08:00:00.000Z", expire: "2026-12-29T08:00:00.000Z" } as unknown as Carte;

  it("l'agent rendu par la porte est gardé : le clone (1) ou un autre agent", () => {
    expect(carte({ ...base, agent: 1 }).agent).toBe(1);
    expect(carte({ ...base, agent: 12 }).agent).toBe(12);
  });

  it("un clone d'avant, ou une valeur qui n'est pas un rang d'agent : rien, plutôt qu'un nom faux", () => {
    expect("agent" in carte(base)).toBe(false);
    for (const v of [0, -1, 1.5, "12", null, {}]) expect("agent" in carte({ ...base, agent: v } as unknown as Carte), String(v)).toBe(false);
  });
});
