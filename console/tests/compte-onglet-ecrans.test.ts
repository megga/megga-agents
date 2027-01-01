import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { afterEach, describe, expect, it, vi } from "vitest";
import { enteteCompte, retenirCompteOnglet } from "@/components/clone/compte-onglet";
import { ENTETE_COMPTE } from "@/lib/clone-premiers-pas";
import { AUTRE_COMPTE, EVENEMENT_SESSION_EXPIREE } from "@/lib/preuve";

// Ce que les essais des routes ne voient pas : tests/compte-onglet.test.ts pose l'en-tête du compte de l'onglet lui-même. Ici,
// les écrans du clone, lus dans leur source : chaque appel à une route du clone porte le compte de l'onglet ; hors du logiciel,
// chaque écran qui agit sur le compte le dit ; chaque écran qui reçoit un compte a une clé par compte. Puis le compte retenu, et
// authClient qui le porte. Sans en-tête, une route sert la session : un oubli désarmerait la garde sans qu'aucun autre essai
// échoue. Le parcours à plusieurs onglets : e2e/clone-compte-onglet.spec.ts.

const RACINE = join(__dirname, "..", "src");
const DOSSIERS = ["app/clone", "components/clone", "components/compte"];

/** Les appels admis sans le compte de l'onglet, par leur premier argument, et pourquoi. */
const SANS_COMPTE = new Map([
  ['"/api/clone/deconnexion"', "ferme la session de ce navigateur, quel que soit l'onglet"],
  ['"/api/clone/code"', "le code de l'inscription : pas encore de compte"],
  ["src", "l'image du métier, un fichier de la console (marketplace)"],
  ["ADRESSES[m]()", "les vignettes du choix du clone, des fichiers de la console (premiers-pas/sequences.ts)"],
]);
/** Ce qui agit sur le compte de la session par le compte retenu : authClient, la preuve, les gestes du logiciel. */
const AGIT = /(?:lib\/auth-client|components\/clone\/avec-preuve|components\/compte\/preuve|components\/compte\/cles-acces|components\/admin\/preuve-compte|\(logiciel\)\/gestes)$/;
/** Hors du logiciel, les écrans qui agissent sans dire le compte eux-mêmes, et pourquoi. */
const MUETS = new Map([
  ["accord/retour.tsx", "le retour d'une boutique : aucun compte n'y est montré, l'état est lié à son titulaire"],
  ["inscription/layout.tsx", "rend inscription/formulaire.tsx, qui le dit"],
  ["securite/premiere/identite.tsx", "rendu par securite/premiere/etape.tsx, qui le dit"],
]);

