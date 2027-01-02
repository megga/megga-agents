import { cloneElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PageMonCompte from "@/app/admin/(espace)/reglages/compte/page";
import { TA } from "@/lib/admin/textes";
import { TS } from "@/lib/admin/textes-securite";
import { TC } from "@/lib/textes-clone";
import type { Base } from "@/lib/donnees/base";
import { MonCompte, type PartieCompte, PartieDuCompte } from "@/components/admin/mon-compte";
import PageCompte from "@/app/accueil/[client]/(compte)/compte/page";
import PagePartie from "@/app/accueil/[client]/(compte)/compte/[partie]/page";
import { T } from "@/lib/textes";
import { SITE_PUBLIC } from "@/lib/liens-legaux";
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
const espace = vi.hoisted(() => ({ acces: null as unknown, clone: null as string | null, plusieurs: false }));
vi.mock("@/lib/accueil", () => ({
  gardeEspace: async () => {
    if (!espace.acces) throw new Error("404");
    return espace.acces;
  },
  espacesDuClient: () => (espace.plusieurs ? ["a", "b"] : ["a"]),
}));
vi.mock("@/lib/deux-espaces", async (original) => ({ ...(await original<typeof import("@/lib/deux-espaces")>()), cloneDuCompte: async () => espace.clone }));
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
  Object.assign(espace, { acces: null, clone: null, plusieurs: false });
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

const PARTIES: PartieCompte[] = ["profil", "mot-de-passe", "cles-acces", "double-authentification", "appareils"];

describe("Mon compte dans l'espace d'un client (components/admin/mon-compte.tsx)", () => {
  /** Le compte « m », avec un mot de passe ou non. */
  async function poser({ clone = false, avecMotDePasse = true } = {}) {
    await compte(etat.db, { id: "m", courriel: "m@megga.test", nom: "M" });
    if (avecMotDePasse) await motDePasse("m", T0.toISOString(), T0.toISOString());
    if (clone) await lier(etat.db, "m", { titulaire: "t-m", zone: "europe" }, "Emma");
    etat.qui = "m";
  }
  async function arbre(partie: PartieCompte, externe: boolean, clone = false) {
    etat.db = await baseEssai();
    await poser({ clone });
    return resoudre(await PartieDuCompte({ a: acces({ utilisateur: "m", externe }), partie }));
  }
  /** Ce que chaque sous-page porte. */
  const FORMULAIRES: [PartieCompte, unknown[]][] = [
    ["profil", [PhotoCompte, NomCompte]], ["mot-de-passe", [MotDePasseCompte]], ["cles-acces", [ClesAcces]], ["double-authentification", [DoubleAuthentification]], ["appareils", []],
  ];

  it.each([["un membre interne", false, false], ["un externe qui a aussi un clone", true, true]])(
    "%s : chaque sous-page est sous « Confirmez votre identité », par la route de l'équipe, par un code reçu à son adresse sans clé ni application",
    async (_, externe, clone) => {
      for (const [partie, formulaires] of FORMULAIRES) {
        const a = await arbre(partie, externe, clone);
        const preuve = trouver(a, PreuveCompte);
        expect(preuve, partie).toHaveLength(1);
        expect(preuve[0].props.facteurs).toEqual({ cle: false, code: false });
        // les formulaires sont sous elle : leurs refus { preuve: true } l'ouvrent
        for (const f of formulaires) expect(trouver(preuve[0].props.children, f), partie).toHaveLength(1);
      }
      expect(trouver(await arbre("profil", externe, clone), NomCompte)[0].props.nom).toBe("M");
      for (const [partie, t] of [["cles-acces", ClesAcces], ["double-authentification", DoubleAuthentification]] as const) {
        expect(trouver(await arbre(partie, externe, clone), t)[0].props, partie).toMatchObject({ parCourriel: true, routePreuve: ROUTE_PREUVE_EQUIPE });
      }
    },
  );

  it("un externe de l'admin garde la règle d'avant, sur chaque sous-page : ni la preuve de l'équipe, ni sa route", async () => {
    for (const [partie, formulaires] of FORMULAIRES) {
      const a = await arbre(partie, true);
      expect(trouver(a, PreuveCompte), partie).toHaveLength(0);
      for (const f of formulaires) expect(trouver(a, f), partie).toHaveLength(1);
    }
    for (const [partie, t] of [["cles-acces", ClesAcces], ["double-authentification", DoubleAuthentification]] as const) {
      const p = trouver(await arbre(partie, true), t)[0].props;
      expect(p.routePreuve, partie).toBeUndefined();
      expect(p.parCourriel ?? false, partie).toBe(false);
    }
  });

  const page = async () => renderToStaticMarkup((await resoudre(await MonCompte({ a: espace.acces as never, client: "agence" }))) as ReactNode);
  const liens = (h: string) => [...h.matchAll(/<a href="([^"]+)"/g)].map((m) => m[1]);
  const BASE = "/accueil/agence/compte";

  it("un client : son profil, chaque ligne de Sécurité et sa valeur, son clone, une autre entreprise, le site", async () => {
    await poser();
    espace.acces = acces({ utilisateur: "m", externe: true });
    await session("s-m-1", "m", CHROME_MAC);
    let h = await page();
    for (const t of ["M", "m@megga.test", T.theme, TA.securite, T.seDeconnecter]) expect(h, t).toContain(enHtml(t));
    expect(liens(h)).toEqual([`${BASE}/profil`, `${BASE}/mot-de-passe`, `${BASE}/cles-acces`, `${BASE}/double-authentification`, `${BASE}/appareils`, SITE_PUBLIC]);
    expect(h).toContain(TA.motDePasseChoisiLe("18.11.2026"));
    expect(h).toContain(`>${TA.inactive}<`);
    expect(h).toMatch(new RegExp(`<a href="${SITE_PUBLIC}" target="_blank" rel="noopener noreferrer"`));
    expect(h).not.toContain("empreinte");
    Object.assign(espace, { clone: "ouvert", plusieurs: true });
    await etat.db.ecrire('UPDATE "user" SET "twoFactorEnabled" = ? WHERE id = ?', true, "m");
    h = await page();
    expect(h).toContain(`>${TA.active}<`);
    expect(liens(h).slice(-3)).toEqual(["/clone", "/accueil", SITE_PUBLIC]);
    expect(h).not.toContain(TA.administration);
  });

  it("sans mot de passe : ni date, ni ligne Double authentification, ni sa sous-page", async () => {
    await poser({ avecMotDePasse: false });
    espace.acces = acces({ utilisateur: "m", externe: true });
    const h = await page();
    expect(h).not.toMatch(/(Changé|Choisi) le/);
    expect(h).not.toContain(TS.titre);
    expect(liens(h)).toContain(`${BASE}/mot-de-passe`);
    await expect(PartieDuCompte({ a: espace.acces as never, partie: "double-authentification" })).rejects.toThrow("404");
  });

  it("l'équipe de MEGGA : son profil, le thème, l'administration ; ni Modifier, ni Sécurité, ni leurs sous-pages", async () => {
    await poser();
    espace.acces = acces({ utilisateur: "m", externe: false });
    const h = await page();
    expect(liens(h)).toEqual(["/admin", SITE_PUBLIC]);
    for (const t of ["m@megga.test", T.theme, T.seDeconnecter, TA.administration]) expect(h, t).toContain(t);
    for (const t of [T.modifier, TA.securite, T.votreClone]) expect(h, t).not.toContain(t);
    for (const partie of PARTIES) await expect(PagePartie({ params: Promise.resolve({ client: "agence", partie }) } as never), partie).rejects.toThrow("404");
  });

  it("chaque page revérifie le membre ; une sous-page inconnue n'existe pas", async () => {
    await poser();
    await expect(PageCompte({ params: Promise.resolve({ client: "agence" }) } as never)).rejects.toThrow("404");
    for (const partie of PARTIES) await expect(PagePartie({ params: Promise.resolve({ client: "agence", partie }) } as never), partie).rejects.toThrow("404");
    espace.acces = acces({ utilisateur: "m", externe: true });
    for (const partie of ["autre", "toString", ""]) await expect(PagePartie({ params: Promise.resolve({ client: "agence", partie }) } as never), partie).rejects.toThrow("404");
    for (const partie of PARTIES) await expect(PagePartie({ params: Promise.resolve({ client: "agence", partie }) } as never), partie).resolves.toBeTruthy();
  });
});
