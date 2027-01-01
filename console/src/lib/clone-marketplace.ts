// La Marketplace (toile « Logiciel du clone », planche Marketplace) : les 283 spécialistes du catalogue, avec les textes de leur
// fiche recopiés de la planche (le nom, la phrase, l'accroche, « Ce qu'il fait pour vous », « Sa méthode », « Quand
// l'appeler »). La planche ne porte pas d'identifiant : chaque fiche est rattachée au catalogue de la console par son icône,
// propre à chaque spécialiste. Les noms et les phrases de la planche Marketplace diffèrent par endroits de ceux de la planche
// Nouveau (clone-specialistes.json) : chaque écran garde ceux de sa planche. L'ordre est celui de la planche.
//
// L'écran les range en cinq familles (29.12.2026), réparties dans clone-marketplace-familles.json. Leur catégorie du catalogue
// ne change pas : la recherche du logiciel et l'onboarding s'en servent.

import table from "./clone-marketplace.json";
import repartition from "./clone-marketplace-familles.json";
import type { Portrait } from "./clone-accueil";
import { PRENOM_CLONE, prenomNormal } from "./clone-premiers-pas";
import { CATEGORIES, plat, specialiste } from "./clone-specialistes";
import { TC } from "./textes-clone";

export type FaitFiche = { texte: string; icone: string | null };
export type FicheMarketplace = { id: string; nom: string; phrase: string; accroche: string; fait: FaitFiche[]; methode: string[]; quand: string[] };

export const FICHES: readonly FicheMarketplace[] = table.fiches;

const PAR_ID = new Map(FICHES.map((f) => [f.id, f]));
export const ficheDe = (id: string): FicheMarketplace | undefined => PAR_ID.get(id);

/** La catégorie d'un spécialiste au catalogue (son domaine) : son identifiant. */
export const domaineDe = (id: string): string => specialiste(id)?.categorie ?? "";
/** Le nom de son domaine, en français. */
export const nomDomaine = (k: string): string => CATEGORIES[k]?.nom ?? "";
/** La couleur de son domaine. */
export const couleurDomaine = (k: string): string => CATEGORIES[k]?.couleur ?? "#7A4FD6";

/**
 * Une famille : la clé de son adresse (son nom est dans TC.marketplace.familles), les catégories qui y vont, les métiers qui la
 * rejoignent quelle que soit la leur, et ceux qui viennent en tête, dans l'ordre.
 */
type Famille = { cle: string; categories: string[]; exceptions: string[]; vitrine: string[] };
export const FAMILLES: readonly Famille[] = repartition.familles;

/** La famille lue dans l'adresse ; une clé inconnue n'en ouvre aucune. */
export const familleConnue = (cle: string | null | undefined): string | null => FAMILLES.find((x) => x.cle === cle)?.cle ?? null;

const FAMILLE_DE = new Map(
  FICHES.map((f) => [f.id, (FAMILLES.find((x) => x.exceptions.includes(f.id)) ?? FAMILLES.find((x) => x.categories.includes(domaineDe(f.id))))?.cle ?? ""]),
);
/** La famille d'un métier : sa clé. */
export const familleDe = (id: string): string => FAMILLE_DE.get(id) ?? "";
/** Le nom de sa famille. */
export const nomFamille = (id: string): string => TC.marketplace.familles[familleDe(id)] ?? "";

const fiches = (ids: readonly string[]) => ids.flatMap((id) => ficheDe(id) ?? []);
const FR = new Intl.Collator("fr");
const METIERS = new Map(
  FAMILLES.map((x) => [x.cle, [...fiches(x.vitrine), ...FICHES.filter((f) => familleDe(f.id) === x.cle && !x.vitrine.includes(f.id)).sort((a, b) => FR.compare(a.nom, b.nom))]]),
);
/** Les métiers d'une famille : sa vitrine, puis les autres par ordre alphabétique. */
export const metiersDe = (cle: string): readonly FicheMarketplace[] => METIERS.get(cle) ?? [];

