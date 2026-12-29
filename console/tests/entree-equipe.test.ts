import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CodePage from "@/app/admin/connexion/code/page";
import { CodeEquipe } from "@/app/admin/connexion/code/code";
import { EntreeEquipe } from "@/app/admin/connexion/entree";
import PageEntree from "@/app/admin/connexion/page";
import { CadreInvitation } from "@/app/admin/invitation/cadre";
import PageInvitation from "@/app/admin/invitation/[jeton]/page";
import PageReprise from "@/app/admin/invitation/page";
import { Connexion } from "@/app/connexion/connexion";
import PageOubli from "@/app/connexion/oublie/page";
import { Oubli } from "@/app/connexion/oublie/oubli";
import PageConnexion from "@/app/connexion/page";
import { CadreEquipe } from "@/components/admin/cadre-equipe";
import { adresseDeLEquipe, TEXTES_ENTREE } from "@/lib/admin/entree";
import { TA } from "@/lib/admin/textes";
import { T } from "@/lib/textes";

// L'entrée de l'équipe de MEGGA (Julien, 27.11.2026) : console.megga.ai/admin/connexion, dans la DA de la console, tout droit
// vers /admin. Les pages sont appelées comme Next.js les rend ; l'hôte de la requête est celui que le Worker transmet.

const etat = vi.hoisted(() => ({ session: null as unknown, entetes: new Headers() }));
vi.mock("@/lib/auth", async (original) => ({ ...(await original<typeof import("@/lib/auth")>()), session: async () => etat.session }));
vi.mock("@/lib/hotes", async (original) => ({ ...(await original<typeof import("@/lib/hotes")>()), entetes: async () => etat.entetes }));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => ({}) }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
  useRouter: () => ({ replace: () => {}, refresh: () => {} }),
}));
// next/font ne se résout qu'au build de Next.
vi.mock("@/app/admin/police", () => ({ poppins: { variable: "" } }));

const CONSOLE = "console.megga.test";
const APP = "app.megga.test";
const sur = (hote: string) => new Headers({ "x-forwarded-host": hote, host: "container" });

beforeEach(() => {
  vi.stubEnv("BETTER_AUTH_URL", `https://${CONSOLE}`);
  vi.stubEnv("APP_URL", `https://${APP}`);
  etat.session = null;
  etat.entetes = sur(CONSOLE);
});
afterEach(() => vi.unstubAllEnvs());

type Element = ReactElement<{ children?: ReactElement<Record<string, unknown>>; equipe?: boolean; retour?: string; erreur?: string | null }>;
const avec = (p: Record<string, string | string[]> = {}) => ({ searchParams: Promise.resolve(p) }) as never;

describe("le mot de passe oublié", () => {
  it("s'ouvre sur l'espace client sans la porte du clone ; l'équipe garde son entrée", async () => {
    vi.stubEnv("CLONE_URL", "");
    etat.entetes = sur(APP);
    expect(((await PageOubli()) as Element).type).toBe(Oubli);
    etat.entetes = sur(CONSOLE);
    await expect(PageOubli()).rejects.toThrow("redirect:/connexion");
    etat.entetes = sur(APP);
    etat.session = { user: { id: "u1" } };
    await expect(PageOubli()).rejects.toThrow(/^redirect:\/$/);
    // Depuis une alerte de sécurité, une session encore ouverte arrive à Sécurité.
    await expect(PageOubli(avec({ alerte: "1" }))).rejects.toThrow("redirect:/clone/securite");
  });
});

describe("l'adresse de l'équipe", () => {
  const env = { BETTER_AUTH_URL: `https://${CONSOLE}`, APP_URL: `https://${APP}` };

  it("est l'admin en ligne : deux adresses, hors de l'espace client", () => {
    expect(adresseDeLEquipe(sur(CONSOLE), env)).toBe(true);
    expect(adresseDeLEquipe(sur(APP), env)).toBe(false);
    expect(adresseDeLEquipe(sur(CONSOLE), { BETTER_AUTH_URL: env.BETTER_AUTH_URL })).toBe(false); // une seule adresse
  });
});

