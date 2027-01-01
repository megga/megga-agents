import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE as supprimer, PUT as modifier } from "@/app/api/clone/agents/[id]/route";
import { PUT as poserEtat } from "@/app/api/clone/agents/[id]/etat/route";
import { GET as image } from "@/app/api/clone/agents/[id]/image/route";
import { GET as lister, POST as creer } from "@/app/api/clone/agents/route";
import { oublierSessions } from "@/lib/clone";
import { agentDe, agentsDe, couleurDe, creationDe, etatDe, idAgent, modificationDe, prenomAgent, SPECIALITE_MAX } from "@/lib/clone-agents";
import { SPECIALISTES } from "@/lib/clone-specialistes";
import { tropLongAComposer } from "@/lib/texte-borne";
import { TC } from "@/lib/textes-clone";
import { texteDOrigine, uneLigne } from "../../clone/src/titulaire/texte-borne";

// Les agents du titulaire (lot A du multi-agents, l'écran) : la relecture des réponses de la porte, champ par champ, ce que le
// navigateur peut envoyer, et les routes de la console. La porte est simulée.

// La vraie garde du compte (lib/clone-session.ts) sur une session simulée : un onglet qui nomme un autre compte
// (x-megga-compte) est refusé comme sans session.
const etat = vi.hoisted(() => ({ titulaire: "t_essai" as string | null }));
vi.mock("@/lib/auth", () => ({
  sessionDe: async () => (etat.titulaire ? { user: { id: "u1" }, session: {} } : null),
  facteursDe: async () => ({}),
}));
vi.mock("@/lib/base", () => ({ pret: async () => ({}) }));
vi.mock("@/lib/clone", async (original) => ({
  ...(await original<typeof import("@/lib/clone")>()),
  cloneDe: async () => (etat.titulaire ? { titulaire: etat.titulaire, zone: "europe" } : undefined),
  facteurExige: async () => false,
}));

vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));

const porte = {
  appels: [] as { methode: string; chemin: string; corps?: unknown }[],
  statut: 200,
  reponse: {} as unknown,
  entetes: {} as Record<string, string>,
  brut: null as Uint8Array | null,
};

beforeEach(() => {
  oublierSessions();
  etat.titulaire = "t_essai";
  porte.appels.length = 0;
  porte.statut = 200;
  porte.reponse = {};
  porte.entetes = {};
  porte.brut = null;
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_JETON", "jeton-de-la-console-des-essais-32-caracteres-au-moins");
  vi.stubEnv("BETTER_AUTH_URL", "https://console.megga.ai");
  vi.stubEnv("APP_URL", "https://app.megga.ai");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const u = new URL(url);
      if (u.pathname === "/interne/session") return Response.json({ jeton: "session-porte" });
      porte.appels.push({ methode: init.method ?? "GET", chemin: u.pathname, corps: init.body ? JSON.parse(String(init.body)) : undefined });
      if (porte.brut) return new Response(porte.brut as BodyInit, { status: porte.statut, headers: porte.entetes });
      return Response.json(porte.reponse, { status: porte.statut });
    }),
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const spec = SPECIALISTES[0];
const CLONE = { id: 1, premier: true, prenom: "Zephi", specialite: null, consigne: null, outils: ["lire_mails"], couleur: null, image: { mascotte: "Zephi" } };
const NILO = { id: 2, premier: false, prenom: "Nilo", specialite: { catalogue: spec.id, nom: "Brand Guardian" }, consigne: "secret de fabrication", outils: ["lire_mails"], couleur: "#22C55E", image: { mascotte: "Nilo" } };
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

const requete = (chemin: string, methode: string, corps?: unknown, origine = "https://app.megga.ai", compte = "u1") =>
  new Request(`https://app.megga.ai${chemin}`, {
    method: methode,
    headers: { "content-type": "application/json", origin: origine, "x-megga-compte": compte },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });
const params = (id: string) => ({ params: Promise.resolve({ id }) });

