import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { enteteCompte, retenirCompteOnglet } from "@/components/clone/compte-onglet";
import { ENTETE_COMPTE } from "@/lib/clone-premiers-pas";
import { AUTRE_COMPTE, EVENEMENT_SESSION_EXPIREE } from "@/lib/preuve";

// Ce que les essais des routes ne voient pas : tests/compte-onglet.test.ts pose l'en-tête du compte de l'onglet lui-même, et
// le parcours qui montre les écrans l'envoyer (e2e/clone-compte-onglet.spec.ts) demande le clone en local : la CI ne le joue
// pas. Ici, dans la CI : chaque appel des écrans du clone à ses routes porte le compte de l'onglet ; hors du logiciel, chaque
// écran qui agit sur le compte le dit lui-même ; authClient le porte une fois ce compte retenu, et dit le refus d'un autre
// compte comme une session expirée. Sans en-tête, une route sert la session : un oubli désarmerait la garde sans qu'aucun
// autre essai échoue.

const RACINE = join(__dirname, "..", "src");
const DOSSIERS = ["app/clone", "components/clone", "components/compte"];
/**
 * Les routes du clone appelées sans le compte de l'onglet, et pourquoi. L'inscription par e-mail part du même appel que
 * « Presque fini » (inscription/formulaire.tsx), qui le porte : un appel qui choisit sa route se lit en entier.
 */
const SANS_COMPTE = new Map([
  ["/api/clone/deconnexion", "ferme la session de ce navigateur, quel que soit l'onglet"],
  ["/api/clone/code", "le code de l'inscription : pas encore de compte"],
]);
/** Hors du logiciel, ce qui agit sur le compte : authClient, la preuve, les clés d'accès, les gestes du logiciel. */
const AGIT = /from "[^"]*(?:lib\/auth-client|components\/clone\/avec-preuve|components\/compte\/preuve|components\/compte\/cles-acces|\(logiciel\)\/gestes)"/;
/** Un écran rendu seulement par un autre, qui dit le compte pour lui : l'enfant, et ce parent (sous app/clone). */
const ENFANTS = new Map([["securite/premiere/mise-en-place.tsx", "securite/premiere/premiere-fois.tsx"]]);

function fichiers(dossier: string): string[] {
  return readdirSync(dossier).flatMap((nom) => {
    const p = join(dossier, nom);
    return statSync(p).isDirectory() ? fichiers(p) : /\.tsx?$/.test(nom) ? [p] : [];
  });
}

/**
 * L'indice juste après la parenthèse qui ferme celle ouverte avant `debut`. Les chaînes, les gabarits et les commentaires ne
 * comptent pas ; le contenu d'un ${…} se lit comme du code.
 */
function fin(t: string, debut: number): number {
  let n = 1;
  const pile: ({ genre: "gabarit" } | { genre: "code"; accolades: number })[] = [{ genre: "code", accolades: 0 }];
  for (let i = debut; i < t.length; i++) {
    const c = t[i];
    const haut = pile[pile.length - 1];
    if (haut.genre === "gabarit") {
      if (c === "\\") i++;
      else if (c === "`") pile.pop();
      else if (c === "$" && t[i + 1] === "{") {
        pile.push({ genre: "code", accolades: 0 });
        i++;
      }
    } else if (c === "/" && t[i + 1] === "/") {
      const ligne = t.indexOf("\n", i);
      i = ligne === -1 ? t.length : ligne;
    } else if (c === "/" && t[i + 1] === "*") {
      const bout = t.indexOf("*/", i + 2);
      i = bout === -1 ? t.length : bout + 1;
    } else if (c === "'" || c === '"') {
      for (i++; i < t.length && t[i] !== c; i++) if (t[i] === "\\") i++;
    } else if (c === "`") pile.push({ genre: "gabarit" });
    else if (c === "{") haut.accolades++;
    else if (c === "}") {
      if (haut.accolades === 0 && pile.length > 1) pile.pop();
      else haut.accolades--;
    } else if (c === "(") n++;
    else if (c === ")" && --n === 0) return i + 1;
  }
  return t.length;
}