describe("la connexion des clients (/connexion)", () => {
  it("mène à l'entrée de l'équipe sur l'adresse de l'admin, avec le seul retour d'une invitation", async () => {
    await expect(PageConnexion(avec())).rejects.toThrow("redirect:/admin/connexion");
    await expect(PageConnexion(avec({ retour: "/admin" }))).rejects.toThrow(/^redirect:\/admin\/connexion$/);
    await expect(PageConnexion(avec({ retour: "/admin/invitation" }))).rejects.toThrow("redirect:/admin/connexion?retour=/admin/invitation");
    await expect(PageConnexion(avec({ retour: "https://ailleurs.example" }))).rejects.toThrow(/^redirect:\/admin\/connexion$/);
  });

  it("garde le code d'une erreur de Google ou Microsoft, pour que l'entrée le dise", async () => {
    await expect(PageConnexion(avec({ error: "BANNED_USER" }))).rejects.toThrow(/^redirect:\/admin\/connexion\?error=BANNED_USER$/);
    await expect(PageConnexion(avec({ retour: "/admin/invitation", error: "a&b" }))).rejects.toThrow(
      /^redirect:\/admin\/connexion\?retour=\/admin\/invitation&error=a%26b$/,
    );
    await expect(PageConnexion(avec({ error: ["x", "y"] }))).rejects.toThrow(/^redirect:\/admin\/connexion$/);
  });

  it("reste la page des clients sur l'espace client, et partout avec une seule adresse ; après elle, la racine", async () => {
    const page = async (p: Record<string, string> = {}) => {
      const el = (await PageConnexion(avec(p))) as Element;
      expect(el.type).toBe(Connexion);
      return el.props.retour;
    };
    etat.entetes = sur(APP);
    expect(await page()).toBe("/");
    vi.stubEnv("APP_URL", "");
    etat.entetes = sur(CONSOLE);
    expect(await page()).toBe("/");
    expect(await page({ retour: "/admin/invitation" })).toBe("/admin/invitation");
    // Une session déjà ouverte va au même endroit.
    etat.session = { user: { id: "u" } };
    await expect(PageConnexion(avec())).rejects.toThrow(/^redirect:\/$/);
  });
});

describe("l'entrée de l'équipe (/admin/connexion)", () => {
  const entree = async (p: Record<string, string | string[]> = {}) => {
    const el = (await PageEntree(avec(p))) as Element;
    expect(el.type).toBe(CadreEquipe);
    expect(el.props.children?.type).toBe(EntreeEquipe);
    return el.props.children!.props as { retour: string; erreur: string | null; fournisseurs: string[] };
  };

  it("mène à /admin, ou à la page d'une invitation, jamais ailleurs", async () => {
    expect((await entree()).retour).toBe("/admin");
    expect((await entree({ retour: "/admin/invitation" })).retour).toBe("/admin/invitation");
    for (const retour of ["/", "/admin/clients", "https://ailleurs.example", "//ailleurs.example/admin", "/admin/invitation/" + "a".repeat(43)])
      expect((await entree({ retour })).retour, retour).toBe("/admin");
  });

  it("dit l'erreur d'un retour de Google ou Microsoft par une phrase de T, jamais le texte reçu", async () => {
    expect((await entree()).erreur).toBeNull();
    expect((await entree({ error: "" })).erreur).toBeNull();
    expect((await entree({ error: "BANNED_USER" })).erreur).toBe(T.compteSuspendu);
    expect((await entree({ error: "<b>pirate</b>" })).erreur).toBe(T.erreurGenerale);
  });

  it("dit pourquoi l'étape du code s'est fermée, dans une entrée neuve", async () => {
    expect((await entree({ error: "INVALID_TWO_FACTOR_COOKIE" })).erreur).toBe(TEXTES_ENTREE.etapeExpiree);
    expect((await entree({ error: "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE" })).erreur).toBe(TEXTES_ENTREE.tropDEssais);
    const el = (await PageEntree(avec({ error: "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE" }))) as Element;
    expect(el.props.children?.key).toBe("TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE");
  });

  it("avec une session, va tout droit à son retour", async () => {
    etat.session = { user: { id: "u" } };
    await expect(PageEntree(avec())).rejects.toThrow(/^redirect:\/admin$/);
    await expect(PageEntree(avec({ retour: "/admin/invitation" }))).rejects.toThrow(/^redirect:\/admin\/invitation$/);
  });

  it("n'existe pas sur l'espace client : l'adresse de l'admin", async () => {
    etat.entetes = sur(APP);
    await expect(PageEntree(avec())).rejects.toThrow(`redirect:https://${CONSOLE}/admin/connexion`);
  });
});

