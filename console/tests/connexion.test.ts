import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { createElement, type ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Code } from "@/app/connexion/code/code";
import { Connexion, messageErreur, retourSur } from "@/app/connexion/connexion";
import PageConnexion from "@/app/connexion/page";
import { ENTETE_INVITATION, fournisseurs } from "@/lib/auth";
import { renderToStaticMarkup } from "react-dom/server";
import { ChampMotDePasse } from "@/components/clone/champ-mot-de-passe";
import { T } from "@/lib/textes";

// La page de connexion appelée comme Next.js la rend, sans session.
vi.mock("@/lib/auth", async (original) => ({ ...(await original<typeof import("@/lib/auth")>()), session: async () => null }));
const nav = vi.hoisted(() => ({ chemin: "/connexion" }));
vi.mock("next/navigation", () => ({
  usePathname: () => nav.chemin,
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
  useRouter: () => ({ replace: () => {}, refresh: () => {} }),
}));
// next/font ne se résout qu'au build de Next.
vi.mock("@/app/admin/police", () => ({ poppins: { variable: "" } }));

const page = async (p: Record<string, string | string[]>) =>
  (await PageConnexion({ searchParams: Promise.resolve(p) } as never)) as ReactElement<{ erreur?: string | null; inscription?: boolean }>;

afterEach(() => {
  vi.unstubAllEnvs();
  nav.chemin = "/connexion";
});

describe("Google, Microsoft et Apple", () => {
  it("restent éteints sans leurs réglages", () => {
    expect(fournisseurs({})).toEqual({});
    expect(fournisseurs({ GOOGLE_CLIENT_ID: "x" })).toEqual({});
    expect(fournisseurs({ MICROSOFT_CLIENT_SECRET: "y" })).toEqual({});
    expect(fournisseurs({ APPLE_CLIENT_ID: "a", APPLE_TEAM_ID: "b", APPLE_KEY_ID: "c" })).toEqual({});
  });

  it("s'allument chacun avec ses réglages ; un compte ne naît que si le bouton le demande ; seulement l'identité", () => {
    expect(Object.keys(fournisseurs({ GOOGLE_CLIENT_ID: "a", GOOGLE_CLIENT_SECRET: "b" }))).toEqual(["google"]);
    expect(fournisseurs({ GOOGLE_CLIENT_ID: "a", GOOGLE_CLIENT_SECRET: "b" }).google).toMatchObject({ disableImplicitSignUp: true, prompt: "select_account" });
    const f = fournisseurs({ MICROSOFT_CLIENT_ID: "a", MICROSOFT_CLIENT_SECRET: "b" });
    expect(Object.keys(f)).toEqual(["microsoft"]);
    expect(f.microsoft).toMatchObject({ tenantId: "common", disableImplicitSignUp: true, disableDefaultScope: true, scope: ["openid", "profile", "email"], disableProfilePhoto: true });
    const a = fournisseurs({ APPLE_CLIENT_ID: "ai.megga.app", APPLE_TEAM_ID: "T", APPLE_KEY_ID: "K", APPLE_PRIVATE_KEY: "x" });
    expect(Object.keys(a)).toEqual(["apple"]);
    expect(a.apple).toMatchObject({ clientId: "ai.megga.app", disableImplicitSignUp: true });
  });

  it("reviennent toujours sur l'espace client (APP_URL), jamais sur la console de l'équipe", () => {
    const env = { APP_URL: "https://app.megga.ai/", BETTER_AUTH_URL: "https://console.megga.ai", GOOGLE_CLIENT_ID: "a", GOOGLE_CLIENT_SECRET: "b", MICROSOFT_CLIENT_ID: "c", MICROSOFT_CLIENT_SECRET: "d" };
    const f = fournisseurs(env);
    expect(f.google).toMatchObject({ redirectURI: "https://app.megga.ai/api/auth/callback/google" });
    expect(f.microsoft).toMatchObject({ redirectURI: "https://app.megga.ai/api/auth/callback/microsoft" });
    expect(fournisseurs({ GOOGLE_CLIENT_ID: "a", GOOGLE_CLIENT_SECRET: "b" }).google).not.toHaveProperty("redirectURI");
  });
});

