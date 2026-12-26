import { cloneElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PageMonCompte from "@/app/admin/(espace)/reglages/compte/page";
import { TA } from "@/lib/admin/textes";
import { TS } from "@/lib/admin/textes-securite";
import { TC } from "@/lib/textes-clone";
import type { Base } from "@/lib/donnees/base";
import { MonCompte } from "@/components/admin/mon-compte";
import { PreuveCompte } from "@/components/admin/preuve-compte";
import { ROUTE_PREUVE_EQUIPE } from "@/lib/preuve";
import { MotDePasseCompte, NomCompte, PhotoCompte } from "@/components/admin/compte-formulaires";
import { lier } from "@/lib/clone";
import { ClesAcces } from "@/components/compte/cles-acces";
import { DoubleAuthentification } from "@/components/admin/double-authentification";
import { acces, baseEssai, compte, membre, roleVide, T0 } from "./aides";

// Mon compte dans les Réglages (lot D5), appelé comme Next.js le rend (session et base simulées), puis dessiné en HTML : ouvert à
// tout membre, même sans droit ; son profil, la sécurité, ses appareils connectés (celui-ci d'abord, leur ville quand Cloudflare
// l'a vue), sans jeton ni adresse IP.

const etat = vi.hoisted(() => ({ db: undefined as unknown as Base, qui: null as string | null }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("@/lib/base", async (original) => ({
  ...(await original<typeof import("@/lib/base")>()),
  pret: async () => etat.db,
  donnees: () => etat.db,
}));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  session: async () =>
    etat.qui ? { user: { id: etat.qui, email: `${etat.qui}@megga.test`, name: etat.qui }, session: { id: `s-${etat.qui}-1` } } : null,
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
  notFound: () => {
    throw new Error("404");
  },
  useRouter: () => ({ refresh: () => {}, push: () => {} }),
}));
vi.mock("next/link", async () => {
  const { createElement } = await import("react");
  return { useLinkStatus: () => ({ pending: false }), default: (p: { href: string; className?: string; children?: ReactNode }) => createElement("a", { href: p.href, className: p.className }, p.children) };
});

async function resoudre(n: unknown): Promise<unknown> {
  if (Array.isArray(n)) return Promise.all(n.map(resoudre));
  if (!isValidElement(n)) return n;
  const el = n as ReactElement<{ children?: unknown }>;
  if (typeof el.type === "function" && el.type.constructor.name === "AsyncFunction") {
    return resoudre(await (el.type as (p: unknown) => Promise<unknown>)(el.props));
  }
  return el.props.children === undefined ? el : cloneElement(el, { children: await resoudre(el.props.children) } as never);
}
const html = async () => renderToStaticMarkup((await resoudre(await PageMonCompte())) as ReactNode);
const enHtml = (t: string) => t.replaceAll("'", "&#x27;");

const CHROME_MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const SAFARI_IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";

async function session(id: string, utilisateur: string, agent: string, o: { expire?: number; vue?: number; ville?: string } = {}) {
  const ouverte = new Date().toISOString();
  await etat.db.ecrire('INSERT INTO session (id, "expiresAt", token, "createdAt", "updatedAt", "ipAddress", "userAgent", "userId", ville) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    id, new Date(o.expire ?? Date.now() + 86_400_000).toISOString(), `jeton-${id}`, ouverte, new Date(o.vue ?? Date.now()).toISOString(), "203.0.113.42", agent,
    utilisateur, o.ville ?? null);
}

/** Le mot de passe du compte (la ligne credential de Better Auth), posé à cree, la ligne changée à maj. */
async function motDePasse(utilisateur: string, cree: string, maj: string) {
  await etat.db.ecrire('INSERT INTO account (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt") VALUES (?, ?, ?, ?, ?, ?, ?)',
    `a-${utilisateur}`, utilisateur, "credential", utilisateur, "empreinte-qui-ne-sort-jamais", cree, maj);
}

beforeEach(async () => {
  etat.db = await baseEssai();
  etat.qui = null;
});

