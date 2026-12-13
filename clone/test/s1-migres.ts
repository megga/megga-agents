// Les 23 workflows partagés qui nommaient une application en dur avant le lot S1 du plan 29 : leur version a monté d'un cran
// quand l'application a quitté le graphe (elle se retient au lancement, par famille). Les essais d'un lot plus ancien disent leur
// version d'avant ; versionApresS1 ajoute ce cran.

export const MIGRES_S1: ReadonlySet<string> = new Set([
  "tableau-visites-semaine", "point-mensuel", "relancer-impaye", "trier-ticket", "commenter-ticket", "resume-pr", "resume-page", "retour-commande",
  "point-ventes", "ruptures-stock", "resultats-campagnes", "brouillon-campagne", "point-paiements", "synthese-enquete", "point-avancement", "resume-canaux",
  "tableau-publicite-semaine", "alerte-budget-publicite", "rapport-positions", "candidatures-poste", "relancer-candidat", "synthese-demandes", "rapport-table",
]);

/** La version d'un workflow partagé après le lot S1, d'après sa version d'avant. */
export const versionApresS1 = (nom: string, avant: number): number => avant + (MIGRES_S1.has(nom) ? 1 : 0);
