import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as lireConversationAgent } from "@/app/api/clone/agents/[id]/conversation/route";
import { GET as lireConversationClone } from "@/app/api/clone/conversation/route";
import { retenirCompteOnglet } from "@/components/clone/compte-onglet";
import { cleSaisie, oublierBrouillons, oublierBrouillonsPartis, oublierSaisie } from "@/components/clone/etats";
import { oublierSessions } from "@/lib/clone";
import { ATTENTE_LISTE, attenteListe, ecranDeLAgent, estConversation } from "@/lib/clone-agents";
import { prendre, viser } from "@/lib/clone-cible";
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

/** Le stockage de l'onglet, simulé : ce que `sessionStorage` offre, sur une table. */
function onglet(depart: Record<string, string> = {}) {
  const garde = new Map<string, string>(Object.entries(depart));
  const s = {
    get length() {
      return garde.size;
    },
    key: (i: number) => [...garde.keys()][i] ?? null,
    getItem: (k: string) => garde.get(k) ?? null,
    setItem: (k: string, v: string) => void garde.set(k, v),
    removeItem: (k: string) => void garde.delete(k),
  };
  return { garde, s, cles: () => [...garde.keys()].sort() };
}

describe("le message en cours d'une conversation", () => {
  it("se garde sous une clé par compte et par conversation : celle du clone, celle de chaque agent", () => {
    expect(cleSaisie("uA")).toBe("clone-saisie:0:uA");
    expect(cleSaisie("uA", 12)).toBe("clone-saisie:12:uA");
    expect(cleSaisie("uA", 12)).not.toBe(cleSaisie("uA", 13));
    // Deux comptes n'ont jamais la même clé, ni pour le clone ni pour un agent du même rang.
    expect(cleSaisie("uA")).not.toBe(cleSaisie("uB"));
    expect(cleSaisie("uA", 12)).not.toBe(cleSaisie("uB", 12));
    // Un compte dont l'identifiant ressemble à la fin d'une autre clé reste le sien.
    expect(cleSaisie("12:uA")).not.toBe(cleSaisie("uA", 12));
  });

  it("un autre compte connecté dans le même onglet ne retrouve aucun brouillon", () => {
    // La session de A a expiré, l'onglet est resté ouvert : ses brouillons (dont une réponse d'agent transmise) y sont encore.
    const { s, garde, cles } = onglet({
      [cleSaisie("uA")]: "Lea a répondu : le bilan de A",
      [cleSaisie("uA", 12)]: "un message de A à son agent",
      "clone-cible": JSON.stringify({ ecran: "transmis", id: "le texte de A en route", t: Date.now(), compte: "uA" }),
      autre: "f",
    });
    // B arrive dans la coquille : la clé qu'il lit n'est pas celle de A, et rien de A ne reste dans l'onglet.
    expect(garde.get(cleSaisie("uB"))).toBeUndefined();
    expect(garde.get(cleSaisie("uB", 12))).toBeUndefined();
    oublierBrouillons(s, "uB");
    expect(cles()).toEqual(["autre"]);
  });

  it("l'arrivée d'un compte garde ses propres brouillons (un rechargement, sa session expirée puis rouverte)", () => {
    const cible = JSON.stringify({ ecran: "transmis", id: "x", t: Date.now(), compte: "uA" });
    const { s, garde, cles } = onglet({ [cleSaisie("uA")]: "a", [cleSaisie("uA", 12)]: "b", [cleSaisie("uB", 12)]: "c", "clone-cible": cible, "clone-saisies": "e" });
    oublierBrouillons(s, "uA");
    expect(cles()).toEqual([cleSaisie("uA"), cleSaisie("uA", 12), "clone-cible", "clone-saisies"].sort());
    expect(garde.get("clone-cible")).toBe(cible);
  });

  it("une clé de l'ancien format, sans compte, ne reste pour personne ; ni une cible sans compte ou illisible", () => {
    for (const cible of [JSON.stringify({ ecran: "transmis", id: "x", t: Date.now() }), "pas du JSON", JSON.stringify({ compte: 3 })]) {
      const { s, cles } = onglet({ "clone-saisie": "a", "clone-saisie:12": "b", "clone-saisie:uA": "c", "clone-cible": cible, [cleSaisie("uA", 7)]: "d" });
      oublierBrouillons(s, "uA");
      expect(cles()).toEqual([cleSaisie("uA", 7)]);
    }
  });

  it("la déconnexion les oublie tous, et ce qui attendait d'être remis au clone, sans toucher au reste de l'onglet", () => {
    const { s, cles } = onglet({ "clone-saisie": "a", "clone-saisie:12": "b", [cleSaisie("uA")]: "c", [cleSaisie("uA", 7)]: "d", "clone-cible": JSON.stringify({ ecran: "transmis", id: "x", t: 1, compte: "uA" }), "clone-saisies": "e", autre: "f" });
    vi.stubGlobal("sessionStorage", s);
    vi.stubGlobal("localStorage", { length: 0, key: () => null, removeItem: () => {}, getItem: () => null });
    oublierSaisie();
    expect(cles()).toEqual(["autre", "clone-saisies"]);
  });

  it("le brouillon d'un agent qui n'est plus dans la liste ne reste pas ; ceux du clone, des agents présents et d'un autre compte ne bougent pas", () => {
    const { s, cles } = onglet({ [cleSaisie("uA")]: "a", [cleSaisie("uA", 7)]: "b", [cleSaisie("uA", 12)]: "c", [cleSaisie("uB", 12)]: "d", autre: "f" });
    oublierBrouillonsPartis(s, "uA", [1, 7]);
    expect(cles()).toEqual([cleSaisie("uA"), cleSaisie("uA", 7), cleSaisie("uB", 12), "autre"].sort());
  });
});

