// Les sections du rail Dossiers (sectionsRail, dans acces.ts, les borne aux droits du membre) et l'adresse qui s'y allume :
// des fonctions pures, sans rien du serveur : le rail et les onglets de section les suivent aussi dans le navigateur.

export type Section = "clients" | "vue" | "argent" | "journal" | "equipe" | "reglages";
export type PageSection = { href: string; texte: string };
export type EntreeSection = { section: Section; href: string; texte: string; pages: PageSection[]; autres?: string[] };

/** La page d'une section qui couvre une adresse : /admin seule pour la vue d'ensemble, sinon l'adresse et ses sous-pages. */
const couvre = (href: string, chemin: string) => (href === "/admin" ? chemin === href || chemin.startsWith("/admin/clones") : chemin === href || chemin.startsWith(href + "/"));

/** La section d'une adresse de l'admin parmi celles du membre ; null hors de l'admin ou d'une section ouverte. */
export function sectionDe(entrees: readonly EntreeSection[], chemin: string): EntreeSection | null {
  return entrees.find((e) => e.pages.some((p) => couvre(p.href, chemin)) || (e.autres ?? []).some((h) => couvre(h, chemin))) ?? null;
}

/** La page active d'une section : la plus longue adresse qui couvre le chemin. */
export function pageDe(entree: EntreeSection, chemin: string): PageSection | null {
  return entree.pages.filter((p) => couvre(p.href, chemin)).sort((x, y) => y.href.length - x.href.length)[0] ?? null;
}
