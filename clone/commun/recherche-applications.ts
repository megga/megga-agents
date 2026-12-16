// La recherche d'une application par son nom (docs/clone-agent/27-applications-a-cle.md, « La recherche par nom ») : le
// modèle donne l'application telle que le titulaire la nomme (« Bexio », « Google Sheets », « monday.com ») ou son id, et
// la recherche rend l'application et sa voie. D'abord le catalogue des serveurs MCP, puis les applications à clé offertes
// au titulaire, puis la copie du catalogue des applications à bouton du fournisseur de connexions. La recherche en direct
// chez lui vient après, dans l'instance (titulaire/tiers.ts) ; elle repasse ici pour comparer ses réponses.
//
// Une fonction pure : aucun appel réseau, rien de gardé. Le texte du modèle n'est jamais rendu tel quel.

import type { ApplicationCle } from "./applications";
import copie from "./applications-bouton.json";
import { LOGO_DE, type ServeurCatalogue } from "./tiers";

/** Une application à bouton : son nom court chez le fournisseur de connexions, son nom, son logo quand il est connu. */
export interface ApplicationBouton {
  slug: string;
  nom: string;
  logo?: string;
}

/** Le nom court d'une application à bouton (le même motif que le relais). */
export const SLUG = /^(?=.{1,40}$)[a-z0-9]+(?:_[a-z0-9]+)*$/;

/**
 * La copie du catalogue des applications à bouton, gardée dans le dépôt (commun/applications-bouton.json), refaite par
 * outils/catalogue-applications.mjs. Seulement celles dont le fournisseur gère la connexion : chacune se branche par bouton.
 */
export const APPLICATIONS_BOUTON: ApplicationBouton[] = ((copie as { applications: unknown }).applications as unknown[])
  .filter((x): x is [string, string] => Array.isArray(x) && typeof x[0] === "string" && SLUG.test(x[0]) && typeof x[1] === "string" && x[1].length > 0 && x[1].length <= 80)
  .map(([slug, nom]) => ({ slug, nom }));

/** Ce que la recherche rend. */
export type Trouvee =
  | { voie: "catalogue"; serveur: ServeurCatalogue }
  | { voie: "cle"; application: ApplicationCle }
  | { voie: "bouton"; application: ApplicationBouton }
  /** Une boîte mail ou un agenda : connectés en direct par le titulaire, jamais par une carte. */
  | { voie: "directe" }
  /** Plusieurs à égalité : aucune carte ; le modèle demande au titulaire, avec ces choix (« Nom (id) »). */
  | { voie: "choix"; choix: string[] }
  | { voie: "aucune" };

export interface Sources {
  catalogue: ServeurCatalogue[];
  /** Les applications à clé offertes à ce titulaire (vide si la voie lui est fermée). */
  cles: readonly ApplicationCle[];
  /** Les applications à bouton, ou null quand la voie est fermée à ce titulaire. */
  bouton: ApplicationBouton[] | null;
}

/** Le plus long texte lu ; au-delà, rien n'est cherché. */
export const LONGUEUR_MAX = 60;
/** Ce qu'un nom d'application peut contenir : lettres, chiffres, espaces, « . », « _ », « - », « & », « + », « ' ». */
const PERMIS = /^[\p{L}\p{N} ._&+'-]+$/u;
const CHOIX_MAX = 5;

/** La forme comparée : minuscules, sans accents, sans espaces, points, tirets ni « _ ». */
export const normaliser = (t: string) =>
  t
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[\s._-]+/g, "");

/** Le nom sans son domaine final : « monday.com » devient « monday », « Cal.com » devient « Cal ». */
const sansDomaine = (t: string) => t.trim().replace(/(?<=.)\.(com|io|ai|app|so|co|net|org|dev|me|cc|us)$/i, "");

/** Les boîtes mail et les agendas, sous leur forme comparée : par leur nom court comme par leur nom. */
// En français, anglais, allemand et italien : le titulaire les nomme dans sa langue.
const DIRECTS = new Set([
  "gmail", "googlemail",
  "googlecalendar", "googleagenda", "agendagoogle", "googlekalender", "googlecalendario", "calendariogoogle",
  "outlook", "microsoftoutlook", "outlookcalendar", "outlookagenda", "outlookkalender", "outlookcalendario",
]);
export const estDirecte = (t: string) => DIRECTS.has(normaliser(t)) || DIRECTS.has(normaliser(sansDomaine(t)));

/** Un candidat : ce qu'il rend, ses ids exacts, ses formes comparées fortes et faibles, et comment il se nomme au modèle. */
interface Candidat {
  trouvee: Trouvee;
  ids: string[];
  fortes: Set<string>;
  faibles: Set<string>;
  choix: string;
}

function candidat(trouvee: Trouvee, ids: string[], noms: string[], choix: string): Candidat {
  const fortes = new Set(noms.map(normaliser).filter(Boolean));
  const faibles = new Set([...fortes, ...noms.map((n) => normaliser(sansDomaine(n))).filter(Boolean)]);
  return { trouvee, ids, fortes, faibles, choix };
}

const propre = (t: string) => t.replace(/[\p{Cc}\p{Cf}]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60);