describe("ce qui attend d'arriver dans un autre écran", () => {
  const poser = (v: unknown) => onglet({ "clone-cible": JSON.stringify(v) });

  it("n'est remis qu'au compte qui l'a visé, et une seule fois", () => {
    const { s, cles } = poser({ ecran: "transmis", id: "le texte de A", t: Date.now(), compte: "uA" });
    vi.stubGlobal("sessionStorage", s);
    // B, arrivé dans le même onglet avant les dix secondes : rien, et la cible de A s'en va.
    expect(prendre("transmis", "uB")).toBeNull();
    expect(cles()).toEqual([]);
    const a = poser({ ecran: "transmis", id: "le texte de A", t: Date.now(), compte: "uA" });
    vi.stubGlobal("sessionStorage", a.s);
    expect(prendre("transmis", "uA")).toBe("le texte de A");
    expect(prendre("transmis", "uA")).toBeNull();
  });

  it("une cible de l'ancien format, sans compte, n'est remise à personne", () => {
    const { s, cles } = poser({ ecran: "transmis", id: "x", t: Date.now() });
    vi.stubGlobal("sessionStorage", s);
    expect(prendre("transmis", "uA")).toBeNull();
    expect(cles()).toEqual([]);
  });

  it("celle d'un autre écran attend le sien", () => {
    const { s, cles } = poser({ ecran: "journal", id: "fait:3", t: Date.now(), compte: "uA" });
    vi.stubGlobal("sessionStorage", s);
    expect(prendre("transmis", "uA")).toBeNull();
    expect(cles()).toEqual(["clone-cible"]);
  });

  it("viser écrit le compte de l'onglet avec la cible", () => {
    const { s, garde } = onglet();
    vi.stubGlobal("sessionStorage", s);
    vi.stubGlobal("window", { dispatchEvent: () => true });
    retenirCompteOnglet("uA");
    viser({ ecran: "transmis", id: "x" });
    expect(JSON.parse(garde.get("clone-cible") ?? "null")).toMatchObject({ ecran: "transmis", id: "x", compte: "uA" });
    expect(prendre("transmis", "uA")).toBe("x");
  });
});

describe("l'écran d'un agent", () => {
  it("la liste pas encore lue : la forme de l'écran ; l'agent présent : sa conversation", () => {
    expect(ecranDeLAgent({ lue: false, present: false, supprimeIci: false })).toBe("attente");
    expect(ecranDeLAgent({ lue: true, present: true, supprimeIci: false })).toBe("conversation");
  });

  it("disparu ailleurs (un 404 à la lecture ou à l'envoi, la liste relue sans lui) : l'écran le dit, sans renvoi muet", () => {
    expect(ecranDeLAgent({ lue: true, present: false, supprimeIci: false })).toBe("introuvable");
  });

  it("supprimé par le titulaire dans cet onglet, depuis la fiche : retour à la conversation du clone", () => {
    expect(ecranDeLAgent({ lue: true, present: false, supprimeIci: true })).toBe("retour");
  });
});

describe("la liste des agents qui ne vient pas", () => {
  it("chaque « Réessayer » relance le délai : un second échec ramène la panne, et ainsi de suite", () => {
    let e = ATTENTE_LISTE;
    expect(e.tarde).toBe(false);
    for (let i = 1; i <= 3; i++) {
      // Le délai passé sans liste : la panne, qu'on peut relancer.
      e = attenteListe(e, "delai");
      expect(e.tarde).toBe(true);
      // « Réessayer » : la forme de l'écran revient, et l'essai change (la minuterie, qui en dépend, repart).
      const avant = e.essai;
      e = attenteListe(e, "reessayer");
      expect(e.tarde).toBe(false);
      expect(e.essai).not.toBe(avant);
    }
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
