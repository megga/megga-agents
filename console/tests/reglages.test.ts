import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ReglagesEspace from "@/app/accueil/[client]/(pages)/reglages/page";
import { POST as preparer } from "@/app/api/accueil/[client]/preparer/route";
import { PUT as regler } from "@/app/api/accueil/[client]/reglages/route";
import { Reglages } from "@/components/console/reglages";
import type { Base } from "@/lib/donnees/base";
import { entreesEspace, phraseManques } from "@/lib/espace";
import { T } from "@/lib/textes";
import { baseEssai, membre, roleVide } from "./admin/aides";

// Les réglages de l'espace du client (lot E4.2) : corriger d'un geste ce que l'agent d'accueil a noté, puis préparer le
// brouillon ; tout part au nom du client, et le journal ne garde que le sujet, jamais le texte.

const etat = vi.hoisted(() => ({ db: undefined as unknown as Base, qui: null as string | null }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => etat.db, donnees: () => etat.db }));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  session: async () => (etat.qui ? { user: { id: etat.qui, email: `${etat.qui}@megga.test`, name: etat.qui } } : null),
  sessionDe: async (r: Request) => {
    const qui = r.headers.get("x-essai-qui");
    return qui ? { user: { id: qui, email: `${qui}@megga.test`, name: qui } } : null;
  },
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
  notFound: () => {
    throw new Error("404");
  },
}));
vi.mock("@/components/console/reglages", () => ({ Reglages: () => null }));

const CLIENT = "agence-essai";
const ETAT = { notes: { activite: "Agence immobilière" }, modele: "immobilier", prenom: "Léa", version: 2, presentation: "Business: Agence immobilière",
  voix: "AbCdEfGhIj0123456789", voix_a_poser: true, outils: ["agenda"] };
/** Ce que le navigateur reçoit : jamais l'identifiant de la voix, les outils ni la présentation. */
const VU = { notes: ETAT.notes, modele: ETAT.modele, prenom: ETAT.prenom, version: ETAT.version };
const appels: { methode: string; chemin: string; entetes: Record<string, string>; corps: unknown }[] = [];

beforeEach(async () => {
  appels.length = 0;
  vi.stubEnv("ATELIER_URL", "http://atelier.test");
  vi.stubEnv("ATELIER_JETON", "jeton-megga");
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    const chemin = new URL(url).pathname.replace(`/atelier/clients/${CLIENT}`, "");
    appels.push({ methode: String(init.method), chemin, entetes: init.headers as Record<string, string>, corps: init.body ? JSON.parse(String(init.body)) : null });
    if (chemin === "/accueil/preparer") return Response.json({ version: 3, manques: [], a_brancher: [], mise_en_service: "client", outils_branches: ["agenda"] });
    if (chemin === "/accueil/reglages") return Response.json({ ...ETAT, notes: { ...ETAT.notes, horaires: "9h-18h" } });
    return Response.json(ETAT);
  }));
  etat.db = await baseEssai();
  await membre(etat.db, { utilisateur: "client", role: "administration", externe: true, perimetre: [CLIENT] });
  await membre(etat.db, { utilisateur: "sansvoir", role: await roleVide(etat.db) });
  await etat.db.ecrire("UPDATE admin_role SET droits = ? WHERE id = 'administration'", JSON.stringify(["clients.voir", "versions.preparer"]));
  await etat.db.ecrire("UPDATE admin_role SET droits = ? WHERE id = 'vide'", JSON.stringify(["versions.preparer"]));
  etat.qui = "client";
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const requete = (qui: string | null, corps: unknown, methode: string) => new Request(`http://localhost/api/accueil/${CLIENT}/reglages`, {
  method: methode,
  headers: { origin: "http://localhost", ...(qui ? { "x-essai-qui": qui } : {}) },
  body: JSON.stringify(corps),
});
const params = (client = CLIENT) => ({ params: Promise.resolve({ client }) });

