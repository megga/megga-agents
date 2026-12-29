import { SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EcranMarketplace } from "@/app/clone/(logiciel)/marketplace/ecran";
import { AgentsContexte } from "@/components/clone/agents";
import { ICONES_FICHE } from "@/components/clone/icones-fiche";
import type { AgentVu } from "@/lib/clone-agents";
import { domaineDe, FAMILLES, familleConnue, familleDe, FICHES, metiersDe, metiersMontres, nomCommePrenom, pourVous, questionAjout, rayonDe } from "@/lib/clone-marketplace";
import { CATEGORIES, SPECIALISTES, specialiste } from "@/lib/clone-specialistes";
import { TC } from "@/lib/textes-clone";

// La Marketplace (planche Marketplace) : les fiches recopiées de la planche, rattachées au catalogue, leurs cinq familles, « Pour
// vous », la recherche, la question de l'ajout, et l'écran rendu avec les agents de la coquille.

const rien = async () => ({ ok: false as const, erreur: "" });
const CONTEXTE = { agents: null, relire: async () => {}, versions: {}, fiche: null, ouvrirFiche: () => {}, fermerFiche: () => {}, creation: false, creationSpecialite: null, ouvrirCreation: () => {}, fermerCreation: () => {}, creer: rien, modifier: rien, supprimer: rien, supprimes: new Set<number>() };
const rendre = (agents: AgentVu[] | null) => renderToStaticMarkup(createElement(AgentsContexte.Provider, { value: { ...CONTEXTE, agents } }, createElement(EcranMarketplace)));

const T = TC.marketplace;
/** L'écran quand l'adresse nomme une famille. */
const rendreFamille = (agents: AgentVu[] | null, famille: string) =>
  renderToStaticMarkup(
    createElement(SearchParamsContext.Provider, { value: new URLSearchParams({ famille }) }, createElement(AgentsContexte.Provider, { value: { ...CONTEXTE, agents } }, createElement(EcranMarketplace))),
  );
const combien = (h: string, morceau: string) => h.split(morceau).length - 1;
const noms = (l: readonly { nom: string }[]) => l.map((f) => f.nom);
/** Les métiers montrés, dans l'ordre de l'écran. */
const montres = (h: string) => [...h.matchAll(/data-voir="([^"]+)"/g)].map((m) => m[1] ?? "");
const VIDE = new Set<string>();

const AGENTS: AgentVu[] = [
  { id: 1, premier: true, prenom: "Zephi", specialite: null, couleur: null, image: null, pause: false, archive: false },
  { id: 2, premier: false, prenom: "Gardien de marque", specialite: { catalogue: "design-brand-guardian", nom: "Gardien de marque" }, couleur: null, image: null, pause: false, archive: false },
  { id: 3, premier: false, prenom: "Mimo", specialite: { libre: "Comptable" }, couleur: null, image: null, pause: false, archive: false },
];

describe("les fiches", () => {
  it("couvrent les 283 spécialistes du catalogue, une fois chacun", () => {
    const ids = FICHES.map((f) => f.id);
    expect(ids).toHaveLength(283);
    expect(new Set(ids).size).toBe(283);
    expect([...ids].sort()).toEqual(SPECIALISTES.map((s) => s.id).sort());
  });

  it("ont chacune un nom, une phrase, une accroche, quatre ou cinq « Ce qu'il fait », quatre étapes et deux ou trois moments", () => {
    for (const f of FICHES) {
      expect(f.nom.trim(), f.id).toBe(f.nom);
      expect(f.phrase.length, f.id).toBeGreaterThan(0);
      expect(f.accroche.length, f.id).toBeGreaterThan(0);
      expect(f.fait.length, f.id).toBeGreaterThanOrEqual(4);
      expect(f.fait.length, f.id).toBeLessThanOrEqual(5);
      expect(f.methode, f.id).toHaveLength(4);
      expect(f.quand.length, f.id).toBeGreaterThanOrEqual(2);
      expect(f.quand.length, f.id).toBeLessThanOrEqual(3);
      for (const a of f.fait) if (a.icone) expect(ICONES_FICHE[a.icone], `${f.id} ${a.icone}`).toBeDefined();
    }
    expect(new Set(noms(FICHES)).size).toBe(283);
  });

  it("gardent la catégorie du catalogue, que la recherche du logiciel et l'onboarding lisent", () => {
    for (const f of FICHES) expect(domaineDe(f.id), f.id).toBe(specialiste(f.id)?.categorie);
  });
});

