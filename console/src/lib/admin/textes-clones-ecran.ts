// Les textes de l'écran Clones à l'habit de la toile (Clones.dc.html, états K-*, 06.12.2026), repris mot pour mot de la
// toile. Ceux que l'écran partage avec le reste de la console sont dans textes-clones.ts (TCA), textes-argent-clones.ts (TAC)
// et textes.ts (TA).

export const TKE = {
  // La grille
  chercherEmail: "Chercher un e-mail",
  indicationEmail: "E-mail",
  inscription: "Inscription",
  inactif: "Inactif",
  coupe: "Coupé",
  cetteSemaine: "Cette semaine",
  ceMois: "Ce mois",
  aucunResultat: "Aucun résultat",
  inscritLe: (jour: string) => `Inscrit le ${jour}`,
  gestesPour: (nom: string) => `Gestes pour ${nom}`,

  // Le résumé
  resume: "Résumé",
  replierResume: "Replier le résumé",
  deplierResume: "Déplier le résumé",
  activite: "Activité",
  autres: "Autres",

  // Le dossier
  dossier: "Dossier du clone",
  forfaitDe: (offre: string) => `Forfait ${offre}`,
  codeSupport: "Code support",
  deconnecterTitre: (nom: string) => `Déconnecter ${nom} de tous ses appareils ?`,
  deconnecter: "Déconnecter",
  deconnecte: (nom: string) => `${nom} est déconnecté partout`,
  doubleRetiree: "Double authentification retirée",
  suspendreTitre: (nom: string) => `Suspendre ${nom} ?`,
  reactiverTitre: (nom: string) => `Réactiver ${nom} ?`,
  suspendu: (nom: string) => `${nom} est suspendu`,
  reactive: (nom: string) => `${nom} est réactivé`,
  relanceDemandee: "Relance demandée par vous",

  // L'onglet Forfait
  surN: (total: string) => `sur ${total}`,
  renouvellement: "Renouvellement",
} as const;
