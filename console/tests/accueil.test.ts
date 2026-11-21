import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as activer } from "@/app/api/accueil/[client]/activer/route";
import { POST as copilotkit } from "@/app/api/accueil/[client]/copilotkit/[[...chemin]]/route";
import { POST as essai } from "@/app/api/accueil/[client]/essai/route";
import { GET as lireEtat } from "@/app/api/accueil/[client]/route";
import { carteDe, derniereVersion, elements } from "@/lib/accueil-fil";
import type { Base } from "@/lib/donnees/base";
import { baseEssai, membre } from "./admin/aides";

// L'accueil des entreprises (lot E2) : le fil et ses cartes, et les routes qui parlent à l'atelier au nom du client.

const etat = vi.hoisted(() => ({ db: undefined as unknown as Base }));
vi.mock("@/lib/base", async (original) => ({
  ...(await original<typeof import("@/lib/base")>()),
  pret: async () => etat.db,
  donnees: () => etat.db,
}));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  sessionDe: async (r: Request) => {
    const qui = r.headers.get("x-essai-qui");
    return qui ? { user: { id: qui, email: `${qui}@megga.test`, name: qui } } : null;
  },
}));

describe("le fil de l'accueil", () => {
  const appel = (id: string, nom: string) => ({ id, type: "function", function: { name: nom, arguments: "{}" } });
  const messages = [
    { id: "1", role: "user", content: "Je tiens une boulangerie." },
    { id: "2", role: "assistant", content: "", toolCalls: [appel("a", "noter"), appel("b", "chercher_modele")] },
    { id: "3", role: "tool", toolCallId: "a", content: JSON.stringify({ notes: { activite: "Boulangerie" } }) },
    { id: "4", role: "tool", toolCallId: "b", content: JSON.stringify({ modeles: [{ id: "generaliste", titre: "Généraliste", description: "Accueille" }] }) },
    { id: "5", role: "assistant", content: "Ce modèle vous convient ?" },
    { id: "6", role: "assistant", content: "", toolCalls: [appel("c", "preparer_agent"), appel("d", "nommer_agent")] },
    { id: "7", role: "tool", toolCallId: "c", content: JSON.stringify({ version: 2, manques: [] }) },
    { id: "8", role: "tool", toolCallId: "d", content: JSON.stringify({ erreur: "un prénom de 1 à 40 lettres" }) },
  ];

  it("rend les bulles et les cartes dans l'ordre, sans les notes ni les erreurs", () => {
    expect(elements(messages).map((e) => (e.genre === "bulle" ? e.role : e.carte.genre))).toEqual(["user", "modeles", "assistant", "pret"]);
    expect(derniereVersion(elements(messages))).toBe(2);
    expect(derniereVersion(elements(messages.slice(0, 5)))).toBeNull();
  });

  it("ignore un résultat illisible ou d'un autre outil", () => {
    expect(carteDe("chercher_modele", "pas du JSON")).toBeNull();
    expect(carteDe("chercher_modele", JSON.stringify({ modeles: [{ id: 3 }] }))).toBeNull();
    expect(carteDe("supprimer_tout", JSON.stringify({ version: 1 }))).toBeNull();
    expect(carteDe("preparer_agent", JSON.stringify({ version: "2" }))).toBeNull();
    expect(carteDe("choisir_modele", JSON.stringify({ modele: "immobilier", titre: "Immobilier" }))).toEqual({ genre: "choisi", titre: "Immobilier" });
  });
});

