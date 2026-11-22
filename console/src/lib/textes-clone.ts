// Les textes visibles de l'espace du clone (lot C1.4b), à part de textes.ts : tous seront relus avec le spécialiste des
// textes à la fin des lots (décision de Julien du 22.11.2026). Règles : français, courts, ni point médian, ni tiret long
// ou demi-cadratin, aucune phrase d'aide ou de réassurance.

export const TC = {
  // L'inscription
  titre: "Créer mon clone",
  prenom: "Votre prénom",
  courriel: "Courriel",
  motDePasse: "Mot de passe",
  pays: "Pays",
  choisirPays: "Choisir",
  majeur: "J'ai 18 ans ou plus",
  accordTraitement: "J'accepte le traitement de mes données pour créer mon clone",
  accordComptes: "J'accepte que mon clone lise les comptes que je brancherai",
  accordUe: "Mes données restent dans l'Union européenne",
  creer: "Créer mon clone",
  creerConfirmer: "Créer votre clone ?",
  creation: "Création en cours",
  // La vérification du courriel
  codeCourrielTitre: "Code reçu par courriel",
  codeCourrielSujet: "Votre code MEGGA",
  codeCourrielTexte: (code: string) => `Votre code : ${code}`,
  renvoyer: "Renvoyer le code",
  dejaUnCompte: "Déjà un clone ?",
  seConnecter: "Se connecter",
  // La double authentification
  securiteTitre: "Double authentification",
  confirmerMotDePasse: "Votre mot de passe",
  continuer: "Continuer",
  cle: "Clé",
  code: "Code à 6 chiffres",
  verifier: "Vérifier",
  codesSecours: "Codes de secours",
  codesNotes: "J'ai noté mes codes",
  codesNotesConfirmer: "Avez-vous noté vos codes de secours ?",
  passer: "Passer",
  // La connexion avec code
  codeTitre: "Code de connexion",
  codeAppli: "Le code de votre application",
  codeSecours: "Utiliser un code de secours",
  codeSecoursChamp: "Code de secours",
  // L'espace
  seDeconnecter: "Se déconnecter",
  seDeconnecterConfirmer: "Se déconnecter ?",
  annuler: "Annuler",
  // La conversation
  ecrire: "Écrire à votre clone",
  envoyer: "Envoyer",
  plusAnciens: "Messages plus anciens",
  sansReponse: "Pas encore de réponse.",
  enAttente: "Votre clone écrit",
  reglages: "Réglages",
  // Mes données
  telecharger: "Télécharger mes données",
  telechargerConfirmer: "Télécharger toutes vos données ?",
  telechargerBouton: "Télécharger",
  effacer: "Effacer mon clone",
  effacerConfirmer: "Effacer votre clone et toutes ses données ?",
  effacerBouton: "Effacer",
  // Les refus
  erreurChamps: "Vérifiez les champs.",
  erreurMajeur: "Le clone est réservé aux adultes.",
  erreurAccords: "Les deux accords sont nécessaires.",
  erreurDejaInscrit: "Ce courriel a déjà un compte.",
  erreurMotDePasseCourt: "Le mot de passe fait 8 caractères au moins.",
  erreurCode: "Code incorrect.",
  erreurMotDePasse: "Mot de passe incorrect.",
  erreurIndisponible: "Le clone n'est pas encore ouvert.",
  listeAttente: "Vous êtes sur la liste d'attente.",
  erreurTropDeDemandes: "Trop de demandes.",
  erreurTropVite: "Trop de messages.",
  erreurGenerale: "Un souci est survenu. Réessayez.",
} as const;
