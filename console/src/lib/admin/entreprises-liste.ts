import { TE } from "./textes-entreprises";

// La liste de l'écran Entreprises (toile Console MEGGA, Entreprises.dc.html) : ce que le navigateur calcule lui-même (la
// recherche, les filtres, la page, les tuiles du résumé). Rien ici ne touche au serveur : la liste est un composant client
// (entreprises/cadre.tsx). Les cartes se font côté serveur (entreprises.ts, carteDe).

/** Les entreprises d'une page de la liste (toile : dix par page). */
export const PAR_PAGE = 10;

/** L'état d'une entreprise, comme la toile le range : la couleur et l'icône de son badge. */
export type EtatCarte = "forme" | "panne" | "souci" | "silence" | "ecart";
export type IconeEtat = "cercleCroix" | "commentaireBarre" | "cercleHaut" | "lienCoupe" | null;

export type CarteEntreprise = {
  id: string;
  nom: string;
  ini: string;
  agent: string;
  pays: string | null;
  etat: EtatCarte;
  badge: string;
  icone: IconeEtat;
  /** Une version préparée attend d'être mise en service. */
  prete: boolean;
  /** L'ordre de la liste : les soucis d'abord. */
  rang: number;
  /** Le souci a une cause à lire (un envoi refusé par Meta) : le badge mène au Suivi, l'alerte ouverte. */
  cause?: boolean;
};

/** Les tuiles du résumé (toile, panneau de droite) : En forme, En panne, Souci, Silencieuse, Version prête. */
export function tuilesEtat(l: readonly CarteEntreprise[]): { etat: EtatCarte; nom: string; n: number }[] {
  const n = (e: EtatCarte) => l.filter((c) => c.etat === e).length;
  return [
    { etat: "forme", nom: TE.enForme, n: n("forme") },
    { etat: "panne", nom: TE.enPanne, n: n("panne") },
    { etat: "souci", nom: TE.souci, n: n("souci") },
    { etat: "silence", nom: TE.silencieuse, n: n("silence") },
    { etat: "ecart", nom: TE.versionPrete, n: n("ecart") },
  ];
}

/** Sans accents ni capitales, pour chercher. */
export const pourChercher = (t: string) => t.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("fr");

/** La liste après la recherche (nom, prénom de l'agent, identifiant) et les filtres (un choix vide laisse tout passer). */
export function filtrerCartes(l: readonly CarteEntreprise[], q: string, etats: readonly string[], pays: readonly string[]): CarteEntreprise[] {
  const t = pourChercher(q.trim());
  return l.filter(
    (c) =>
      (!t || pourChercher(`${c.nom} ${c.agent} ${c.id}`).includes(t)) &&
      (!etats.length || etats.includes(c.etat)) &&
      (!pays.length || (c.pays !== null && pays.includes(c.pays))),
  );
}

/** Une page de la liste, et les quatre numéros que la toile montre autour d'elle. */
export function pageDe<T>(l: readonly T[], demandee: number): { page: number; pages: number; lignes: T[]; numeros: number[] } {
  const pages = Math.max(1, Math.ceil(l.length / PAR_PAGE));
  const page = Math.min(Math.max(1, demandee), pages);
  const premier = Math.max(1, Math.min(page - 1, pages - 3));
  return { page, pages, lignes: l.slice((page - 1) * PAR_PAGE, page * PAR_PAGE), numeros: Array.from({ length: Math.min(4, pages) }, (_, i) => premier + i) };
}
