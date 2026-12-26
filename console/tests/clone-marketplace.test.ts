import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EcranMarketplace } from "@/app/clone/(logiciel)/marketplace/ecran";
import { AgentsContexte } from "@/components/clone/agents";
import { ICONES_FICHE } from "@/components/clone/icones-fiche";
import type { AgentVu } from "@/lib/clone-agents";
import { DOMAINES, domaineDe, FICHES, ficheDe, fichesVisibles, nomCommePrenom, POUR_VOUS, questionAjout } from "@/lib/clone-marketplace";
import { CATEGORIES, SPECIALISTES, specialiste } from "@/lib/clone-specialistes";
import { TC } from "@/lib/textes-clone";

// La Marketplace (planche Marketplace) : les fiches recopiées de la planche, rattachées au catalogue, le filtre de la planche,
// la question de l'ajout, et l'écran rendu avec les agents de la coquille.

const rien = async () => ({ ok: false as const, erreur: "" });
const CONTEXTE = { agents: null, relire: async () => {}, etatClone: null, direEtatClone: () => {}, versions: {}, fiche: null, ouvrirFiche: () => {}, fermerFiche: () => {}, creation: false, creationSpecialite: null, ouvrirCreation: () => {}, fermerCreation: () => {}, creer: rien, modifier: rien, supprimer: rien, supprimes: new Set<number>() };
const rendre = (agents: AgentVu[] | null) => renderToStaticMarkup(createElement(AgentsContexte.Provider, { value: { ...CONTEXTE, agents } }, createElement(EcranMarketplace)));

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
    expect(new Set(FICHES.map((f) => f.nom)).size).toBe(283);
  });

  it("met en avant les trois spécialistes de la planche", () => {
    expect(POUR_VOUS.map((id) => ficheDe(id)?.nom)).toEqual(["Gardien de marque", "Créateur de contenu", "Comptable"]);
  });

  it("garde les domaines du catalogue, dans son ordre", () => {
    expect(DOMAINES).toEqual(Object.keys(CATEGORIES));
    expect(DOMAINES).toHaveLength(18);
    for (const f of FICHES) expect(domaineDe(f.id), f.id).toBe(specialiste(f.id)?.categorie);
  });
});

describe("le filtre de la planche", () => {
  it("montre tout sans domaine ni recherche", () => {
    expect(fichesVisibles("tous", "")).toHaveLength(283);
    expect(fichesVisibles("tous", "   ")).toHaveLength(283);
  });

  it("garde un domaine", () => {
    const l = fichesVisibles("finance", "");
    expect(l.length).toBeGreaterThan(0);
    expect(l.every((f) => domaineDe(f.id) === "finance")).toBe(true);
  });

  it("cherche dans le nom, la phrase et le nom du domaine, sans les majuscules", () => {
    expect(fichesVisibles("tous", "GARDIEN").map((f) => f.nom)).toContain("Gardien de marque");
    const g = ficheDe("design-brand-guardian");
    expect(fichesVisibles("tous", g!.phrase.slice(5, 20)).map((f) => f.id)).toContain("design-brand-guardian");
    expect(fichesVisibles("tous", "jeux vidéo").length).toBe(fichesVisibles("game-development", "").length);
    expect(fichesVisibles("tous", "zzzz introuvable")).toEqual([]);
    expect(fichesVisibles("finance", "gardien")).toEqual([]);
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

describe("l'écran", () => {
  it("n'offre pas « Ajouter » tant que la liste des agents n'est pas lue", () => {
    const h = rendre(null);
    expect(h.split(` disabled=""`).length - 1).toBe(283);
    expect(h).not.toContain(TC.marketplace.ouvrir);
  });

  it("dit le titre, le compte, la recherche, les puces, « Pour vous » et la grille", () => {
    const h = rendre([]);
    expect(h).toContain(`>${TC.marketplace.titre}</h1>`);
    expect(h).toContain("283 agents");
    expect(h).toContain(`placeholder="${TC.marketplace.chercher}"`);
    expect(h).toContain(`aria-label="${TC.marketplace.domaines}"`);
    expect(h).toContain(`aria-pressed="true"`);
    expect(h).not.toContain(`role="tab"`);
    expect(h).toContain(TC.marketplace.pourVous);
    expect(h).toContain(TC.marketplace.tousAgents);
    // « Pour vous » ne se répète pas dans la grille : chaque nom une fois.
    expect(h.split(">Gardien de marque</b>").length - 1).toBe(1);
    expect(h).toContain(`aria-label="Voir la fiche\u00A0: Gardien de marque"`);
    expect(h).not.toContain(TC.marketplace.ouvrir);
    expect(h).not.toContain(TC.marketplace.vide);
  });

  it("montre « Ouvrir » pour un spécialiste déjà dans l'équipe, « Ajouter » pour les autres", () => {
    const agents: AgentVu[] = [
      { id: 1, premier: true, prenom: "Zephi", specialite: null, couleur: null, image: null, pause: false, archive: false },
      { id: 2, premier: false, prenom: "Gardien de marque", specialite: { catalogue: "design-brand-guardian", nom: "Gardien de marque" }, couleur: null, image: null, pause: false, archive: false },
      { id: 3, premier: false, prenom: "Mimo", specialite: { libre: "Comptable" }, couleur: null, image: null, pause: false, archive: false },
    ];
    const h = rendre(agents);
    expect(h.split(`>${TC.marketplace.ouvrir}</a>`).length - 1).toBe(1);
    // « Ouvrir » mène à la conversation de cet agent, jamais à celle du clone (docs/clones-et-agents.md, lot 2).
    expect(h).toContain(`href="/clone/agents/2"`);
    expect(h).not.toContain(`href="/clone"`);
    expect(h.split(`>${TC.marketplace.ajouter}</button>`).length - 1).toBe(282);
    expect(h).toContain(`aria-label="${TC.marketplace.ajouter} Comptable"`);
    expect(h).toContain(`aria-label="${TC.marketplace.ouvrir} Gardien de marque"`);
    expect(h).not.toContain(` disabled=""`);
  });
});