describe("les cinq familles", () => {
  it("comptent 78, 43, 16, 10 et 136 métiers, la technique en dernier", () => {
    expect(FAMILLES.map((x) => [T.familles[x.cle], metiersDe(x.cle).length])).toEqual([
      ["Marketing, ventes et design", 78],
      ["Finance et gestion", 43],
      ["Métiers et santé", 16],
      ["Savoirs et recherche", 10],
      ["Technique", 136],
    ]);
  });

  it("rangent chaque métier dans une seule famille", () => {
    const ranges = FAMILLES.flatMap((x) => metiersDe(x.cle).map((f) => f.id));
    expect(ranges).toHaveLength(283);
    expect(new Set(ranges).size).toBe(283);
    // Chaque catégorie du catalogue a une famille, une seule ; un métier n'est l'exception que d'une famille.
    expect(FAMILLES.flatMap((x) => x.categories).sort()).toEqual(Object.keys(CATEGORIES).sort());
    const exceptions = FAMILLES.flatMap((x) => x.exceptions);
    expect(new Set(exceptions).size).toBe(exceptions.length);
    for (const x of FAMILLES) for (const id of x.exceptions) expect(familleDe(id), id).toBe(x.cle);
  });

  it("s'ouvrent sur leur vitrine, puis l'ordre alphabétique français", () => {
    for (const x of FAMILLES) {
      const l = metiersDe(x.cle);
      expect(l.slice(0, x.vitrine.length).map((f) => f.id)).toEqual(x.vitrine);
      const suite = noms(l.slice(x.vitrine.length));
      expect(suite).toEqual([...suite].sort((a, b) => a.localeCompare(b, "fr")));
    }
    // « É » se range à « E », pas après « Z ».
    expect(noms(metiersDe("technique"))).toContain("Économie de jeu");
    expect(noms(metiersDe("technique")).at(-1)?.startsWith("É")).toBe(false);
  });

  it("ont une clé dans l'adresse ; une clé inconnue vaut « Tous »", () => {
    for (const x of FAMILLES) expect(familleConnue(x.cle)).toBe(x.cle);
    for (const autre of ["inconnue", "", "Technique", null, undefined]) expect(familleConnue(autre)).toBeNull();
  });
});

describe("« Pour vous »", () => {
  it("montre les trois métiers de la planche", () => {
    expect(noms(pourVous(VIDE))).toEqual(["Gardien de marque", "Créateur de contenu", "Comptable"]);
  });

  it("saute un métier déjà dans l'équipe et prend le suivant", () => {
    expect(noms(pourVous(new Set(["design-brand-guardian"])))).toEqual(["Créateur de contenu", "Comptable", "Bras droit"]);
    const six = ["design-brand-guardian", "marketing-content-creator", "finance-bookkeeper-controller", ...["specialized-chief-of-staff", "customer-service", "sales-outbound-strategist"]];
    // La relève épuisée, la vitrine de la première famille.
    expect(noms(pourVous(new Set(six)))).toEqual(noms(metiersDe("marketing-ventes-design").filter((f) => !six.includes(f.id)).slice(0, 3)));
    expect(pourVous(new Set(FICHES.map((f) => f.id)))).toEqual([]);
  });

  it("ne se répète pas dans les rayons, qui gardent six métiers", () => {
    const une = pourVous(VIDE);
    const rayons = FAMILLES.flatMap((x) => rayonDe(x.cle, une));
    expect(rayons).toHaveLength(30);
    expect(new Set([...une, ...rayons]).size).toBe(33);
    expect(noms(rayonDe("marketing-ventes-design", une))).toEqual(["Expert SEO", "Stratège réseaux sociaux", "Service client", "Prospection", "Propositions commerciales", "Pubs Google"]);
  });
});

