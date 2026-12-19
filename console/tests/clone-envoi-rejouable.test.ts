import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as ecrireAgent } from "@/app/api/clone/agents/[id]/messages/route";
import { POST as creer } from "@/app/api/clone/agents/route";
import { POST as ecrire } from "@/app/api/clone/messages/route";
import { oublierSessions } from "@/lib/clone";
import { SPECIALISTES } from "@/lib/clone-specialistes";
import { TC } from "@/lib/textes-clone";

// L'envoi rejouable (lot 2 de solidité du moteur, clone/src/titulaire/envois.ts) : l'identifiant d'envoi tiré par l'écran part
// avec le message ou la création, jusqu'à la porte ; après une coupure ou une panne, la route relit ce qu'est devenu l'envoi
// (GET /envoi) au lieu de dire une panne : sa réponse s'il est fini, 202 et son état sinon. La porte est simulée.

const etat = vi.hoisted(() => ({ titulaire: "t_essai" as string | null }));
vi.mock("@/lib/auth", () => ({
  sessionDe: async () => (etat.titulaire ? { user: { id: "u1" }, session: {} } : null),
  facteursDe: async () => ({}),
}));
vi.mock("@/lib/base", () => ({ pret: async () => ({}) }));
vi.mock("@/lib/clone", async (original) => ({
  ...(await original<typeof import("@/lib/clone")>()),
  cloneDe: async () => (etat.titulaire ? { titulaire: etat.titulaire, zone: "europe" } : undefined),
}));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));

type Reponse = { statut: number; corps: unknown } | "coupure";
/** La porte : ce qu'elle reçoit, et ce qu'elle répond à un envoi (`envoi`) et à sa relecture (`relu`). */
const porte = { appels: [] as { methode: string; chemin: string }[], envoi: { statut: 200, corps: {} } as Reponse, relu: { statut: 404, corps: { erreur: "introuvable" } } as Reponse };

beforeEach(() => {
  oublierSessions();
  etat.titulaire = "t_essai";
  porte.appels.length = 0;
  porte.envoi = { statut: 200, corps: { reponse: "Bien reçu.", actions: [], credits: 1 } };
  porte.relu = { statut: 404, corps: { erreur: "introuvable" } };
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_JETON", "jeton-de-la-console-des-essais-32-caracteres-au-moins");
  vi.stubEnv("BETTER_AUTH_URL", "https://console.megga.ai");
  vi.stubEnv("APP_URL", "https://app.megga.ai");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const u = new URL(url);
      if (u.pathname === "/interne/session") return Response.json({ jeton: "session-porte" });
      porte.appels.push({ methode: init.method ?? "GET", chemin: `${u.pathname}${u.search}` });
      const r = u.pathname === "/envoi" ? porte.relu : porte.envoi;
      // Une coupure : le délai de la console passé, ou le réseau tombé ; rien n'est revenu.
      if (r === "coupure") throw new DOMException("délai", "TimeoutError");
      return Response.json(r.corps, { status: r.statut });
    }),
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const ID = "3f2c1a9e-7b4d-4c1e-9a2f-0d6b8e5c4a21";
const json = (chemin: string, corps: unknown) =>
  new Request(`https://app.megga.ai${chemin}`, { method: "POST", headers: { "content-type": "application/json", origin: "https://app.megga.ai", "x-megga-compte": "u1" }, body: JSON.stringify(corps) });
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const lu = async (r: Response) => [r.status, await r.json()];

