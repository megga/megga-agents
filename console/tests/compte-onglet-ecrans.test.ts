import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { enteteCompte, retenirCompteOnglet } from "@/components/clone/compte-onglet";
import { garderSaisie, SAISIE_GARDEE, saisieDe } from "@/components/clone/etats";
import { ENTETE_COMPTE } from "@/lib/clone-premiers-pas";
import { AUTRE_COMPTE, EVENEMENT_SESSION_EXPIREE } from "@/lib/preuve";

// Ce que les essais des routes ne voient pas : tests/compte-onglet.test.ts pose l'en-tête du compte de l'onglet lui-même, et
// le parcours qui montre les écrans l'envoyer (e2e/clone-compte-onglet.spec.ts) demande le clone en local : la CI ne le joue
// pas. Ici, dans la CI : chaque appel des écrans du clone à ses routes porte le compte de l'onglet ; hors du logiciel, chaque
// écran qui agit sur le compte le dit lui-même ; authClient le porte une fois ce compte retenu, et dit le refus d'un autre
// compte comme une session expirée ; le message gardé de la conversation ne revient qu'à son compte. Sans en-tête, une route
// sert la session : un oubli désarmerait la garde sans qu'aucun autre essai échoue.

const RACINE = join(__dirname, "..", "src");
const DOSSIERS = ["app/clone", "components/clone", "components/compte"];
/**
 * Les routes du clone appelées sans le compte de l'onglet, écrites en entier, et pourquoi. L'inscription par e-mail part du
 * même appel que « Presque fini » (inscription/formulaire.tsx), qui le porte : un appel qui choisit sa route se lit en entier.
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

/** Le caractère avant `i` (hors espaces) annonce-t-il une expression régulière plutôt qu'une division ? */
const avantRegex = (t: string, i: number) => {
  const avant = t.slice(0, i).trimEnd();
  return avant === "" || /[(,=:[!&|?{};+\-*%<>~^]$/.test(avant) || /\b(?:return|typeof|case|in|of)$/.test(avant);
};

/**
 * L'indice juste après la parenthèse qui ferme celle ouverte avant `debut`. Les chaînes, les gabarits, les expressions
 * régulières et les commentaires ne comptent pas ; le contenu d'un ${…} se lit comme du code.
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
    } else if (c === "/" && avantRegex(t, i)) {
      // Une expression régulière : jusqu'à la barre qui la ferme, hors d'une classe [...].
      for (let classe = false, j = i + 1; j < t.length; j++) {
        if (t[j] === "\\") j++;
        else if (t[j] === "[") classe = true;
        else if (t[j] === "]") classe = false;
        else if (t[j] === "/" && !classe) {
          i = j;
          break;
        }
      }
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

/** Chaque appel à fetch dans un texte, avec ses arguments (un fetch( dans un commentaire compte aussi : prudent). */
const appels = (t: string) => [...t.matchAll(/(?<![\w.$])fetch\(/g)].map((m) => t.slice(m.index, fin(t, m.index + m[0].length)));

/**
 * Le début du premier argument écrit en toutes lettres, sans sa requête, et s'il est entier (ni ${…} ni +) ; null pour un nom
 * ou une expression.
 */
function chemin(appel: string): { debut: string; entier: boolean } | null {
  const m = appel.match(/^fetch\(\s*(["'`])/);
  if (!m) return null;
  let debut = "";
  let i = m[0].length;
  for (; i < appel.length && appel[i] !== m[1]; i++) {
    if (m[1] === "`" && appel[i] === "$" && appel[i + 1] === "{") return { debut: debut.split("?")[0], entier: false };
    if (appel[i] === "\\") i++;
    debut += appel[i];
  }
  return { debut: debut.split("?")[0], entier: !appel.slice(i + 1).trimStart().startsWith("+") };
}
/** Un appel qui ne peut viser aucune route du clone : un début écrit qui ne mène pas à /api/clone/. */
const horsDuClone = (c: { debut: string } | null) => c !== null && c.debut !== "" && !c.debut.startsWith("/api/clone/") && !"/api/clone/".startsWith(c.debut);

const porteLeCompte = (texte: string) => /enteteCompte\(\)|ENTETE_COMPTE/.test(texte);
/** Dire le compte, c'est le retenir, ou poser l'en-tête à la main : enteteCompte() ne fait que lire ce qu'un autre a retenu. */
const ditLeCompte = (texte: string) => /retenirCompteOnglet\(|ENTETE_COMPTE/.test(texte);

describe("les écrans du clone disent le compte de l'onglet", () => {
  it("chaque appel à une route du clone porte l'en-tête, sauf la déconnexion et le code de l'inscription", () => {
    const vus: string[] = [];
    const sans: string[] = [];
    for (const dossier of DOSSIERS)
      for (const f of fichiers(join(RACINE, dossier)))
        for (const appel of appels(readFileSync(f, "utf8"))) {
          const c = chemin(appel);
          if (horsDuClone(c)) continue;
          vus.push(appel);
          if (c?.entier && SANS_COMPTE.has(c.debut)) continue;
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
      if (!AGIT.test(texte) || ditLeCompte(texte)) continue;
      const parent = ENFANTS.get(relative(racine, f));
      if (!(parent && /retenirCompteOnglet\(/.test(readFileSync(join(racine, parent), "utf8")))) muets.push(relative(RACINE, f));
    }
    expect(muets).toEqual([]);
    // Les écrans connus, pour que l'essai ne passe jamais à vide.
    expect(ecrans.filter((f) => AGIT.test(readFileSync(f, "utf8"))).map((f) => relative(racine, f)).sort()).toEqual(
      ["parrainage/ecran.tsx", "securite/premiere/mise-en-place.tsx", "securite/premiere/premiere-fois.tsx"],
    );
  });

  it("le lecteur de sources ne se trompe ni sur les chaînes, ni sur les expressions régulières, ni sur les chemins calculés", () => {
    const [a, b] = appels('fetch("/api/clone/x", { body: ")" }); fetch(u, { headers: enteteCompte() });');
    expect(a).toBe('fetch("/api/clone/x", { body: ")" })');
    expect(porteLeCompte(a)).toBe(false);
    expect(chemin(b)).toBeNull();
    const [r] = appels("fetch(`/api/clone/x?q=${v.replace(/'/g, \"\")}`); const y = 1; fetch(z, { headers: enteteCompte() });");
    expect(porteLeCompte(r)).toBe(false);
    expect(horsDuClone(chemin("fetch(`${base}/api/clone/x`)"))).toBe(false);
    expect(chemin("fetch(`/api/clone/code${x}`)")).toEqual({ debut: "/api/clone/code", entier: false });
    expect(horsDuClone(chemin('fetch("/api/" + x)'))).toBe(false);
    expect(chemin("fetch(`/api/clone/conversation${avant}`, {})")).toEqual({ debut: "/api/clone/conversation", entier: false });
    expect(horsDuClone(chemin('fetch("https://exemple.test/a?b")'))).toBe(true);
    expect(chemin('fetch("/api/clone/code", {})')).toEqual({ debut: "/api/clone/code", entier: true });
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

describe("le message gardé de la conversation", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("revient à son compte, jamais à un autre ; l'ancien texte simple, un JSON illisible ou un stockage refusé, rien", () => {
    const cases = new Map<string, string>();
    vi.stubGlobal("sessionStorage", { getItem: (k: string) => cases.get(k) ?? null, setItem: (k: string, v: string) => void cases.set(k, v) });
    garderSaisie("compte-a", "Bonjour");
    expect(saisieDe("compte-a")).toBe("Bonjour");
    expect(saisieDe("compte-b")).toBeNull();
    for (const ancien of ["un ancien texte", "[1]", '{"texte":"sans compte"}', "null"]) {
      cases.set(SAISIE_GARDEE, ancien);
      expect(saisieDe("compte-a"), ancien).toBeNull();
    }
    vi.stubGlobal("sessionStorage", {
      getItem: () => {
        throw new Error("stockage refusé");
      },
    });
    expect(saisieDe("compte-a")).toBeNull();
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
