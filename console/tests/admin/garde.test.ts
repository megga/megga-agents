import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RefusChamps } from "@/lib/admin/atelier";
import { GARDE, garde, gardeMembre, gardePage, gardeSession, origineAdmise } from "@/lib/admin/garde";
import { lireJournal } from "@/lib/admin/journal";
import { Refus } from "@/lib/agents";
import { TA } from "@/lib/admin/textes";
import type { Base } from "@/lib/donnees/base";
import { config, proxy } from "@/proxy";
import { PUT as reglesAlertes } from "@/app/api/admin/alertes/regles/route";
import { POST as creerClient } from "@/app/api/admin/clients/route";
import { PUT as logo } from "@/app/api/admin/clients/[id]/logo/route";
import { POST as valider } from "@/app/api/admin/clients/[id]/valider/route";
import { POST as preparer } from "@/app/api/admin/clients/[id]/versions/route";
import { PUT as photo } from "@/app/api/admin/compte/photo/route";
import { PUT as forfaits } from "@/app/api/admin/forfaits/route";
import { PUT as tarifs } from "@/app/api/admin/tarifs/route";
import { CORPS_MAX } from "@/lib/corps-borne";
import { flux, requeteEnFlux, suite } from "../flux-aides";
import { acces, baseEssai, compte, membre, roleVide } from "./aides";

// La session vient de l'en-tête x-essai-qui (routes) ou de etat.qui (pages) ; la base est celle de l'essai.
// connection() note seulement son appel : hors de Next.js, la vraie refuse de répondre.
const etat = vi.hoisted(() => ({ db: undefined as unknown as Base, qui: null as string | null, connexions: 0 }));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: async () => {
    etat.connexions++;
  },
}));
const sessionPour = (qui: string | null) => (qui ? { user: { id: qui, email: `${qui}@megga.test`, name: qui.toUpperCase() } } : null);

vi.mock("@/lib/base", async (original) => ({
  ...(await original<typeof import("@/lib/base")>()),
  pret: async () => etat.db,
  donnees: () => etat.db,
}));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  sessionDe: async (r: Request) => sessionPour(r.headers.get("x-essai-qui")),
  session: async () => sessionPour(etat.qui),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
  notFound: () => {
    throw new Error("404");
  },
}));

beforeEach(async () => {
  etat.db = await baseEssai();
  etat.qui = null;
});
afterEach(() => vi.restoreAllMocks());

const route = garde({ droit: "clients.piloter", client: (p: { id: string }) => p.id, action: "essai.geste" }, async ({ params }) => ({ id: params.id }));

function appel(id: string, p: { qui?: string; methode?: string; origine?: string | null; corps?: unknown } = {}) {
  const headers: Record<string, string> = {};
  if (p.qui) headers["x-essai-qui"] = p.qui;
  if (p.origine !== null) headers.origin = p.origine ?? "http://localhost";
  const methode = p.methode ?? "POST";
  const requete = new Request(`http://localhost/api/admin/essai/${id}`, {
    method: methode,
    headers,
    body: methode === "GET" ? undefined : JSON.stringify(p.corps ?? {}),
  });
  return route(requete, { params: Promise.resolve({ id }) });
}

const lignes = async () => (await lireJournal(etat.db, acces({ superadmin: true }), { page: 1 })).lignes;

