import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { aSonClone, cloneDuCompte, espaceDuCompte } from "@/lib/deux-espaces";
import type { Base } from "@/lib/donnees/base";
import { lienDuCompte } from "@/lib/espace";
import { T } from "@/lib/textes";
import { TC } from "@/lib/textes-clone";
import { baseEssai, membre, roleVide } from "./admin/aides";

// Un compte, deux espaces (docs/clones-et-agents.md, règle 7) : la personne qui a son clone et l'agent de son entreprise passe
// de l'un à l'autre. Le lien n'est montré qu'à qui l'autre espace s'ouvrirait : un client d'une entreprise côté clone,
// un compte qui a son clone côté entreprise. Jamais à l'équipe de MEGGA, ni vers l'entreprise d'un autre.

const etat = vi.hoisted(() => ({ db: undefined as unknown as Base, qui: null as string | null }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => etat.db, donnees: () => etat.db }));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  session: async () => (etat.qui ? { user: { id: etat.qui, email: `${etat.qui}@megga.test`, name: etat.qui } } : null),
}));

const ESPACE = JSON.stringify(["clients.voir", "versions.preparer"]);
const cloner = (id: string) => etat.db.ecrire("INSERT INTO clone_compte (utilisateur, titulaire, zone, cree_le) VALUES (?, ?, 'europe', 'x')", id, `t_${id}`);

beforeEach(async () => {
  vi.stubEnv("ATELIER_URL", "http://atelier.test");
  vi.stubEnv("ATELIER_JETON", "jeton-megga");
  etat.db = await baseEssai();
  etat.qui = null;
  await etat.db.ecrire("UPDATE admin_role SET droits = ? WHERE id = 'administration'", ESPACE);
});
afterEach(() => vi.unstubAllEnvs());

describe("du clone vers l'entreprise", () => {
  it("un client d'une seule entreprise qui a aussi son clone : l'espace de cette entreprise", async () => {
    await membre(etat.db, { utilisateur: "fleuriste", role: "administration", externe: true, perimetre: ["fleuriste-geneve"] });
    await cloner("fleuriste");
    etat.qui = "fleuriste";
    expect(await espaceDuCompte()).toBe("/accueil/fleuriste-geneve");
  });

  it("un client de plusieurs entreprises qui a aussi son clone : la page où il choisit", async () => {
    await membre(etat.db, { utilisateur: "agence", role: "administration", externe: true, perimetre: ["a-un", "a-deux"] });
    await cloner("agence");
    etat.qui = "agence";
    expect(await espaceDuCompte()).toBe("/accueil");
  });

  it("un titulaire sans entreprise, ou sans session : rien", async () => {
    expect(await espaceDuCompte()).toBeNull();
    await cloner("seul");
    etat.qui = "seul";
    expect(await espaceDuCompte()).toBeNull();
  });

  it("l'équipe de MEGGA, un accès fini ou sans la règle de l'espace : rien", async () => {
    const lecteur = await roleVide(etat.db);
    await etat.db.ecrire("UPDATE admin_role SET droits = ? WHERE id = ?", JSON.stringify(["clients.voir"]), lecteur);
    await membre(etat.db, { utilisateur: "chef", role: "superadmin" });
    await membre(etat.db, { utilisateur: "equipe", role: "administration", perimetre: ["c-un"] });
    await membre(etat.db, { utilisateur: "lecteur", role: lecteur, externe: true, perimetre: ["b-un"] });
    await membre(etat.db, { utilisateur: "parti", role: "administration", externe: true, perimetre: ["d-un"], finAcces: "2026-01-01T00:00:00.000Z" }).catch(() => undefined);
    for (const qui of ["chef", "equipe", "lecteur", "parti"]) {
      etat.qui = qui;
      expect(await espaceDuCompte(), qui).toBeNull();
    }
  });

  it("sans l'atelier, l'espace d'une entreprise ne s'ouvre pas : pas de lien vers lui", async () => {
    await membre(etat.db, { utilisateur: "fleuriste", role: "administration", externe: true, perimetre: ["fleuriste-geneve"] });
    etat.qui = "fleuriste";
    vi.stubEnv("ATELIER_URL", "");
    expect(await espaceDuCompte()).toBeNull();
  });
});

describe("de l'entreprise vers le clone", () => {
  it("seul un compte qui a son clone", async () => {
    await cloner("avec");
    expect(await aSonClone("avec")).toBe(true);
    expect(await aSonClone("sans")).toBe(false);
  });

  it("Mon compte, dans l'espace, y mène : à son clone, ou à son inscription ; l'équipe de MEGGA garde l'administration", () => {
    expect(lienDuCompte(false, "ouvert", "Administration")).toEqual({ href: "/clone", texte: "Votre clone" });
    expect(lienDuCompte(false, "a-ouvrir", "Administration")).toEqual({ href: "/clone/inscription", texte: "Votre clone" });
    expect(lienDuCompte(false, null, "Administration")).toBeUndefined();
    for (const clone of ["ouvert", "a-ouvrir", null] as const) expect(lienDuCompte(true, clone, "Administration")).toEqual({ href: "/admin", texte: "Administration" });
  });

  describe("ce que Mon compte en dit", () => {
    const client = (utilisateur: string, perimetre: string[]) => membre(etat.db, { utilisateur, role: "administration", externe: true, perimetre });
    beforeEach(() => {
      vi.stubEnv("CLONE_URL", "http://clone.test");
      vi.stubEnv("CLONE_JETON", "x".repeat(32));
      etat.qui = "fleuriste";
    });

    it("à ouvrir sans clone, ouvert avec", async () => {
      await client("fleuriste", ["fleuriste-geneve"]);
      expect(await cloneDuCompte(true, "fleuriste")).toBe("a-ouvrir");
      await cloner("fleuriste");
      expect(await cloneDuCompte(true, "fleuriste")).toBe("ouvert");
    });

    it("rien à l'équipe de MEGGA, sans la porte du clone, ou quand le compte ne peut pas en ouvrir", async () => {
      await client("fleuriste", ["a-un", "a-deux"]);
      expect(await cloneDuCompte(true, "fleuriste")).toBeNull();
      await cloner("fleuriste");
      expect(await cloneDuCompte(false, "fleuriste")).toBeNull();
      vi.stubEnv("CLONE_URL", "");
      expect(await cloneDuCompte(true, "fleuriste")).toBeNull();
    });

    it("une lecture en panne : le lien manque, la page s'ouvre", async () => {
      await client("fleuriste", ["fleuriste-geneve"]);
      const panne = async () => {
        throw new Error("base injoignable");
      };
      etat.db = new Proxy(etat.db, { get: (_, cle) => (cle === "then" ? undefined : panne) });
      expect(await cloneDuCompte(true, "fleuriste")).toBeNull();
    });
  });

  it("les mots : « Votre clone » d'un côté, « Votre entreprise » de l'autre", () => {
    expect(T.votreClone).toBe("Votre clone");
    expect(TC.votreEntreprise).toBe("Votre entreprise");
  });
});
