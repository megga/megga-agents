import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { FormulaireClone } from "@/app/clone/inscription/formulaire";
import CODES_ISO from "@/lib/admin/pays-codes.json";
import { estPays, filtrerPays, paysTries, pourChercherPays } from "@/lib/pays-clone";
import { TC } from "@/lib/textes-clone";

// Le lot O2 de l'onboarding K (pré-production validée par Julien le 20.12.2026) : la liste des pays de l'écran 2 et du repli,
// « Presque fini » sans prénom ni code de parrainage, et le repli par e-mail en un seul écran.

const nav = vi.hoisted(() => ({ chemin: "/clone/inscription/email" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, refresh: () => {}, push: () => {} }),
  usePathname: () => nav.chemin,
  useSearchParams: () => new URLSearchParams(),
}));

describe("les pays de l'inscription", () => {
  const pays = paysTries();

  it("249 pays : les codes ISO 3166-1 alpha-2, sans XK, que la console garde", () => {
    expect(pays).toHaveLength(249);
    expect(new Set(pays.map((p) => p.code)).size).toBe(249);
    expect(pays.some((p) => p.code === "XK")).toBe(false);
    expect(CODES_ISO).toContain("XK");
    // La route accepte toujours chaque code de pays-codes.json (la console s'en sert).
    expect(estPays("XK")).toBe(true);
    for (const p of pays) expect(p.code).toMatch(/^[A-Z]{2}$/);
  });

  it("les noms CLDR en français, Hong Kong et Macao sous leur nom court", () => {
    const nom = (c: string) => pays.find((p) => p.code === c)?.nom;
    expect([nom("HK"), nom("MO")]).toEqual(["Hong Kong", "Macao"]);
    expect([nom("FR"), nom("CH"), nom("US"), nom("DE")]).toEqual(["France", "Suisse", "États-Unis", "Allemagne"]);
    expect(pays.some((p) => p.nom.includes("R.A.S."))).toBe(false);
    const cldr = new Intl.DisplayNames(["fr"], { type: "region" });
    for (const p of pays) if (p.code !== "HK" && p.code !== "MO") expect(p.nom).toBe(cldr.of(p.code));
  });

  it("dans l'ordre de Intl.Collator('fr'), accents compris", () => {
    const noms = pays.map((p) => p.nom);
    expect(noms).toEqual([...noms].sort(new Intl.Collator("fr").compare));
    expect(noms[0]).toBe("Afghanistan");
    // Les accents ne repoussent pas un nom à la fin de la liste.
    expect(noms.indexOf("Égypte")).toBeLessThan(noms.indexOf("Espagne"));
    expect(noms.indexOf("Bénin")).toBeLessThan(noms.indexOf("Bermudes"));
    expect(noms.at(-1)).not.toMatch(/^[ÉÎ]/);
  });

  it("la recherche ignore les accents et la casse : « etats » trouve États-Unis", () => {
    expect(pourChercherPays("ÉTATS-Unis")).toBe("etats-unis");
    expect(filtrerPays(pays, "etats").map((p) => p.nom)).toContain("États-Unis");
    expect(filtrerPays(pays, "  ETATS ").map((p) => p.nom)).toContain("États-Unis");
    expect(filtrerPays(pays, "egypte").map((p) => p.code)).toEqual(["EG"]);
    expect(filtrerPays(pays, "")).toHaveLength(249);
    expect(filtrerPays(pays, "zzz")).toHaveLength(0);
  });
});

const rendre = (props: Parameters<typeof FormulaireClone>[0]) => renderToStaticMarkup(createElement(FormulaireClone, props));
const PAYS = paysTries();

describe("le repli par e-mail, un seul écran (R1)", () => {
  it("prénom, e-mail, mot de passe, pays, les deux accords ; « Continuer » éteint, « Déjà un compte ? » à gauche", () => {
    nav.chemin = "/clone/inscription/email";
    const html = rendre({ pays: PAYS });
    const ordre = [`>${TC.prenom}<`, `>${TC.courriel}<`, `>${TC.motDePasse}<`, `>${TC.pays}<`, "type=\"checkbox\""].map((t) => html.indexOf(t));
    for (const i of ordre) expect(i).toBeGreaterThan(0);
    expect(ordre).toEqual([...ordre].sort((a, b) => a - b));
    expect((html.match(/type="checkbox"/g) ?? []).length).toBe(2);
    expect(html).toContain(`>${TC.titre}</h1>`);
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*aria-disabled="true"[^>]*>Continuer<\/button>/);
    expect(html.indexOf(TC.dejaUnCompte)).toBeLessThan(html.indexOf(">Continuer<"));
    // Ni l'aide sous le mot de passe, ni le code de parrainage, ni exemple dans un champ.
    expect(html).not.toContain("8 caractères au moins");
    expect(html).not.toMatch(/parrainage/i);
    expect(html.match(/placeholder="[^"]*"/g)).toEqual([`placeholder="${TC.rechercherPays}"`]);
    // La liste R, à « Connexion ».
    expect(html).toMatch(/aria-current="step">.*Connexion<\/span>/);
    expect(html).toContain("Votre e-mail");
  });

  it("la liste des pays, ouverte en arrivant : 249 options, aucune choisie, jamais un select", () => {
    nav.chemin = "/clone/inscription/email";
    const html = rendre({ pays: PAYS });
    expect(html).not.toContain("<select");
    expect(html).toMatch(/<button[^>]*aria-haspopup="listbox"[^>]*aria-expanded="true"/);
    expect((html.match(/role="option"/g) ?? []).length).toBe(249);
    expect(html).not.toContain('aria-selected="true"');
    expect(html).toContain(`>${TC.choisirPays}<`);
    expect(html).toMatch(/role="combobox"[^>]*aria-expanded="true"/);
  });
});

