// Les textes de l'écran Argent de la console (toile Console MEGGA, Argent.dc.html assemblé dans Console.dc.html, 06.12.2026),
// repris mot pour mot de la toile. Ceux que la toile n'a pas, mais qu'il faut (marqués « hors toile »), sont à relire par
// Julien. Les textes déjà dans textes.ts (TA), textes-parrainage.ts (TP) et textes-argent-clones.ts (TAC) n'y sont pas
// redits. Français, courts, sans phrase d'aide ; espace insécable avant « ? : ! ; » et « % ».

const NOMBRE = new Intl.NumberFormat("fr-CH");

export const TAG = {
  // La bascule et le panneau
  qui: "Qui",
  parrainage: "Parrainage",
  replierPanneau: "Replier le panneau",
  deplierPanneau: "Déplier le panneau",

  // Le mois
  meilleursClients: "Meilleurs clients",
  entreprise: "Entreprise",
  revenuDuMois: "Revenu du mois",
  part: "Part",
  toutVoir: "Tout voir",
  revenuParOffre: "Revenu par offre",
  recharges: "Recharges",
  contrats: "Contrats", // nouveau, à valider par Julien
  retourArgent: "Retour à Argent",
  rang: "#",
  offre: "Offre",
  aucuneLigne: "Aucune ligne",
  liste: "Liste",
  statuts: { actif: "Actifs", essai: "En essai", retard: "En retard", parti: "Partis" },
  /** hors toile : le forfait d'un abonné retiré du catalogue, dans la colonne Offre. */
  sansOffre: "-",
  conversationsAjoutees: (n: number) => `${NOMBRE.format(n)} ${n === 1 ? "conversation ajoutée" : "conversations ajoutées"}`,

  // Les devises (toile, 07.12.2026) : la devise de lecture, les rentrées, le filtre Devise, le dossier d'une facture
  deviseDeLecture: "Devise de lecture",
  fermerLaListe: "Fermer la liste",
  rentrees: "Rentrées",
  date: "Date",
  type: "Type",
  montant: "Montant",
  total: "Total",
  pilsRentrees: ["Tout", "Reçus", "Refusés"] as const,
  genres: { abonnement: "Paiement reçu", recharge: "Recharge", usage: "Dépassement", refusee: "Prélèvement refusé" },
  devise: "Devise",
  facture: "Facture",
  forfait: "Forfait",
  le: "Le",
  numero: "Numéro",
  fermerLaFacture: "Fermer la facture",
  ouvrirLaFacture: (nom: string, date: string) => `Ouvrir la facture de ${nom}, ${date}`,

  // Les forfaits
  multipleEtRemise: (multiple: number, remise: number) => `Multiple visé ×${NOMBRE.format(multiple)}, remise à l'année ${NOMBRE.format(remise)} %`,
  rechargeEnConversations: "Recharge, en conversations",
  parMois: (devise: string) => `${devise} par mois`,
  /** hors toile : la colonne du prix de la recharge dans une devise, en mode Modifier (la toile ne dessine pas la saisie). */
  rechargeEn: (devise: string) => `Recharge, ${devise}`,
  prix: "Prix",
  proposee: "Proposée",
  sousPart: (n: number) => `sous ${NOMBRE.format(n)} %`,
  creditsEssai: "Crédits d'essai",
  parPersonne: "Par personne",
  uneFois: "1 fois",

  // Les tarifs
  parMillionEn: (devise: string) => `Par million de jetons, en ${devise}`,
  laVoix: "La voix",
  pourMilleCaracteres: "Pour 1 000 caractères dits",
  lEcoute: "L'écoute",
  parVocal: "Par vocal entendu",
  poste: "Poste",
  entree: "Entrée",
  sortie: "Sortie",
  cacheLu: "Cache lu",
  cacheEcrit: "Cache écrit",
  modifier: "Modifier",
  // Le paiement à l'usage (28.12.2026, nouveau, à valider par Julien)
  depassement: "Paiement à l'usage",
  depassementAide: "Les conversations au-delà du forfait se facturent au coût des modèles de Google, plus cette marge, que les entreprises ne voient jamais. Sans marge ou sans taux, l'option ne se propose pas.",
  depassementMarge: "Marge, en %",
  unDeviseVaut: (de: string, vers: string) => `1 ${de} en ${vers}`,
  depassementEnregistre: "Réglage enregistré",
  tarifsEnregistres: "Tarifs enregistrés",
  /** hors toile : le modèle vu dans l'activité sans tarif, ajouté au brouillon en mode Modifier. */
  ajouterModele: (modele: string) => `Ajouter ${modele}`,

  // Le parrainage
  codesPartages: "Codes partagés",
  inscrits: "Inscrits",
  ontPaye: "Ont payé",
  conversationsOffertes: "Conversations offertes",
  creditsOfferts: "Crédits offerts",
  nouveauClient: "Nouveau client",
  parrainePar: "Parrainé par",
  ouIlEnEst: "Où il en est",
  inscritLe: "Inscrit le",
  etats: { inscrit: "Pas encore payé", recompense: "Récompensé", plafond: "Maximum atteint", refuse: "Refusé" } as Record<string, string>,
  motifs: { meme_client: "même client Stripe", megga: "par MEGGA" } as Record<string, string>,
  retire: "Retiré",
  pourLeParrain: "Pour le parrain",
  pourLeFilleul: "Pour le filleul",
  maximumParAn: "Maximum par an",
  parrainageRefuse: "Parrainage refusé",
  codeDUnClient: "Le code d'un client",
  identifiantDuTitulaire: "Identifiant du titulaire",
  suspendre: "Suspendre",
  retablir: "Rétablir",
} as const;