describe("les erreurs de connexion", () => {
  it("sont dites en français", () => {
    expect(messageErreur("INVALID_EMAIL_OR_PASSWORD")).toBe("E-mail ou mot de passe incorrect.");
    expect(messageErreur("USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL")).toBe("Cet e-mail a déjà un compte.");
    expect(messageErreur("PASSWORD_TOO_SHORT")).toBe("Le mot de passe fait 8 caractères au moins.");
    expect(messageErreur("AUTRE_CHOSE")).toBe("Un souci est survenu. Réessayez.");
  });

  it("un refus d'inscription hors invitation dit sa phrase, par courriel comme au retour de Google ou Microsoft", () => {
    expect(T.inscriptionSurInvitation).toBe("Un compte se crée depuis un lien d'invitation.");
    expect(messageErreur("INSCRIPTION_SUR_INVITATION")).toBe(T.inscriptionSurInvitation);
    expect(messageErreur("signup_disabled")).toBe(T.inscriptionSurInvitation);
  });

  it("un compte suspendu lit une phrase claire", () => {
    expect(messageErreur("BANNED_USER")).toBe(T.compteSuspendu);
  });

  it("au retour de Google ou Microsoft (?error=), la page dit la phrase du code, jamais le texte reçu", async () => {
    const suspendu = await page({ error: "BANNED_USER", error_description: "You have been banned" });
    expect(suspendu.type).toBe(Connexion);
    expect(suspendu.props.erreur).toBe(T.compteSuspendu);
    for (const error of ["<b>pirate</b>", "unable_to_link_account", ["BANNED_USER", "x"]]) {
      expect((await page({ error })).props.erreur, JSON.stringify(error)).toBe(T.erreurGenerale);
    }
    // Microsoft ou Apple sur une adresse déjà inscrite ; l'équipe par un fournisseur.
    expect((await page({ error: "account_not_linked" })).props.erreur).toBe(T.adresseDejaInscrite);
    // La phrase de la toile (Connexion, A bis), au signe près.
    expect(T.adresseDejaInscrite).toBe("Cette adresse a déjà un compte.");
    expect((await page({ error: "connexion_equipe" })).props.erreur).toBe(T.connexionParMotDePasse);
    // Annulée chez Google, Microsoft (access_denied) ou Apple (user_cancelled_authorize) : rien à dire.
    expect((await page({ error: "access_denied" })).props.erreur).toBeNull();
    expect((await page({ error: "user_cancelled_authorize" })).props.erreur).toBeNull();
    expect((await page({})).props.erreur).toBeNull();
    expect((await page({ error: "" })).props.erreur).toBeNull(); // ?error= vide : comme sans paramètre
  });

  it("Google, Microsoft et Apple renvoient leurs erreurs à la page de connexion, et demandent l'inscription d'un compte neuf", () => {
    const code = readFileSync(join(__dirname, "../src/app/connexion/connexion.tsx"), "utf8");
    expect(code).toContain('const BASE = "/connexion";');
    expect(code).toContain("const RETOUR_ERREUR = BASE;");
    expect(code).toMatch(/signIn\s*\.social\(\{[^}]*newUserCallbackURL: "\/clone\/inscription"[^}]*errorCallbackURL: RETOUR_ERREUR[^}]*requestSignUp: true[^}]*\}\)/);
  });

  it("le mot de passe a l'œil de la toile (M13)", () => {
    const code = readFileSync(join(__dirname, "../src/app/connexion/connexion.tsx"), "utf8");
    expect(code).toMatch(/<ChampMotDePasse\s+id="mot-de-passe"/);
    expect(code).not.toContain('type="password"');
    const champ = readFileSync(join(__dirname, "../src/components/clone/champ-mot-de-passe.tsx"), "utf8");
    expect(champ).toContain("aria-label={T.afficherMotDePasse}");
    expect(champ).toContain("aria-pressed={affiche}");
    expect(champ).toContain("const affiche = visible && !oeilEteint;");
    expect(champ).toContain("if (oeilEteint && visible) setVisible(false);");
    expect(champ).toContain('type="button"');
    expect(champ).toContain("spellCheck={false}");
    expect(champ).toContain('autoCorrect="off"');
    expect(champ).toContain('autoCapitalize="none"');
    expect(champ).toMatch(/addEventListener\("submit", masquer, true\)/);
    expect(champ).toMatch(/addEventListener\("pagehide", masquer\)/);
    expect(code).toContain('oeilEteint={etape !== "repos"}');
    expect(T.afficherMotDePasse).toBe("Afficher le mot de passe");
  });

  it("la création du compte du clone a l'œil, son titre dans la coquille et la phrase de la toile pour un mot de passe court (M16)", () => {
    const code = readFileSync(join(__dirname, "../src/app/clone/inscription/formulaire.tsx"), "utf8");
    expect(code).toMatch(/<ChampMotDePasse\s+id="mot-de-passe"/);
    expect(code).not.toContain('type="password"');
    expect(code).not.toContain("minLength={");
    expect(code).toMatch(/key="email"\s+titre=\{TC\.titre\}\s+envoyer=\{suite\}/);
    expect(code).toContain("if (motDePasse.length < 8) {");
    expect(code).toContain("setErreur(TC.erreurMotDePasseCourt);");
  });

  it("le champ du mot de passe se rend masqué, avec un seul champ et l'œil à part (M13)", () => {
    const html = renderToStaticMarkup(createElement(ChampMotDePasse, { id: "mot-de-passe", autoComplete: "current-password" }));
    expect(html.match(/<input/g)).toHaveLength(1);
    expect(html).toMatch(/<input[^>]*type="password"/);
    expect(html).toMatch(/<input[^>]*id="mot-de-passe"/);
    expect(html).toMatch(/<input[^>]*autoComplete="current-password"/i);
    expect(html).toMatch(/<input[^>]*spellCheck="false"/i);
    expect(html).toMatch(/<button[^>]*type="button"[^>]*aria-label="Afficher le mot de passe"[^>]*aria-pressed="false"/);
  });
});