/** Ce que le modèle demande : le texte relu (`brut`), sans préfixe d'id (`nu`), et ce préfixe : « k » (clé) ou « c » (bouton). */
export interface Demande {
  brut: string;
  nu: string;
  prefixe: "k" | "c" | null;
}

/**
 * Le texte du modèle, débarrassé d'une parenthèse finale (« Zoho CRM (EU) », « Bexio (bexio) », la forme des choix rendus
 * au modèle) et d'un préfixe d'id (« c- », « k- ») : null s'il est vide, trop long ou d'une forme inconnue.
 */
export function demande(texte: unknown): Demande | null {
  if (typeof texte !== "string" || texte.length > LONGUEUR_MAX) return null;
  const brut = texte
    .trim()
    .replace(/\s*\([^()]*\)$/, "")
    .trim()
    .toLowerCase();
  if (!brut || !PERMIS.test(brut)) return null;
  const p = /^([ck])-(?=.)/.exec(brut);
  const nu = p ? brut.slice(2) : brut;
  return normaliser(nu) ? { brut, nu, prefixe: p ? (p[1] as "k" | "c") : null } : null;
}

/** Ce qu'un nom d'application peut être, pour la recherche en direct : trois mots au plus, 40 caractères au plus. */
const MOTS_MAX = 3;
const RECHERCHE_MAX = 40;

/**
 * Le texte à envoyer à la recherche en direct du fournisseur de connexions : la demande relue, sans domaine final, et
 * seulement si elle a la tête d'un nom d'application (trois mots au plus, 40 caractères au plus, ni « @ », ni suite de trois
 * chiffres ou plus, qui ferait sortir un numéro, une adresse ou une phrase du titulaire). Sinon null : rien ne part. Une
 * demande « k- » (une application à clé) non plus : la recherche en direct ne connaît que les applications à bouton.
 */
export function texteDeRecherche(d: Demande): string | null {
  if (d.prefixe === "k") return null;
  const t = sansDomaine(d.nu).replace(/\s+/g, " ").trim();
  if (!t || t.length > RECHERCHE_MAX || t.includes("@") || /\d{3,}/.test(t) || t.split(" ").length > MOTS_MAX) return null;
  return t;
}

/**
 * L'application que le modèle demande, et sa voie. Trois passes : l'id exact, puis le nom sous sa forme comparée, puis le
 * nom sans son domaine final. À chaque passe, le catalogue d'abord, les applications à clé ensuite, les applications à
 * bouton enfin : la première source qui répond l'emporte. Plusieurs réponses dans la même source : un choix, aucune carte.
 */
export function chercherApplication(texte: unknown, s: Sources): Trouvee {
  const d = demande(texte);
  if (!d) return { voie: "aucune" };
  if (estDirecte(d.nu)) return { voie: "directe" };
  // Une application à bouton déjà portée par le catalogue n'a jamais une seconde connexion ; une boîte mail non plus.
  const portees = new Set(s.catalogue.flatMap((c) => [c.id, LOGO_DE[c.id]].filter((x): x is string => !!x)).map(normaliser));
  const sources: Candidat[][] = [
    s.catalogue.map((c) => candidat({ voie: "catalogue", serveur: c }, [c.id, ...(LOGO_DE[c.id] ? [LOGO_DE[c.id]] : [])], [c.id, c.nom, ...(LOGO_DE[c.id] ? [LOGO_DE[c.id]] : [])], `${propre(c.nom)} (${c.id})`)),
    s.cles.map((a) => candidat({ voie: "cle", application: a }, [a.id, `k-${a.id}`], [a.id, a.nom], `${propre(a.nom)} (k-${a.id})`)),
    (s.bouton ?? [])
      .filter((a) => SLUG.test(a.slug) && !portees.has(normaliser(a.slug)) && !estDirecte(a.slug) && !estDirecte(a.nom))
      .map((a) => candidat({ voie: "bouton", application: a }, [a.slug, `c-${a.slug}`], [a.slug, a.nom], `${propre(a.nom) || a.slug} (${a.slug})`)),
  ];
  // Un préfixe d'id choisit sa voie : « k- » jamais une application à bouton, « c- » jamais une application à clé. Le
  // catalogue passe toujours d'abord : il porte déjà les applications des deux voies qu'il connaît.
  if (d.prefixe === "k") sources[2] = [];
  if (d.prefixe === "c") sources[1] = [];
  const forte = normaliser(d.nu);
  const faible = normaliser(sansDomaine(d.nu));
  const passes: ((c: Candidat) => boolean)[] = [
    (c) => c.ids.includes(d.brut) || c.ids.includes(d.nu),
    (c) => c.fortes.has(forte),
    (c) => c.faibles.has(forte) || c.faibles.has(faible),
  ];
  for (const passe of passes)
    for (const source of sources) {
      const l = source.filter(passe);
      if (l.length === 1) return l[0].trouvee;
      if (l.length > 1) return { voie: "choix", choix: [...new Set(l.map((c) => c.choix))].slice(0, CHOIX_MAX) };
    }
  return { voie: "aucune" };
}