describe("la relecture d'un agent", () => {
  it("ne garde que les champs de l'écran, le nom français du spécialiste, la couleur en minuscules", () => {
    const a = agentDe(NILO, (id) => (id === spec.id ? spec.nom : undefined));
    expect(a).toEqual({ id: 2, premier: false, prenom: "Nilo", specialite: { catalogue: spec.id, nom: spec.nom }, couleur: "#22c55e", image: { mascotte: "Nilo" }, pause: false, archive: false, voix: null });
    expect(a).not.toHaveProperty("consigne");
    expect(a).not.toHaveProperty("outils");
  });

  it("refuse un agent illisible et nettoie ce qui est douteux", () => {
    for (const v of [null, [], "x", { id: 0, prenom: "A" }, { id: 1.5, prenom: "A" }, { id: "2", prenom: "A" }, { id: 2 }, { id: 2, prenom: "   " }, { id: 2, prenom: "x".repeat(41) }])
      expect(agentDe(v), JSON.stringify(v)).toBeNull();
    const a = agentDe({ id: 3, prenom: " Al\u0000ix\n ", specialite: { libre: "x".repeat(81) }, couleur: "rouge", image: { mascotte: "Inconnu" } });
    expect(a).toEqual({ id: 3, premier: false, prenom: "Al ix", specialite: null, couleur: null, image: null, pause: false, archive: false, voix: null });
    expect(agentDe({ id: 4, prenom: "A", image: { importee: true, url: "https://ailleurs.test" } })?.image).toEqual({ importee: true });
    // Le clone n'a jamais de spécialité.
    expect(agentDe({ ...CLONE, specialite: { libre: "x" } })?.specialite).toBeNull();
  });

  it("lit la pause et l'archive en booléens stricts ; le clone n'est jamais archivé", () => {
    expect(agentDe({ ...NILO, pause: true, archive: true })).toMatchObject({ pause: true, archive: true });
    for (const [pause, archive] of [[1, 1], ["true", "oui"], [null, undefined], [{}, []]])
      expect(agentDe({ ...NILO, pause, archive }), JSON.stringify([pause, archive])).toMatchObject({ pause: false, archive: false });
    expect(agentDe({ ...CLONE, pause: true, archive: true })).toMatchObject({ pause: true, archive: false });
  });

  it("garde une liste propre : lisibles, un par identifiant, le clone d'abord", () => {
    const l = agentsDe([NILO, "bruit", CLONE, { ...NILO, prenom: "Double" }]);
    expect(l.map((a) => [a.id, a.prenom])).toEqual([
      [1, "Zephi"],
      [2, "Nilo"],
    ]);
    expect(agentsDe({ agents: [] })).toEqual([]);
  });

  it("donne au clone le bleu de la toile, aux autres leur couleur ou une teinte stable", () => {
    expect(couleurDe({ id: 1, couleur: null })).toBe("#3b82f6");
    expect(couleurDe({ id: 1, couleur: "#ef4444" })).toBe("#ef4444");
    expect(couleurDe({ id: 7, couleur: null })).toBe(couleurDe({ id: 7, couleur: null }));
  });
});

/** Les longueurs des textes que `normalize` reçoit pendant `f`. */
function recus(f: () => unknown): number[] {
  const espion = vi.spyOn(String.prototype, "normalize");
  try {
    f();
    return espion.mock.contexts.map((t) => String(t).length);
  } finally {
    espion.mockRestore();
  }
}

/** Ce que le clone garde d'un texte reçu : sur une ligne, puis composé (clone/src/titulaire/agents.ts, lireEntree). */
const garde = (t: string) => uneLigne(t).normalize("NFC");

