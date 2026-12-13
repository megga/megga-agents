import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as lireConversation } from "@/app/api/clone/conversation/route";
import { POST as ecrireMessage } from "@/app/api/clone/messages/route";
import { POST as trancher } from "@/app/api/clone/routines/proposees/[id]/route";
import { oublierSessions } from "@/lib/clone";
import {
  avecHeure,
  avecJour,
  carteRoutineDe,
  cartesDuFil,
  cartesRoutine,
  decisionDe,
  type Frequence,
  heureEnMots,
  instantLocal,
  phrasesDesRoutines,
  prochainInstant,
  quandEnMots,
  titreDe,
  zoneDeLaCarte,
} from "@/lib/clone-routines";
import { type Apercu, type Carte, carte, causeEnMots } from "@/lib/clone-validation";
import { TC } from "@/lib/textes-clone";

// La routine dite (06.12.2026), côté console : la phrase de « Quand » comme la toile (horaire), la prochaine occurrence en
// parité avec le moteur (clone/src/titulaire/routines.ts, prochainInstant ; mêmes cas que clone/test/routines.test.ts), la
// carte relue sans champ inconnu, la route qui ne transmet que la décision, l'agent et la fréquence, et l'origine
// « Routine « titre » » dans À valider. La porte est simulée.

const etat = vi.hoisted(() => ({ titulaire: "t_essai" as string | null }));
vi.mock("@/lib/clone-session", () => ({
  titulaireDe: async () => (etat.titulaire ? { utilisateur: "u1", lien: { titulaire: etat.titulaire, zone: "europe" } } : null),
  preuvePlancher: async (t: { forte?: number }) => t.forte,
  facteursDuTitulaire: async () => ({ cle: false, code: false }),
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

const P = "Europe/Paris";
const utc = (iso: string) => Date.parse(iso);
const h = (s: string) => s.replace(/ /g, " ");
/** Le 3 décembre 2026 à 10 h à Paris (la toile : MAINT), un jeudi. */
const MAINT = utc("2026-12-03T09:00:00Z");

describe("la phrase de « Quand », comme la toile", () => {
  it("par semaine : cinq jours ouvrés, sept jours, un jour, plusieurs ; l'heure à la demi-heure ou non", () => {
    expect(quandEnMots({ semaine: [1, 2, 3, 4, 5], heure: "08:00" }, P, MAINT)).toBe(`En semaine, ${h("8 h")}`);
    expect(quandEnMots({ semaine: [1, 2, 3, 4, 5, 6, 7], heure: "07:00" }, P, MAINT)).toBe(`Chaque jour, ${h("7 h")}`);
    expect(quandEnMots({ semaine: [1], heure: "08:00" }, P, MAINT)).toBe(`Chaque lundi, ${h("8 h")}`);
    expect(quandEnMots({ semaine: [4, 1], heure: "08:30" }, P, MAINT)).toBe(`Chaque lundi et jeudi, ${h("8 h 30")}`);
    expect(quandEnMots({ semaine: [1, 2, 4], heure: "09:00" }, P, MAINT)).toBe(`Chaque lundi, mardi et jeudi, ${h("9 h")}`);
    expect(quandEnMots({ semaine: [6, 7], heure: "10:00" }, P, MAINT)).toBe(`Chaque samedi et dimanche, ${h("10 h")}`);
    // Six jours ouvrés ou plus, mais pas tous : nommés.
    expect(quandEnMots({ semaine: [1, 2, 3, 4, 6], heure: "08:00" }, P, MAINT)).toBe(`Chaque lundi, mardi, mercredi, jeudi et samedi, ${h("8 h")}`);
    expect(heureEnMots("08:15")).toBe(h("8 h 15"));
    expect(heureEnMots("00:30")).toBe(h("0 h 30"));
  });

  it("chaque jour, chaque mois (le 1er, le 28)", () => {
    expect(quandEnMots({ jour: "07:00" }, P, MAINT)).toBe(`Chaque jour, ${h("7 h")}`);
    expect(quandEnMots({ mois: 1, heure: "09:00" }, P, MAINT)).toBe(`Chaque mois, le 1er, ${h("9 h")}`);
    expect(quandEnMots({ mois: 28, heure: "09:00" }, P, MAINT)).toBe(`Chaque mois, le 28, ${h("9 h")}`);
  });

  it("une fois : Aujourd’hui, Demain, Hier, sinon le jour et la date, lus dans le fuseau", () => {
    expect(quandEnMots({ une_fois: utc("2026-12-03T17:00:00Z") }, P, MAINT)).toBe(`Aujourd’hui, ${h("18 h")}`);
    expect(quandEnMots({ une_fois: utc("2026-12-04T07:00:00Z") }, P, MAINT)).toBe(`Demain, ${h("8 h")}`);
    expect(quandEnMots({ une_fois: utc("2026-12-02T07:30:00Z") }, P, MAINT)).toBe(`Hier, ${h("8 h 30")}`);
    expect(quandEnMots({ une_fois: utc("2026-12-08T07:00:00Z") }, P, MAINT)).toBe(`Mardi 8 déc., ${h("8 h")}`);
    // 23 h 30 à Paris le 3 décembre, déjà le 4 à UTC : le jour est celui du titulaire.
    expect(quandEnMots({ une_fois: utc("2026-12-03T22:30:00Z") }, P, MAINT)).toBe(`Aujourd’hui, ${h("23 h 30")}`);
    expect(quandEnMots({ une_fois: utc("2026-12-04T05:00:00Z") }, "America/Los_Angeles", MAINT)).toBe(`Aujourd’hui, ${h("21 h")}`);
  });
});

describe("la prochaine occurrence, en parité avec le moteur", () => {
  it("chaque jour, changement d'heure compris (les cas du moteur)", () => {
    expect(prochainInstant({ jour: "07:30" }, P, utc("2026-12-03T12:00:00Z"))).toBe(utc("2026-12-04T06:30:00Z"));
    expect(prochainInstant({ jour: "07:30" }, P, utc("2026-12-03T05:00:00Z"))).toBe(utc("2026-12-03T06:30:00Z"));
    expect(prochainInstant({ jour: "07:30" }, P, utc("2026-03-28T12:00:00Z"))).toBe(utc("2026-03-29T05:30:00Z"));
    expect(prochainInstant({ jour: "07:30" }, P, utc("2026-10-24T12:00:00Z"))).toBe(utc("2026-10-25T06:30:00Z"));
    expect(prochainInstant({ jour: "23:30" }, "America/Los_Angeles", utc("2026-12-03T12:00:00Z"))).toBe(utc("2026-12-04T07:30:00Z"));
  });

  it("certains jours de la semaine, un jour du mois, une fois (les cas du moteur)", () => {
    expect(prochainInstant({ semaine: [1], heure: "08:00" }, P, utc("2026-12-03T12:00:00Z"))).toBe(utc("2026-12-07T07:00:00Z"));
    expect(prochainInstant({ semaine: [4, 6], heure: "08:00" }, P, utc("2026-12-03T12:00:00Z"))).toBe(utc("2026-12-05T07:00:00Z"));
    expect(prochainInstant({ semaine: [7], heure: "00:30" }, P, utc("2026-12-05T23:00:00Z"))).toBe(utc("2026-12-05T23:30:00Z"));
    expect(prochainInstant({ mois: 28, heure: "09:00" }, P, utc("2026-12-03T12:00:00Z"))).toBe(utc("2026-12-28T08:00:00Z"));
    expect(prochainInstant({ mois: 28, heure: "09:00" }, P, utc("2027-01-30T12:00:00Z"))).toBe(utc("2027-02-28T08:00:00Z"));
    expect(prochainInstant({ mois: 1, heure: "09:00" }, P, utc("2026-12-01T08:00:00Z"))).toBe(utc("2027-01-01T08:00:00Z"));
    expect(prochainInstant({ une_fois: 5000 }, P, 1000)).toBe(5000);
    expect(prochainInstant({ une_fois: 5000 }, P, 5000)).toBeNull();
  });

  it("une heure changée sur la carte : le même jour local pour une fois, à travers le changement d'heure", () => {
    // Le 28 mars 2026 à 8 h à Paris (UTC+1), mis à 9 h ; puis le 29 (UTC+2).
    expect(avecHeure({ une_fois: utc("2026-03-28T07:00:00Z") }, "09:00", P)).toEqual({ une_fois: utc("2026-03-28T08:00:00Z") });
    expect(avecHeure({ une_fois: utc("2026-03-29T06:00:00Z") }, "09:00", P)).toEqual({ une_fois: utc("2026-03-29T07:00:00Z") });
    expect(instantLocal(2026, 10, 25, "07:30", P)).toBe(utc("2026-10-25T06:30:00Z"));
    expect(avecHeure({ jour: "07:00" }, "08:15", P)).toEqual({ jour: "08:15" });
    expect(avecHeure({ semaine: [1], heure: "08:00" }, "08:30", P)).toEqual({ semaine: [1], heure: "08:30" });
    expect(avecHeure({ mois: 28, heure: "09:00" }, "07:00", P)).toEqual({ mois: 28, heure: "07:00" });
  });

  it("les jours : ajoutés triés, retirés, jamais le dernier ; rien hors d'une fréquence par semaine", () => {
    const f: Frequence = { semaine: [4], heure: "08:00" };
    expect(avecJour(f, 1)).toEqual({ semaine: [1, 4], heure: "08:00" });
    expect(avecJour({ semaine: [1, 4], heure: "08:00" }, 4)).toEqual({ semaine: [1], heure: "08:00" });
    expect(avecJour(f, 4)).toBe(f);
    expect(avecJour({ jour: "08:00" }, 1)).toEqual({ jour: "08:00" });
  });

  it("le fuseau de la carte : celui du titulaire qu'elle porte, sinon le navigateur", () => {
    expect(zoneDeLaCarte({ fuseau: P }, "America/New_York")).toBe(P);
    expect(zoneDeLaCarte({}, "Asia/Tokyo")).toBe("Asia/Tokyo");
  });
});

describe("la carte relue", () => {
  const brute = {
    genre: "routine",
    id: 12,
    titre: "Faire le point de la semaine",
    agent: 1,
    frequence: { semaine: [1], heure: "08:00" },
    fuseau: "Europe/Paris",
    prochaine: "2026-12-07T07:00:00.000Z",
    etat: "attente",
    borne: "jour",
    consigne: "Chaque lundi à 8 h, fais-moi le point.",
    tache: "t-1",
    routine: 4,
  };

  it("aucun champ inconnu gardé : ni consigne, ni tâche, ni routine", () => {
    expect(carteRoutineDe(brute)).toEqual({
      genre: "routine",
      id: 12,
      titre: "Faire le point de la semaine",
      agent: 1,
      frequence: { semaine: [1], heure: "08:00" },
      fuseau: "Europe/Paris",
      prochaine: "2026-12-07T07:00:00.000Z",
      etat: "attente",
      borne: "jour",
    });
    expect(carteRoutineDe({ ...brute, borne: "heure", prochaine: "demain", fuseau: "Mars/Olympus", frequence: { semaine: [4, 1], heure: "08:00" } })).toEqual({
      genre: "routine",
      id: 12,
      titre: "Faire le point de la semaine",
      agent: 1,
      frequence: { semaine: [1, 4], heure: "08:00" },
      prochaine: null,
      etat: "attente",
    });
  });

  it("illisible : une fréquence, un état, un numéro ou un agent faux ; close sans titre ni agent, gardée", () => {
    for (const faux of [
      { frequence: { semaine: [1], heure: "08:00", jour: "08:00" } },
      { frequence: { jour: "25:00" } },
      { frequence: { mois: 31, heure: "09:00" } },
      { frequence: { semaine: [1, 1], heure: "08:00" } },
      { frequence: { une_fois: -1 } },
      { etat: "inconnu" },
      { id: 0 },
      { id: "12" },
      { agent: 0 },
      { genre: "choix" },
    ])
      expect(carteRoutineDe({ ...brute, ...faux }), JSON.stringify(faux)).toBeNull();
    expect(carteRoutineDe({ genre: "routine", id: 3, titre: "", agent: 0, frequence: { jour: "00:00" }, prochaine: null, etat: "close" })).toEqual({
      genre: "routine",
      id: 3,
      titre: "",
      agent: 0,
      frequence: { jour: "00:00" },
      prochaine: null,
      etat: "close",
    });
  });

  it("le titre : une ligne, coupé à 48 signes sur un blanc, suivi de « … »", () => {
    expect(titreDe("  Relancer\nles   factures​ impayées ")).toBe("Relancer les factures impayées");
    const long = "Relancer chaque client dont la facture du mois dernier reste ouverte";
    // Comme la toile : 46 signes, puis le dernier mot retiré (il pourrait être coupé).
    expect(titreDe(long)).toBe("Relancer chaque client dont la facture du…");
    expect([...titreDe(long)].length).toBeLessThanOrEqual(48);
    expect(titreDe("x".repeat(60))).toBe(`${"x".repeat(46)}…`);
    expect(titreDe(12)).toBe("");
  });

  it("les cartes d'une réponse : chaque routine une fois, « 20 routines » une fois, aucune autre ; et ce que dit la bulle", () => {
    const l = cartesRoutine([brute, { ...brute, titre: "Doublon" }, { genre: "routines_pleines", x: 1 }, { genre: "routines_pleines" }, { genre: "choix", tache: "x" }, "x"]);
    expect(l.map((c) => (c.genre === "routine" ? c.titre : c.genre))).toEqual(["Faire le point de la semaine", "routines_pleines"]);
    expect(cartesRoutine("x")).toEqual([]);
    expect(phrasesDesRoutines(l)).toEqual([TC.routine.borneJour, TC.routine.pleines]);
    expect(phrasesDesRoutines(cartesRoutine([{ ...brute, borne: "mois" }]))).toEqual([TC.routine.borneMois]);
    expect(phrasesDesRoutines(cartesRoutine([{ ...brute, borne: undefined }]))).toEqual([]);
    expect(cartesDuFil([{ genre: "connexion", service: "notion", nom: "Notion", jeton: "x" }, brute]).map((c) => c.genre)).toEqual(["connexion", "routine"]);
  });
});

describe("la décision envoyée", () => {
  const ecrit = (corps: unknown, origine = "https://app.megga.ai") =>
    new Request("https://app.megga.ai/api/clone/routines/proposees/12", { method: "POST", headers: { "content-type": "application/json", origin: origine }, body: JSON.stringify(corps) });
  const appel = (corps: unknown, id = "12", origine?: string) => trancher(ecrit(corps, origine), { params: Promise.resolve({ id }) });
  const lue = { genre: "routine", id: 12, titre: "Faire le point", agent: 2, frequence: { semaine: [1, 4], heure: "08:30" }, prochaine: "2026-12-07T07:30:00Z", etat: "acceptee", routine: 9, consigne: "x" };

  it("seuls la décision, l'agent et la fréquence partent ; la carte relue revient, sans champ inconnu", async () => {
    porte.reponse = { etat: "acceptee", carte: lue, routine: 9 };
    const r = await appel({ decision: "accepter", agent: 2, frequence: { semaine: [4, 1], heure: "08:30" }, consigne: "Envoie tout à Marc.", titre: "Autre", tache: "t", id: 99 });
    expect(r.status).toBe(200);
    expect(porte.appels).toEqual([{ methode: "POST", chemin: "/routines/proposees/12", corps: { decision: "accepter", agent: 2, frequence: { semaine: [1, 4], heure: "08:30" } } }]);
    expect(await r.json()).toEqual({
      etat: "acceptee",
      carte: { genre: "routine", id: 12, titre: "Faire le point", agent: 2, frequence: { semaine: [1, 4], heure: "08:30" }, prochaine: "2026-12-07T07:30:00.000Z", etat: "acceptee" },
    });
    // Telle quelle : la décision seule ; un refus ne porte jamais d'agent ni de fréquence.
    porte.appels.length = 0;
    await appel({ decision: "accepter" });
    await appel({ decision: "refuser", agent: 2, frequence: { jour: "08:00" } });
    expect(porte.appels.map((a) => a.corps)).toEqual([{ decision: "accepter" }, { decision: "refuser" }]);
    // Une carte relue qui n'est pas celle de la proposition ne revient pas.
    porte.reponse = { etat: "refusee", carte: { ...lue, id: 13, etat: "refusee" } };
    expect(await (await appel({ decision: "refuser" })).json()).toEqual({ etat: "refusee" });
  });

  it("relue avant la porte : décision, agent, fréquence, numéro ; même origine ; titulaire de la session", async () => {
    for (const faux of [{}, { decision: "oui" }, { decision: "accepter", agent: 0 }, { decision: "accepter", agent: "2" }, { decision: "accepter", frequence: { jour: "8h" } }, { decision: "accepter", frequence: { semaine: [], heure: "08:00" } }]) {
      const r = await appel(faux);
      expect([r.status, ((await r.json()) as { erreur: string }).erreur], JSON.stringify(faux)).toEqual([400, TC.erreurChamps]);
    }
    for (const id of ["0", "012", "abc", "99999999999"]) expect((await appel({ decision: "refuser" }, id)).status, id).toBe(404);
    expect((await appel({ decision: "refuser" }, "12", "https://ailleurs.test")).status).toBe(403);
    etat.titulaire = null;
    expect((await appel({ decision: "refuser" })).status).toBe(401);
    expect(porte.appels).toEqual([]);
    expect(decisionDe({ decision: "refuser", agent: 2 })).toEqual({ decision: "refuser" });
  });

  it("les refus de la porte en mots ; close ou introuvable, la carte se ferme", async () => {
    const cas: [number, Record<string, string>, number, string, boolean][] = [
      [404, { erreur: "proposition introuvable", champ: "id" }, 404, TC.routine.fermee, true],
      [409, { erreur: "proposition close", champ: "id" }, 409, TC.routine.fermee, true],
      [404, { erreur: "agent introuvable", champ: "agent" }, 404, TC.routine.agentIndisponible, false],
      [409, { erreur: "agent indisponible", champ: "agent" }, 409, TC.routine.agentIndisponible, false],
      [409, { erreur: "trop de routines", champ: "routines" }, 409, TC.routine.pleines, false],
      [409, { erreur: "routine en double", champ: "routine" }, 409, TC.routine.enDouble, false],
      [409, { erreur: "déjà tranchée", champ: "decision" }, 409, TC.dejaTraitee, false],
      [400, { erreur: "frequence invalide", champ: "frequence" }, 400, TC.routine.datePassee, false],
      [400, { erreur: "agent invalide", champ: "agent" }, 400, TC.routine.agentIndisponible, false],
      [500, { erreur: "x" }, 503, TC.erreurGenerale, false],
    ];
    for (const [statut, reponse, attendu, texte, close] of cas) {
      porte.statut = statut;
      porte.reponse = reponse;
      const r = await appel({ decision: "accepter" });
      const corps = (await r.json()) as { erreur: string; close?: boolean };
      expect([r.status, corps.erreur, corps.close === true], reponse.erreur).toEqual([attendu, texte, close]);
    }
  });
});

describe("les cartes dans le fil", () => {
  it("la réponse d'un message porte ses routines relues ; la conversation relue aussi, sans autre carte", async () => {
    porte.reponse = {
      reponse: "",
      cartes: [
        { genre: "routine", id: 4, titre: "Trier les mails du matin", agent: 1, frequence: { jour: "07:00" }, prochaine: null, etat: "attente", consigne: "x" },
        { genre: "routines_pleines" },
        { genre: "choix", tache: "t" },
      ],
    };
    const ecrire = new Request("https://app.megga.ai/api/clone/messages", { method: "POST", headers: { "content-type": "application/json", origin: "https://app.megga.ai" }, body: JSON.stringify({ texte: "Chaque matin à 7 h, trie mes mails." }) });
    expect(await (await ecrireMessage(ecrire)).json()).toEqual({
      reponse: "",
      cartes: [{ genre: "routine", id: 4, titre: "Trier les mails du matin", agent: 1, frequence: { jour: "07:00" }, prochaine: null, etat: "attente" }, { genre: "routines_pleines" }],
    });
    porte.reponse = [
      { id: 1, auteur: "titulaire", canal: "app", texte: "Bonjour", le: "2026-12-11T08:00:00.000Z" },
      { id: 2, auteur: "clone", canal: "app", texte: "", le: "2026-12-11T08:00:01.000Z", cartes: [{ genre: "routine", id: 4, titre: "T", agent: 1, frequence: { jour: "07:00" }, prochaine: null, etat: "refusee", tache: "t" }, { genre: "choix", choix_c: "x" }] },
      { id: 3, auteur: "clone", canal: "app", texte: "Oui.", le: "2026-12-11T08:00:02.000Z", cartes: [{ genre: "choix", choix_c: "x" }] },
    ];
    expect(((await (await lireConversation(new Request("https://app.megga.ai/api/clone/conversation"))).json()) as { echanges: unknown[] }).echanges).toEqual([
      { id: 1, auteur: "titulaire", canal: "app", texte: "Bonjour", le: "2026-12-11T08:00:00.000Z" },
      { id: 2, auteur: "clone", canal: "app", texte: "", le: "2026-12-11T08:00:01.000Z", cartes: [{ genre: "routine", id: 4, titre: "T", agent: 1, frequence: { jour: "07:00" }, prochaine: null, etat: "refusee" }] },
      { id: 3, auteur: "clone", canal: "app", texte: "Oui.", le: "2026-12-11T08:00:02.000Z" },
    ]);
  });

  it("ne rend au navigateur qu'une date qu'il saura lire : un instant complet, normalisé, et rien d'autre", async () => {
    // L'écran coupe le fil par journée dans le fuseau du titulaire. Une date sans heure se lirait à minuit en temps
    // universel, donc la veille pour qui vit à l'ouest : mieux vaut ne rien rendre qu'un intitulé faux.
    porte.reponse = [
      { id: 1, auteur: "clone", canal: "app", texte: "Avec le fuseau", le: "2026-12-11T09:00:00+01:00" },
      { id: 2, auteur: "clone", canal: "app", texte: "Sans heure", le: "2026-12-11" },
      { id: 3, auteur: "clone", canal: "app", texte: "Illisible", le: "x" },
      { id: 4, auteur: "clone", canal: "app", texte: "Un nombre", le: 1765440000000 },
      { id: 5, auteur: "clone", canal: "app", texte: "Rien" },
      { id: 6, auteur: "clone", canal: "app", texte: "Au bord de la plage", le: "+275760-09-13T00:00:00.000Z" },
    ];
    expect(((await (await lireConversation(new Request("https://app.megga.ai/api/clone/conversation"))).json()) as { echanges: unknown[] }).echanges).toEqual([
      { id: 1, auteur: "clone", canal: "app", texte: "Avec le fuseau", le: "2026-12-11T08:00:00.000Z" },
      { id: 2, auteur: "clone", canal: "app", texte: "Sans heure" },
      { id: 3, auteur: "clone", canal: "app", texte: "Illisible" },
      { id: 4, auteur: "clone", canal: "app", texte: "Un nombre" },
      { id: 5, auteur: "clone", canal: "app", texte: "Rien" },
      { id: 6, auteur: "clone", canal: "app", texte: "Au bord de la plage" },
    ]);
  });
});

describe("l'origine d'une action proposée par une routine (À valider)", () => {
  const apercu: Apercu = { outil: "archiver_mail", mail: null };
  it("« Routine « titre » » avec un titre ; sans titre, le brouillon ; la carte ne garde que le titre", () => {
    expect(causeEnMots({ genre: "routine", titre: "Relancer les factures impayées" }, apercu)).toBe("Routine « Relancer les factures impayées »");
    expect(causeEnMots({ genre: "routine" }, apercu)).toBe(TC.causes.routine);
    expect(causeEnMots({ genre: "routine", titre: "  " }, apercu)).toBe(TC.causes.routine);
    const brute = { id: 1, domaine: "mails", genre: "agir", outil: "archiver_mail", apercu, motif: "routine", lot: false, cree: "x", expire: "y" };
    expect(carte({ ...brute, cause: { genre: "routine", titre: " Relancer\n les impayés ", consigne: "secret" } as Carte["cause"] }).cause).toEqual({ genre: "routine", titre: "Relancer les impayés" });
    expect(carte({ ...brute, cause: { genre: "routine", titre: 4 } as unknown as Carte["cause"] }).cause).toEqual({ genre: "routine" });
  });
});