/**
 * Ce que fait le titulaire (la planche, METIER et MOTS) : sa clé, les mots qui le disent, à plat, et les spécialistes qui lui
 * vont, dans l'ordre. La première vaut quand rien ne le dit.
 */
type Profession = { cle: string; mots: string[]; specialistes: string[] };
const PROFESSIONS: readonly Profession[] = repartition.professions;

/**
 * La profession que dit son portrait : le premier mot reconnu dans le travail qu'il a décrit à l'onboarding (« accueil ») ou
 * dans Apprendre (« seance »), ou qu'il a corrigé ou confirmé depuis (« dit »). De deux métiers, le plus récent, comme pour son
 * clone ; un métier seulement lu dans un mail ne compte pas.
 */
export function professionDe({ faits }: Pick<Portrait, "faits">): string | null {
  const dits = faits.filter((f) => f.attribut === "métier" && ["accueil", "seance", "dit"].includes(f.source));
  const travail = plat(dits.sort((a, b) => b.le.localeCompare(a.le))[0]?.valeur ?? "");
  const lues = PROFESSIONS.flatMap((x) => x.mots.map((mot) => ({ cle: x.cle, mot, ou: travail.indexOf(mot) }))).filter((x) => x.ou >= 0);
  // Au même endroit, le mot le plus long : « logopédiste » ne dit pas « logo ».
  return lues.sort((a, b) => a.ou - b.ou || b.mot.length - a.mot.length)[0]?.cle ?? null;
}

/** « Pour vous » : les spécialistes de sa profession, puis les vitrines ; les trois premiers qui ne sont pas encore dans l'équipe. */
export const pourVous = (pris: { has(id: string): boolean }, profession: string | null): FicheMarketplace[] => {
  const { specialistes } = PROFESSIONS.find((x) => x.cle === profession) ?? PROFESSIONS[0];
  return fiches([...new Set([...specialistes, ...FAMILLES.flatMap((x) => x.vitrine)])]).filter((f) => !pris.has(f.id)).slice(0, 3);
};

/** Un rayon : les six premiers métiers d'une famille, sans ceux que « Pour vous » montre déjà. */
export const rayonDe = (cle: string, sauf: readonly FicheMarketplace[]): FicheMarketplace[] => metiersDe(cle).filter((f) => !sauf.includes(f)).slice(0, 6);

/** Ce que la recherche lit de chaque métier, à plat et dans l'ordre où elle le cherche ; préparé à la première recherche. */
let lus: string[][] | null = null;
const aLire = () => (lus ??= FICHES.map((f) => [f.nom, [f.phrase, nomDomaine(domaineDe(f.id)), nomFamille(f.id)].join("\n"), f.quand.join("\n")].map(plat)));

/**
 * Les métiers trouvés dans tout le catalogue, sans accents ni majuscules : le nom d'abord, puis la phrase, la catégorie ou la
 * famille, puis « Quand l'appeler ».
 */
function chercherMetiers(q: string): FicheMarketplace[] {
  const t = plat(q.trim());
  const rangs = aLire().map((textes) => textes.findIndex((x) => x.includes(t)));
  return [0, 1, 2].flatMap((rang) => FICHES.filter((_, i) => rangs[i] === rang));
}

/** Ce que montre la liste : une recherche porte toujours sur les 283, même depuis une famille ; null : « Tous » et ses rayons. */
export const metiersMontres = (famille: string | null, q: string): readonly FicheMarketplace[] | null => (q.trim() ? chercherMetiers(q) : famille ? metiersDe(famille) : null);