describe("un texte est borné avant le nettoyage", () => {
  /** Une lettre composée, et ses quatre points de code. */
  const LETTRE = "\u1fa7";
  const EN_QUATRE = LETTRE.normalize("NFD");
  const cree = (prenom: unknown, libre: unknown) => creationDe({ prenom, specialite: { libre }, image: { mascotte: "Kumo" } }, () => false);

  it("une lettre composée s'écrit en quatre points de code au plus", () => {
    expect([...EN_QUATRE]).toHaveLength(4);
    let plus = 0;
    for (let c = 0; c <= 0x10ffff; c++) if (c < 0xd800 || c > 0xdfff) plus = Math.max(plus, [...String.fromCodePoint(c).normalize("NFD")].length);
    expect(plus).toBe(4);
    for (const signe of ["a", "\u{1f33f}"]) expect([tropLongAComposer(signe.repeat(40), 10), tropLongAComposer(signe.repeat(41), 10)], signe).toEqual([false, true]);
  });

  it("la spécialité : trop longue, refusée sans être composée", () => {
    for (const n of [4 * SPECIALITE_MAX + 1, 5000]) {
      expect(cree("Lea", "a".repeat(n))).toEqual({ champ: "specialite" });
      expect(Math.max(...recus(() => cree("Lea", "a".repeat(n))))).toBeLessThanOrEqual(4 * SPECIALITE_MAX);
    }
    // Des blancs et des invisibles resserrés avant elle : ils ne comptent pas.
    expect(Math.max(...recus(() => cree("Lea", `Jardin${" \u200b\n".repeat(5000)}potager`)))).toBeLessThanOrEqual(4 * SPECIALITE_MAX);
  });

  it("la spécialité à sa borne : lettres décomposées, émojis, blancs, acceptés comme avant", () => {
    const lue = (t: string) => (cree("Lea", t) as { specialite?: { libre: string } }).specialite?.libre;
    expect(lue(EN_QUATRE.repeat(SPECIALITE_MAX))).toBe(LETTRE.repeat(SPECIALITE_MAX));
    expect(cree("Lea", EN_QUATRE.repeat(SPECIALITE_MAX + 1))).toEqual({ champ: "specialite" });
    expect(lue("\u{1f33f}".repeat(SPECIALITE_MAX))).toBe("\u{1f33f}".repeat(SPECIALITE_MAX));
    expect(lue(`${" \u200b\n".repeat(5000)}Jardin${"\t ".repeat(5000)}et potager${"\u2028".repeat(5000)}`)).toBe("Jardin et potager");
  });

  it("la spécialité rend le même texte qu'une composition suivie du nettoyage, sur des textes tirés au hasard", () => {
    const avant = (t: string) => t.normalize("NFC").replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ").replace(/\s+/g, " ").trim();
    const SIGNES = ["a", "E", "e\u0301", " \u0301", "\u200b\u0301", "o\u0302\u0323", "=\u0338", "=", EN_QUATRE, LETTRE, "\u212b", "\u1112\u1161\u11ab", "\u{1f33f}", "\u{1d15e}", "\ud83c", " ", "\u2000", "\u3000", "\u200b", "\u200d", "\u00ad", "\n", "\u0000", "\u2028", "\ufeff"];
    let graine = 20261223;
    const tirer = (n: number) => (graine = (graine * 48271) % 2147483647) % n;
    for (let i = 0; i < 1000; i++) {
      const t = Array.from({ length: tirer(130) }, () => SIGNES[tirer(SIGNES.length)]).join("");
      const a = avant(t);
      const c = cree("Lea", t);
      const part = (c as { specialite?: { libre: string } }).specialite?.libre;
      // Ce qui part, une fois nettoyé par le clone, est ce texte ; son texte d'origine est celui de la saisie, sur une ligne.
      expect(part === undefined ? c : { ...c, specialite: { libre: garde(part) } }, JSON.stringify(t)).toEqual(a && [...a].length <= SPECIALITE_MAX ? { prenom: "Lea", specialite: { libre: a }, image: { mascotte: "Kumo" } } : { champ: "specialite" });
      if (part !== undefined) expect(texteDOrigine(part).normalize("NFC"), JSON.stringify(t)).toBe(texteDOrigine(t).replace(/[\n\t]/g, " ").normalize("NFC"));
    }
  });

  it("le prénom : trop long, refusé sans être composé ; à sa borne, accepté comme avant", () => {
    for (const n of [161, 5000]) {
      expect(cree("a".repeat(n), "Jardin")).toEqual({ champ: "prenom" });
      expect(modificationDe({ prenom: "a".repeat(n) })).toEqual({ champ: "prenom" });
      expect(recus(() => prenomAgent("a".repeat(n)))).toEqual([]);
    }
    expect(prenomAgent("e\u0301".repeat(40))).toBe("\u00e9".repeat(40));
    expect(prenomAgent("e\u0301".repeat(41))).toBeNull();
    expect(prenomAgent(EN_QUATRE.repeat(40))).toBe(LETTRE.repeat(40));
    expect(prenomAgent(`${" \n".repeat(5000)}N\u2019Golo${"\t".repeat(5000)}`)).toBe("N'Golo");
    expect(recus(() => prenomAgent(`${" ".repeat(5000)}Lea`))).toEqual([3]);
  });
});