describe("la garde des routes", () => {
  it("vérifie la session, le membre, l'origine, le droit et le client, dans cet ordre", async () => {
    await compte(etat.db, { id: "c", courriel: "c@megga.test" });
    await membre(etat.db, { utilisateur: "l", role: "lecture" });
    await membre(etat.db, { utilisateur: "p", role: "exploitation", perimetre: ["garage-essai"] });
    const statut = async (r: Promise<Response>) => (await r).status;
    expect(await statut(appel("garage-essai"))).toBe(401);
    expect(await (await appel("garage-essai")).json()).toEqual({ erreur: TA.connectezVous });
    expect(await statut(appel("garage-essai", { qui: "c" }))).toBe(404);
    expect(await statut(appel("garage-essai", { qui: "l" }))).toBe(403);
    expect(await statut(appel("garage-essai", { qui: "p", origine: null }))).toBe(403);
    const ailleurs = await appel("garage-essai", { qui: "p", origine: "https://ailleurs.example" });
    expect([ailleurs.status, await ailleurs.json()]).toEqual([403, { erreur: TA.origineRefusee }]);
    expect(await statut(appel("boulangerie-essai", { qui: "p" }))).toBe(404);
    expect(await statut(appel("Garage-essai", { qui: "p" }))).toBe(404);
    const ok = await appel("garage-essai", { qui: "p" });
    expect([ok.status, await ok.json()]).toEqual([200, { id: "garage-essai" }]);
    expect(await statut(appel("garage-essai", { qui: "p", methode: "GET", origine: null }))).toBe(200);
  });

  it("note au journal chaque issue après la session, sans secret", async () => {
    await membre(etat.db, { utilisateur: "l", role: "lecture" });
    await membre(etat.db, { utilisateur: "p", role: "exploitation", perimetre: ["garage-essai"] });
    await appel("garage-essai");
    await appel("garage-essai", { qui: "p", corps: { jeton: "x", ton: "chaleureux" } });
    await appel("garage-essai", { qui: "l" });
    expect((await lignes()).map((l) => [l.qui, l.courriel, l.action, l.cible, l.resultat, l.detail])).toEqual([
      ["l", "l@megga.test", "essai.geste", "client:garage-essai", "refuse 403", {}],
      ["p", "p@megga.test", "essai.geste", "client:garage-essai", "ok", { jeton: "[masqué]", ton: "chaleureux" }],
    ]);
  });

  it("une règle avec detail ne note que ce qu'il rend, jamais le corps entier, réussi ou refusé", async () => {
    await membre(etat.db, { utilisateur: "s", role: "superadmin" });
    await membre(etat.db, { utilisateur: "l", role: "lecture" });
    const resume = garde({ droit: "clients.piloter", client: (p: { id: string }) => p.id, action: "essai.resume",
      detail: (corps, p) => ({ id: p.id, ton: (corps as { ton?: unknown }).ton }) }, async () => ({}));
    const envoi = (qui: string) => resume(new Request("http://localhost/api/admin/essai/garage-essai", { method: "POST",
      headers: { "x-essai-qui": qui, origin: "http://localhost" }, body: JSON.stringify({ ton: "chaleureux", prix: 31.4159 }) }),
    { params: Promise.resolve({ id: "garage-essai" }) });
    expect([(await envoi("s")).status, (await envoi("l")).status]).toEqual([200, 403]);
    expect((await lignes()).map((l) => [l.qui, l.resultat, l.detail])).toEqual([
      ["l", "refuse 403", { id: "garage-essai", ton: "chaleureux" }],
      ["s", "ok", { id: "garage-essai", ton: "chaleureux" }],
    ]);
    expect(JSON.stringify((await etat.db.tous("SELECT * FROM admin_journal")))).not.toContain("31.4159");
  });

  it("preciser : le détail décidé pendant le traitement remplace celui de la règle, même si le geste échoue ensuite", async () => {
    await membre(etat.db, { utilisateur: "s", role: "superadmin" });
    const geste = garde({ droit: "clients.piloter", client: (p: { id: string }) => p.id, action: "essai.precis",
      detail: (corps) => ({ demande: (corps as { base?: unknown }).base ?? null }) }, async ({ corps, preciser }) => {
      const c = corps as { base?: number; echec?: boolean; preciser?: boolean };
      if (c.preciser) preciser({ envoyee: 3 });
      if (c.echec) throw new Refus(422, "refusé après l'envoi");
      return {};
    });
    const envoi = (corps: unknown) => geste(new Request("http://localhost/api/admin/essai/garage-essai", { method: "POST",
      headers: { "x-essai-qui": "s", origin: "http://localhost" }, body: JSON.stringify(corps) }), { params: Promise.resolve({ id: "garage-essai" }) });
    await envoi({ preciser: true });
    await envoi({ preciser: true, echec: true });
    await envoi({ base: 1 });
    await envoi({ base: 1, echec: true });
    expect((await lignes()).map((l) => [l.resultat, l.detail]).reverse()).toEqual([
      ["ok", { envoyee: 3 }],
      ["refuse 422", { envoyee: 3 }],
      ["ok", { demande: 1 }],
      ["refuse 422", { demande: 1 }],
    ]);
  });

  it("rend une réponse telle quelle, un refus à son statut, une autre erreur en 500 sans détail", async () => {
    await membre(etat.db, { utilisateur: "s", role: "superadmin" });
    const erreur = vi.spyOn(console, "error").mockImplementation(() => {});
    const faire = (traiter: () => Promise<unknown>) =>
      garde({ droit: "equipe.gerer", action: "essai.autre", cible: () => "role:r" }, traiter)(
        new Request("http://localhost/api/admin/x", { method: "POST", headers: { "x-essai-qui": "s", origin: "http://localhost" }, body: "{}" }),
        { params: Promise.resolve({}) },
      );
    const brute = await faire(async () => new Response("brut", { status: 201 }));
    expect([brute.status, await brute.text()]).toEqual([201, "brut"]);
    const refusee = await faire(async () => {
      throw new Refus(409, TA.nomPris);
    });
    expect([refusee.status, await refusee.json()]).toEqual([409, { erreur: TA.nomPris }]);
    const champs = [{ champ: "nom_agent", message: "Le prénom doit faire 40 caractères au plus." }];
    const parChamp = await faire(async () => {
      throw new RefusChamps(422, "configuration invalide", champs);
    });
    expect([parChamp.status, await parChamp.json()]).toEqual([422, { erreur: "configuration invalide", champs }]);
    const sansChamp = await faire(async () => {
      throw new RefusChamps(504, TA.atelierLent);
    });
    expect(await sansChamp.json()).toEqual({ erreur: TA.atelierLent });
    const cassee = await faire(async () => {
      throw new Error("le secret interne");
    });
    expect([cassee.status, await cassee.json()]).toEqual([500, { erreur: TA.erreurInterne }]);
    expect(erreur).toHaveBeenCalledOnce();
    expect((await lignes()).map((l) => `${l.cible} ${l.resultat}`)).toEqual(["role:r erreur", "role:r refuse 504", "role:r refuse 422", "role:r refuse 409", "role:r ok"]);
  });

  it("un geste qui ne rend rien répond 204 et note ok", async () => {
    await membre(etat.db, { utilisateur: "s", role: "superadmin" });
    const erreur = vi.spyOn(console, "error").mockImplementation(() => {});
    let fait = 0;
    const retirer = garde({ droit: "equipe.gerer", action: "roles.retirer", cible: () => "role:r" }, async () => {
      fait++;
    });
    const r = await retirer(
      new Request("http://localhost/api/admin/x", { method: "DELETE", headers: { "x-essai-qui": "s", origin: "http://localhost" } }),
      { params: Promise.resolve({}) },
    );
    expect([r.status, await r.text(), fait]).toEqual([204, "", 1]);
    expect(erreur).not.toHaveBeenCalled();
    expect((await lignes()).map((l) => `${l.action} ${l.cible} ${l.resultat}`)).toEqual(["roles.retirer role:r ok"]);
  });

  it("un détail est borné à 2048 caractères", async () => {
    await membre(etat.db, { utilisateur: "p", role: "exploitation", perimetre: ["garage-essai"] });
    const gros = { texte: "x".repeat(5000) };
    expect((await appel("garage-essai", { qui: "p", corps: gros })).status).toBe(200);
    const [deP] = (await lignes());
    expect([deP.qui, deP.resultat]).toEqual(["p", "ok"]);
    const longueurs = await etat.db.tous("SELECT qui, length(detail) AS n FROM admin_journal ORDER BY id");
    expect(longueurs).toEqual([{ qui: "p", n: 2048 }]);
    expect(deP.detail).toBe(JSON.stringify(gros).slice(0, 2048));
  });

  it("un compte qui n'est pas membre reçoit 404 et ne laisse aucune ligne au journal", async () => {
    await compte(etat.db, { id: "c", courriel: "c@megga.test" });
    for (let i = 0; i < 10; i++) expect((await appel("garage-essai", { qui: "c", corps: { n: i } })).status).toBe(404);
    expect(await etat.db.un("SELECT COUNT(*) AS n FROM admin_journal")).toEqual({ n: 0 });
  });

  it("une panne du journal ne casse pas un geste, réussi ou refusé", async () => {
    await membre(etat.db, { utilisateur: "p", role: "exploitation", perimetre: ["garage-essai"] });
    await membre(etat.db, { utilisateur: "l", role: "lecture" });
    const erreur = vi.spyOn(console, "error").mockImplementation(() => {});
    await etat.db.executer("DROP TABLE admin_journal");
    const ok = await appel("garage-essai", { qui: "p" });
    expect([ok.status, await ok.json()]).toEqual([200, { id: "garage-essai" }]);
    expect(erreur).toHaveBeenCalledOnce();
    expect((await appel("garage-essai", { qui: "l" })).status).toBe(403);
    expect(erreur).toHaveBeenCalledTimes(2);
  });

  it("marque chaque route qu'elle garde ; gardeSession ne demande qu'une session", async () => {
    expect(route[GARDE]).toBe(true);
    const rejoindre = gardeSession({ action: "essai.session", detail: (c) => ({ jeton: (c as { jeton: string }).jeton }) },
      async ({ compte, corps }) => ({ qui: compte.id, corps }));
    expect(rejoindre[GARDE]).toBe(true);
    const appelSession = (qui?: string, origine = "http://localhost") =>
      rejoindre(new Request("http://localhost/api/admin/invitation", { method: "POST",
        headers: { ...(qui ? { "x-essai-qui": qui } : {}), origin: origine }, body: JSON.stringify({ jeton: "j", autre: "a" }) }), { params: Promise.resolve({}) });
    expect((await appelSession()).status).toBe(401);
    const ok = await appelSession("c");
    expect([ok.status, await ok.json()]).toEqual([200, { qui: "c", corps: { jeton: "j", autre: "a" } }]);
    expect((await appelSession("c", "https://ailleurs.example")).status).toBe(403);
    expect((await lignes()).map((l) => `${l.qui} ${l.action} ${l.resultat} ${JSON.stringify(l.detail)}`))
      .toEqual(['c essai.session refuse 403 {"jeton":"[masqué]"}', 'c essai.session ok {"jeton":"[masqué]"}']);
  });

  it("gardeMembre : session, membre en cours, origine, sans exiger aucun droit", async () => {
    await compte(etat.db, { id: "c", courriel: "c@megga.test" });
    await membre(etat.db, { utilisateur: "v", role: await roleVide(etat.db) });
    const soi = gardeMembre({ action: "essai.soi", detail: () => null }, async ({ acces }) => ({ qui: acces.utilisateur }));
    expect(soi[GARDE]).toBe(true);
    const appelSoi = (qui?: string, origine = "http://localhost") =>
      soi(new Request("http://localhost/api/admin/compte", { method: "PATCH",
        headers: { ...(qui ? { "x-essai-qui": qui } : {}), origin: origine }, body: "{}" }), { params: Promise.resolve({}) });
    expect((await appelSoi()).status).toBe(401);
    expect((await appelSoi("c")).status).toBe(404);
    expect(await etat.db.un("SELECT COUNT(*) AS n FROM admin_journal")).toEqual({ n: 0 });
    expect((await appelSoi("v", "https://ailleurs.example")).status).toBe(403);
    const ok = await appelSoi("v");
    expect([ok.status, await ok.json()]).toEqual([200, { qui: "v" }]);
    expect((await lignes()).map((l) => `${l.qui} ${l.action} ${l.resultat}`)).toEqual(["v essai.soi ok", "v essai.soi refuse 403"]);
  });

  it("n'admet que l'origine de la requête ou celle de BETTER_AUTH_URL", async () => {
    const avec = (origine?: string) => new Request("http://localhost:3000/api/admin/x", { method: "POST", headers: origine ? { origin: origine } : {} });
    expect(origineAdmise(avec("http://localhost:3000"), {})).toBe(true);
    expect(origineAdmise(avec(), {})).toBe(false);
    expect(origineAdmise(avec("http://localhost:3001"), {})).toBe(false);
    expect(origineAdmise(avec("https://console.megga.test"), { BETTER_AUTH_URL: "https://console.megga.test/" })).toBe(true);
    expect(origineAdmise(avec("https://console.megga.test"), { BETTER_AUTH_URL: "pas une adresse" })).toBe(false);
  });

  it("admet aussi l'espace client (APP_URL), la seconde adresse de la même console", async () => {
    const avec = (origine: string) => new Request("http://container/api/accueil/x", { method: "POST", headers: { origin: origine } });
    const env = { BETTER_AUTH_URL: "https://console.megga.test", APP_URL: "https://app.megga.test" };
    expect(origineAdmise(avec("https://app.megga.test"), env)).toBe(true);
    expect(origineAdmise(avec("https://console.megga.test"), env)).toBe(true);
    expect(origineAdmise(avec("https://autre.megga.test"), env)).toBe(false);
  });
});