describe("Mon compte dans les Réglages", () => {
  it("s'ouvre à un membre sans aucun droit : son nom et son rôle, son e-mail, ses appareils, celui-ci d'abord et sa ville", async () => {
    await membre(etat.db, { utilisateur: "v", role: await roleVide(etat.db) });
    await session("s-v-1", "v", CHROME_MAC, { ville: "Genève" });
    await session("s-v-2", "v", SAFARI_IPHONE, { vue: Date.now() - 2 * 3600_000 });
    await session("s-v-3", "v", SAFARI_IPHONE, { expire: Date.now() - 1000 }); // expirée : pas un appareil connecté
    await compte(etat.db, { id: "autre", courriel: "autre@megga.test" });
    await session("s-autre", "autre", CHROME_MAC);
    etat.qui = "v";
    const h = await html();
    expect(h).toMatch(/<h1[^>]*>V<\/h1>/);
    expect(h).toContain("v@megga.test");
    for (const t of [TA.profil, TA.photo, TA.nom, TA.securite, TS.cles, TA.appareils]) expect(h, t).toContain(enHtml(t));
    expect(h).toContain(TA.appareilA("Chrome sur macOS", "Genève"));
    expect(h).toContain(TA.maintenantCetAppareil);
    expect(h).toContain("Safari sur iPhone");
    expect(h).toContain(TA.ilYaHeures(2));
    expect(h.indexOf("Chrome sur macOS")).toBeLessThan(h.indexOf("Safari sur iPhone")); // celle-ci d'abord
    expect(h).toContain(TA.deconnecterAutres);
    // l'e-mail se change depuis sa ligne (R-Email)
    expect(h).toContain(`aria-label="${enHtml(TC.adresseChanger)}"`);
    for (const secret of ["jeton-", "203.0.113.42", "s-autre"]) expect(h).not.toContain(secret);
    // sans mot de passe ici, ni mot de passe à changer ni double authentification, comme avant
    expect(h).not.toContain(enHtml(TA.motDePasse));
    expect(h).not.toContain(TS.titre);
  });

  it("avec un mot de passe : sa date, et la double authentification à activer, puis active ; jamais le mot de passe lui-même", async () => {
    await membre(etat.db, { utilisateur: "v", role: "lecture" });
    await session("s-v-1", "v", CHROME_MAC);
    await motDePasse("v", T0.toISOString(), T0.toISOString());
    etat.qui = "v";
    let h = await html();
    expect(h).toContain(TA.motDePasseChoisiLe("18.11.2026"));
    expect(h).toContain(TS.titre);
    expect(h).toContain(`>${TS.activer}</button>`);
    // inactive : le dit sous son nom (toile, sousDouble), sans badge
    expect(h).toContain(`>${TA.inactive}</span>`);
    expect(h).not.toContain("etat-plein");
    expect(h).not.toContain("empreinte-qui-ne-sort-jamais");
    await etat.db.ecrire('UPDATE account SET "updatedAt" = ? WHERE id = ?', "2026-11-25T09:00:00.000Z", "a-v");
    await etat.db.ecrire('UPDATE "user" SET "twoFactorEnabled" = ? WHERE id = ?', true, "v");
    h = await html();
    expect(h).toContain(TA.motDePasseChangeLe("25.11.2026"));
    expect(h).toContain(TA.parApplication);
    // « Active » en badge plein (toile, .ko-etat.ko-bon), jamais un mot en vert seul
    expect(h).toContain(`<span class="etat-plein etat-bon">${TA.active}</span>`);
    expect(h).not.toContain(TA.inactive);
    expect(h).not.toContain(`>${TS.activer}</button>`);
    // active : « Retirer » sur la ligne, à la place du « … » (R-Retirer)
    expect(h).toContain(`>${TS.retirer}</button>`);
  });

  it("un membre qui a aussi un clone lit son e-mail sans « Changer » : il le change dans l'espace du clone", async () => {
    await membre(etat.db, { utilisateur: "v", role: "lecture" });
    await session("s-v-1", "v", CHROME_MAC);
    etat.qui = "v";
    expect(await html()).toContain(`aria-label="${enHtml(TC.adresseChanger)}"`);
    await etat.db.ecrire("INSERT INTO clone_compte (utilisateur, titulaire, zone, cree_le) VALUES (?, ?, ?, ?)", "v", "t-v", "eu", T0.toISOString());
    const h = await html();
    expect(h).toContain("v@megga.test");
    expect(h).not.toContain(`aria-label="${enHtml(TC.adresseChanger)}"`);
  });

  it("sans autre appareil, pas de bouton pour les déconnecter ; avec une photo, la photo en tête", async () => {
    await membre(etat.db, { utilisateur: "v", role: "lecture" });
    await session("s-v-1", "v", CHROME_MAC);
    await etat.db.ecrire('UPDATE "user" SET image = ? WHERE id = ?', "/api/compte/photo/v?v=0123456789ab", "v");
    etat.qui = "v";
    const h = await html();
    expect(h).not.toContain(TA.deconnecterAutres);
    expect(h).toMatch(/<img[^>]*src="\/api\/compte\/photo\/v\?v=0123456789ab"/);
  });

  it("sans session, la connexion ; sans être membre, 404", async () => {
    await expect(PageMonCompte()).rejects.toThrow("redirect:/admin/connexion");
    await compte(etat.db, { id: "c", courriel: "c@megga.test" });
    etat.qui = "c";
    await expect(PageMonCompte()).rejects.toThrow("404");
  });
});