describe("ce que le navigateur envoie", () => {
  const connu = (id: string) => id === spec.id;
  it("une création : prénom, spécialité, image ; rien d'autre ne part", () => {
    expect(creationDe({ prenom: " Léa ", specialite: { catalogue: spec.id }, image: { mascotte: "Kumo" }, outils: ["envoyer_mail"], consigne: "x" }, connu)).toEqual({
      prenom: "Léa",
      specialite: { catalogue: spec.id },
      image: { mascotte: "Kumo" },
    });
    expect(creationDe({ prenom: "Léa", specialite: { libre: "  Fleuriste  " }, image: { type: "image/png", image: PNG } }, connu)).toEqual({
      prenom: "Léa",
      specialite: { libre: "Fleuriste" },
      image: { type: "image/png", image: PNG },
    });
  });

  it("refuse le premier champ douteux", () => {
    expect(creationDe(null, connu)).toEqual({ champ: "corps" });
    expect(creationDe({ prenom: "L3a", specialite: { libre: "x" }, image: { mascotte: "Kumo" } }, connu)).toEqual({ champ: "prenom" });
    expect(creationDe({ prenom: "Léa", specialite: { catalogue: "inconnu" }, image: { mascotte: "Kumo" } }, connu)).toEqual({ champ: "specialite" });
    expect(creationDe({ prenom: "Léa", specialite: { libre: "x".repeat(81) }, image: { mascotte: "Kumo" } }, connu)).toEqual({ champ: "specialite" });
    expect(creationDe({ prenom: "Léa", specialite: { libre: "x" } }, connu)).toEqual({ champ: "image" });
    expect(creationDe({ prenom: "Léa", specialite: { libre: "x" }, image: { type: "image/gif", image: PNG } }, connu)).toEqual({ champ: "image" });
    expect(creationDe({ prenom: "Léa", specialite: { libre: "x" }, image: { type: "image/png", image: "pas du base64!" } }, connu)).toEqual({ champ: "image" });
    expect(creationDe({ prenom: "Léa", specialite: { libre: "x" }, image: { type: "image/png", image: "A".repeat(540_000) } }, connu)).toEqual({ champ: "image" });
  });

  it("une modification : prénom, image ou couleur de la fiche, au moins un", () => {
    expect(modificationDe({ couleur: "#8B5CF6", outils: [] })).toEqual({ couleur: "#8b5cf6" });
    expect(modificationDe({ couleur: "#123456" })).toEqual({ champ: "couleur" });
    expect(modificationDe({ prenom: "Nina", image: { mascotte: "Tilo" } })).toEqual({ prenom: "Nina", image: { mascotte: "Tilo" } });
    expect(modificationDe({})).toEqual({ champ: "corps" });
    expect(modificationDe({ specialite: { libre: "x" } })).toEqual({ champ: "corps" });
  });

  it("un identifiant d'adresse : un entier positif écrit simplement", () => {
    expect(idAgent("12")).toBe(12);
    for (const v of ["0", "012", "-1", "1.5", "1e3", "abc", "", "9999999999"]) expect(idAgent(v), v).toBeNull();
  });
});

