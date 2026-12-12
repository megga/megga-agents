import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RetourAccord } from "@/app/clone/accord/retour";
import { AVIS_RETOUR } from "@/lib/clone-cle";

// La page de retour d'une page d'accord (sous-lot 26.8), jouée sans navigateur : l'effet tourne au rendu (React simulé),
// l'adresse, l'historique, le stockage de session et le réseau sont simulés et notent ce qui leur arrive, dans l'ordre.
// L'adresse porte l'état et, pour WordPress, le mot de passe d'application : elle s'efface avant tout appel au réseau.

vi.mock("react", async (avant) => ({
  ...(await avant<typeof import("react")>()),
  useEffect: (f: () => void) => void f(),
  useRef: <T>(v: T) => ({ current: v }),
}));

const ETAT = "r".repeat(40);
const MOT_DE_PASSE = "abcd EFGH 1234 ijkl MNOP 5678";

/** Ce qui arrive à la page, dans l'ordre : l'adresse effacée, un envoi (avec ce qui restait de l'adresse), un stockage, un départ. */
let suite: string[];
let lieu: { pathname: string; search: string; hash: string; replace: (v: string) => void };
let postes: unknown[];
let reponse: Record<string, unknown>;

beforeEach(() => {
  suite = [];
  postes = [];
  reponse = {};
  lieu = { pathname: "/clone/accord", search: "", hash: "", replace: (v) => void suite.push(`aller ${v}`) };
  vi.stubGlobal("window", {
    location: lieu,
    history: {
      replaceState: (_e: unknown, _t: string, url: string) => {
        suite.push(`effacer ${url}`);
        const u = new URL(url, "https://app.megga.ai");
        Object.assign(lieu, { pathname: u.pathname, search: u.search, hash: u.hash });
      },
    },
  });
  vi.stubGlobal("sessionStorage", { setItem: (k: string, v: string) => void suite.push(`garder ${k} ${v}`) });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (chemin: string, init: RequestInit) => {
      suite.push(`poster ${chemin} adresse=${lieu.search}${lieu.hash}`);
      postes.push(JSON.parse(String(init.body)));
      return Response.json(reponse);
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** La page ouverte à cette adresse (sa recherche, et son fragment s'il y en a un), jusqu'à son départ. */
async function ouvrir(recherche: string, fragment = ""): Promise<void> {
  Object.assign(lieu, { search: recherche, hash: fragment });
  RetourAccord();
  await vi.waitFor(() => expect(suite.some((l) => l.startsWith("aller "))).toBe(true));
}

describe("la page de retour efface son adresse avant tout appel", () => {
  it("WordPress : l'adresse effacée, puis le mot de passe lu avant posté, l'adresse déjà vide", async () => {
    reponse = { vers: "/clone?outils=branche&service=k-wordpress" };
    const q = new URLSearchParams({ etat: ETAT, site_url: "https://monsite.ch", user_login: "camille", password: MOT_DE_PASSE });
    await ouvrir(`?${q}`);
    expect(suite).toEqual(["effacer /clone/accord", "poster /api/clone/outils/accord/retour adresse=", "aller /clone?outils=branche&service=k-wordpress"]);
    expect(postes).toEqual([{ application: "wordpress", etat: ETAT, site_url: "https://monsite.ch", user_login: "camille", password: MOT_DE_PASSE }]);
  });

  it("WooCommerce : l'adresse effacée avant la confirmation ; l'avis gardé sans l'état", async () => {
    reponse = { vers: "/clone/reglages/applications?outils=erreur&service=k-woocommerce", service: "k-woocommerce", avis: "refusee" };
    await ouvrir(`?etat=${ETAT}&success=1&user_id=${ETAT}`);
    expect(suite).toEqual([
      "effacer /clone/accord",
      "poster /api/clone/outils/accord/retour adresse=",
      `garder ${AVIS_RETOUR} {"service":"k-woocommerce","avis":"refusee"}`,
      "aller /clone/reglages/applications?outils=erreur&service=k-woocommerce",
    ]);
    expect(suite.join("\n")).not.toContain(ETAT);
    expect(postes).toEqual([{ application: "woocommerce", etat: ETAT, confirme: true }]);
  });

  it("sans état lisible : l'adresse effacée quand même, rien ne part, retour à la conversation", async () => {
    await ouvrir(`?site_url=https://monsite.ch&user_login=camille&password=${encodeURIComponent(MOT_DE_PASSE)}`, "#fin");
    expect(suite).toEqual(["effacer /clone/accord", "aller /clone"]);
    expect([lieu.search, lieu.hash]).toEqual(["", ""]);
    expect(fetch).not.toHaveBeenCalled();
  });
});
