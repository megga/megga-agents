// Les textes de l'argent des clones dans la console de l'équipe (lot 3 de l'audit, 3.6), repris de la toile v282 validée par
// Julien (C-Argent ; C-Clients, onglet Argent). Les textes que la toile n'a pas (marqués « hors toile ») sont à relire par
// Julien. Français, courts, sans phrase d'aide.

export const TAC = {
  // Les onglets de la fiche d'un titulaire (Vue d'ensemble › Clones)
  suivi: "Suivi",
  argent: "Argent",
  ongletsFiche: "Fiche du titulaire",

  // Crédits
  creditsDuMois: "Crédits du mois",
  sur: (n: string, max: string) => `${n} sur ${max}`,
  creditsEnPlus: "Crédits en plus",
  aucun: "Aucun",
  nCredits: (n: string) => `${n} crédits`,
  offrirDesCredits: "Offrir des crédits",
  offrirTitre: (nom: string) => `Offrir des crédits à ${nom} ?`,
  offrir: "Offrir",
  offerts: (n: string) => `${n} crédits offerts`,
  credits: "Crédits",
  motif: "Motif",

  // Abonnement
  abonnement: "Abonnement",
  essaiDe: (offre: string) => `Essai de ${offre}`,
  auMois: (offre: string) => `${offre}, au mois`,
  aLAnnee: (offre: string) => `${offre}, à l'année`,
  renouvellementLe: (date: string) => `Renouvellement le ${date}`,
  finEssaiLe: (date: string) => `Fin de l'essai le ${date}`,
  paiementRefuseLe: (date: string, pause: string) => `Paiement refusé le ${date}, pause le ${pause}`,
  resilie: (date: string) => `Résilié, accès jusqu'au ${date}`,
  aucunAbonnement: "Aucun abonnement",
  /** hors toile */
  accesOffert: "Accès offert",
  ouvrirLePortail: "Ouvrir le portail",
  portailTitre: (nom: string) => `Ouvrir le portail de ${nom} ?`,
  ouvrir: "Ouvrir",
  lienDuPortailPret: "Lien du portail prêt",

  // Factures
  factures: "Factures",
  aucuneFacture: "Aucune facture",
  gestesFacture: (date: string) => `Gestes pour la facture du ${date}`,
  voirLaFacture: "Voir la facture",
  rembourser: "Rembourser",
  payeeLe: (date: string) => `Payée le ${date}`,
  rembourseeLe: (date: string) => `Remboursée le ${date}`,
  refuseeLe: (date: string) => `Refusée le ${date}`,
  rembourse: (montant: string) => `Remboursé ${montant}`,
  enAttenteDeThomas: (montant: string) => `Remboursement de ${montant} en attente de Thomas`,
  /** hors toile : un remboursement dont la réponse s'est perdue, à reprendre */
  enCours: (montant: string) => `Remboursement de ${montant} en cours`,
  /** Une précision ajoutée à l'état d'une facture : « Payée le 26.11, 500 crédits ». */
  avec: (etat: string, precision: string) => `${etat}, ${precision}`,
  facturesIllisibles: "Les factures ne se lisent pas.",

  // La fenêtre du remboursement
  rembourserTitre: (date: string) => `Rembourser la facture du ${date} ?`,
  montant: "Montant",
  motifs: ["Double prélèvement", "Erreur de notre part", "Rétractation", "Autre"] as const,
  autre: "Autre",
  demanderAThomas: "Demander à Thomas",
  demandeEnvoyee: "Demande envoyée à Thomas",
  remboursementFait: "Remboursement fait",
  /** hors toile : l'accord ou le refus d'une demande au-delà de 50 */
  accorderTitre: (montant: string) => `Rembourser ${montant} ?`,
  refuserDemande: "Refuser la demande",
  refuserTitre: (montant: string) => `Refuser le remboursement de ${montant} ?`,
  refuser: "Refuser",
  demandeRefusee: "Demande refusée",
  /** hors toile : fermer une ligne en cours qui ne se reprendra plus */
  clore: "Clore",
  cloreTitre: (montant: string) => `Clore le remboursement de ${montant} ?`,
  clos: "Remboursement clos",

  // Les refus (hors toile)
  sansDroit: "Ce geste vous est fermé.",
  montantChange: "Ce remboursement est déjà demandé avec un autre montant.",
  refuseParStripe: "Stripe refuse ce remboursement.",
  montantInvalide: "Ce montant n'est pas valable.",
  auDelaDuPaye: (reste: string) => `Au plus ${reste}.`,
  factureIntrouvable: "Cette facture est introuvable.",
  factureNonPayee: "Cette facture n'est pas payée.",
  paiementFerme: "Le paiement est fermé.",
  sansAbonnement: "Aucun abonnement.",
  motifManquant: "Un motif est nécessaire.",
  creditsInvalides: "50, 100 ou 500 crédits.",
  demandeDejaEnAttente: "Une demande attend déjà pour cette facture.",
  demandeIntrouvable: "Cette demande n'existe plus.",
  autrePersonne: "Une autre personne doit accorder.",
  accordReserve: "Seul un superadmin accorde.",
  /** La porte ou Stripe ne répond pas. */
  paiementIndisponible: "Le paiement ne répond pas.",

  // Argent, Forfaits : les offres du clone
  clones: "Clones",
  auMoisCourt: "Au mois",
  aLAnneeCourt: "À l'année",
  titulaires: "Titulaires",
  offres: { plus: "Plus", pro: "Pro", ultra: "Ultra" } as Record<"plus" | "pro" | "ultra", string>,
  essai: "Essai",
  jours: (n: number) => `${n} jours`,
  essaiSous: (credits: number) => `${credits} crédits, une fois par personne`,
  enPlusDetail: (paquets: string) => `${paquets}, ou à l'usage`,
  centimesLeCredit: (c: string) => `${c} centimes le crédit`,
  grilleIllisible: "La grille des clones ne se lit pas.",

  // Argent, le mois : les remboursements
  remboursements: "Remboursements",
  aucunRemboursement: "Aucun remboursement",
  parLe: (motif: string, qui: string, date: string) => `${motif}, par ${qui} le ${date}`,
  accordDe: (motif: string, qui: string, date: string) => `${motif}, accord de ${qui} le ${date}`,
  /** hors toile */
  enAttente: (motif: string) => `${motif}, en attente de Thomas`,
  /** hors toile */
  enCoursMotif: (motif: string) => `${motif}, en cours`,
} as const;