describe("api/clone/agents", () => {
  it("la liste part de la porte et revient relue", async () => {
    porte.reponse = [CLONE, NILO];
    const r = await lister(requete("/api/clone/agents", "GET"));
    expect(r.status).toBe(200);
    expect(porte.appels).toEqual([{ methode: "GET", chemin: "/agents", corps: undefined }]);
    const l = await r.json();
    expect(l).toHaveLength(2);
    expect(l[1].specialite).toEqual({ catalogue: spec.id, nom: spec.nom });
    expect(JSON.stringify(l)).not.toContain("secret de fabrication");
    expect(JSON.stringify(l)).not.toContain("lire_mails");
  });

  it("sans titulaire, rien ne part", async () => {
    etat.titulaire = null;
    expect((await lister(requete("/api/clone/agents", "GET"))).status).toBe(401);
    expect((await creer(requete("/api/clone/agents", "POST", { prenom: "Léa" }))).status).toBe(401);
    expect(porte.appels).toHaveLength(0);
  });

  it("une création part relue, sans outils, et revient en 201", async () => {
    porte.statut = 201;
    porte.reponse = { ...NILO, id: 5, prenom: "Léa" };
    const r = await creer(requete("/api/clone/agents", "POST", { prenom: "Léa", specialite: { catalogue: spec.id }, image: { mascotte: "Nilo" }, outils: ["envoyer_mail"] }));
    expect(r.status).toBe(201);
    expect(porte.appels[0]).toEqual({ methode: "POST", chemin: "/agents", corps: { prenom: "Léa", specialite: { catalogue: spec.id }, image: { mascotte: "Nilo" } } });
    expect((await r.json()).id).toBe(5);
  });

  it("une spécialité écrite : le clone en garde le même texte, et le secret se cherche aussi dans le texte d'origine", async () => {
    const recue = async (libre: string) => {
      porte.appels.length = 0;
      await creer(requete("/api/clone/agents", "POST", { prenom: "Léa", specialite: { libre }, image: { mascotte: "Nilo" } }));
      return (porte.appels[0].corps as { specialite: { libre: string } }).specialite.libre;
    };
    const cle = ["ghp", "R7tY9wZ3aBcD5eF6gH8jK1mN2pQ4sT6uV8xY"].join("_");
    const part = await recue(` Range\n${cle.replace(/^.{14}/, "$&\u200b")} \ufeff`);
    expect(texteDOrigine(part)).toBe(`Range ${cle.replace(/^.{14}/, "$&\ufeff")}`);
    expect(garde(part)).toBe(`Range ${cle.replace(/^.{14}/, "$& ")}`);
    expect(texteDOrigine(await recue(cle.replace(/^.{14}/, "$&\u0000\u200b")))).toBe(cle.replace(/^.{14}/, "$&\ufeff"));
    expect(garde(await recue("Potager \u{1f469}\u200d\u{1f33e}"))).toBe("Potager \u{1f469} \u{1f33e}");
  });

  it("refuse une autre origine, et un champ douteux avant la porte, avec son texte", async () => {
    expect((await creer(requete("/api/clone/agents", "POST", {}, "https://ailleurs.test"))).status).toBe(403);
    const r = await creer(requete("/api/clone/agents", "POST", { prenom: "<b>", specialite: { libre: "x" }, image: { mascotte: "Nilo" } }));
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ erreur: TC.agents.prenomRefuse, champ: "prenom" });
    expect(porte.appels).toHaveLength(0);
  });

  it("dit les refus de la porte avec ses propres textes", async () => {
    const corps = { prenom: "Léa", specialite: { libre: "Fleuriste" }, image: { mascotte: "Nilo" } };
    porte.statut = 409;
    porte.reponse = { erreur: "trop d'agents", champ: "agents" };
    let r = await creer(requete("/api/clone/agents", "POST", corps));
    expect(r.status).toBe(409);
    expect(await r.json()).toEqual({ erreur: TC.agents.tropDAgents(100), champ: "agents" });
    porte.statut = 400;
    porte.reponse = { erreur: "image invalide", champ: "image" };
    r = await creer(requete("/api/clone/agents", "POST", corps));
    expect(await r.json()).toEqual({ erreur: TC.agents.imageRefusee, champ: "image" });
    porte.statut = 500;
    porte.reponse = { erreur: "détail interne" };
    r = await creer(requete("/api/clone/agents", "POST", corps));
    expect(r.status).toBe(503);
    expect(await r.json()).toEqual({ erreur: TC.erreurGenerale });
  });

  it("une réponse illisible de la porte n'arrive pas au navigateur", async () => {
    porte.statut = 201;
    porte.reponse = { ok: true };
    const r = await creer(requete("/api/clone/agents", "POST", { prenom: "Léa", specialite: { libre: "x" }, image: { mascotte: "Nilo" } }));
    expect(r.status).toBe(502);
  });
});