describe("les réglages de l'espace", () => {
  it("dans le menu, pour le client comme pour l'équipe de MEGGA", () => {
    expect(entreesEspace(CLIENT).map((e) => e.ecran)).toEqual(["accueil", "conversations", "alertes", "reglages", "applications", "versions", "abonnement", "parrainage", "cles", "aide"]);
    expect(entreesEspace(CLIENT, true).map((e) => e.ecran)).toEqual(["accueil", "alertes", "reglages", "versions"]);
    expect(T.menuReglages).toBe("Réglages");
  });

  it("corriger une note ou le prénom, puis préparer : au nom du client ; le journal garde le sujet, pas le texte", async () => {
    const r = await regler(requete("client", { sujet: "horaires", texte: "9h-18h, sauf le lundi" }, "PUT"), params());
    const lu = await r.json();
    expect([r.status, lu.notes.horaires]).toEqual([200, "9h-18h"]);
    expect(Object.keys(lu).sort()).toEqual(["modele", "notes", "prenom", "version"]); // ni voix, ni outils, ni présentation
    expect((await regler(requete("client", { prenom: "Rose" }, "PUT"), params())).status).toBe(200);
    const p = await preparer(requete("client", {}, "POST"), params());
    expect([p.status, await p.json()]).toEqual([200, { version: 3, manques: [], a_brancher: [], mise_en_service: "client" }]); // ni outils_branches
    expect(appels.map((a) => `${a.methode} ${a.chemin}`)).toEqual(["PUT /accueil/reglages", "PUT /accueil/reglages", "POST /accueil/preparer"]);
    expect(appels[0].corps).toEqual({ sujet: "horaires", texte: "9h-18h, sauf le lundi" });
    for (const a of appels) expect(a.entetes).toMatchObject({ authorization: "Bearer jeton-megga", "x-megga-client": CLIENT });
    const journal = await etat.db.tous<{ action: string; detail: string }>("SELECT action, detail FROM admin_journal WHERE qui = ? ORDER BY id", "client");
    expect(journal.map((j) => [j.action, JSON.parse(j.detail)])).toEqual([
      ["accueil.regler", { sujet: "horaires" }], ["accueil.regler", { sujet: "prenom" }], ["accueil.preparer", {}]]);
    expect(JSON.stringify(journal)).not.toContain("lundi");
  });

  it("refuse avant tout appel : corps mal formé, sans voir le client, un autre client, sans session, une autre origine", async () => {
    for (const corps of [{}, { sujet: "horaires" }, { prenom: 3 }, { prenom: "Rose", sujet: "ton", texte: "x" }]) {
      expect((await regler(requete("client", corps, "PUT"), params())).status, JSON.stringify(corps)).toBe(400);
    }
    expect((await regler(requete("sansvoir", { prenom: "Rose" }, "PUT"), params())).status).toBe(403);
    expect((await preparer(requete("sansvoir", {}, "POST"), params())).status).toBe(403);
    expect((await regler(requete("client", { prenom: "Rose" }, "PUT"), params("autre-client"))).status).toBe(404);
    expect((await preparer(requete(null, {}, "POST"), params())).status).toBe(401);
    const ailleurs = new Request(`http://localhost/api/accueil/${CLIENT}/preparer`, { method: "POST", headers: { origin: "https://ailleurs.test", "x-essai-qui": "client" } });
    expect((await preparer(ailleurs, params())).status).toBe(403);
    expect(appels).toEqual([]);
  });

  it("la page : ce que l'accueil a noté, lu au nom du client ; 404 hors périmètre ou sans voir le client", async () => {
    const page = (client = CLIENT) => ReglagesEspace({ params: Promise.resolve({ client }) } as never);
    const arbre = (await page()) as ReactElement<{ children: unknown }>;
    const trouve = (n: unknown): ReactElement<Record<string, unknown>> | null => {
      if (Array.isArray(n)) return n.map(trouve).find(Boolean) ?? null;
      if (!isValidElement(n)) return null;
      const el = n as ReactElement<Record<string, unknown>>;
      return el.type === Reglages ? el : Object.values(el.props).map(trouve).find(Boolean) ?? null;
    };
    expect(trouve(arbre)?.props).toEqual({ client: CLIENT, etatInitial: VU });
    expect(appels.map((a) => `${a.methode} ${a.chemin}`)).toEqual(["GET /accueil"]);
    appels.length = 0;
    await expect(page("autre-client")).rejects.toThrow("404");
    etat.qui = "sansvoir";
    await expect(page()).rejects.toThrow("404");
    expect(appels).toEqual([]);
  });

  it("la page montre aussi le modèle, la voix et les outils choisis dans l'Accueil, par leurs noms", async () => {
    const page = () => ReglagesEspace({ params: Promise.resolve({ client: CLIENT }) } as never);
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ...ETAT, noms: { modele: "Immobilier", voix: "Hugo", outils: ["Google Agenda", "Gmail"] } })));
    const h = renderToStaticMarkup((await page()) as ReactNode);
    for (const t of [T.modele, "Immobilier", T.voix, "Hugo", T.outils, "Google Agenda, Gmail"]) expect(h, t).toContain(t);
    // Seulement ce qui est choisi : une voix jamais choisie (ou retirée de l'offre) ne se dit pas ; rien choisi, rien de plus.
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ...ETAT, noms: { modele: "Immobilier", voix: null, outils: [] } })));
    const partiel = renderToStaticMarkup((await page()) as ReactNode);
    expect(partiel).toContain("Immobilier");
    expect(partiel).not.toContain(`>${T.voix}<`);
    expect(partiel).not.toContain(`>${T.outils}<`);
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ...ETAT, noms: { modele: null, voix: null, outils: [] } })));
    expect(renderToStaticMarkup((await page()) as ReactNode)).not.toContain(T.choixDansAccueil.replaceAll("'", "&#x27;"));
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(ETAT))); // un atelier ancien, sans les noms : rien de plus
    expect(renderToStaticMarkup((await page()) as ReactNode)).not.toContain(T.voix);
  });

  it("un manque se dit en mots du client", () => {
    expect(phraseManques("il manque encore : modele, prenom")).toBe(`${T.manqueEncore("le modèle et le prénom")} ${T.modeleDansAccueil}`);
    expect(phraseManques("il manque encore : activite")).toBe(T.manqueEncore("l'activité"));
    expect(phraseManques("version incomplète")).toBeNull();
  });
});