describe("les écrans de la connexion (maquette du 22.12.2026)", () => {
  type Props = Parameters<typeof Connexion>[0];
  const rendre = (chemin: string, props: Partial<Props> = {}) => {
    nav.chemin = chemin;
    return renderToStaticMarkup(createElement(Connexion, { fournisseurs: [], retour: "/", inscription: false, clone: true, ...props }));
  };
  const titre = (html: string) => html.match(/<h1[^>]*>([^<]*)<\/h1>/)?.[1];
  const boutons = (html: string) => [...html.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((m) => [...m[1].matchAll(/(?:^|>)([^<]*)/g)].map((t) => t[1]).join("").replaceAll("&#x27;", "'"));

  it("le premier écran : les fournisseurs, la clé d'accès, « ou », l'e-mail ; ni champ, ni liste des étapes", () => {
    const html = rendre("/connexion", { fournisseurs: ["google", "microsoft", "apple"] });
    expect(titre(html)).toBe("Se connecter");
    expect(boutons(html)).toEqual(["Google", "Microsoft", "Apple", "Clé d'accès", "E-mail"]);
    expect(html).toContain('<div class="ob-ou">ou</div>');
    expect(html).not.toContain("<input");
    expect(html).not.toContain("<nav");
    // Quatre boutons : deux par ligne, aucun sur toute la largeur.
    expect(html).not.toContain("ob-tout");
  });

  it("sans fournisseur, la clé d'accès prend toute la largeur", () => {
    const html = rendre("/connexion");
    expect(boutons(html)).toEqual(["Clé d'accès", "E-mail"]);
    expect(html).toMatch(/<button[^>]*class="[^"]*ob-tout[^"]*"/);
  });

  it("les deux entrées, un clone ou une demande d'entreprise ; sans clone, l'inscription d'une entreprise, ou rien", () => {
    expect(rendre("/connexion")).toContain(`<a href="/clone/inscription" class="ob-lien">${T.creerClone}</a>`);
    expect(rendre("/connexion")).toContain(`<a href="https://megga.ai/entreprises/demande/" class="ob-lien">${T.agentPourClients}</a>`);
    expect(rendre("/connexion", { clone: false, inscription: true })).not.toContain(T.agentPourClients);
    expect(rendre("/connexion", { clone: true, inscription: true })).toContain('<a href="/clone/inscription"');
    expect(rendre("/connexion", { clone: false, inscription: true })).toContain(`<button type="button" class="ob-lien">${T.pasDeCompte}</button>`);
    expect(rendre("/connexion", { clone: false })).not.toContain(T.pasDeCompte);
  });

  it("/connexion/email : l'adresse et le mot de passe, remplis par le navigateur, « Mot de passe oublié » et « Continuer »", () => {
    const html = rendre("/connexion/email");
    expect(titre(html)).toBe("Se connecter");
    expect(html).toMatch(/<input[^>]*id="courriel"[^>]*type="email"[^>]*autoComplete="email"/i);
    expect(html).toMatch(/<input[^>]*id="mot-de-passe"/);
    expect(html).toContain('autoComplete="current-password"');
    expect(html).toContain('<a href="/connexion/oublie" class="ob-lien">Mot de passe oublié</a>');
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*>Continuer<\/button>/);
    // Un client d'entreprise, sans la porte du clone, retrouve aussi son mot de passe.
    expect(rendre("/connexion/email", { clone: false })).toContain('<a href="/connexion/oublie" class="ob-lien">Mot de passe oublié</a>');
    expect(rendre("/connexion/email", { clone: false, erreur: T.compteSuspendu })).not.toContain("Mot de passe oublié");
  });

  it("l'erreur d'un retour de fournisseur se dit sous la grille ; « le support » d'un compte suspendu mène à son adresse", () => {
    const html = rendre("/connexion", { fournisseurs: ["google"], erreur: T.compteSuspendu, contact: "support@megga.ai" });
    expect(html).toMatch(/<p role="alert"[^>]*>Compte suspendu\.\nContactez <a href="mailto:support@megga\.ai"[^>]*>le support<\/a>\.<\/p>/);
    expect(rendre("/connexion", { erreur: T.compteSuspendu })).not.toContain("mailto:");
  });

  it("/connexion/inscription : le compte d'une entreprise, seulement quand elle est ouverte et hors de l'espace des clones", () => {
    const html = rendre("/connexion/inscription", { clone: false, inscription: true });
    expect(titre(html)).toBe("Créer un compte");
    expect(html).toContain('id="entreprise"');
    expect(html).toContain('autoComplete="new-password"');
    expect(boutons(html)).toContain("Créer mon compte");
    expect(titre(rendre("/connexion/inscription", { clone: false }))).toBe("Se connecter");
    expect(rendre("/connexion/inscription", { inscription: true })).not.toContain('id="entreprise"');
  });

  it("chaque écran a sa page : la même que celle d'avant, pour l'adresse ouverte directement", async () => {
    expect((await import("@/app/connexion/email/page")).default).toBe(PageConnexion);
    expect((await import("@/app/connexion/inscription/page")).default).toBe(PageConnexion);
    expect((await import("@/app/connexion/code/secours/page")).default).toBe((await import("@/app/connexion/code/page")).default);
    expect((await import("@/app/connexion/oublie/code/page")).default).toBe((await import("@/app/connexion/oublie/page")).default);
  });

  it("le code de connexion : celui de l'application, puis un code de secours à son adresse", () => {
    const code = (chemin: string) => {
      nav.chemin = chemin;
      return renderToStaticMarkup(createElement(Code));
    };
    const appli = code("/connexion/code");
    expect(titre(appli)).toBe("Code de\u00a0connexion");
    expect(appli).toContain(">Le code de votre application</label>");
    expect(appli).toMatch(/<input[^>]*inputMode="numeric"[^>]*autoComplete="one-time-code"/i);
    expect(appli).toContain('<a href="/connexion" class="ob-lien">Retour à la connexion</a>');
    expect(boutons(appli)).toEqual(["Utiliser un code de secours", "Vérifier"]);
    const secours = code("/connexion/code/secours");
    expect(secours).toContain(">Code de secours</label>");
    expect(secours).toMatch(/<input[^>]*inputMode="text"[^>]*autoComplete="off"/i);
    expect(boutons(secours)).toEqual(["Vérifier"]);
  });
});