describe("le code de l'équipe (/admin/connexion/code)", () => {
  it("finit la connexion vers le même retour ; une session déjà ouverte y va tout droit", async () => {
    const el = (await CodePage(avec({ retour: "/admin/invitation" }))) as Element;
    expect(el.type).toBe(CadreEquipe);
    expect(el.props.children?.type).toBe(CodeEquipe);
    expect(el.props.children?.props.retour).toBe("/admin/invitation");
    expect(((await CodePage(avec({ retour: "/ailleurs" }))) as Element).props.children?.props.retour).toBe("/admin");
    etat.session = { user: { id: "u" } };
    await expect(CodePage(avec())).rejects.toThrow(/^redirect:\/admin$/);
    etat.session = null;
    etat.entetes = sur(APP);
    await expect(CodePage(avec())).rejects.toThrow(`redirect:https://${CONSOLE}/admin/connexion`);
  });
});

describe("la page d'une invitation", () => {
  it("prend la DA de la console sur l'admin, celle de l'espace client sur app", async () => {
    const lien = async () => (await PageInvitation({ params: Promise.resolve({ jeton: "pas-un-jeton" }) } as never)) as Element;
    const reprise = async () => (await PageReprise()) as Element;
    for (const page of [lien, reprise]) {
      etat.entetes = sur(CONSOLE);
      const equipe = await page();
      expect(equipe.type).toBe(CadreInvitation);
      expect(equipe.props.equipe).toBe(true);
      etat.entetes = sur(APP);
      expect((await page()).props.equipe).toBe(false);
    }
  });

  it("une entreprise rejoint son espace, jamais « l'admin »", () => {
    const titre = (equipe: boolean) => renderToStaticMarkup(CadreInvitation({ equipe, children: null })).match(/<h1[^>]*>(.*?)<\/h1>/)?.[1];
    expect(titre(false)).toBe(TA.invitationTitreClient());
    expect(titre(true)).toBe(TA.invitationTitre.replaceAll("'", "&#x27;"));
    expect(TA.invitationTitreClient()).not.toContain("admin");
  });
});

describe("le code de l'entrée", () => {
  const lire = (f: string) => readFileSync(join(__dirname, "../src", f), "utf8");

  it("a son propre client de Better Auth, sans page du code imposée ; le client partagé ne change pas", () => {
    expect(lire("lib/admin/auth-equipe.ts")).toMatch(/twoFactorClient\(\)/);
    expect(lire("lib/auth-client.ts")).toContain('twoFactorClient({ twoFactorPage: "/connexion/code" })');
    // Des id propres à chaque écran : Next garde la page d'avant, cachée, dans le document.
    expect(lire("app/admin/connexion/entree.tsx")).not.toMatch(/id="(courriel|mot-de-passe)"/);
    expect(lire("app/admin/invitation/[jeton]/rejoindre.tsx")).not.toMatch(/id="(nom|courriel|mot-de-passe)"/);
    for (const f of ["app/admin/connexion/entree.tsx", "app/admin/connexion/code/code.tsx"]) {
      expect(lire(f), f).toContain("authEquipe.");
      expect(lire(f), f).not.toContain("authClient");
    }
  });

  it("le code renvoie à l'entrée avec la raison du refus", () => {
    const code = lire("app/admin/connexion/code/code.tsx");
    expect(code).toContain('const ETAPE_FERMEE = ["INVALID_TWO_FACTOR_COOKIE", "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE"];');
    expect(code).toContain("router.replace(`/admin/connexion?${invitation}error=${error.code}`);");
  });

  it("ni Google, ni Microsoft, ni Apple à l'entrée de l'équipe : ils sont réservés aux clients (Julien, 29.11.2026)", () => {
    // Ni leur départ (signIn.social), ni leurs boutons ou leurs logos, ni leurs noms (TC.onboarding.fournisseurs).
    expect(lire("app/admin/connexion/entree.tsx")).not.toMatch(/signIn\s*\.social|Fournisseur|\.fournisseurs/);
    expect(lire("app/admin/connexion/page.tsx")).not.toContain("fournisseursActifs");
  });
});
