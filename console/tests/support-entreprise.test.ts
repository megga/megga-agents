import { randomBytes } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AideEspace from "@/app/accueil/[client]/(compte)/aide/page";
import { POST as ouvrir } from "@/app/api/accueil/[client]/support/route";
import type { Base } from "@/lib/donnees/base";
import { supportDuCompte } from "@/lib/support-du-compte";
import { baseEssai, membre } from "./admin/aides";

// Le support en ligne dans l'espace d'une entreprise : chaque membre l'ouvre à son nom, lui seul ; l'équipe de MEGGA garde
// l'e-mail. Le jeton et le Messenger ont leurs essais (clone-support-en-ligne.test.ts).

const etat = vi.hoisted(() => ({ db: undefined as unknown as Base, qui: null as string | null }));
const compteDe = (qui: string | null) => (qui ? { user: { id: qui, email: `${qui}@megga.test`, name: qui } } : null);
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => etat.db, donnees: () => etat.db }));
vi.mock("@/lib/auth", async (original) => ({ ...(await original<typeof import("@/lib/auth")>()), session: async () => compteDe(etat.qui), sessionDe: async () => compteDe(etat.qui) }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {} }),
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
  notFound: () => {
    throw new Error("404");
  },
}));

const CLIENT = "agence-essai";
const demander = (qui: string | null, { client = CLIENT, origine = "http://localhost", ecran = qui } = {}) => {
  etat.qui = qui;
  const entetes = { origin: origine, ...(ecran ? { "x-megga-compte": ecran } : {}) };
  return ouvrir(new Request(`http://localhost/api/accueil/${client}/support`, { method: "POST", headers: entetes }), { params: Promise.resolve({ client }) });
};
const dit = async (r: Response) => JSON.parse(Buffer.from(((await r.json()) as { jeton: string }).jeton.split(".")[1], "base64url").toString()) as Record<string, unknown>;

beforeEach(async () => {
  vi.stubEnv("INTERCOM_ESPACE", "essai123");
  vi.stubEnv("INTERCOM_CLE_IDENTITE", randomBytes(30).toString("base64url"));
  vi.stubEnv("CONTACT_SECURITE", "support@megga.test");
  etat.db = await baseEssai();
  for (const utilisateur of ["ana", "basile"]) await membre(etat.db, { utilisateur, role: "administration", externe: true, perimetre: [CLIENT] });
  await membre(etat.db, { utilisateur: "voisin", role: "administration", externe: true, perimetre: ["autre-agence"] });
  await membre(etat.db, { utilisateur: "chef", role: "superadmin" });
  await etat.db.ecrire("UPDATE admin_role SET droits = ? WHERE id = 'administration'", JSON.stringify(["clients.voir", "versions.preparer"]));
});
afterEach(() => vi.unstubAllEnvs());

describe("api/accueil/[client]/support", () => {
  it("chaque membre a son jeton, toujours le même identifiant pour lui, jamais celui d'un autre ; jamais gardé", async () => {
    const r = await demander("ana");
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    const ana = await dit(r);
    const basile = await dit(await demander("basile"));
    expect(ana).toMatchObject({ email: "ana@megga.test", user_id: expect.stringMatching(/^MG-/) });
    expect(basile).toMatchObject({ email: "basile@megga.test" });
    expect(basile.user_id).not.toBe(ana.user_id);
    expect((await dit(await demander("ana"))).user_id).toBe(ana.user_id);
  });

  it("dit une entreprise, la même chose depuis le clone du membre ; un particulier quand son accès à l'entreprise est fini", async () => {
    expect((await dit(await demander("ana"))).type_client).toBe("Entreprise");
    const depuisSonClone = async () => JSON.parse(Buffer.from((await supportDuCompte(etat.db, { utilisateur: "ana", courriel: "ana@megga.test", nom: "ana" }))!.jeton.split(".")[1], "base64url").toString()) as Record<string, unknown>;
    expect((await depuisSonClone()).type_client).toBe("Entreprise");
    await etat.db.ecrire("UPDATE admin_membre SET fin_acces = '2026-01-31' WHERE utilisateur = 'ana'");
    expect((await depuisSonClone()).type_client).toBe("Particulier");
  });

  it("l'équipe de MEGGA, depuis son propre clone, est un particulier", async () => {
    const s = await supportDuCompte(etat.db, { utilisateur: "chef", courriel: "chef@megga.test", nom: "chef" });
    expect(JSON.parse(Buffer.from(s!.jeton.split(".")[1], "base64url").toString())).toMatchObject({ type_client: "Particulier" });
  });

  it("refusé sans session, d'une autre origine, à une autre entreprise, à l'équipe de MEGGA, à un autre compte que celui de l'écran, et sans clé", async () => {
    expect((await demander(null)).status).toBe(401);
    expect((await demander("ana", { origine: "https://ailleurs.test" })).status).toBe(403);
    expect((await demander("voisin")).status).toBe(404);
    expect((await demander("chef")).status).toBe(403);
    expect((await demander("ana", { ecran: "basile" })).status).toBe(401);
    vi.stubEnv("INTERCOM_CLE_IDENTITE", "");
    expect((await demander("ana")).status).toBe(404);
  });
});

describe("Aide, dans l'espace d'une entreprise", () => {
  const rendu = async (qui: string) => {
    etat.qui = qui;
    return renderToStaticMarkup(await AideEspace({ params: Promise.resolve({ client: CLIENT }), searchParams: Promise.resolve({}) }));
  };

  it("branché : un bouton pour le membre, sans l'adresse ; l'e-mail et l'adresse à copier pour l'équipe de MEGGA, et débranché", async () => {
    const html = await rendu("ana");
    expect(html).toMatch(/<button type="button"[^>]*>Contacter le support<\/button>/);
    expect(html).not.toContain("support@megga.test");
    const parEMail = (h: string) => {
      expect(h).toMatch(/<a href="mailto:support@megga\.test"[^>]*>Contacter le support<\/a>/);
      expect(h).toMatch(/role="status".*>support@megga\.test<.*<button type="button"[^>]*>Copier<\/button>/);
      expect(h.match(/Contacter le support/g)).toHaveLength(1);
    };
    parEMail(await rendu("chef"));
    vi.stubEnv("INTERCOM_CLE_IDENTITE", "");
    parEMail(await rendu("ana"));
    vi.stubEnv("CONTACT_SECURITE", "");
    expect(await rendu("ana")).not.toMatch(/Contacter le support|Copier/);
  });
});