describe("le retour après la connexion", () => {
  it("ne mène qu'à l'admin ou à la page d'invitation sans jeton, sinon à la console", () => {
    expect(retourSur("/admin")).toBe("/admin");
    expect(retourSur("/admin/invitation")).toBe("/admin/invitation");
    expect(retourSur("/admin/invitation/" + "a".repeat(43))).toBe("/");
    expect(retourSur("https://ailleurs.example")).toBe("/");
    expect(retourSur("//ailleurs.example/admin")).toBe("/");
    expect(retourSur("/admin/invitation/")).toBe("/");
    expect(retourSur("/admin/clients")).toBe("/");
    expect(retourSur(["/admin"])).toBe("/");
    expect(retourSur(undefined)).toBe("/");
  });

  it("ne porte jamais un jeton : aucune adresse ?retour= construite sous src/ n'y met une valeur", () => {
    const fichiers = (d: string): string[] =>
      readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? fichiers(join(d, n)) : /\.tsx?$/.test(n) ? [join(d, n)] : []));
    const retours = fichiers(join(__dirname, "../src")).flatMap((f) =>
      [...readFileSync(f, "utf8").matchAll(/[?&]retour=([^"'`\s)]*)/g)].map((m) => ({ f, adresse: m[1] })));
    expect(retours.length).toBeGreaterThan(0);
    for (const r of retours) expect(r.adresse, r.f).toMatch(/^\/admin(\/invitation)?$/);
  });
});

describe("l'inscription sur invitation", () => {
  it("l'écran de connexion ne propose de créer un compte que si l'inscription est ouverte", async () => {
    vi.stubEnv("CONSOLE_INSCRIPTION", "");
    expect((await page({})).props.inscription).toBe(false);
    vi.stubEnv("CONSOLE_INSCRIPTION", "invitation");
    expect((await page({})).props.inscription).toBe(false);
    vi.stubEnv("CONSOLE_INSCRIPTION", "ouverte");
    expect((await page({})).props.inscription).toBe(true);
  });

  it("la page du lien envoie le jeton dans un en-tête de la demande d'inscription, jamais dans une adresse", () => {
    const code = readFileSync(join(__dirname, "../src/app/admin/invitation/[jeton]/rejoindre.tsx"), "utf8");
    expect(code).toMatch(/signUp\.email\(\s*\{[^}]*\},\s*\{\s*headers:\s*\{\s*\[ENTETE_INVITATION\]:\s*jeton\s*\}\s*\},?\s*\)/);
    expect(code).not.toMatch(/callbackURL[^\n]*jeton/);
    expect(code).toContain(`const ENTETE_INVITATION = "${ENTETE_INVITATION}";`); // le même nom que celui que lit le serveur
  });
});
