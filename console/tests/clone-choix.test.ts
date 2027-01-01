import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as lireConversation } from "@/app/api/clone/conversation/route";
import { POST as ecrireMessage } from "@/app/api/clone/messages/route";
import { POST as choisir } from "@/app/api/clone/taches/choisir/route";
import { CarteQuestion } from "@/app/clone/(logiciel)/choix";
import { oublierSessions } from "@/lib/clone";
import { annonceDesChoix, type CarteChoix, carteChoixDe, cartesChoix, choixDe, OPTION_MAX, OPTIONS_MAX, QUESTION_MAX, RELIRE_SUITE_MS } from "@/lib/clone-choix";
import { cartesDuFil } from "@/lib/clone-routines";
import { TC } from "@/lib/textes-clone";

// La question à choix du clone ou d'un agent, côté console : la carte relue champ par champ, la route qui n'envoie que la demande,
// le rang et l'option, ses refus en mots, et la carte dans ses trois états. La porte est simulée.

const etat = vi.hoisted(() => ({ titulaire: "t_essai" as string | null }));
vi.mock("@/lib/clone-session", () => ({ titulaireDe: async () => (etat.titulaire ? { utilisateur: "u1", lien: { titulaire: etat.titulaire, zone: "europe" } } : null) }));

const porte = { appels: [] as { methode: string; chemin: string; corps?: unknown }[], statut: 200, reponse: {} as unknown };
beforeEach(() => {
  oublierSessions();
  etat.titulaire = "t_essai";
  porte.appels.length = 0;
  porte.statut = 200;
  porte.reponse = { ok: true };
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

const TACHE = "6f1f7c1e-8a5b-4b58-9d2b-0c7f3c1b2a10";
const OUVERTE = { genre: "choix", tache: TACHE, rang: 0, question: "Quel devis envoyer ?", options: ["Le devis de mars", "Le devis d'avril"], etat: "attend" };

describe("la question relue", () => {
  it("garde les champs du contrat, et rien d'autre, dans ses trois états", () => {
    expect(carteChoixDe({ ...OUVERTE, choix_c: "x", jeton: 1 })).toEqual(OUVERTE);
    expect(carteChoixDe({ ...OUVERTE, etat: "choisie", choisie: 2 })).toEqual({ ...OUVERTE, etat: "choisie", choisie: 2 });
    // Une option choisie n'a de sens que sur une question répondue.
    expect(carteChoixDe({ ...OUVERTE, choisie: 2 })).toEqual(OUVERTE);
    expect(carteChoixDe({ ...OUVERTE, etat: "close" })).toEqual({ ...OUVERTE, etat: "close" });
  });

  it("un état inconnu, ou répondu sans option lisible : fermée, jamais à répondre", () => {
    for (const v of [{ etat: "autre" }, { etat: undefined }, { etat: "choisie" }, { etat: "choisie", choisie: 0 }, { etat: "choisie", choisie: 3 }, { etat: "choisie", choisie: "1" }])
      expect(carteChoixDe({ ...OUVERTE, ...v }), JSON.stringify(v)).toEqual({ ...OUVERTE, etat: "close" });
  });

  it("une option illisible ferme la question entière : les numéros des autres ne bougent pas", () => {
    for (const options of [["Un"], [], null, "Un", ["Un", ""], ["Un", 2], ["Un", " \n "], ["1", "2", "3", "4", "5"]])
      expect(carteChoixDe({ ...OUVERTE, options }), JSON.stringify(options)).toEqual({ ...OUVERTE, options: [], etat: "close" });
    // Celle que la porte ne sait plus lire.
    expect(carteChoixDe({ ...OUVERTE, question: "", options: [], etat: "close" })).toEqual({ ...OUVERTE, question: "", options: [], etat: "close" });
  });

  it("sans demande ni rang lisibles, elle n'est pas montrée", () => {
    for (const v of [null, [], "choix", { ...OUVERTE, genre: "routine" }, { ...OUVERTE, tache: "a/b" }, { ...OUVERTE, tache: 3 }, { ...OUVERTE, rang: -1 }, { ...OUVERTE, rang: 1.5 }, { ...OUVERTE, rang: undefined }, { ...OUVERTE, rang: 21 }])
      expect(carteChoixDe(v), JSON.stringify(v)).toBeNull();
  });

  it("ses textes : sans caractère invisible, bornés ; une option tient sur une ligne", () => {
    const c = carteChoixDe({ ...OUVERTE, question: "Lequel\u202e ?" + "x".repeat(2 * QUESTION_MAX), options: ["Le devis\n de mars", "y".repeat(400)] });
    expect(c?.question.startsWith("Lequel  ?")).toBe(true);
    expect(c?.question).toHaveLength(QUESTION_MAX);
    expect(c?.options[0]).toBe("Le devis de mars");
    expect(c?.options[1]).toHaveLength(OPTION_MAX);
  });

  it("plusieurs questions d'une demande : chacune une fois, avec les autres cartes du fil", () => {
    expect(cartesChoix([OUVERTE, OUVERTE, { ...OUVERTE, rang: 1 }]).map((c) => c.rang)).toEqual([0, 1]);
    expect(cartesChoix(null)).toEqual([]);
    expect(cartesDuFil([OUVERTE, { genre: "connexion", service: "notion", nom: "Notion" }]).map((c) => c.genre)).toEqual(["connexion", "choix"]);
  });

  it("annoncée avec ses options numérotées, seulement si elle attend", () => {
    const [c] = cartesChoix([OUVERTE]);
    expect(annonceDesChoix([c])).toEqual(["Quel devis envoyer ?\n1. Le devis de mars\n2. Le devis d'avril"]);
    expect(annonceDesChoix([{ ...c, etat: "close" }])).toEqual([]);
  });

  it("les bornes du moteur, recopiées, sont les siennes ; la suite est guettée deux minutes", () => {
    const moteur = readFileSync(join(__dirname, "../../clone/src/titulaire/question.ts"), "utf8");
    expect(moteur).toContain(`export const QUESTION_MAX = ${QUESTION_MAX};`);
    expect(moteur).toContain(`export const OPTION_MAX = ${OPTION_MAX};`);
    expect(moteur).toContain(`export const OPTIONS_MAX = ${OPTIONS_MAX};`);
    const total = RELIRE_SUITE_MS.reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThan(110_000);
    expect(total).toBeLessThan(130_000);
  });
});

describe("la réponse envoyée", () => {
  const ecrit = (corps: unknown, origine = "https://app.megga.ai") =>
    choisir(new Request("https://app.megga.ai/api/clone/taches/choisir", { method: "POST", headers: { origin: origine, "content-type": "application/json" }, body: JSON.stringify(corps) }));

  it("seuls la demande, le rang et l'option partent", async () => {
    const r = await ecrit({ tache: TACHE, rang: 1, option: 2, texte: "autre" });
    expect([r.status, await r.json()]).toEqual([200, { ok: true }]);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(porte.appels).toEqual([{ methode: "POST", chemin: "/taches/choisir", corps: { tache: TACHE, rang: 1, option: 2 } }]);
  });

  it("relue avant la porte : l'origine, le titulaire, la demande, le rang, l'option", async () => {
    expect((await ecrit({ tache: TACHE, rang: 0, option: 1 }, "https://autre.test")).status).toBe(403);
    etat.titulaire = null;
    expect((await ecrit({ tache: TACHE, rang: 0, option: 1 })).status).toBe(401);
    etat.titulaire = "t_essai";
    for (const c of [null, {}, [], { tache: "a/b", rang: 0, option: 1 }, { tache: TACHE, option: 1 }, { tache: TACHE, rang: -1, option: 1 }, { tache: TACHE, rang: 0 }, { tache: TACHE, rang: 0, option: 0 }, { tache: TACHE, rang: 0, option: 5 }, { tache: TACHE, rang: 0, option: "1" }]) {
      expect(choixDe(c), JSON.stringify(c)).toBeNull();
      expect((await ecrit(c)).status, JSON.stringify(c)).toBe(400);
    }
    expect(porte.appels).toEqual([]);
  });

  it("les refus de la porte en mots : close ou introuvable, la carte se ferme ; au repos, la question reste ouverte", async () => {
    const cas: [number, string, number, string, boolean][] = [
      [404, "question introuvable", 404, TC.choix.fermee, true],
      [409, "question close", 409, TC.choix.fermee, true],
      [409, "clone arrêté : pause", 409, TC.enPause, false],
      [409, "clone arrêté : coupure", 409, TC.cloneCoupe, false],
      [409, "clone arrêté : attente", 409, TC.choix.cloneAttend, false],
      [409, "clone arrêté : jour", 409, TC.limiteDuJour, false],
      [409, "clone arrêté : inconnu", 409, TC.erreurGenerale, false],
      [409, "agent en pause", 409, TC.choix.agentEnPause, false],
      [409, "agent archivé", 409, TC.choix.agentArchive, false],
      [400, "option invalide", 400, TC.erreurChamps, false],
      [429, "trop", 429, TC.erreurTropDeDemandes, false],
      [500, "panne", 503, TC.erreurGenerale, false],
    ];
    vi.spyOn(console, "error").mockImplementation(() => {});
    for (const [statut, message, rendu, erreur, close] of cas) {
      porte.statut = statut;
      porte.reponse = { erreur: message };
      const r = await ecrit({ tache: TACHE, rang: 0, option: 1 });
      expect([r.status, await r.json()], message).toEqual([rendu, { erreur, ...(close ? { close: true } : {}) }]);
    }
  });
});

describe("la question dans le fil", () => {
  it("la réponse d'un message faite seulement d'une question la porte ; la conversation relue aussi", async () => {
    porte.reponse = { reponse: "", cartes: [{ ...OUVERTE, choix_c: "x" }] };
    const r = await ecrireMessage(new Request("https://app.megga.ai/api/clone/messages", { method: "POST", headers: { origin: "https://app.megga.ai", "content-type": "application/json" }, body: JSON.stringify({ texte: "Envoie le devis" }) }));
    expect(await r.json()).toEqual({ reponse: "", cartes: [OUVERTE] });
    porte.reponse = [{ id: 8, auteur: "clone", canal: "app", texte: "", cartes: [{ ...OUVERTE, etat: "choisie", choisie: 1, choix_c: "x" }] }];
    const c = await lireConversation(new Request("https://app.megga.ai/api/clone/conversation"));
    expect(await c.json()).toEqual({ echanges: [{ id: 8, auteur: "clone", canal: "app", texte: "", cartes: [{ ...OUVERTE, etat: "choisie", choisie: 1 }] }] });
  });
});

describe("la carte", () => {
  const rendre = (carte: Partial<CarteChoix>, occupe = false) => renderToStaticMarkup(createElement(CarteQuestion, { carte: { ...(OUVERTE as CarteChoix), ...carte }, occupe, choisir: async () => null, rendreFocus: () => {} }));

  it("à répondre : un bouton par option, dans un groupe nommé par la question", () => {
    const h = rendre({});
    expect(h.match(/<button type="button" aria-disabled="false"/g)).toHaveLength(2);
    const id = /<p id="([^"]+)"[^>]*>Quel devis envoyer \?/.exec(h)?.[1];
    expect(id).toBeTruthy();
    expect(h).toContain(`role="group" aria-labelledby="${id}"`);
    expect(h).not.toContain(TC.choix.repondu);
    expect(h).not.toContain(TC.choix.fermee);
  });

  it("pendant qu'un message part, aucune option ne se choisit", () => {
    expect(rendre({}, true).match(/aria-disabled="true"/g)).toHaveLength(2);
  });

  it("répondue : plus de bouton, l'option choisie est dite, une seule fois", () => {
    const h = rendre({ etat: "choisie", choisie: 2 });
    expect(h).not.toContain("<button");
    expect(h).toContain(TC.choix.repondu);
    expect(h.split(TC.choix.votreChoix)).toHaveLength(2);
    expect(h).toMatch(new RegExp(`${TC.choix.votreChoix}</span>Le devis d(&#x27;|')avril`));
  });

  it("fermée : ses options pâles, sans bouton ; illisible, son état seul", () => {
    const h = rendre({ etat: "close" });
    expect(h).not.toContain("<button");
    expect(h).toContain(TC.choix.fermee);
    expect(h).toContain("Le devis de mars");
    const vide = rendre({ question: "", options: [], etat: "close" });
    expect(vide).toContain(TC.choix.fermee);
    expect(vide).not.toContain("role=\"group\"");
  });
});