/** Les petits mots vont avec celui qui les suit : une ligne ne finit pas sur eux. */
const PETITS_MOTS = new Set(
  (
    "à après au aux avant avec ce ces cette chaque chez comme comment d'un d'une dans de depuis des deux dont du dès en entre est et " +
    "hors il jusqu'à jusqu'au jusqu'aux la le les leur leurs mais malgré ne ni nos notre ou où par plusieurs pour puis qu'il quand " +
    "que quel quelle quelles quelques quels qui quoi sa sans se selon ses si son sont sous sur tous tout toute toutes trois un une " +
    "vers via vos votre vous"
  ).split(" "),
);
const petit = (mot: string): boolean => PETITS_MOTS.has(mot.toLowerCase().replace("’", "'"));
/** Un groupe qui s'ouvre sur un petit mot, une élision (« l’effet ») ou une parenthèse : la ligne peut se couper avant lui. */
const souvre = (groupe: string): boolean => petit(groupe.split("\u00A0", 1)[0]!) || /^(?:qu|[cdjlmnst])['’]|^[(«]/i.test(groupe);

/** Ce qu'une ligne garde d'un seul tenant, en caractères, sur l'écran le plus étroit : une ligne de la fiche, la phrase d'une carte, un nom. */
const SUITES = { fiche: 32, carte: 22, nom: 18 };

/**
 * Le même texte, dont les lignes se coupent entre deux groupes de mots : « Vise les encadrés / et résultats enrichis de Google ».
 * Restent ensemble un signe double (« : », « ? ») ou un guillemet et son mot, les deux moitiés d'un mot composé, un petit mot et
 * celui qui le suit, puis les mots pleins qui se suivent (un nom et son adjectif), tant que leur suite tient à cet endroit.
 */
export function auSens(texte: string, ou: keyof typeof SUITES = "fiche"): string {
  const signes = texte.replace(/ (?=[:;?!»])/g, "\u00A0").replace(/« /g, "«\u00A0").replace(/-(?=\p{L})/gu, "-\u2060");
  const unites = signes.replace(/(\S+) /g, (_, mot: string) => mot + (petit(mot) ? "\u00A0" : " ")).split(" ");
  // De droite à gauche : l'adjectif rejoint son nom avant que le nom rejoigne son verbe.
  return unites.reduceRight((suite, unite) => {
    const groupe = suite.split(" ", 1)[0]!;
    const libre = souvre(groupe) || /[,;:.!?…)]$/.test(unite) || `${unite} ${groupe}`.replaceAll("\u2060", "").length > SUITES[ou];
    return `${unite}${libre ? " " : "\u00A0"}${suite}`;
  });
}

/** Les premiers mots du catalogue qui sont des noms propres : la question garde leur majuscule. */
const NOMS_PROPRES = new Set(["Apple", "Instagram", "Reddit", "X", "Xiaohongshu"]);

/**
 * La question de la confirmation (la planche) : « Ajouter gardien de marque à vos agents ? » (la planche écrit « à votre équipe » ; un seul mot, « agent », docs/clones-et-agents.md, règle 2). La planche met la première
 * lettre en minuscule ; un nom propre (« Instagram ») ou un premier mot qui porte une autre majuscule (« LinkedIn », « CV »)
 * garde la sienne. En trois morceaux : trop longue pour une ligne, elle se coupe avant ou après le nom.
 */
export function questionAjout(nom: string): [geste: string, metier: string, suite: string] {
  const premier = nom.split(/\s/)[0] ?? "";
  const garder = NOMS_PROPRES.has(premier) || /\p{Lu}/u.test(premier.slice(1));
  return ["Ajouter", garder ? nom : nom.charAt(0).toLowerCase() + nom.slice(1), "à vos agents\u00A0?"];
}

/**
 * Le nom du spécialiste peut-il être le prénom de l'agent ajouté ? La règle du prénom (PRENOM_CLONE, celle de la porte) : une
 * lettre d'abord, puis des lettres, des espaces, l'apostrophe ou le trait d'union, 40 caractères au plus. Trois noms de la planche ne
 * la suivent pas (« X (Twitter) », « Scènes 3D », « 3D sur Mac ») : « Ajouter » ouvre alors « Nouvel agent », la spécialité
 * déjà choisie, pour qu'un prénom soit écrit.
 */
export const nomCommePrenom = (nom: string): boolean => PRENOM_CLONE.test(prenomNormal(nom));