describe("un message et son identifiant d'envoi", () => {
  it("part avec le message, au clone et à un agent, avec ou sans pièces ; sans identifiant, comme avant ; mal formé, refusé", async () => {
    expect(await lu(await ecrire(json(`/api/clone/messages?envoi=${ID}`, { texte: "Bonjour" })))).toEqual([200, { reponse: "Bien reçu." }]);
    expect(await lu(await ecrireAgent(json(`/api/clone/agents/2/messages?envoi=${ID}`, { texte: "Bonjour" }), params("2")))).toEqual([200, { reponse: "Bien reçu." }]);
    const f = new FormData();
    f.set("texte", "Le devis");
    f.append("pieces", new File(["%PDF-1.7 essai"], "devis.pdf", { type: "application/pdf" }));
    const avecPieces = new Request(`https://app.megga.ai/api/clone/messages?envoi=${ID}`, { method: "POST", headers: { origin: "https://app.megga.ai", "x-megga-compte": "u1" }, body: f });
    expect((await ecrire(avecPieces)).status).toBe(200);
    expect((await ecrire(json("/api/clone/messages", { texte: "Bonjour" }))).status).toBe(200);
    expect(porte.appels).toEqual([
      { methode: "POST", chemin: `/messages?envoi=${ID}` },
      { methode: "POST", chemin: `/agents/2/messages?envoi=${ID}` },
      { methode: "POST", chemin: `/messages?envoi=${ID}` },
      { methode: "POST", chemin: "/messages" },
    ]);
    porte.appels.length = 0;
    for (const mauvais of ["court", "a%2Fb%2Fc%2Fd%2Fe", "x".repeat(65), "avec%20espace1"])
      expect(await lu(await ecrire(json(`/api/clone/messages?envoi=${mauvais}`, { texte: "Bonjour" }))), mauvais).toEqual([400, { erreur: TC.erreurChamps }]);
    expect(porte.appels).toEqual([]);
  });

  it("coupé ou en panne : l'envoi relu ; fini, sa réponse ; en cours ou perdu, 202 et son état ; inconnu de la porte, la panne", async () => {
    const envoyer = () => ecrire(json(`/api/clone/messages?envoi=${ID}`, { texte: "Bonjour" }));
    porte.envoi = "coupure";
    porte.relu = { statut: 200, corps: { reponse: "Fait.", actions: [], credits: 0, attente: "credits", rejoue: "fini" } };
    expect(await lu(await envoyer())).toEqual([200, { reponse: "Fait.", attente: "credits" }]);
    expect(porte.appels).toEqual([
      { methode: "POST", chemin: `/messages?envoi=${ID}` },
      { methode: "GET", chemin: `/envoi?envoi=${ID}` },
    ]);
    for (const etatEnvoi of ["en_cours", "inconnu"]) {
      porte.relu = { statut: 200, corps: { reponse: "", actions: [], credits: 0, rejoue: etatEnvoi } };
      const r = await envoyer();
      expect(await lu(r)).toEqual([202, { etat: etatEnvoi }]);
      expect(r.headers.get("cache-control")).toBe("no-store");
    }
    // Une panne de la porte (500) se relit de même.
    porte.envoi = { statut: 500, corps: { erreur: "panne" } };
    porte.relu = { statut: 200, corps: { reponse: "", actions: [], credits: 0, rejoue: "en_cours" } };
    expect(await lu(await envoyer())).toEqual([202, { etat: "en_cours" }]);
    // Jamais reçu, en panne chez le moteur, ou la relecture coupée à son tour : la panne d'avant.
    for (const relu of [{ statut: 404, corps: { erreur: "introuvable" } }, { statut: 200, corps: { rejoue: "panne" } }, "coupure"] as Reponse[]) {
      porte.relu = relu;
      expect(await lu(await envoyer())).toEqual([503, { erreur: TC.erreurGenerale }]);
    }
  });

  it("un refus net ne se relit pas ; sans identifiant, rien ne se relit", async () => {
    porte.relu = { statut: 200, corps: { reponse: "Fait.", rejoue: "fini" } };
    porte.envoi = { statut: 429, corps: { erreur: "vite" } };
    expect(await lu(await ecrire(json(`/api/clone/messages?envoi=${ID}`, { texte: "Bonjour" })))).toEqual([429, { erreur: TC.erreurTropVite }]);
    porte.envoi = { statut: 400, corps: { erreur: "texte" } };
    expect((await ecrire(json(`/api/clone/messages?envoi=${ID}`, { texte: "Bonjour" }))).status).toBe(400);
    porte.envoi = { statut: 404, corps: { erreur: "agent introuvable" } };
    expect((await ecrireAgent(json(`/api/clone/agents/9/messages?envoi=${ID}`, { texte: "Bonjour" }), params("9"))).status).toBe(404);
    porte.envoi = "coupure";
    expect((await ecrire(json("/api/clone/messages", { texte: "Bonjour" }))).status).toBe(503);
    expect(porte.appels.filter((a) => a.chemin.startsWith("/envoi"))).toEqual([]);
  });

  it("le moteur qui rejoue l'envoi directement : fini, la réponse ; en cours ou inconnu, 202", async () => {
    porte.envoi = { statut: 200, corps: { reponse: "Déjà fait.", actions: [], credits: 0, rejoue: "fini" } };
    expect(await lu(await ecrire(json(`/api/clone/messages?envoi=${ID}`, { texte: "Bonjour" })))).toEqual([200, { reponse: "Déjà fait." }]);
    porte.envoi = { statut: 200, corps: { reponse: "", actions: [], credits: 0, rejoue: "en_cours" } };
    expect(await lu(await ecrire(json(`/api/clone/messages?envoi=${ID}`, { texte: "Bonjour" })))).toEqual([202, { etat: "en_cours" }]);
  });
});

describe("la création d'un agent et son identifiant d'envoi", () => {
  const corps = { prenom: "Léa", specialite: { catalogue: SPECIALISTES[0].id }, image: { mascotte: "Nilo" } };
  it("part jusqu'à la porte ; sans identifiant, comme avant ; mal formé, refusé sans appel", async () => {
    porte.envoi = { statut: 201, corps: { id: 2, premier: false, prenom: "Léa", specialite: { catalogue: SPECIALISTES[0].id }, couleur: null, image: { mascotte: "Nilo" } } };
    expect((await creer(json(`/api/clone/agents?envoi=${ID}`, corps))).status).toBe(201);
    expect((await creer(json("/api/clone/agents", corps))).status).toBe(201);
    expect(porte.appels).toEqual([
      { methode: "POST", chemin: `/agents?envoi=${ID}` },
      { methode: "POST", chemin: "/agents" },
    ]);
    porte.appels.length = 0;
    expect(await lu(await creer(json("/api/clone/agents?envoi=court", corps)))).toEqual([400, { erreur: TC.erreurChamps }]);
    expect(porte.appels).toEqual([]);
  });
});
