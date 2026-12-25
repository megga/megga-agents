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

// L'arrivée d'un client : après la connexion comme après l'invitation, la console l'envoie sur /admin ; un client (externe, la
// règle de l'espace) y est aussitôt renvoyé vers l'espace de son entreprise, ou vers le choix s'il en a plusieurs (/accueil,
// admin/invitation-entreprise.test.ts), jamais vers la vue d'ensemble.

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

  it("un client de plusieurs entreprises : le choix de l'entreprise, jamais la vue d'ensemble", async () => {
    const deux = await membre(etat.db, { utilisateur: "agence", role: "administration", externe: true, perimetre: ["a-un", "a-deux"] });
    expect(espaceDArrivee(deux)).toBeNull(); // pas d'espace à lui seul (lib/deux-espaces.ts)
    etat.qui = "agence";
    await expect(coquille()).rejects.toThrow("redirect:/accueil");
    await expect(CompteAdmin()).rejects.toThrow("redirect:/accueil");
    vi.stubEnv("AGENTS_URL", "http://agents.test");
    await expect(Racine()).rejects.toThrow("redirect:/accueil");
  });

  it("l'équipe de MEGGA, ou un externe sans la règle de l'espace : la vue d'ensemble, comme avant", async () => {
    const chef = await membre(etat.db, { utilisateur: "chef", role: "superadmin" });
    const sansEspace = await membre(etat.db, { utilisateur: "lecteur", role: lecteur, externe: true, perimetre: ["b-un"] });
    const interne = await membre(etat.db, { utilisateur: "equipe", role: "administration", perimetre: ["c-un"] });
    for (const a of [chef, sansEspace, interne]) expect(espaceDArrivee(a), a.utilisateur).toBeNull();
    for (const qui of ["chef", "lecteur", "equipe"]) {
      etat.qui = qui;
      await expect(coquille(), qui).resolves.toBeTruthy(); // l'admin s'ouvre, rail compris
    }
    etat.qui = "equipe";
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
