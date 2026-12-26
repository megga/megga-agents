import { betterAuth } from "better-auth";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TA } from "@/lib/admin/textes";
import { jourZurich, joursZurich, messagesDepuis, messagesParJour, noterConnexion } from "@/lib/admin/usage";
import { optionsAuth } from "@/lib/auth";
import type { Base } from "@/lib/donnees/base";
import { baseVide, moteurParDefaut } from "../moteurs";
import { baseEssai, colonnes, semerMessages, T0 } from "./aides";

/** L'inscription libre, comme en local : ces essais inscrivent un compte sans invitation (tests/inscription.test.ts). */
const OUVERTE = { CONSOLE_INSCRIPTION: "ouverte" };

// Les messages des agents (usage_agent : un agent, un jour, un nombre) et la dernière connexion (compte_connexion).

const etat = vi.hoisted(() => ({ db: undefined as unknown as Base }));
vi.mock("@/lib/base", async (original) => ({
  ...(await original<typeof import("@/lib/base")>()),
  pret: async () => etat.db,
}));

let db: Base;
beforeEach(async () => {
  db = await baseEssai();
  etat.db = db;
});
afterEach(() => vi.restoreAllMocks());

const lignes = async () => db.tous("SELECT agent, jour, messages FROM usage_agent ORDER BY agent, jour");

describe("les messages des agents", () => {
  it("ne garde aucun texte : seulement l'agent, le jour et un nombre", async () => {
    expect(await colonnes(db, "usage_agent")).toEqual(["agent", "jour", "messages"]);
  });

  it("messagesDepuis : la somme de chaque agent demandé depuis un jour inclus, zéro sans message", async () => {
    await semerMessages(db, "ag_1", 1, new Date("2026-10-01T10:00:00Z"));
    await semerMessages(db, "ag_1", 1, new Date("2026-11-01T10:00:00Z"));
    await semerMessages(db, "ag_1", 1, T0);
    await semerMessages(db, "ag_2", 1, T0);
    await semerMessages(db, "ag_3", 1, T0);
    expect(await messagesDepuis(db, ["ag_1", "ag_2", "ag_4"], "2026-11-01")).toEqual({ ag_1: 2, ag_2: 1, ag_4: 0 });
    expect(await messagesDepuis(db, [], "2026-11-01")).toEqual({});
  });

  it("messagesParJour : les derniers jours de Zurich, zéros compris, le plus ancien d'abord, tous agents ensemble", async () => {
    await semerMessages(db, "ag_1", 1, new Date("2026-11-11T22:59:00Z")); // 23 h 59 le 11 à Zurich : hors des 7 jours
    await semerMessages(db, "ag_1", 1, new Date("2026-11-13T10:00:00Z"));
    await semerMessages(db, "ag_1", 1, T0);
    await semerMessages(db, "ag_2", 1, T0);
    expect(await messagesParJour(db, 7, T0)).toEqual([
      { jour: "2026-11-12", messages: 0 },
      { jour: "2026-11-13", messages: 1 },
      { jour: "2026-11-14", messages: 0 },
      { jour: "2026-11-15", messages: 0 },
      { jour: "2026-11-16", messages: 0 },
      { jour: "2026-11-17", messages: 0 },
      { jour: "2026-11-18", messages: 2 },
    ]);
    expect(await messagesParJour(db, 1, T0)).toEqual([{ jour: "2026-11-18", messages: 2 }]);
    expect(await messagesParJour(db, 30, T0)).toHaveLength(30);
    expect((await messagesParJour(db, 30, T0))[0].jour).toBe("2026-10-20");
  });
});