/** Chaque appel à fetch dans un texte, avec ses arguments. */
const appels = (t: string) => [...t.matchAll(/(?<![\w.$])fetch\(/g)].map((m) => t.slice(m.index, fin(t, m.index + m[0].length)));

/** Le chemin écrit en toutes lettres au début du premier argument ; null pour un chemin calculé (une aide, un choix, ${…}). */
function chemin(appel: string): string | null {
  const m = appel.match(/^fetch\(\s*(["'`])([^"'`$]*)/);
  if (!m) return null;
  return m[1] === "`" && appel.slice(m[0].length).startsWith("${") && m[2] === "" ? null : m[2].split("?")[0];
}

const porteLeCompte = (texte: string) => /enteteCompte\(\)|ENTETE_COMPTE/.test(texte);

describe("les écrans du clone disent le compte de l'onglet", () => {
  it("chaque appel à une route du clone porte l'en-tête, sauf la déconnexion et le code de l'inscription", () => {
    const vus: string[] = [];
    const sans: string[] = [];
    for (const dossier of DOSSIERS)
      for (const f of fichiers(join(RACINE, dossier)))
        for (const appel of appels(readFileSync(f, "utf8"))) {
          const c = chemin(appel);
          if (c !== null && !c.startsWith("/api/clone/")) continue;
          vus.push(appel);
          if (c !== null && SANS_COMPTE.has(c)) continue;
          if (!porteLeCompte(appel)) sans.push(`${relative(RACINE, f)} : ${appel.slice(0, 100)}`);
        }
    expect(sans).toEqual([]);
    // Un essai qui ne verrait plus rien (des appels déplacés, un dossier renommé) ne prouverait rien.
    expect(vus.length).toBeGreaterThanOrEqual(20);
  });

  it("hors du logiciel, chaque écran qui agit sur le compte le dit lui-même (ou par l'écran qui le rend)", () => {
    const racine = join(RACINE, "app/clone");
    const ecrans = fichiers(racine).filter((f) => !relative(racine, f).startsWith("(logiciel)"));
    const muets: string[] = [];
    for (const f of ecrans) {
      const texte = readFileSync(f, "utf8");
      if (!AGIT.test(texte) || /retenirCompteOnglet\(/.test(texte) || porteLeCompte(texte)) continue;
      const parent = ENFANTS.get(relative(racine, f));
      const dit = parent && /retenirCompteOnglet\(/.test(readFileSync(join(racine, parent), "utf8"));
      if (!dit) muets.push(relative(RACINE, f));
    }
    expect(muets).toEqual([]);
    // Les écrans connus, pour que l'essai ne passe jamais à vide.
    expect(ecrans.filter((f) => AGIT.test(readFileSync(f, "utf8"))).map((f) => relative(racine, f)).sort()).toEqual(
      ["parrainage/ecran.tsx", "securite/premiere/mise-en-place.tsx", "securite/premiere/premiere-fois.tsx"],
    );
  });

  it("le lecteur de sources ne se trompe ni sur les chaînes ni sur les chemins calculés", () => {
    const [a, b] = appels('fetch("/api/clone/x", { body: ")" }); fetch(u, { headers: enteteCompte() });');
    expect(a).toBe('fetch("/api/clone/x", { body: ")" })');
    expect(porteLeCompte(a)).toBe(false);
    expect(chemin(b)).toBeNull();
    expect(chemin("fetch(`${base}/api/clone/x`)")).toBeNull();
    expect(chemin("fetch(`/api/clone/conversation${avant}`, {})")).toBe("/api/clone/conversation");
    expect(chemin('fetch("https://exemple.test/a?b")')).toBe("https://exemple.test/a");
  });
});

describe("le compte retenu", () => {
  it("s'oublie quand l'écran qui l'a dit s'en va, jamais celui d'un autre écran", () => {
    const oublierA = retenirCompteOnglet("compte-a");
    const oublierB = retenirCompteOnglet("compte-b");
    oublierA();
    expect(enteteCompte()).toEqual({ [ENTETE_COMPTE]: "compte-b" });
    oublierB();
    expect(enteteCompte()).toEqual({});
  });
});

describe("authClient", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("porte le compte de l'onglet une fois retenu, et dit le refus d'un autre compte comme une session expirée", async () => {
    const entetes: Headers[] = [];
    let reponse = () => Response.json([]);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: unknown, init: RequestInit = {}) => {
        entetes.push(new Headers(init.headers));
        return reponse();
      }),
    );
    const { authClient } = await import("@/lib/auth-client");
    // Hors du logiciel (l'admin, la connexion), aucun compte retenu : aucun en-tête.
    await authClient.passkey.listUserPasskeys();
    expect(entetes.at(-1)?.has(ENTETE_COMPTE)).toBe(false);
    const oublier = retenirCompteOnglet("compte-de-l-onglet");
    await authClient.passkey.listUserPasskeys();
    expect(entetes.at(-1)?.get(ENTETE_COMPTE)).toBe("compte-de-l-onglet");

    // Le refus d'un autre compte : l'évènement que SessionExpiree montre (components/clone/etats.tsx).
    const fenetre = new EventTarget();
    const annonces: Event[] = [];
    fenetre.addEventListener(EVENEMENT_SESSION_EXPIREE, (e) => annonces.push(e));
    vi.stubGlobal("window", fenetre);
    reponse = () => Response.json({ code: AUTRE_COMPTE, message: "x" }, { status: 401 });
    expect((await authClient.passkey.listUserPasskeys()).error?.status).toBe(401);
    expect(annonces).toHaveLength(1);
    // Un autre refus (une connexion refusée, une session fermée) ne dit rien de plus : l'écran s'en charge.
    reponse = () => Response.json({ code: "UNAUTHORIZED", message: "x" }, { status: 401 });
    await authClient.passkey.listUserPasskeys();
    expect(annonces).toHaveLength(1);
    // L'écran parti, plus d'en-tête.
    oublier();
    reponse = () => Response.json([]);
    await authClient.passkey.listUserPasskeys();
    expect(entetes.at(-1)?.has(ENTETE_COMPTE)).toBe(false);
  });
});