describe("la recherche", () => {
  const cherche = (q: string, famille: string | null = null) => noms(metiersMontres(famille, q) ?? []);

  it("met le nom d'abord, puis la phrase, la catégorie ou la famille, puis « Quand l'appeler »", () => {
    expect(cherche("facture")).toEqual([
      ...["Factures à payer", "Paiements et factures"],
      "Comptable",
      ...["Accueil en santé", "Temps et honoraires", "Coûts du cloud", "Expert PDF"],
    ]);
  });

  it("porte sur tout le catalogue, même depuis une famille ouverte", () => {
    for (const x of FAMILLES) expect(cherche("facture", x.cle)).toEqual(cherche("facture"));
    expect(new Set((metiersMontres("finance-gestion", "facture") ?? []).map((f) => familleDe(f.id))).size).toBeGreaterThan(1);
    expect(cherche("gardien", "finance-gestion")).toContain("Gardien de marque");
  });

  it("ignore les accents, les majuscules et les espaces autour", () => {
    expect(cherche("  MEDICAL ")).toEqual(["Facturation médicale", "Accueil en santé"]);
    expect(cherche("médical")).toEqual(cherche("medical"));
  });

  it("trouve une catégorie du catalogue et une famille par leur nom", () => {
    expect(cherche("jeux video")).toHaveLength(SPECIALISTES.filter((s) => s.categorie === "game-development").length);
    expect(cherche("savoirs et recherche").sort()).toEqual(noms(metiersDe("savoirs-recherche")).sort());
  });

  it("ne trouve rien, ou rend l'écran quitté une fois le champ vidé", () => {
    expect(metiersMontres(null, "zzzz introuvable")).toEqual([]);
    expect(metiersMontres(null, "   ")).toBeNull();
    expect(metiersMontres("finance-gestion", "")).toBe(metiersDe("finance-gestion"));
  });
});

describe("l'ajout", () => {
  it("pose la question de la planche, le nom en minuscule au début", () => {
    expect(questionAjout("Gardien de marque")).toBe("Ajouter gardien de marque à vos agents\u00A0?");
    expect(questionAjout("LinkedIn")).toBe("Ajouter LinkedIn à vos agents\u00A0?");
    expect(questionAjout("CV sur mesure")).toBe("Ajouter CV sur mesure à vos agents\u00A0?");
    expect(questionAjout("Instagram")).toBe("Ajouter Instagram à vos agents\u00A0?");
    expect(questionAjout("Apple Vision Pro")).toBe("Ajouter Apple Vision Pro à vos agents\u00A0?");
  });

  it("prend le nom du métier pour prénom, sauf les trois noms que la règle du prénom refuse", () => {
    const refuses = FICHES.filter((f) => !nomCommePrenom(f.nom)).map((f) => f.nom);
    expect(refuses.sort()).toEqual(["3D sur Mac", "Scènes 3D", "X (Twitter)"]);
    expect(nomCommePrenom("Rédacteur de prompts d'images")).toBe(true);
  });
});