describe("les routes de l'accueil", () => {
  const appels: { url: string; methode: string; entetes: Record<string, string>; corps: unknown }[] = [];

  beforeEach(async () => {
    appels.length = 0;
    vi.stubEnv("ATELIER_URL", "http://atelier.test");
    vi.stubEnv("ATELIER_JETON", "jeton-megga");
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
      appels.push({ url, methode: String(init.method), entetes: init.headers as Record<string, string>, corps: init.body ? JSON.parse(String(init.body)) : null });
      return Response.json(url.endsWith("/essai") ? { reponse: "Bonjour, ici Rose." } : url.endsWith("/activer") ? { version_en_service: 2 }
        : { notes: {}, modele: "generaliste", prenom: "Rose", version: 2, presentation: "" });
    }));
    etat.db = await baseEssai();
    await membre(etat.db, { utilisateur: "client", role: "administration", externe: true, perimetre: ["boulangerie"] });
    await membre(etat.db, { utilisateur: "lecteur", role: "lecture" });
    await membre(etat.db, { utilisateur: "preparateur", role: "administration" });
    await etat.db.ecrire("UPDATE admin_role SET droits = ? WHERE id = 'administration'", JSON.stringify(["clients.voir", "versions.preparer"]));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  function requete(qui: string | null, corps?: unknown, methode = "POST") {
    return new Request("http://localhost/api/accueil/boulangerie", {
      method: methode,
      headers: { origin: "http://localhost", ...(qui ? { "x-essai-qui": qui } : {}) },
      body: corps === undefined ? undefined : JSON.stringify(corps),
    });
  }
  const params = (client = "boulangerie") => ({ params: Promise.resolve({ client }) });

  it("parle à l'atelier au nom du client, jamais au nom de MEGGA", async () => {
    const r = await essai(requete("client", { version: 2, message: "Avez-vous du pain ?", conversation: "essai-1" }), params());
    expect([r.status, await r.json()]).toEqual([200, { reponse: "Bonjour, ici Rose." }]);
    expect((await activer(requete("client", { version: 2 }), params())).status).toBe(200);
    expect((await lireEtat(requete("client", undefined, "GET"), params())).status).toBe(200);
    expect(appels.map((a) => `${a.methode} ${a.url}`)).toEqual([
      "GET http://atelier.test/atelier/clients/boulangerie/accueil",
      "POST http://atelier.test/atelier/clients/boulangerie/versions/2/essai",
      "GET http://atelier.test/atelier/clients/boulangerie/accueil",
      "POST http://atelier.test/atelier/clients/boulangerie/versions/2/activer",
      "GET http://atelier.test/atelier/clients/boulangerie/accueil",
    ]);
    for (const a of appels) expect(a.entetes).toMatchObject({ authorization: "Bearer jeton-megga", "x-megga-client": "boulangerie" });
  });

  it("refuse qui ne voit pas ce client ou ne peut pas préparer ses versions", async () => {
    expect((await essai(requete("client", { version: 2, message: "x" }), params("autre-client"))).status).toBe(404);
    expect((await activer(requete("lecteur", { version: 2 }), params())).status).toBe(403);
    expect((await activer(requete(null, { version: 2 }), params())).status).toBe(401);
    expect((await activer(requete("client", { version: "2" }), params())).status).toBe(400);
    expect((await copilotkit(requete("client", {}), params("autre-client"))).status).toBe(404);
    expect((await copilotkit(requete("lecteur", {}), params())).status).toBe(404);
    expect((await copilotkit(requete(null, {}), params())).status).toBe(401);
    expect(appels).toEqual([]);
  });

  it("seulement la dernière version préparée par l'accueil ; un membre de MEGGA met en service avec clients.piloter", async () => {
    const r = await activer(requete("client", { version: 1 }), params());
    expect([r.status, (await r.json()).erreur]).toEqual([409, "Une version plus récente a été préparée. Rechargez la page."]);
    expect((await essai(requete("client", { version: 3, message: "x" }), params())).status).toBe(409);
    expect((await activer(requete("preparateur", { version: 2 }), params())).status).toBe(403);
    expect(appels.filter((a) => a.methode === "POST")).toEqual([]);
  });

  it("une panne de MEGGA reste technique côté serveur : le client lit une phrase simple", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ erreur: "porte non réglée (PORTE_URL)" }, { status: 500 })));
    const r = await activer(requete("client", { version: 2 }), params());
    expect([r.status, (await r.json()).erreur]).toEqual([500, "Le service ne répond pas. Réessayez dans un instant."]);
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ erreur: "essayez d'abord cette version" }, { status: 409 })));
    const refus = await activer(requete("client", { version: 2 }), params());
    expect([refus.status, (await refus.json()).erreur]).toEqual([409, "essayez d'abord cette version"]);
  });

  it("refuse une requête qui ne vient pas de la console", async () => {
    const r = new Request("http://localhost/api/accueil/boulangerie", { method: "POST", headers: { "x-essai-qui": "client", origin: "https://ailleurs.test" }, body: "{}" });
    expect((await copilotkit(r, params())).status).toBe(403);
    expect(appels).toEqual([]);
  });
});