describe("api/clone/agents/[id]", () => {
  it("une couleur part au clone ; son prénom ou son image, jamais", async () => {
    porte.reponse = { ...CLONE, couleur: "#ef4444" };
    const r = await modifier(requete("/api/clone/agents/1", "PUT", { couleur: "#EF4444" }), params("1"));
    expect(r.status).toBe(200);
    expect(porte.appels[0]).toEqual({ methode: "PUT", chemin: "/agents/1", corps: { couleur: "#ef4444" } });
    expect((await r.json()).couleur).toBe("#ef4444");
    expect((await modifier(requete("/api/clone/agents/1", "PUT", { prenom: "Autre" }), params("1"))).status).toBe(409);
    expect(porte.appels).toHaveLength(1);
  });

  it("refuse une autre origine pour une modification", async () => {
    expect((await modifier(requete("/api/clone/agents/2", "PUT", { couleur: "#ef4444" }, "https://ailleurs.test"), params("2"))).status).toBe(403);
    expect(porte.appels).toHaveLength(0);
  });

  it("refuse un onglet qui nomme un autre compte, sur chaque route", async () => {
    const autre = (chemin: string, methode: string, corps?: unknown) => requete(chemin, methode, corps, "https://app.megga.ai", "u2");
    expect((await lister(autre("/api/clone/agents", "GET"))).status).toBe(401);
    expect((await creer(autre("/api/clone/agents", "POST", { prenom: "Léa", specialite: { libre: "x" }, image: { mascotte: "Nilo" } }))).status).toBe(401);
    expect((await modifier(autre("/api/clone/agents/2", "PUT", { couleur: "#ef4444" }), params("2"))).status).toBe(401);
    expect((await supprimer(autre("/api/clone/agents/2", "DELETE"), params("2"))).status).toBe(401);
    expect((await image(autre("/api/clone/agents/2/image", "GET"), params("2"))).status).toBe(401);
    expect(porte.appels).toHaveLength(0);
  });

  it("refuse un corps trop lourd avant de le lire", async () => {
    const lourd = new Request("https://app.megga.ai/api/clone/agents", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://app.megga.ai", "x-megga-compte": "u1" },
      body: JSON.stringify({ prenom: "Léa", specialite: { libre: "x" }, image: { type: "image/png", image: "A".repeat(700_000) } }),
    });
    const r = await creer(lourd);
    expect(r.status).toBe(413);
    expect(await r.json()).toEqual({ erreur: TC.erreurChamps });
    expect(porte.appels).toHaveLength(0);
  });

  it("rend les refus de la porte au plus juste : session (401), champ inconnu (400), corps (413)", async () => {
    for (const [statut, reponse, attendu] of [
      [401, { erreur: "session" }, 401],
      [400, { erreur: "x" }, 400],
      [413, { erreur: "trop lourd" }, 413],
    ] as const) {
      porte.statut = statut;
      porte.reponse = reponse;
      oublierSessions();
      expect((await modifier(requete("/api/clone/agents/2", "PUT", { couleur: "#ef4444" }), params("2"))).status, String(statut)).toBe(attendu);
    }
  });

  it("une adresse douteuse ne part pas", async () => {
    expect((await modifier(requete("/api/clone/agents/x", "PUT", { couleur: "#ef4444" }), params("x"))).status).toBe(404);
    expect((await supprimer(requete("/api/clone/agents/01", "DELETE"), params("01"))).status).toBe(404);
    expect(porte.appels).toHaveLength(0);
  });

  it("supprimer part à la porte ; le clone ne se supprime pas", async () => {
    porte.reponse = { ok: true };
    expect((await supprimer(requete("/api/clone/agents/2", "DELETE"), params("2"))).status).toBe(200);
    expect(porte.appels[0]).toEqual({ methode: "DELETE", chemin: "/agents/2", corps: undefined });
    expect((await supprimer(requete("/api/clone/agents/1", "DELETE"), params("1"))).status).toBe(409);
    expect((await supprimer(requete("/api/clone/agents/2", "DELETE", undefined, "https://ailleurs.test"), params("2"))).status).toBe(403);
    expect(porte.appels).toHaveLength(1);
  });

  it("l'image importée passe par la console, jamais exécutable, et seulement une image", async () => {
    porte.brut = Uint8Array.from(atob(PNG), (c) => c.charCodeAt(0));
    porte.entetes = { "content-type": "image/png" };
    let r = await image(requete("/api/clone/agents/2/image", "GET"), params("2"));
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/png");
    expect(r.headers.get("content-security-policy")).toContain("sandbox");
    expect(porte.appels[0].chemin).toBe("/agents/2/image");
    porte.entetes = { "content-type": "text/html" };
    r = await image(requete("/api/clone/agents/2/image", "GET"), params("2"));
    expect(r.status).toBe(404);
  });
});