describe("le corps d'un geste, lu jusqu'à sa limite", () => {
  const URL_ESSAI = "http://localhost/api/admin/essai/garage-essai";
  const ENTETES = { origin: "http://localhost" };

  it("trop lourd : 413 après la session, le membre, l'origine, le droit et le client, avant le geste, noté au journal", async () => {
    await compte(etat.db, { id: "c", courriel: "c@megga.test" });
    await membre(etat.db, { utilisateur: "l", role: "lecture" });
    await membre(etat.db, { utilisateur: "p", role: "exploitation", perimetre: ["garage-essai"] });
    let faits = 0;
    const geste = garde({ droit: "clients.piloter", client: (p: { id: string }) => p.id, action: "essai.lourd" }, async () => ({ faits: ++faits }));
    const envoi = async (id: string, qui: string | null, origin = "http://localhost") => {
      const f = flux(suite(10_000, 1024));
      const r = await geste(requeteEnFlux(URL_ESSAI, f, { entetes: { origin, ...(qui ? { "x-essai-qui": qui } : {}) } }), { params: Promise.resolve({ id }) });
      return { statut: r.status, corps: await r.json(), demandes: f.demandes };
    };
    expect(await envoi("garage-essai", null)).toMatchObject({ statut: 401, demandes: 0 });
    expect(await envoi("garage-essai", "c")).toMatchObject({ statut: 404 });
    expect(await envoi("garage-essai", "p", "https://ailleurs.example")).toMatchObject({ statut: 403, corps: { erreur: TA.origineRefusee } });
    expect(await envoi("garage-essai", "l")).toMatchObject({ statut: 403 });
    expect(await envoi("boulangerie-essai", "p")).toMatchObject({ statut: 404 });
    expect(await envoi("garage-essai", "p")).toEqual({ statut: 413, corps: { erreur: TA.corpsObjet }, demandes: 65 });
    expect(faits).toBe(0);
    expect((await lignes()).map((l) => [l.qui, l.cible, l.resultat, l.detail]).reverse()).toEqual([
      ["p", "client:garage-essai", "refuse 403", null],
      ["l", "client:garage-essai", "refuse 403", null],
      ["p", "client:boulangerie-essai", "refuse 404", null],
      ["p", "client:garage-essai", "refuse 413", null],
    ]);
  });

  it("un corps illisible n'est pas trop lourd : le geste le reçoit null, comme un corps juste à la limite arrive entier", async () => {
    await membre(etat.db, { utilisateur: "s", role: "superadmin" });
    const recus: unknown[] = [];
    const geste = garde({ droit: "equipe.gerer" }, async ({ corps }) => void recus.push(corps));
    const juste = "a".repeat(CORPS_MAX - 2);
    for (const body of ["{", "", JSON.stringify(juste)])
      expect((await geste(new Request(URL_ESSAI, { method: "POST", headers: { ...ENTETES, "x-essai-qui": "s" }, body }), { params: Promise.resolve({}) })).status).toBe(204);
    expect(recus).toEqual([null, null, juste]);
  });

  it("gardeMembre et gardeSession aussi", async () => {
    await membre(etat.db, { utilisateur: "s", role: "superadmin" });
    const traiter = vi.fn(async () => ({}));
    for (const route of [gardeMembre({ action: "essai.membre" }, traiter), gardeSession({ action: "essai.session", detail: () => ({}) }, traiter)]) {
      const envoi = (entetes: Record<string, string>) => route(requeteEnFlux(URL_ESSAI, flux(suite(10_000, 1024)), { entetes }), { params: Promise.resolve({}) });
      expect((await envoi({ "x-essai-qui": "s", origin: "https://ailleurs.example" })).status).toBe(403);
      const r = await envoi({ "x-essai-qui": "s", ...ENTETES });
      expect([r.status, await r.json()]).toEqual([413, { erreur: TA.corpsObjet }]);
    }
    expect(traiter).not.toHaveBeenCalled();
    expect((await lignes()).map((l) => [l.action, l.resultat])).toEqual([
      ["essai.session", "refuse 413"],
      ["essai.session", "refuse 403"],
      ["essai.membre", "refuse 413"],
      ["essai.membre", "refuse 403"],
    ]);
  });

  type Route = (r: Request, ctx: { params: Promise<{ id: string }> }) => Promise<Response>;
  it.each([
    { nom: "la photo", route: photo as Route, max: 300_000, refus: TA.photoTropLourde },
    { nom: "le logo", route: logo as Route, max: 750_000, refus: TA.logoTropLourd },
    { nom: "un client créé", route: creerClient as Route, max: 1_000_000, refus: TA.corpsObjet },
    { nom: "une version préparée", route: preparer as Route, max: 1_000_000, refus: TA.corpsObjet },
    { nom: "une version validée", route: valider as Route, max: 1_000_000, refus: TA.corpsObjet },
    { nom: "les tarifs", route: tarifs as Route, max: 262_144, refus: TA.tarifsInvalides },
    { nom: "les forfaits", route: forfaits as Route, max: 262_144, refus: TA.forfaitsInvalides },
    { nom: "les alertes", route: reglesAlertes as Route, max: 262_144, refus: TA.reglesInvalides },
  ])("$nom : sa limite et la phrase de son refus", async ({ route, max, refus }) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ erreur: "refusé par l'atelier simulé" }, { status: 422 })));
    try {
      await membre(etat.db, { utilisateur: "s", role: "superadmin" });
      const envoi = (octets: number) =>
        route(new Request(URL_ESSAI, { method: "PUT", headers: { ...ENTETES, "x-essai-qui": "s" }, body: JSON.stringify("a".repeat(octets - 2)) }), { params: Promise.resolve({ id: "garage-essai" }) });
      const trop = await envoi(max + 1);
      expect([trop.status, await trop.json()]).toEqual([413, { erreur: refus }]);
      // Juste à la limite, le corps arrive au geste, qui le refuse pour ce qu'il est (une phrase, pas un objet).
      expect((await envoi(max)).status).not.toBe(413);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("la garde des pages", () => {
  it("renvoie à la connexion sans session, répond 404 sans être membre, sans le droit ou hors périmètre", async () => {
    await compte(etat.db, { id: "c", courriel: "c@megga.test" });
    await membre(etat.db, { utilisateur: "p", role: "lecture", perimetre: ["garage-essai"] });
    await roleVide(etat.db);
    await membre(etat.db, { utilisateur: "v", role: "vide" });
    await expect(gardePage()).rejects.toThrow("redirect:/admin/connexion");
    etat.qui = "c";
    await expect(gardePage()).rejects.toThrow("404");
    etat.qui = "v";
    await expect(gardePage()).resolves.toMatchObject({ utilisateur: "v", role: { id: "vide" } });
    await expect(gardePage("clients.voir")).rejects.toThrow("404");
    etat.qui = "p";
    await expect(gardePage("couts.voir")).rejects.toThrow("404");
    await expect(gardePage("clients.voir", "boulangerie-essai")).rejects.toThrow("404");
    await expect(gardePage("clients.voir", "Garage-essai")).rejects.toThrow("404");
    const a = await gardePage("clients.voir", "garage-essai");
    expect(a).toMatchObject({ utilisateur: "p", courriel: "p@megga.test", perimetre: ["garage-essai"] });
  });

  it("ne se rend qu'à la requête, jamais dans un préchargement", async () => {
    await membre(etat.db, { utilisateur: "p", role: "lecture" });
    etat.qui = "p";
    etat.connexions = 0;
    await gardePage("clients.voir");
    expect(etat.connexions).toBe(1);
  });
});

describe("le tri de /admin, avant toute page", () => {
  it("envoie à l'entrée de l'équipe sans cookie, sauf la page d'une invitation et l'entrée elle-même", async () => {
    const vers = (url: string) => proxy(new NextRequest(url)).headers.get("location");
    expect(vers("http://localhost/admin/clients")).toBe("http://localhost/admin/connexion");
    expect(vers("http://localhost/admin")).toBe("http://localhost/admin/connexion");
    expect(vers("http://localhost/")).toBe("http://localhost/connexion");
    expect(vers("http://localhost/admin/invitation/abc")).toBeNull();
    expect(vers("http://localhost/admin/invitation")).toBeNull();
    expect(vers("http://localhost/admin/invitations")).toBe("http://localhost/admin/connexion");
    expect(vers("http://localhost/admin/connexion")).toBeNull();
    expect(vers("http://localhost/admin/connexion/code")).toBeNull();
    expect(vers("http://localhost/admin/connexions")).toBe("http://localhost/admin/connexion");
    const avecCookie = new NextRequest("http://localhost/admin/clients", { headers: { cookie: "better-auth.session_token=x" } });
    expect(proxy(avecCookie).headers.get("location")).toBeNull();
    expect(config.matcher).toEqual(["/", "/admin/:path*", "/clone", "/clone/premiers-pas/:path*", "/clone/inscription/:path*", "/clone/securite/premiere/:path*"]);
  });

  it("marque la conversation du clone pour sa mise en page (l'onboarding décidé avant la page, lot 6), sans rien rediriger", () => {
    const r = proxy(new NextRequest("http://localhost/clone"));
    expect(r.headers.get("location")).toBeNull();
    expect(r.headers.get("x-middleware-request-x-megga-conversation")).toBe("1");
  });

  it("mène tous les écrans d'un parcours à une seule page, sans recherche, l'adresse demandée gardée pour elle", () => {
    for (const [page, chemin, recherche] of [
      ["/clone/premiers-pas", "", ""],
      ["/clone/premiers-pas", "/metier", ""],
      ["/clone/premiers-pas", "/clone/avatar", ""],
      ["/clone/premiers-pas", "/portrait", "?offre=pro&rythme=an"],
      ["/clone/inscription", "", "?parrain=ABCD2345"],
      ["/clone/inscription", "/code", ""],
      ["/clone/securite/premiere", "", "?parrainage=ignore"],
      ["/clone/securite/premiere", "/application/code", ""],
    ]) {
      const r = proxy(new NextRequest(`http://localhost${page}${chemin}${recherche}`));
      expect(r.headers.get("location")).toBeNull();
      expect(r.headers.get("x-middleware-rewrite")).toBe(`http://localhost${page}`);
      expect(r.headers.get("x-middleware-request-x-megga-ecran")).toBe(`${page}${chemin}${recherche}`);
    }
    // Une adresse encodée est le même écran ; l'en-tête la garde encodée (un en-tête ne porte pas « € »).
    for (const chemin of ["/clone/%70remiers-pas", "/clone/premiers-pas%2Fmetier", "/clone/premiers-pas/%E2%82%AC"]) {
      const r = proxy(new NextRequest(`http://localhost${chemin}`));
      expect(r.headers.get("location")).toBeNull();
      expect(r.headers.get("x-middleware-rewrite")).toBe("http://localhost/clone/premiers-pas");
      expect(r.headers.get("x-middleware-request-x-megga-ecran")).toBe(chemin);
    }
    expect(proxy(new NextRequest("http://localhost/%63lone")).headers.get("x-middleware-request-x-megga-conversation")).toBe("1");
    // L'admin encodée reste à l'entrée de l'équipe.
    for (const chemin of ["/%61dmin/clients", "/admin/invitation%2Fabc"]) expect(proxy(new NextRequest(`http://localhost${chemin}`)).headers.get("location")).toBe("http://localhost/admin/connexion");
    // Un en-tête venu du navigateur ne passe pas.
    const forge = new NextRequest("http://localhost/clone/premiers-pas/metier", { headers: { "x-megga-ecran": "/clone/premiers-pas/portrait" } });
    expect(proxy(forge).headers.get("x-middleware-request-x-megga-ecran")).toBe("/clone/premiers-pas/metier");
  });
});