describe("« Presque fini » (écran 2), après Google, Microsoft ou Apple", () => {
  const compte = { utilisateur: "u1", courriel: "ondine@exemple.fr", fournisseur: "google" as const, prenom: "Ondine", garantie: true };

  it("le pays et les deux accords seulement : ni prénom donné par le fournisseur, ni code de parrainage", () => {
    nav.chemin = "/clone/inscription/accords";
    const html = rendre({ pays: PAYS, compte });
    expect(html).toContain(`>${TC.presqueFini}</h1>`);
    expect(html).not.toContain(`>${TC.prenom}<`);
    expect(html).not.toMatch(/parrainage/i);
    expect(html).toContain(`>${TC.pays}<`);
    expect((html.match(/type="checkbox"/g) ?? []).length).toBe(2);
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*aria-disabled="true"[^>]*>Continuer<\/button>/);
    // La liste K, à « Vos accords ».
    expect(html).toMatch(/aria-current="step">.*Vos accords<\/span>/);
  });

  it("le champ du prénom paraît quand le fournisseur n'en a pas donné", () => {
    nav.chemin = "/clone/inscription/accords";
    const html = rendre({ pays: PAYS, compte: { ...compte, prenom: "" } });
    expect(html).toContain(`>${TC.prenom}<`);
    expect(html.indexOf(`>${TC.prenom}<`)).toBeLessThan(html.indexOf(`>${TC.pays}<`));
  });
});

describe("l'écran 1, Créer mon compte", () => {
  it("Google et Microsoft côte à côte, Apple sur toute la largeur, « ou », puis « E-mail »", () => {
    nav.chemin = "/clone/inscription";
    const html = rendre({ pays: PAYS, fournisseurs: ["google", "microsoft", "apple"] });
    const [g, m, a, ou, e] = [">Google<", ">Microsoft<", ">Apple<", 'class="ob-ou">ou<', `>${TC.courriel}<`].map((t) => html.indexOf(t));
    expect([g, m, a, ou, e].every((i) => i > 0)).toBe(true);
    expect([g, m, a, ou, e]).toEqual([g, m, a, ou, e].sort((x, y) => x - y));
    expect(html).toMatch(/class="ob-btn ob-second ob-tout"[^>]*>(?:(?!<\/button>).)*Apple<\/button>/);
    expect(html).toContain(TC.dejaUnCompte);
  });

  it("au rendu du serveur, l'écran est celui de l'adresse demandée, pas de la page où le proxy la ramène", () => {
    nav.chemin = "/clone/inscription";
    expect(rendre({ pays: PAYS, fournisseurs: ["google"], adresse: "/clone/inscription/email" })).toContain(`>${TC.motDePasse}<`);
    expect(rendre({ pays: PAYS, fournisseurs: ["google"], adresse: "/clone/inscription" })).not.toContain(`>${TC.motDePasse}<`);
    expect(rendre({ pays: PAYS, fournisseurs: ["google"], adresse: "/clone/inscription?error=account_not_linked" })).toContain(TC.erreurDejaInscrit);
  });

  it("sans fournisseur allumé, il mène au repli", () => {
    nav.chemin = "/clone/inscription";
    expect(rendre({ pays: PAYS })).toContain(`>${TC.motDePasse}<`);
  });

  it("le code de la vérification : « Vérifier », « Renvoyer le code », « Changer d'adresse » ; les erreurs de champ reliées", () => {
    const code = readFileSync(join(__dirname, "../src/app/clone/inscription/formulaire.tsx"), "utf8");
    expect(code).toMatch(/<Bouton type="submit" occupe=\{envoi\}>\s*\{TC\.verifier\}/);
    expect(code).toContain("aria-describedby={erreurCode ? `${ids}-envoye ${ids}-code` : `${ids}-envoye`}");
    expect(code).toContain("aria-describedby={erreurMotDePasse ? `${ids}-mdp` : undefined}");
    expect(code).not.toContain("TC.huitCaracteres");
    expect(TC.verifier).toBe("Vérifier");
  });
});
