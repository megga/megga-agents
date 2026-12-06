// Les sections de la barre de la console (sectionsRail, dans acces.ts, les borne aux droits du membre) et l'adresse qui s'y
// allume : des fonctions pures, sans rien du serveur : la barre et la recherche les suivent aussi dans le navigateur.

export type Section = "entreprises" | "clones" | "vue" | "sante" | "argent" | "journal" | "equipe" | "reglages";
/** Le groupe d'une section dans la barre (toile, K-Rail) : « Clients », « MEGGA » ; les Réglages sont en bas, sans groupe. */
export type Groupe = "clients" | "megga" | null;
export type PageSection = { href: string; texte: string };
export type EntreeSection = { section: Section; groupe: Groupe; href: string; texte: string; pages: PageSection[]; autres?: string[] };

/** La page d'une section qui couvre une adresse : /admin seule pour la vue d'ensemble, sinon l'adresse et ses sous-pages. */
const couvre = (href: string, chemin: string) => (href === "/admin" ? chemin === href : chemin === href || chemin.startsWith(href + "/"));

/** La section d'une adresse de l'admin parmi celles du membre ; null hors de l'admin ou d'une section ouverte. */
export function sectionDe(entrees: readonly EntreeSection[], chemin: string): EntreeSection | null {
  return entrees.find((e) => e.pages.some((p) => couvre(p.href, chemin)) || (e.autres ?? []).some((h) => couvre(h, chemin))) ?? null;
}

/** La page active d'une section : la plus longue adresse qui couvre le chemin. */
export function pageDe(entree: EntreeSection, chemin: string): PageSection | null {
  return entree.pages.filter((p) => couvre(p.href, chemin)).sort((x, y) => y.href.length - x.href.length)[0] ?? null;
}

/**
 * Les adresses des fiches, au même endroit pour la recherche (⌘K) et les écrans : l'écran Entreprises les reprendra sous
 * /admin/entreprises quand il sera migré ; d'ici là, le dossier d'une entreprise est celui des Clients.
 */
/** Le cookie de la barre repliée, lu par la coquille (layout.tsx) ; un an, sur l'admin seulement. Ici et non dans la barre :
 *  importée d'un module « use client », la constante ne serait côté serveur qu'une référence, jamais le texte. */
export const COOKIE_RAIL = "admin-rail";

export const adresses = {
  entreprise: (id: string) => `/admin/entreprises/${encodeURIComponent(id)}`,
  clone: (titulaire: string) => `/admin/clones?id=${encodeURIComponent(titulaire)}`,
  membre: (utilisateur: string) => `/admin/equipe/membres/${encodeURIComponent(utilisateur)}`,
  geste: (id: number) => `/admin/journal?g=${id}`,
} as const;
