// La Marketplace (toile « Logiciel du clone », planche Marketplace) : les 283 spécialistes du catalogue, avec les textes de leur
// fiche recopiés de la planche (le nom, la phrase, l'accroche, « Ce qu'il fait pour vous », « Sa méthode », « Quand
// l'appeler »). La planche ne porte pas d'identifiant : chaque fiche est rattachée au catalogue de la console par son icône,
// propre à chaque spécialiste. Les noms et les phrases de la planche Marketplace diffèrent par endroits de ceux de la planche
// Nouveau (clone-specialistes.json) : chaque écran garde ceux de sa planche. L'ordre est celui de la planche.

import table from "./clone-marketplace.json";
import { PRENOM_CLONE, prenomNormal } from "./clone-premiers-pas";
import { CATEGORIES, specialiste } from "./clone-specialistes";

export type FaitFiche = { texte: string; icone: string | null };
export type FicheMarketplace = { id: string; nom: string; phrase: string; accroche: string; fait: FaitFiche[]; methode: string[]; quand: string[] };

export const FICHES: readonly FicheMarketplace[] = table.fiches;
/** « Pour vous » : les trois spécialistes en grand, au-dessus de la grille (la planche). */
export const POUR_VOUS: readonly string[] = table.pourVous;

const PAR_ID = new Map(FICHES.map((f) => [f.id, f]));
export const ficheDe = (id: string): FicheMarketplace | undefined => PAR_ID.get(id);

/** La catégorie d'un spécialiste (son domaine) : son identifiant, celui des puces. */
export const domaineDe = (id: string): string => specialiste(id)?.categorie ?? "";
/** Le nom de son domaine, en français. */
export const nomDomaine = (k: string): string => CATEGORIES[k]?.nom ?? "";
/** La couleur de son domaine. */
export const couleurDomaine = (k: string): string => CATEGORIES[k]?.couleur ?? "#7A4FD6";
/** Les domaines, dans l'ordre des puces (celui du catalogue). */
export const DOMAINES: readonly string[] = Object.keys(CATEGORIES);

/**
 * Les fiches montrées, comme la planche : celles du domaine choisi (« tous » : toutes), puis celles dont le nom, la phrase ou
 * le nom du domaine contient ce qui est tapé, sans les majuscules.
 */
export function fichesVisibles(domaine: string, q: string): FicheMarketplace[] {
  const t = q.trim().toLowerCase();
  return FICHES.filter((f) => {
    const k = domaineDe(f.id);
    if (domaine !== "tous" && k !== domaine) return false;
    return !t || f.nom.toLowerCase().includes(t) || f.phrase.toLowerCase().includes(t) || nomDomaine(k).toLowerCase().includes(t);
  });
}

/** Les premiers mots du catalogue qui sont des noms propres : la question garde leur majuscule. */
const NOMS_PROPRES = new Set(["Apple", "Instagram", "Reddit", "X", "Xiaohongshu"]);

/**
 * La question de la confirmation (la planche) : « Ajouter gardien de marque à vos agents ? » (la planche écrit « à votre équipe » ; un seul mot, « agent », docs/clones-et-agents.md, règle 2). La planche met la première
 * lettre en minuscule ; un nom propre (« Instagram ») ou un premier mot qui porte une autre majuscule (« LinkedIn », « CV »)
 * garde la sienne.
 */
export function questionAjout(nom: string): string {
  const premier = nom.split(/\s/)[0] ?? "";
  const garder = NOMS_PROPRES.has(premier) || /\p{Lu}/u.test(premier.slice(1));
  return `Ajouter ${garder ? nom : nom.charAt(0).toLowerCase() + nom.slice(1)} à vos agents\u00A0?`;
}

/**
 * Le nom du spécialiste peut-il être le prénom de l'agent ajouté ? La règle du prénom (PRENOM_CLONE, celle de la porte) : une
 * lettre d'abord, puis des lettres, des espaces, l'apostrophe ou le trait d'union, 40 caractères au plus. Trois noms de la planche ne
 * la suivent pas (« X (Twitter) », « Scènes 3D », « 3D sur Mac ») : « Ajouter » ouvre alors « Nouvel agent », la spécialité
 * déjà choisie, pour qu'un prénom soit écrit.
 */
export const nomCommePrenom = (nom: string): boolean => PRENOM_CLONE.test(prenomNormal(nom));