describe("api/clone/agents/[id]/etat", () => {
  it("relit l'état avant la porte : pause et/ou archive, des booléens, rien d'autre", () => {
    expect(etatDe({ pause: true })).toEqual({ pause: true });
    expect(etatDe({ archive: false })).toEqual({ archive: false });
    expect(etatDe({ pause: false, archive: true })).toEqual({ pause: false, archive: true });
    for (const v of [null, [], "pause", {}, { pause: true, couleur: "#ef4444" }, { prenom: "Léa" }, { pause: "oui" }, { archive: 1 }, { pause: null }, { pause: true, archive: "non" }])
      expect(etatDe(v), JSON.stringify(v)).toHaveProperty("champ");
  });

  it("relaie l'état à la porte et rend l'agent relu", async () => {
    porte.reponse = { ...NILO, pause: true, archive: false };
    const r = await poserEtat(requete("/api/clone/agents/2/etat", "PUT", { pause: true }), params("2"));
    expect(r.status).toBe(200);
    expect(porte.appels).toEqual([{ methode: "PUT", chemin: "/agents/2/etat", corps: { pause: true } }]);
    const a = await r.json();
    expect(a).toMatchObject({ id: 2, pause: true, archive: false });
    expect(a).not.toHaveProperty("consigne");
    porte.reponse = { ...NILO, pause: true, archive: true };
    expect(await (await poserEtat(requete("/api/clone/agents/2/etat", "PUT", { archive: true }), params("2"))).json()).toMatchObject({ archive: true });
    expect(porte.appels[1]).toEqual({ methode: "PUT", chemin: "/agents/2/etat", corps: { archive: true } });
  });

  it("la pause du clone passe par ici ; son archive est refusée avant la porte (409)", async () => {
    porte.reponse = { ...CLONE, pause: true };
    const r = await poserEtat(requete("/api/clone/agents/1/etat", "PUT", { pause: true }), params("1"));
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ id: 1, premier: true, pause: true, archive: false });
    expect(porte.appels).toEqual([{ methode: "PUT", chemin: "/agents/1/etat", corps: { pause: true } }]);
    for (const corps of [{ archive: true }, { pause: true, archive: false }])
      expect((await poserEtat(requete("/api/clone/agents/1/etat", "PUT", corps), params("1"))).status).toBe(409);
    expect(porte.appels).toHaveLength(1);
  });

  it("refuse avant la porte : une autre origine (403), sans session (401), une adresse douteuse (404), un corps faux (400)", async () => {
    expect((await poserEtat(requete("/api/clone/agents/2/etat", "PUT", { pause: true }, "https://ailleurs.test"), params("2"))).status).toBe(403);
    expect((await poserEtat(requete("/api/clone/agents/2/etat", "PUT", { pause: true }, "https://app.megga.ai", "u2"), params("2"))).status).toBe(401);
    etat.titulaire = null;
    expect((await poserEtat(requete("/api/clone/agents/2/etat", "PUT", { pause: true }), params("2"))).status).toBe(401);
    etat.titulaire = "t_essai";
    for (const id of ["x", "01", "0"]) expect((await poserEtat(requete(`/api/clone/agents/${id}/etat`, "PUT", { pause: true }), params(id))).status).toBe(404);
    for (const corps of [{}, { pause: true, prenom: "Léa" }, { couleur: "#ef4444" }, { pause: "oui" }, { archive: 1 }])
      expect((await poserEtat(requete("/api/clone/agents/2/etat", "PUT", corps), params("2"))).status, JSON.stringify(corps)).toBe(400);
    expect(porte.appels).toHaveLength(0);
  });

  it("rend les refus de la porte au plus juste : introuvable (404), coupé par MEGGA (409), session (401), panne (503)", async () => {
    for (const [statut, reponse, attendu] of [
      [404, { erreur: "agent introuvable", champ: "id" }, 404],
      [409, { erreur: "clone coupé par MEGGA : relance impossible", champ: "pause" }, 409],
      [401, { erreur: "session" }, 401],
      [500, { erreur: "erreur interne" }, 503],
    ] as const) {
      porte.statut = statut;
      porte.reponse = reponse;
      oublierSessions();
      const r = await poserEtat(requete("/api/clone/agents/1/etat", "PUT", { pause: false }), params("1"));
      expect(r.status, String(statut)).toBe(attendu);
      const texte = JSON.stringify(await r.json());
      expect(texte).not.toContain("relance impossible");
      expect(texte).not.toContain("erreur interne");
      // La coupure se dit au titulaire, avec nos mots.
      if (attendu === 409) expect(texte).toContain(TC.cloneCoupe);
      else expect(texte).not.toContain("MEGGA");
    }
  });
});