/** Les éléments d'un arbre déjà résolu dont le type est t. */
function trouver(n: unknown, t: unknown): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(n)) return n.flatMap((x) => trouver(x, t));
  if (!isValidElement(n)) return [];
  const el = n as ReactElement<Record<string, unknown>>;
  return [...(el.type === t ? [el] : []), ...trouver(el.props.children, t)];
}

describe("Mon compte dans l'espace d'un client (components/admin/mon-compte.tsx)", () => {
  async function arbre(externe: boolean, clone = false) {
    await compte(etat.db, { id: "m", courriel: "m@megga.test", nom: "M" });
    await etat.db.ecrire('INSERT INTO account (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt") VALUES (?, ?, ?, ?, ?, ?, ?)',
      "a-m", "m", "credential", "m", "empreinte", T0.toISOString(), T0.toISOString());
    if (clone) await lier(etat.db, "m", { titulaire: "t-m", zone: "europe" }, "Emma");
    etat.qui = "m";
    return resoudre(await MonCompte({ a: acces({ utilisateur: "m", externe }) }));
  }

  it("un membre interne : « Confirmez votre identité » par la route de l'équipe, par un code reçu à son adresse sans clé ni application", async () => {
    const a = await arbre(false);
    const preuve = trouver(a, PreuveCompte);
    expect(preuve).toHaveLength(1);
    expect(preuve[0].props.facteurs).toEqual({ cle: false, code: false });
    // les formulaires sont sous elle : leurs refus { preuve: true } l'ouvrent
    expect(trouver(preuve[0].props.children, ClesAcces)).toHaveLength(1);
    for (const t of [ClesAcces, DoubleAuthentification]) {
      expect(trouver(a, t)[0].props, String(t.name)).toMatchObject({ parCourriel: true, routePreuve: ROUTE_PREUVE_EQUIPE });
    }
  });

  it("un externe qui a aussi un clone : « Confirmez votre identité », comme un membre interne ; le nom montré est celui du compte", async () => {
    const a = await arbre(true, true);
    const preuve = trouver(a, PreuveCompte);
    expect(preuve).toHaveLength(1);
    for (const t of [PhotoCompte, NomCompte, MotDePasseCompte]) expect(trouver(preuve[0].props.children, t), String(t.name)).toHaveLength(1);
    expect(trouver(a, NomCompte)[0].props.nom).toBe("M");
    for (const t of [ClesAcces, DoubleAuthentification]) {
      expect(trouver(a, t)[0].props, String(t.name)).toMatchObject({ parCourriel: true, routePreuve: ROUTE_PREUVE_EQUIPE });
    }
  });

  it("un externe de l'admin garde la règle d'avant : ni la preuve de l'équipe, ni sa route", async () => {
    const a = await arbre(true);
    expect(trouver(a, PreuveCompte)).toHaveLength(0);
    for (const t of [ClesAcces, DoubleAuthentification]) {
      const p = trouver(a, t)[0].props;
      expect(p.routePreuve, String(t.name)).toBeUndefined();
      expect(p.parCourriel ?? false, String(t.name)).toBe(false);
    }
  });
});