function fichiers(dossier: string): string[] {
  return readdirSync(dossier).flatMap((nom) => {
    const p = join(dossier, nom);
    return statSync(p).isDirectory() ? fichiers(p) : /\.tsx?$/.test(nom) ? [p] : [];
  });
}
const lire = (f: string, texte = readFileSync(f, "utf8")) => ts.createSourceFile(f, texte, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

/** Tous les nœuds d'un fichier que `voulu` retient. */
function noeuds<T extends ts.Node>(source: ts.SourceFile, voulu: (n: ts.Node) => n is T): T[] {
  const vus: T[] = [];
  const voir = (n: ts.Node) => {
    if (voulu(n)) vus.push(n);
    ts.forEachChild(n, voir);
  };
  voir(source);
  return vus;
}
const appels = (source: ts.SourceFile, nom: RegExp) => noeuds(source, ts.isCallExpression).filter((a) => nom.test(a.expression.getText()));
const FETCH = /^(?:(?:window|globalThis|self)\.)?fetch$/;
/** L'en-tête du compte dans les arguments : enteteCompte(), entete(compte) de la recherche, ou [ENTETE_COMPTE] posé à la main. */
const porteLeCompte = (a: ts.CallExpression) => {
  let oui = false;
  const voir = (n: ts.Node) => {
    if (ts.isCallExpression(n) && /^(?:enteteCompte|entete)$/.test(n.expression.getText())) oui = true;
    if (ts.isComputedPropertyName(n) && n.expression.getText() === "ENTETE_COMPTE") oui = true;
    ts.forEachChild(n, voir);
  };
  a.arguments.forEach(voir);
  return oui;
};
const imports = (source: ts.SourceFile) => noeuds(source, ts.isImportDeclaration).map((i) => (i.moduleSpecifier as ts.StringLiteral).text);

describe("les écrans du clone disent le compte de l'onglet", () => {
  it("chaque appel porte l'en-tête, sauf ceux qui n'ont pas de compte", () => {
    const sans: string[] = [];
    let vus = 0;
    for (const f of DOSSIERS.flatMap((d) => fichiers(join(RACINE, d))))
      for (const a of appels(lire(f), FETCH)) {
        vus++;
        if (!porteLeCompte(a) && !SANS_COMPTE.has(a.arguments[0]?.getText())) sans.push(`${relative(RACINE, f)} : ${a.getText().slice(0, 100)}`);
      }
    expect(sans).toEqual([]);
    // Un essai qui ne verrait plus rien (un dossier renommé) ne prouverait rien.
    expect(vus).toBeGreaterThanOrEqual(20);
  });

  it("hors du logiciel, chaque écran qui agit sur le compte le retient lui-même", () => {
    const racine = join(RACINE, "app/clone");
    const agissent = fichiers(racine)
      .filter((f) => !relative(racine, f).startsWith("(logiciel)"))
      .map((f) => ({ f: relative(racine, f), source: lire(f) }))
      .filter(({ source }) => imports(source).some((i) => AGIT.test(i)));
    const retient = (s: ts.SourceFile) => appels(s, /^useLayoutEffect$/).some((a) => /\bretenirCompteOnglet\(utilisateur\)/.test(a.getText()));
    expect(agissent.filter(({ source }) => retient(source)).map(({ f }) => f).sort()).toEqual(["inscription/formulaire.tsx", "parrainage/ecran.tsx", "securite/premiere/etape.tsx"]);
    expect(agissent.filter(({ source }) => !retient(source)).map(({ f }) => f).sort()).toEqual([...MUETS.keys()]);
  });

  it("chaque écran qui reçoit un compte a une clé par compte : relu pour un autre, il repart de zéro", () => {
    const estBalise = (n: ts.Node): n is ts.JsxOpeningElement | ts.JsxSelfClosingElement => ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n);
    const attribut = (b: ts.JsxOpeningElement | ts.JsxSelfClosingElement, nom: string) =>
      b.attributes.properties.find((p): p is ts.JsxAttribute => ts.isJsxAttribute(p) && p.name.getText() === nom)?.initializer?.getText() ?? "";
    const ecrans = fichiers(join(RACINE, "app/clone"))
      .flatMap((f) => noeuds(lire(f), estBalise))
      .filter((b) => attribut(b, "utilisateur") === "{e.utilisateur}" || attribut(b, "compte") === "{compte}");
    expect(ecrans.filter((b) => !attribut(b, "key").includes("e.utilisateur")).map((b) => b.tagName.getText())).toEqual([]);
    expect(ecrans.map((b) => b.tagName.getText()).sort()).toEqual(["Coquille", "EcranEssai", "EcranParrainage", "EtapeSecurite", "FormulaireClone", "PremiersPas"]);
  });

  it("la lecture des sources ne prend ni un commentaire ni un autre appel pour l'en-tête", () => {
    const de = (texte: string) => appels(lire("essai.tsx", texte), FETCH).map(porteLeCompte);
    expect(de('fetch("/a", { headers: { ...enteteCompte() } }); fetch("/b", { headers: { [ENTETE_COMPTE]: u } });')).toEqual([true, true]);
    expect(de('fetch("/a", { /* enteteCompte() */ body: "enteteCompte()" }); window.fetch("/b"); enteteCompte();')).toEqual([false, false]);
    expect(de("// fetch('/a')")).toEqual([]);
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

  it("reste quand l'écran qui le remplace l'a déjà dit, même pour le même compte", () => {
    const avant = retenirCompteOnglet("compte-a");
    const apres = retenirCompteOnglet("compte-a");
    avant();
    expect(enteteCompte()).toEqual({ [ENTETE_COMPTE]: "compte-a" });
    apres();
    expect(enteteCompte()).toEqual({});
  });
});

describe("authClient", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("porte le compte de l'onglet tant qu'il est retenu, et dit le refus d'un autre compte comme une session expirée", async () => {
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
    const porte = async () => {
      await authClient.passkey.listUserPasskeys();
      return entetes.at(-1)?.get(ENTETE_COMPTE) ?? null;
    };
    // La connexion, l'admin : aucun compte retenu, aucun en-tête.
    expect(await porte()).toBeNull();
    const oublier = retenirCompteOnglet("compte-de-l-onglet");
    expect(await porte()).toBe("compte-de-l-onglet");

    const fenetre = new EventTarget();
    const annonces: Event[] = [];
    fenetre.addEventListener(EVENEMENT_SESSION_EXPIREE, (e) => annonces.push(e));
    vi.stubGlobal("window", fenetre);
    reponse = () => Response.json({ code: AUTRE_COMPTE, message: "x" }, { status: 401 });
    expect((await authClient.passkey.listUserPasskeys()).error?.status).toBe(401);
    expect(annonces).toHaveLength(1);
    // Un autre refus (une connexion refusée) ne dit rien de plus : l'écran s'en charge.
    reponse = () => Response.json({ code: "UNAUTHORIZED", message: "x" }, { status: 401 });
    await authClient.passkey.listUserPasskeys();
    expect(annonces).toHaveLength(1);

    oublier();
    reponse = () => Response.json([]);
    expect(await porte()).toBeNull();
  });
});
