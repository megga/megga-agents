import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import VueEnsemble from "@/app/admin/(espace)/page";
import { espaceDArrivee } from "@/lib/accueil";
import type { Base } from "@/lib/donnees/base";
import { baseEssai, membre, roleVide } from "./admin/aides";

// L'arrivée d'un client : après la connexion comme après l'invitation, la console l'envoie sur /admin ; un client (externe, une
// seule entreprise, la règle de l'espace) y est aussitôt renvoyé vers l'espace de son entreprise, jamais vers la vue d'ensemble.

const etat = vi.hoisted(() => ({ db: undefined as unknown as Base, qui: null as string | null }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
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

describe("l'arrivée d'un client", () => {
  it("un client d'une seule entreprise : son espace, jamais la vue d'ensemble", async () => {
    await membre(etat.db, { utilisateur: "fleuriste", role: "administration", externe: true, perimetre: ["fleuriste-geneve"] });
    etat.qui = "fleuriste";
    await expect(page()).rejects.toThrow("redirect:/accueil/fleuriste-geneve");
  });

  it("l'équipe de MEGGA, un externe de plusieurs entreprises ou sans la règle de l'espace : la vue d'ensemble, comme avant", async () => {
    const chef = await membre(etat.db, { utilisateur: "chef", role: "superadmin" });
    const deux = await membre(etat.db, { utilisateur: "agence", role: "administration", externe: true, perimetre: ["a-un", "a-deux"] });
    const sansEspace = await membre(etat.db, { utilisateur: "lecteur", role: lecteur, externe: true, perimetre: ["b-un"] });
    const interne = await membre(etat.db, { utilisateur: "equipe", role: "administration", perimetre: ["c-un"] });
    for (const a of [chef, deux, sansEspace, interne]) expect(espaceDArrivee(a), a.utilisateur).toBeNull();
    etat.qui = "agence";
    await expect(page()).resolves.toBeTruthy();
  });

  it("une adresse d'entreprise à caractères spéciaux reste une adresse de la console", async () => {
    const a = await membre(etat.db, { utilisateur: "atelier", role: "administration", externe: true, perimetre: ["l'atelier"] });
    expect(espaceDArrivee(a)).toBe("/accueil/l'atelier");
  });
});
