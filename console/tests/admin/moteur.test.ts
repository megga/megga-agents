import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { atelier, entetesMembre, oublier, requeteMoteur, type JournalMoteur } from "@/lib/admin/atelier";
import { filtresDe, lireMoteur } from "@/lib/admin/moteur";
import { acces } from "./aides";

// L'onglet Moteur du journal : la lecture de l'atelier (GET /moteur), le périmètre d'un membre limité à une liste, et
// l'identifiant du membre qui part avec un geste de pilotage (X-Megga-Membre). Sans réseau, fetch simulé.

const VIDE: JournalMoteur = { lignes: [], page: 1, pages: 1, total: 0, par_page: 50, jours: {}, incomplet: [] };
const reponse = (corps: unknown, statut = 200) => new Response(JSON.stringify(corps), { status: statut, headers: { "content-type": "application/json" } });

let fetchSimule: Mock<(url: string, init: RequestInit) => Promise<Response>>;

beforeEach(() => {
  oublier();
  process.env.ATELIER_URL = "http://atelier.test";
  process.env.ATELIER_JETON = "jeton-essai";
  fetchSimule = vi.fn(async () => reponse(VIDE));
  vi.stubGlobal("fetch", fetchSimule);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete process.env.ATELIER_URL;
  delete process.env.ATELIER_JETON;
});

const url = (n = 0) => new URL((fetchSimule.mock.calls[n] as [string, RequestInit])[0]);
const entetes = (n = 0) => new Headers((fetchSimule.mock.calls[n] as [string, RequestInit])[1].headers);

describe("la requête du Moteur", () => {
  it("ne porte que les filtres donnés ; une liste vide part vide", () => {
    expect(requeteMoteur({})).toBe("");
    expect(requeteMoteur({ page: 1 })).toBe("");
    const q = new URLSearchParams(requeteMoteur({ page: 3, resultats: ["refuse", "expire"], depuis: "2026-12-01", jusqua: "2026-12-06",
      clients: ["alpha", ":atelier"], genres: ["base"] }));
    expect(Object.fromEntries(q)).toEqual({ page: "3", resultats: "refuse,expire", depuis: "2026-12-01", jusqua: "2026-12-06",
      clients: "alpha,:atelier", genres: "base" });
    expect(requeteMoteur({ clients: [] })).toBe("?clients=");
  });
});

describe("le périmètre", () => {
  it("tous les clients : rien n'est ajouté, la base de l'atelier peut se choisir", () => {
    const a = acces({ utilisateur: "s", superadmin: true });
    expect(filtresDe(a, { clients: [":atelier", "alpha"] })).toEqual({ clients: [":atelier", "alpha"] });
  });

  it("limité à une liste : ses clients et ses propres gestes ; un client hors du périmètre ne passe pas", () => {
    const a = acces({ utilisateur: "m1", droits: ["journal.voir"], perimetre: ["alpha", "beta"] });
    expect(filtresDe(a, {})).toEqual({ perimetre: ["alpha", "beta"], membre: "m1" });
    expect(filtresDe(a, { clients: ["beta", "gamma", ":atelier"] })).toEqual({ clients: ["beta"], perimetre: ["alpha", "beta"], membre: "m1" });
    expect(filtresDe(a, { clients: ["gamma"] }).clients).toEqual([]);
  });

  it("lireMoteur va à l'atelier avec le jeton de MEGGA et le périmètre du membre", async () => {
    const lu = await lireMoteur(acces({ utilisateur: "m1", perimetre: ["alpha"] }), { page: 2, resultats: ["refuse"] });
    expect(lu).toEqual(VIDE);
    expect(url().pathname).toBe("/atelier/moteur");
    expect(Object.fromEntries(url().searchParams)).toEqual({ page: "2", resultats: "refuse", perimetre: "alpha", membre: "m1" });
    expect(entetes().get("authorization")).toBe("Bearer jeton-essai");
    expect(entetes().get("x-megga-membre")).toBeNull();
  });
});

describe("le membre qui agit", () => {
  it("part avec la mise en service et les gestes d'une installation", async () => {
    fetchSimule.mockImplementation(async () => reponse({}));
    await atelier.activer("chalet-essai", 2, { forcer: true }, "u4fQ2pX9");
    await atelier.enregistrerInstallation("chalet-essai", { cle_publique: "c" }, "u4fQ2pX9");
    await atelier.revoquerInstallation("chalet-essai", "u4fQ2pX9");
    await atelier.proposerImage("chalet-essai", { version: "0.3.0" }, "u4fQ2pX9");
    for (let n = 0; n < 4; n++) {
      expect(entetes(n).get("x-megga-membre")).toBe("u4fQ2pX9");
      expect(entetes(n).get("authorization")).toBe("Bearer jeton-essai");
    }
    expect((fetchSimule.mock.calls[2] as [string, RequestInit])[1].method).toBe("DELETE");
  });

  it("sans membre, ou un identifiant que l'atelier refuserait : aucun en-tête, le geste se fait", async () => {
    fetchSimule.mockImplementation(async () => reponse({}));
    await atelier.activer("chalet-essai", 2, {});
    await atelier.proposerImage("chalet-essai", {}, "anne@exemple.ch");
    expect([entetes(0).get("x-megga-membre"), entetes(1).get("x-megga-membre")]).toEqual([null, null]);
    expect(entetesMembre("a b")).toEqual({});
    expect(entetesMembre("m_1-x")).toEqual({ "x-megga-membre": "m_1-x" });
  });
});