describe("l'écran, sur « Tous »", () => {
  it("n'offre pas « Ajouter » tant que la liste des agents n'est pas lue", () => {
    const h = rendre(null);
    expect(combien(h, `>${T.ajouter}</button>`)).toBe(33);
    expect(combien(h, ` disabled=""`)).toBe(33);
    expect(h).not.toContain(T.ouvrir);
  });

  it("montre « Pour vous », puis un rayon de six métiers par famille, sans compte ni puces", () => {
    const h = rendre([]);
    expect(h).toContain(`>${T.titre}</h1>`);
    expect(h).toContain(`placeholder="${T.chercher}"`);
    expect([...h.matchAll(/<h2[^>]*>([^<]*)</g)].map((m) => m[1])).toEqual([T.pourVous, ...FAMILLES.map((x) => T.familles[x.cle])]);
    expect(combien(h, `>${T.toutVoir}</button>`)).toBe(5);
    expect(montres(h)).toEqual([...pourVous(VIDE), ...FAMILLES.flatMap((x) => rayonDe(x.cle, pourVous(VIDE)))].map((f) => f.id));
    expect(h).toContain(`aria-label="Voir la fiche\u00A0: Gardien de marque"`);
    expect(h).not.toContain(T.compte(283));
    expect(h).not.toContain("aria-pressed");
    expect(h).not.toContain(T.vide);
  });

  it("nomme chaque « Tout voir » par le titre de son rayon", () => {
    const h = rendre([]);
    const boutons = [...h.matchAll(/<button id="([^"]+)" type="button" aria-labelledby="([^" ]+) ([^" ]+)"/g)];
    expect(boutons).toHaveLength(5);
    boutons.forEach(([, id, soi, titre], i) => {
      expect(soi).toBe(id);
      expect(h).toMatch(new RegExp(`<h2 id="${titre}"[^>]*>${T.familles[FAMILLES[i]!.cle]}<`));
    });
  });

  it("met les trois « Ajouter » de « Pour vous » dans la rangée de l'icône, toujours visibles", () => {
    const h = rendre([]);
    const cartes = h.slice(h.indexOf(`>${T.pourVous}</h2>`), h.indexOf("data-rayon")).split("<li").slice(1);
    expect(cartes).toHaveLength(3);
    for (const c of cartes) {
      const classes = (balise: RegExp) => (balise.exec(c)?.[1] ?? "").split(" ");
      expect(classes(/<img[^>]*class="([^"]*)"/)).toContain("row-start-1");
      expect(classes(/<button(?![^>]*data-voir)[^>]*class="([^"]*)"/)).toContain("row-start-1");
      // Le nom et la phrase passent dessous dès que la liste a la place de trois cartes de front.
      expect(classes(/<span[^>]*class="([^"]*)"/)).toContain("@min-[720px]/liste:row-start-2");
      expect(c).not.toContain("sr-only");
    }
    // Dans une ligne, il ne paraît qu'au survol ou au focus.
    expect(combien(h, "<li")).toBe(33);
    expect(combien(h, `class="flex flex-none sr-only`)).toBe(30);
  });

  it("montre « Ouvrir » pour un spécialiste déjà dans l'équipe, « Ajouter » pour les autres", () => {
    const h = rendre(AGENTS);
    expect(montres(h).slice(0, 3)).toEqual(pourVous(new Set(["design-brand-guardian"])).map((f) => f.id));
    expect(montres(h)).toContain("design-brand-guardian");
    expect(new Set(montres(h)).size).toBe(33);
    expect(combien(h, `>${T.ouvrir}</a>`)).toBe(1);
    // « Ouvrir » mène à la conversation de cet agent, jamais à celle du clone (docs/clones-et-agents.md, lot 2).
    expect(h).toContain(`href="/clone/agents/2"`);
    expect(h).not.toContain(`href="/clone"`);
    expect(combien(h, `>${T.ajouter}</button>`)).toBe(32);
    expect(h).toContain(`aria-label="${T.ajouter} Comptable"`);
    expect(h).toContain(`aria-label="${T.ouvrir} Gardien de marque"`);
    expect(h).not.toContain(` disabled=""`);
  });
});

describe("l'écran, une famille ouverte par son adresse", () => {
  it("montre les puces, la sienne choisie, et tous ses métiers", () => {
    const h = rendreFamille([], "finance-gestion");
    expect([...h.matchAll(/<button[^>]*aria-pressed="(true|false)"[^>]*>([^<]*)</g)].map((m) => [m[2], m[1]])).toEqual([
      [T.tous, "false"],
      ...FAMILLES.map((x) => [T.familles[x.cle], String(x.cle === "finance-gestion")]),
    ]);
    expect(h).toContain(`role="group" aria-label="${T.domaines}"`);
    expect(montres(h)).toEqual(metiersDe("finance-gestion").map((f) => f.id));
    expect(h).not.toContain(T.pourVous);
    expect(h).not.toContain(T.toutVoir);
  });

  it("garde « Tous » pour une clé inconnue", () => {
    expect(rendreFamille([], "inconnue")).toBe(rendre([]));
  });
});
