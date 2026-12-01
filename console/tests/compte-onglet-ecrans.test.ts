import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { retenirCompteOnglet } from "@/components/clone/compte-onglet";
import { ENTETE_COMPTE } from "@/lib/clone-premiers-pas";
import { AUTRE_COMPTE, EVENEMENT_SESSION_EXPIREE } from "@/lib/preuve";

// Ce que les essais des routes ne voient pas : tests/compte-onglet.test.ts pose l'en-tête du compte de l'onglet lui-même, et
// le parcours qui montre les écrans l'envoyer (e2e/clone-compte-onglet.spec.ts) demande le clone en local : la CI ne le joue
// pas. Ici, dans la CI : chaque appel des écrans du clone à ses routes porte le compte de l'onglet ; authClient aussi, une
// fois ce compte retenu, et il dit le refus d'un autre compte comme une session expirée. Sans en-tête, une route sert la
// session : un oubli désarmerait la garde sans qu'aucun autre essai échoue.

const RACINE = join(__dirname, "..", "src");
const DOSSIERS = ["app/clone", "components/clone", "components/compte"];
/** Les seules routes du clone appelées sans le compte de l'onglet, et pourquoi. */
const SANS_COMPTE = new Map([
  ["/api/clone/deconnexion", "ferme la session de ce navigateur, quel que soit l'onglet"],
  ["/api/clone/code", "le code de l'inscription : pas encore de compte"],
]);

function fichiers(dossier: string): string[] {
  return readdirSync(dossier).flatMap((nom) => {
    const p = join(dossier, nom);
    return statSync(p).isDirectory() ? fichiers(p) : /\.tsx?$/.test(nom) ? [p] : [];
  });
}

/** Chaque appel à fetch dans un texte, avec ses arguments (les parenthèses comptées : aucune n'est dans une chaîne ici). */
function appels(texte: string): string[] {
  const vus: string[] = [];
  for (const m of texte.matchAll(/(?<![\w.$])fetch\(/g)) {
    let i = m.index + m[0].length;
    for (let n = 1; i < texte.length && n > 0; i++) n += texte[i] === "(" ? 1 : texte[i] === ")" ? -1 : 0;
    vus.push(texte.slice(m.index, i));
  }
  return vus;
}

describe("les écrans du clone disent le compte de l'onglet", () => {
  it("chaque appel à une route du clone porte l'en-tête, sauf la déconnexion et le code de l'inscription", () => {
    const vus: string[] = [];
    const sans: string[] = [];
    for (const dossier of DOSSIERS)
      for (const f of fichiers(join(RACINE, dossier)))
        for (const appel of appels(readFileSync(f, "utf8"))) {
          // Le chemin écrit en toutes lettres ; un chemin calculé (une aide, un choix) doit porter l'en-tête lui-même.
          const chemin = appel.match(/^fetch\(\s*["'`]([^"'`$?]*)/)?.[1];
          if (chemin !== undefined && !chemin.startsWith("/api/clone/")) continue;
          vus.push(appel);
          if (chemin !== undefined && SANS_COMPTE.has(chemin)) continue;
          if (!/enteteCompte\(\)|ENTETE_COMPTE/.test(appel)) sans.push(`${relative(RACINE, f)} : ${appel.slice(0, 100)}`);
        }
    expect(sans).toEqual([]);
    // Un essai qui ne verrait plus rien (des appels déplacés, un dossier renommé) ne prouverait rien.
    expect(vus.length).toBeGreaterThanOrEqual(20);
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
    retenirCompteOnglet("compte-de-l-onglet");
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
  });
});
