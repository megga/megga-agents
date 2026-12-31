import { PathnameContext, SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { EcranMarketplace } from "@/app/clone/(logiciel)/marketplace/ecran";
import PageMarketplace from "@/app/clone/(logiciel)/marketplace/page";
import { AgentsContexte } from "@/components/clone/agents";
import { ICONES_FICHE } from "@/components/clone/icones-fiche";
import type { Portrait } from "@/lib/clone-accueil";
import type { AgentVu } from "@/lib/clone-agents";
import { auSens, domaineDe, FAMILLES, familleConnue, familleDe, FICHES, metiersDe, metiersMontres, nomCommePrenom, pourVous, professionDe, questionAjout, rayonDe } from "@/lib/clone-marketplace";
import repartition from "@/lib/clone-marketplace-familles.json";
import { CATEGORIES, SPECIALISTES, specialiste } from "@/lib/clone-specialistes";
import { TC } from "@/lib/textes-clone";

// La Marketplace (planche Marketplace) : les fiches recopiées de la planche, rattachées au catalogue, leurs cinq familles, « Pour
// vous », la recherche, la question de l'ajout, et l'écran rendu avec les agents de la coquille.

// La porte du clone, pour la page : ce que rend GET /portrait.
const porte = vi.hoisted(() => ({ portrait: async (): Promise<unknown> => null }));
vi.mock("@/lib/clone-garde", () => ({ gardeClone: async () => ({ lien: { titulaire: "t1", zone: "europe" } }) }));
vi.mock("@/lib/clone", () => ({ auClone: async (_titulaire: string, chemin: string) => (chemin === "/portrait" ? porte.portrait() : null) }));

const rien = async () => ({ ok: false as const, erreur: "" });
const CONTEXTE = { agents: null, relire: async () => {}, etatClone: null, direEtatClone: () => {}, versions: {}, fiche: null, ouvrirFiche: () => {}, fermerFiche: () => {}, creation: false, creationSpecialite: null, ouvrirCreation: () => {}, fermerCreation: () => {}, creer: rien, modifier: rien, listeVoix: null, lireVoix: async () => false, reglerVoix: rien, supprimer: rien, supprimes: new Set<number>() };
const rendre = (agents: AgentVu[] | null) => renderToStaticMarkup(createElement(AgentsContexte.Provider, { value: { ...CONTEXTE, agents } }, createElement(EcranMarketplace)));

const T = TC.marketplace;
/** L'écran à une adresse de la Marketplace (ce que porte sa requête), pour une profession. */
const rendreA = (agents: AgentVu[] | null, requete: Record<string, string>, profession: string | null = null) => {
  const ecran = createElement(AgentsContexte.Provider, { value: { ...CONTEXTE, agents } }, createElement(EcranMarketplace, { profession }));
  return renderToStaticMarkup(createElement(PathnameContext.Provider, { value: "/clone/marketplace" }, createElement(SearchParamsContext.Provider, { value: new URLSearchParams(requete) }, ecran)));
};
const combien = (h: string, morceau: string) => h.split(morceau).length - 1;
const noms = (l: readonly { nom: string }[]) => l.map((f) => f.nom);
/** Les métiers montrés, dans l'ordre de l'écran. */
const montres = (h: string) => [...h.matchAll(/data-voir="([^"]+)"/g)].map((m) => m[1] ?? "");
const VIDE = new Set<string>();

const AGENTS: AgentVu[] = [
  { id: 1, premier: true, prenom: "Zephi", specialite: null, couleur: null, image: null, pause: false, archive: false, voix: null },
  { id: 2, premier: false, prenom: "Gardien de marque", specialite: { catalogue: "design-brand-guardian", nom: "Gardien de marque" }, couleur: null, image: null, pause: false, archive: false, voix: null },
  { id: 3, premier: false, prenom: "Mimo", specialite: { libre: "Comptable" }, couleur: null, image: null, pause: false, archive: false, voix: null },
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

/** Un portrait qui dit un travail ; « accueil » : la réponse de l'onboarding ; le jour : celui où le fait a été noté. */
const portrait = (...faits: [valeur: string, source?: string, attribut?: string, jour?: string][]): Pick<Portrait, "faits"> => ({
  faits: faits.map(([valeur, source = "accueil", attribut = "métier", jour = "2026-12-01"], i) => ({ id: i + 1, attribut, valeur, source, certitude: 1, confirme: true, sensible: false, le: `${jour}T09:00:00.000Z` })),
});

describe("la profession du titulaire", () => {
  it("se reconnaît à un mot de son travail, sans accents ni majuscules", () => {
    const dits = {
      graphiste: ["Je suis graphiste indépendante", "ILLUSTRATRICE", "Je crée des logos"],
      "agent-immobilier": ["Je vends des biens immobiliers à Genève", "Agence immobilière"],
      comptable: ["Je tiens une fiduciaire", "Expert-comptable"],
      avocat: ["Avocate en droit du travail", "Juriste d'entreprise", "Notaire", "Docteure en droit"],
      medecin: ["Je suis médecin généraliste", "Ostéopathe", "Infirmière à domicile", "Cabinet dentaire : je suis dentiste", "Logopédiste à Genève", "Je fais des échographies en cabinet"],
      restaurateur: ["Je tiens un restaurant à Lyon", "Hôtelière", "Traiteur", "Cuisinière", "Chef de cuisine", "Nous cuisinons des plats du monde"],
    };
    expect(Object.keys(dits)).toEqual(repartition.professions.map((x) => x.cle));
    for (const [cle, phrases] of Object.entries(dits)) for (const x of phrases) expect(professionDe(portrait([x])), x).toBe(cle);
    // Chaque mot de la table, seul, mène à la sienne.
    for (const x of repartition.professions) for (const mot of x.mots) expect(professionDe(portrait([mot])), mot).toBe(x.cle);
  });

  it("est celle du premier mot reconnu, dans l'ordre de la phrase", () => {
    expect(professionDe(portrait(["Je fais des logos pour des restaurants"]))).toBe("graphiste");
    expect(professionDe(portrait(["Un restaurant, et un peu de design"]))).toBe("restaurateur");
    expect(professionDe(portrait(["Comptable pour des avocats et des médecins"]))).toBe("comptable");
  });

  it("reste inconnue quand rien ne la dit", () => {
    for (const x of ["Je suis fleuriste", "Cuisiniste à Genève", ""]) expect(professionDe(portrait([x]))).toBeNull();
    expect(professionDe(portrait())).toBeNull();
    expect(professionDe(portrait(["Je cherche un avocat", "accueil", "note"]))).toBeNull();
  });

  it("vient de ce qu'il a dit, jamais d'un métier lu dans un mail", () => {
    for (const source of ["accueil", "seance", "dit"]) expect(professionDe(portrait(["Avocate", source])), source).toBe("avocat");
    for (const source of ["gmail_envoyes", "gmail_recus", "clone", "ecran"]) expect(professionDe(portrait(["Avocate", source])), source).toBeNull();
    expect(professionDe(portrait(["Comptable", "gmail_recus"], ["Je tiens un hôtel", "seance"]))).toBe("restaurateur");
  });

  it("de deux métiers dits, suit le plus récent, même s'il n'est pas reconnu", () => {
    const graphiste = ["Graphiste", "dit", "métier", "2026-12-20"] as const;
    expect(professionDe(portrait([...graphiste], ["Avocate", "seance", "métier", "2027-06-20"]))).toBe("avocat");
    expect(professionDe(portrait([...graphiste], ["Avocate", "seance", "métier", "2026-06-20"]))).toBe("graphiste");
    expect(professionDe(portrait([...graphiste], ["Fleuriste", "seance", "métier", "2027-06-20"]))).toBeNull();
  });
});

describe("la page", () => {
  it("n'envoie au navigateur que la clé de la profession", async () => {
    porte.portrait = async () => portrait(["Je tiens un restaurant à Lyon"]);
    expect((await PageMarketplace()).props).toEqual({ profession: "restaurateur" });
  });

  it("s'ouvre quand même si la porte échoue, rend autre chose ou tarde plus de deux secondes", async () => {
    for (const rendu of [async () => Promise.reject(new Error("panne")), async () => null, async () => ({}), async () => ({ faits: "x" })]) {
      porte.portrait = rendu;
      expect((await PageMarketplace()).props).toEqual({ profession: null });
    }
    vi.useFakeTimers();
    try {
      porte.portrait = () => new Promise(() => {});
      const page = PageMarketplace();
      await vi.advanceTimersByTimeAsync(2_000);
      expect((await page).props).toEqual({ profession: null });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("« Pour vous »", () => {
  it("montre les trois métiers de la planche pour chaque profession, ceux du graphiste quand elle est inconnue", () => {
    const table = Object.fromEntries(repartition.professions.map((x) => [x.cle, noms(pourVous(VIDE, x.cle))]));
    expect(table).toEqual({
      graphiste: ["Propositions commerciales", "Instagram", "Prix"],
      "agent-immobilier": ["Agent immobilier", "Prospection", "Suivi des ventes"],
      comptable: ["Fiscaliste", "Temps et honoraires", "Rapports"],
      avocat: ["Accueil juridique", "Relecture de documents", "Temps et honoraires"],
      medecin: ["Accueil en santé", "Facturation médicale", "Communication en santé"],
      restaurateur: ["Accueil des clients", "Approvisionnement", "Instagram"],
    });
    for (const autre of [null, "inconnue"]) expect(noms(pourVous(VIDE, autre))).toEqual(table.graphiste);
    // Les cinq de chacune sont au catalogue.
    for (const x of repartition.professions) expect(x.specialistes.map((id) => FICHES.some((f) => f.id === id)), x.cle).toEqual(Array(5).fill(true));
  });

  it("saute un métier déjà dans l'équipe, puis complète avec les vitrines", () => {
    const cinq = repartition.professions.find((x) => x.cle === "restaurateur")!.specialistes;
    expect(noms(pourVous(new Set(cinq.slice(0, 1)), "restaurateur"))).toEqual(["Approvisionnement", "Instagram", "Suivi des dépenses"]);
    // Il n'en reste qu'un : deux de la vitrine de la première famille le suivent.
    expect(noms(pourVous(new Set(cinq.slice(0, 4)), "restaurateur"))).toEqual(["Service client", "Créateur de contenu", "Expert SEO"]);
    expect(noms(pourVous(new Set(cinq), "restaurateur"))).toEqual(["Créateur de contenu", "Expert SEO", "Stratège réseaux sociaux"]);
    expect(pourVous(new Set(FICHES.map((f) => f.id)), "restaurateur")).toEqual([]);
  });

  it("ne se répète pas dans les rayons, qui gardent six métiers", () => {
    for (const { cle } of repartition.professions) {
      const une = pourVous(VIDE, cle);
      const rayons = FAMILLES.flatMap((x) => rayonDe(x.cle, une));
      expect(rayons, cle).toHaveLength(30);
      expect(new Set([...une, ...rayons]).size, cle).toBe(33);
    }
    expect(noms(rayonDe("marketing-ventes-design", pourVous(VIDE, null)))).toEqual(["Créateur de contenu", "Expert SEO", "Stratège réseaux sociaux", "Service client", "Prospection", "Gardien de marque"]);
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
    expect(questionAjout("Gardien de marque")).toEqual(["Ajouter", "gardien de marque", "à vos agents\u00A0?"]);
    for (const nom of ["LinkedIn", "CV sur mesure", "Instagram", "Apple Vision Pro"]) expect(questionAjout(nom)[1]).toBe(nom);
  });

  it("coupe les lignes d'une fiche entre deux groupes de mots, sans changer un mot", () => {
    const nu = (t: string) => t.replaceAll("\u00A0", " ").replaceAll("\u2060", "");
    const groupes = (t: string, ou?: "fiche" | "carte" | "nom") => auSens(t, ou).split(" ").map(nu);
    expect(groupes("Organise vos achats et vos stocks")).toEqual(["Organise", "vos achats", "et vos stocks"]);
    expect(groupes("Soigne votre compte Instagram", "carte")).toEqual(["Soigne", "votre compte Instagram"]);
    expect(groupes("Rend l’émotion et l’histoire d’une scène")).toEqual(["Rend", "l’émotion", "et l’histoire", "d’une scène"]);
    // Un nom garde son adjectif.
    expect(groupes("Vise les encadrés et résultats enrichis de Google")).toEqual(["Vise", "les encadrés", "et résultats enrichis", "de Google"]);
    expect(groupes("Explique en amont l’effet fiscal de vos décisions")).toEqual(["Explique", "en amont", "l’effet fiscal", "de vos décisions"]);
    // Un signe double et un guillemet restent avec leur mot, un mot composé avec sa fin.
    expect(groupes("Rend un verdict net : prêt ou à reprendre")).toEqual(["Rend", "un verdict net :", "prêt", "ou à reprendre"]);
    expect(auSens("Vos rendez-vous")).toBe("Vos\u00A0rendez-\u2060vous");
    // Une suite trop longue pour la place se coupe.
    expect(groupes("Décrit une architecture professionnelle")).toEqual(["Décrit", "une architecture professionnelle"]);
    expect(groupes("Décrit une architecture professionnelle", "carte")).toEqual(["Décrit", "une architecture", "professionnelle"]);
    expect(groupes("Propositions commerciales", "nom")).toEqual(["Propositions", "commerciales"]);
    // Tout le catalogue : aucun mot changé, aucun signe en tête de ligne, et aucun groupe plus long que sa place (il casserait un mot).
    const cartes = new Set([...repartition.professions.flatMap((x) => x.specialistes), ...repartition.familles.flatMap((x) => x.vitrine)]);
    const long = (t: string, ou: "fiche" | "carte" | "nom") => Math.max(...groupes(t, ou).map((g) => g.length));
    for (const f of FICHES) {
      const lignes = [...f.fait.map((x) => x.texte), ...f.quand];
      for (const t of [f.nom, f.phrase, ...lignes]) {
        expect(nu(auSens(t))).toBe(nu(t));
        expect(auSens(t)).not.toMatch(/ [:;?!»]|« /);
      }
      for (const t of lignes) expect(long(t, "fiche")).toBeLessThanOrEqual(32);
      expect(long(f.nom, "nom")).toBeLessThanOrEqual(18);
      if (cartes.has(f.id)) expect(long(f.phrase, "carte")).toBeLessThanOrEqual(22);
    }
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
    expect([...h.matchAll(/<h2[^>]*>([^<]*)</g)].map((m) => m[1])).toEqual([T.pourVous, ...FAMILLES.map((x) => auSens(T.familles[x.cle]!))]);
    expect(combien(h, `>${T.toutVoir}</button>`)).toBe(5);
    const une = pourVous(VIDE, null);
    expect(montres(h)).toEqual([...une, ...FAMILLES.flatMap((x) => rayonDe(x.cle, une))].map((f) => f.id));
    expect(h).toContain(`aria-label="Voir la fiche\u00A0: Gardien de marque"`);
    expect(h).not.toContain(T.compte(283));
    expect(h).not.toContain("aria-pressed");
    expect(h).not.toContain(T.vide);
  });

  it("choisit « Pour vous » d'après la profession du titulaire", () => {
    expect(montres(rendreA([], {}, "restaurateur")).slice(0, 3)).toEqual(pourVous(VIDE, "restaurateur").map((f) => f.id));
  });

  it("nomme chaque « Tout voir » par le titre de son rayon", () => {
    const h = rendre([]);
    const boutons = [...h.matchAll(/<button id="([^"]+)" type="button" aria-labelledby="([^" ]+) ([^" ]+)"/g)];
    expect(boutons).toHaveLength(5);
    boutons.forEach(([, id, soi, titre], i) => {
      expect(soi).toBe(id);
      expect(h).toMatch(new RegExp(`<h2 id="${titre}"[^>]*>${auSens(T.familles[FAMILLES[i]!.cle]!)}<`));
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
    expect(montres(h).slice(0, 3)).toEqual(pourVous(new Set(["design-brand-guardian"]), null).map((f) => f.id));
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
    const h = rendreA([], { famille: "finance-gestion" });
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
    expect(rendreA([], { famille: "inconnue" })).toBe(rendre([]));
  });
});

describe("l'écran, une fiche ouverte par son adresse", () => {
  /** Le métier dont la fiche est ouverte : sa ligne est marquée. */
  const choisis = (h: string) => [...h.matchAll(/<li data-on=""[^>]*><button[^>]*data-voir="([^"]+)"/g)].map((m) => m[1]);

  it("choisit sa ligne, sur « Tous » ou dans une famille", () => {
    expect(choisis(rendreA([], { fiche: "finance-tax-strategist" }))).toEqual(["finance-tax-strategist"]);
    const h = rendreA([], { famille: "finance-gestion", fiche: "finance-tax-strategist" });
    expect(choisis(h)).toEqual(["finance-tax-strategist"]);
    expect(montres(h)).toEqual(metiersDe("finance-gestion").map((f) => f.id));
  });

  it("montre la liste pour un identifiant inconnu", () => {
    for (const fiche of ["inconnue", "", "constructor"]) expect(rendreA([], { fiche })).toBe(rendre([]));
  });
});
