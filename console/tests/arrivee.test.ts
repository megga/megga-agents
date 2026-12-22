import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement, ReactNode } from "react";
import CompteAdmin from "@/app/admin/(espace)/reglages/compte/page";
import CoquilleAdmin from "@/app/admin/(espace)/layout";
import VueEnsemble from "@/app/admin/(espace)/page";
import Racine from "@/app/page";
import { espaceDArrivee, gardeEspace } from "@/lib/accueil";
import { TA } from "@/lib/admin/textes";
import type { Base } from "@/lib/donnees/base";
import { baseEssai, membre, roleVide } from "./admin/aides";

// L'arrivée d'un client : après la connexion comme après l'invitation, la console l'envoie sur /admin ; un client (externe, une
// seule entreprise, la règle de l'espace) y est aussitôt renvoyé vers l'espace de son entreprise, jamais vers la vue d'ensemble.

const etat = vi.hoisted(() => ({ db: undefined as unknown as Base, qui: null as string | null }));
// after : hors d'une requête, le préchauffage de la coquille (prechauffage.ts) ne part pas.
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {}, after: () => {} }));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => etat.db, donnees: () => etat.db }));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  session: async () => (etat.qui ? { user: { id: etat.qui, email: `${etat.qui}@megga.test`, name: etat.qui } } : null),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
  notFound: () => {
    throw new Error("404");
  },
}));

vi.mock("@/components/console/console", () => ({ Console: () => null }));
// La coquille lit le cookie de la barre repliée : hors d'une requête, aucun cookie.
vi.mock("next/headers", async (original) => ({ ...(await original<typeof import("next/headers")>()), cookies: async () => ({ get: () => undefined }) }));

const ESPACE = JSON.stringify(["clients.voir", "versions.preparer"]);
let lecteur = "";

beforeEach(async () => {
  vi.stubEnv("ATELIER_URL", "http://atelier.test");
  vi.stubEnv("ATELIER_JETON", "jeton-megga");
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ erreur: "hors essai" }, { status: 503 })));
  etat.db = await baseEssai();
  await etat.db.ecrire("UPDATE admin_role SET droits = ? WHERE id = 'administration'", ESPACE);
  lecteur = await roleVide(etat.db);
  await etat.db.ecrire("UPDATE admin_role SET droits = ? WHERE id = ?", JSON.stringify(["clients.voir"]), lecteur);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const page = () => VueEnsemble({ searchParams: Promise.resolve({}) } as never);
const coquille = () => CoquilleAdmin({ children: null } as never);

describe("l'arrivée d'un client", () => {
  it("un client d'une seule entreprise : son espace, jamais la vue d'ensemble", async () => {
    await membre(etat.db, { utilisateur: "fleuriste", role: "administration", externe: true, perimetre: ["fleuriste-geneve"] });
    etat.qui = "fleuriste";
    // Toute page de l'admin (sa coquille) le renvoie à son espace, avant d'en dessiner le rail.
    await expect(coquille()).rejects.toThrow("redirect:/accueil/fleuriste-geneve");
    // Et chaque page, avant d'en rien calculer (gardePage) : ici, Mon compte (dans les Réglages, lot D5).
    await expect(CompteAdmin()).rejects.toThrow("redirect:/accueil/fleuriste-geneve");
    // L'espace où il arrive l'accepte (la même règle), et la racine de la console, avec l'équipe d'agents, l'y mène aussi.
    await expect(gardeEspace("fleuriste-geneve")).resolves.toMatchObject({ utilisateur: "fleuriste" });
    vi.stubEnv("AGENTS_URL", "http://agents.test");
    await expect(Racine()).rejects.toThrow("redirect:/accueil/fleuriste-geneve");
  });

  it("un client qui a aussi son clone arrive dans l'espace de son entreprise ; un titulaire sans entreprise, à son clone", async () => {
    // docs/clones-et-agents.md, règle 7 : un clone ouvert sans finir ses premiers pas ne l'enferme pas loin de son espace.
    await membre(etat.db, { utilisateur: "fleuriste", role: "administration", externe: true, perimetre: ["fleuriste-geneve"] });
    await etat.db.ecrire("INSERT INTO clone_compte (utilisateur, titulaire, zone, cree_le) VALUES ('fleuriste', 't_fleuriste', 'europe', 'x')");
    etat.qui = "fleuriste";
    vi.stubEnv("AGENTS_URL", "http://agents.test");
    await expect(Racine()).rejects.toThrow("redirect:/accueil/fleuriste-geneve");
    // Un externe de plusieurs entreprises n'a pas d'espace d'arrivée : avec un clone, son clone.
    await membre(etat.db, { utilisateur: "agence", role: "administration", externe: true, perimetre: ["a-un", "a-deux"] });
    await etat.db.ecrire("INSERT INTO clone_compte (utilisateur, titulaire, zone, cree_le) VALUES ('agence', 't_agence', 'europe', 'x')");
    etat.qui = "agence";
    await expect(Racine()).rejects.toThrow("redirect:/clone");
    // Un titulaire sans place dans une entreprise : son clone, comme avant.
    await etat.db.ecrire('INSERT INTO "user" (id, name, email, "emailVerified", "createdAt", "updatedAt") VALUES (\'seul\', \'Seul\', \'seul@megga.test\', 1, \'x\', \'x\')');
    await etat.db.ecrire("INSERT INTO clone_compte (utilisateur, titulaire, zone, cree_le) VALUES ('seul', 't_seul', 'europe', 'x')");
    etat.qui = "seul";
    await expect(Racine()).rejects.toThrow("redirect:/clone");
  });

  it("l'équipe de MEGGA, un externe de plusieurs entreprises ou sans la règle de l'espace : la vue d'ensemble, comme avant", async () => {
    const chef = await membre(etat.db, { utilisateur: "chef", role: "superadmin" });
    const deux = await membre(etat.db, { utilisateur: "agence", role: "administration", externe: true, perimetre: ["a-un", "a-deux"] });
    const sansEspace = await membre(etat.db, { utilisateur: "lecteur", role: lecteur, externe: true, perimetre: ["b-un"] });
    const interne = await membre(etat.db, { utilisateur: "equipe", role: "administration", perimetre: ["c-un"] });
    for (const a of [chef, deux, sansEspace, interne]) expect(espaceDArrivee(a), a.utilisateur).toBeNull();
    for (const qui of ["chef", "agence", "lecteur", "equipe"]) {
      etat.qui = qui;
      await expect(coquille(), qui).resolves.toBeTruthy(); // l'admin s'ouvre, rail compris
    }
    etat.qui = "agence";
    // La vue d'ensemble, son titre en tête (son contenu est essayé dans admin/comptes-page.test.ts).
    const el = (await page()) as ReactElement;
    // La vue des entreprises est un composant async du serveur : il se rend d'abord, puis se dessine en HTML.
    const vue = typeof el.type === "function" ? await (el.type as (p: unknown) => Promise<ReactNode>)(el.props) : el;
    expect(renderToStaticMarkup(vue)).toContain(`<h1><span>${TA.vueEnsemble.replaceAll("'", "&#x27;")}</span></h1>`);
  });

  it("jamais vers une page introuvable : sans atelier branché, la vue d'ensemble, comme avant", async () => {
    const a = await membre(etat.db, { utilisateur: "fleuriste", role: "administration", externe: true, perimetre: ["fleuriste-geneve"] });
    vi.stubEnv("ATELIER_URL", "");
    expect(espaceDArrivee(a)).toBeNull();
  });
});