describe("les jours de Zurich", () => {
  it("un tour à 0 h 30 de Zurich compte dans le jour affiché, en hiver comme en été", async () => {
    await semerMessages(db, "hiver", 1, new Date("2026-11-17T23:30:00Z")); // 0 h 30 le 18 novembre, heure d'hiver (+1)
    await semerMessages(db, "ete", 1, new Date("2026-07-14T22:30:00Z")); // 0 h 30 le 15 juillet, heure d'été (+2)
    expect(await lignes()).toEqual([
      { agent: "ete", jour: "2026-07-15", messages: 1 },
      { agent: "hiver", jour: "2026-11-18", messages: 1 },
    ]);
    expect(await messagesParJour(db, 1, T0)).toEqual([{ jour: "2026-11-18", messages: 1 }]);
    expect(await messagesParJour(db, 1, new Date("2026-07-15T08:00:00Z"))).toEqual([{ jour: "2026-07-15", messages: 1 }]);
    expect(TA.jour(jourZurich(new Date("2026-11-17T23:30:00Z")))).toBe("18.11.2026");
  });

  it("les périodes : aujourd'hui ; aujourd'hui et les 6 jours d'avant ; aujourd'hui et les 29 jours d'avant", async () => {
    expect(joursZurich(1, T0)).toEqual(["2026-11-18"]);
    expect(joursZurich(7, T0)).toEqual(["2026-11-12", "2026-11-13", "2026-11-14", "2026-11-15", "2026-11-16", "2026-11-17", "2026-11-18"]);
    const trente = joursZurich(30, T0);
    expect([trente.length, trente[0], trente[29]]).toEqual([30, "2026-10-20", "2026-11-18"]);
    // Tard le soir en UTC, c'est déjà demain à Zurich ; un changement d'heure ne saute ni ne double un jour.
    expect(joursZurich(1, new Date("2026-11-18T23:30:00Z"))).toEqual(["2026-11-19"]);
    expect(joursZurich(3, new Date("2026-10-26T10:00:00Z"))).toEqual(["2026-10-24", "2026-10-25", "2026-10-26"]);
    expect(joursZurich(3, new Date("2026-03-30T10:00:00Z"))).toEqual(["2026-03-28", "2026-03-29", "2026-03-30"]);
  });

  it("les bornes : le premier instant du premier jour compte, celui d'avant non", async () => {
    const bornes: [1 | 7 | 30, string, string][] = [
      [1, "2026-11-17T23:00:00Z", "2026-11-17T22:59:59Z"], // le 18, heure d'hiver
      [7, "2026-11-11T23:00:00Z", "2026-11-11T22:59:59Z"], // le 12
      [30, "2026-10-19T22:00:00Z", "2026-10-19T21:59:59Z"], // le 20 octobre, encore en heure d'été
    ];
    for (const [jours, dedans, dehors] of bornes) {
      const d = await baseVide(moteurParDefaut());
      await d.executer("CREATE TABLE usage_agent (agent TEXT NOT NULL, jour TEXT NOT NULL, messages INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (agent, jour))");
      await semerMessages(d, "dedans", 1, new Date(dedans));
      await semerMessages(d, "dehors", 1, new Date(dehors));
      const total = (await messagesParJour(d, jours, T0)).reduce((n, j) => n + j.messages, 0);
      expect(total, `${jours} jours`).toBe(1);
    }
  });
});

describe("la dernière connexion", () => {
  it("noterConnexion garde la plus récente", async () => {
    await noterConnexion(db, "u1", T0);
    await noterConnexion(db, "u1", new Date("2026-11-18T12:00:00Z"));
    await noterConnexion(db, "u1", new Date("2026-11-01T12:00:00Z")); // une date plus ancienne n'efface pas la dernière
    await noterConnexion(db, "u2", T0);
    expect(await db.tous("SELECT * FROM compte_connexion ORDER BY utilisateur")).toEqual([
      { utilisateur: "u1", derniere: "2026-11-18T12:00:00.000Z" },
      { utilisateur: "u2", derniere: T0.toISOString() },
    ]);
  });

  it("est notée à chaque session créée par Better Auth (inscription, connexion)", async () => {
    const auth = betterAuth({ ...optionsAuth(db, OUVERTE), secret: "secret-des-essais-de-la-console-assez-long" });
    const { user } = await auth.api.signUpEmail({ body: { name: "Garage", email: "garage@exemple.test", password: "motdepasse" } });
    const premiere = (await db.un<{ derniere: string }>("SELECT derniere FROM compte_connexion WHERE utilisateur = ?", user.id))!;
    expect(Date.parse(premiere.derniere)).toBeGreaterThan(Date.now() - 60_000);
    await auth.api.signInEmail({ body: { email: "garage@exemple.test", password: "motdepasse" } });
    const seconde = (await db.un<{ derniere: string }>("SELECT derniere FROM compte_connexion WHERE utilisateur = ?", user.id))!;
    expect(seconde.derniere >= premiere.derniere).toBe(true);
  });

  it("une panne de la dernière connexion ne refuse pas la connexion", async () => {
    const erreur = vi.spyOn(console, "error").mockImplementation(() => {});
    const auth = betterAuth({ ...optionsAuth(db, OUVERTE), secret: "secret-des-essais-de-la-console-assez-long" });
    await db.executer("DROP TABLE compte_connexion");
    const r = await auth.api.signUpEmail({ body: { name: "Garage", email: "garage@exemple.test", password: "motdepasse" } });
    expect(r.token).toBeTruthy();
    expect(erreur).toHaveBeenCalled();
  });
});
