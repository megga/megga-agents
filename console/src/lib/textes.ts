// Tous les textes visibles de la console, au même endroit pour que Julien les relise avant qu'ils ne soient figés.
// Repris de la maquette quand elle les donne ; les autres sont marqués « nouveau ».
// Règles : français, courts, ni point médian, ni tiret long ou demi-cadratin (test : textes.test.ts).

export const T = {
  // Connexion (nouveau)
  connexionTitre: "Connexion",
  inscriptionTitre: "Créer un compte",
  entreprise: "Nom de votre entreprise",
  courriel: "E-mail",
  motDePasse: "Mot de passe",
  seConnecter: "Se connecter",
  creerCompte: "Créer mon compte",
  connexionEnCours: "Connexion en cours",
  creationEnCours: "Création en cours",
  connecte: "Connecté",
  ou: "ou",
  pasDeCompte: "Pas encore de compte ?",
  // Un client de plusieurs entreprises (25.12.2026), à relire par Julien
  choisirEntreprise: "Choisissez une entreprise",
  changerEntreprise: "Changer d'entreprise",
  aucuneEntreprise: "Aucune entreprise n'est ouverte à ce compte.",
  /** Dans le menu du compte de l'espace d'une entreprise, pour qui a aussi son clone (docs/clones-et-agents.md, règle 7 ; proposé le 22.12.2026). */
  votreClone: "Votre clone",
  dejaUnCompte: "Déjà un compte ?",
  erreurIdentifiants: "E-mail ou mot de passe incorrect.",
  erreurDejaInscrit: "Cet e-mail a déjà un compte.",
  erreurMotDePasse: "Le mot de passe fait 8 caractères au moins.",
  erreurGenerale: "Un souci est survenu. Réessayez.",
  connexionParMotDePasse: "Connectez-vous avec votre mot de passe.",
  // Microsoft ou Apple sur une adresse qui a déjà un compte (décision de Julien du 29.11.2026) : la phrase de la toile, au signe près (Connexion, A bis)
  adresseDejaInscrite: "Cette adresse a déjà un compte.",
  avecCle: "Se connecter avec une clé d'accès", // nouveau
  afficherMotDePasse: "Afficher le mot de passe", // l'œil des champs de mot de passe (toile, .oeil), au signe près
  erreurCle: "Clé d'accès refusée.", // nouveau
  preuveAttendue: "Confirmez d'abord votre identité, avec votre clé d'accès ou votre code.", // nouveau
  inscriptionSurInvitation: "Un compte se crée depuis un lien d'invitation.", // nouveau
  imageRefusee: "La photo d'un compte se change depuis Mon compte, dans l'admin.", // nouveau
  // Comme la toile (O1-Etats, lot 2) : « le support » devient un lien vers l'adresse du support quand elle est posée.
  compteSuspendu: "Compte suspendu. Contactez le support.",
  leSupport: "le support",
  pageIntrouvable: "Page introuvable", // nouveau
  retourAccueil: "Retour à l'accueil", // nouveau

  // Rail (maquette)
  chercherAgent: "Chercher un agent",
  nouvelAgent: "Nouvel agent",
  epingles: "Épinglés",
  conversations: "Conversations",
  videEpingles: "Clic droit sur un agent, puis « Épingler en haut ».",
  epinglerEnHaut: "Épingler en haut",
  desepingler: "Désépingler",
  compteEtReglages: "Compte et réglages",
  seDeconnecter: "Se déconnecter",
  confirmerDeconnexion: "Se déconnecter ?",
  monCompte: "Mon compte", // nouveau
  // Aide, dans l'espace d'une entreprise : les mots de l'Aide du clone (à relire par Julien)
  aide: "Aide",
  ecrireAMegga: "Écrire à MEGGA",
  ecrire: "Écrire",
  lire: "Lire",
  conditionsUtilisation: "Conditions d'utilisation",
  politiqueConfidentialite: "Politique de confidentialité",
  retourSite: "Retour au site", // nouveau
  chercherPlaceholder: "Chercher un agent ou un groupe",
  aucunResultat: "Aucun agent trouvé", // nouveau

  // Thème, dans le menu du compte (nouveau, d'après les réglages d'aperçu de la maquette)
  theme: "Thème",
  themeClair: "Clair",
  themeSombre: "Sombre",
  themeAppareil: "Comme l'appareil",

  // Fil et saisie (maquette)
  aujourdhui: "Aujourd'hui",
  envoyer: "Envoyer",
  ecrireA: (prenom: string) => `Écrivez à ${prenom}`,
  accueil: (prenom: string) =>
    `Bonjour, je suis ${prenom}. Essayez-moi : écrivez-moi comme le ferait un de vos clients, et dites-moi ce que je dois changer.`,
  apercuAccueil: (prenom: string, qui: string) => `Bonjour, je suis ${prenom}, ${qui}.`,
  sansReponse: "Pas de réponse pour l'instant. Réessayez dans un instant.", // nouveau

  // Sans agent : la mascotte et ce bouton (nouveau)
  creerUnAgent: "Créer un agent",

  // Studio (maquette)
  sonPrenom: "Son prénom",
  prenomAgent: "Prénom de l'agent",
  creer: "Créer",
  fermer: "Fermer",
  couleur: "Couleur",
  yeux: "Yeux",
  metier: "Métier",
  reglages: "Réglages",
  apercuAgent: "Aperçu de l'agent",

  // Bulles (maquette, sauf « n'est plus épinglé »)
  estEpingle: (prenom: string) => `${prenom} est épinglé en haut`,
  plusEpingle: (prenom: string) => `${prenom} n'est plus épinglé`, // nouveau
  troisEpingles: "3 agents épinglés au maximum. Désépinglez-en un d'abord.",

  // Erreurs renvoyées par la console (nouveau)
  prenomManquant: "Donnez-lui un prénom.",
  prenomTropLong: (n: number) => `Le prénom fait ${n} caractères au plus.`,
  metierManquant: "Choisissez un métier.",
  agentIntrouvable: "Agent introuvable.",
  connectezVous: "Connectez-vous.",
  serviceIndisponible: "Le service ne répond pas. Réessayez dans un instant.",
  agentsNonBranches: "L'équipe d'agents n'est pas encore connectée.",

  // L'accueil des entreprises (lot E2, nouveau) : la conversation qui prépare l'agent du client
  accueilBonjour: (entreprise: string) => `Bonjour ! Je vais préparer l'agent de ${entreprise}. Parlez-moi de votre entreprise : que faites-vous ?`,
  racontez: "Racontez votre entreprise",
  noteTitre: "Ce que j'ai noté",
  sujets: { activite: "Activité", horaires: "Horaires", services: "Services", demandes: "Demandes fréquentes", regle: "Règles", ton: "Ton" },
  modele: "Modèle",
  prenom: "Prénom",
  choisir: "Choisir",
  jeChoisis: (titre: string) => `Je choisis ${titre}.`,
  modeleChoisi: (titre: string) => `Modèle choisi : ${titre}`,
  prenomNote: (prenom: string) => `Prénom : ${prenom}`,
  agentPret: (prenom: string) => `${prenom} est prêt à essayer.`,
  ecrireCommeClient: (prenom: string) => `Écrivez à ${prenom} comme un client`,
  mettreEnService: "Mettre en service",
  miseEnServiceEnCours: "Mise en service en cours",
  enService: (prenom: string) => `${prenom} est en service.`,
  essayerDabord: "Écrivez-lui d'abord un message, puis mettez-le en service.",
  manqueMegga: "Il manque encore un réglage que MEGGA fait pour vous. Nous nous en occupons.",
  versionPerimee: "Une version plus récente a été préparée. Demandez à l'agent de la préparer à nouveau.",

  // Les voix et les outils de l'accueil (lot E3, nouveau)
  ecouter: "Écouter",
  extraitIndisponible: "Cet extrait ne peut pas être joué pour l'instant.",
  jeChoisisVoix: (nom: string) => `Je choisis la voix ${nom}.`,
  voixChoisie: (nom: string) => `Voix choisie : ${nom}`,
  brancher: "Connecter",
  branche: "Connecté",
  ajouter: "Ajouter",
  jeVeuxOutil: (titre: string) => `Je veux ${titre}.`,
  outilAjoute: (titre: string) => `Outil ajouté : ${titre}`,
  resteABrancher: "Un compte reste à connecter. Votre agent s'en servira dès qu'il le sera.",
  miseEnServiceMegga: "Cette version change un réglage que MEGGA fait pour vous : MEGGA la mettra en service.",

  // L'espace du client (lot E4.1, nouveau) : le menu autour de l'accueil, l'agent en ligne et ses chiffres, alertes, versions
  espace: "Votre espace",
  menuAccueil: "Accueil",
  menuAlertes: "Alertes",
  menuVersions: "Versions",
  // Les applications proposées au client et celles qu'il a connectées (à relire par Julien)
  menuApplications: "Applications",
  applicationsUsage: "Connectez votre compte, puis demandez dans l'accueil que votre agent utilise l'application, ou cesse de l'utiliser.",
  ouvrirAccueil: "Ouvrir l'accueil",
  aucuneApplicationProposee: "Aucune application n'est proposée pour le moment.",
  brancherNommee: (nom: string) => `Connecter ${nom}`,
  // Les clés d'API du client (à relire par Julien)
  menuCles: "Clés d'API",
  clesUsage: "Avec une clé, un de vos logiciels écrit à votre agent et reçoit sa réponse. Créez une clé par logiciel.",
  clesRestent: "Une clé reste en service tant que vous ne la retirez pas, même si la personne qui l'a créée n'a plus accès à cet espace.",
  agentSeReveille: "Votre agent répond. S'il dormait, il se réveille : comptez jusqu'à une minute, sans fermer cette page.",
  cleIncertaine: "Votre agent n'a pas répondu à temps. Si une clé de ce nom apparaît dans la liste, retirez-la, puis créez-en une autre.",
  adresseApi: "Adresse à appeler",
  nouvelleCle: "Nouvelle clé",
  nomDuLogiciel: "Nom du logiciel",
  nomLogicielRegle: "Lettres minuscules, chiffres et tirets, 20 caractères au plus.",
  creerCle: "Créer une clé",
  creerCleQuestion: (logiciel: string) => `Créer une clé pour ${logiciel} ?`,
  cleUneFois: "Elle ne sera plus jamais montrée. Copiez-la avant de fermer.",
  cleCreeeLe: (jour: string) => `Créée le ${jour}`,
  retirerCle: "Retirer",
  retirerCleQuestion: (logiciel: string) => `Retirer la clé de ${logiciel} ?`,
  retirerCleEffet: "Ce logiciel ne pourra plus écrire à votre agent.",
  clesSansAgent: "Vous pourrez créer des clés dès que votre agent sera en service.",
  clesChezVous: "Votre agent est installé chez vous : ses clés se créent sur votre serveur.",
  enLigne: "En ligne",
  septJours: "Les 7 derniers jours",
  personnesServies: "Personnes servies",
  messagesRepondus: "Messages répondus",
  delaiReponse: "Délai de réponse moyen",
  alertesAvantService: "Aucune alerte : votre agent n'est pas encore en service.",
  revenirEffet: (n: number) => `Votre agent reprend les réglages de la version ${n}. Celle d'aujourd'hui reste dans l'historique.`,
  revenirParMegga: "MEGGA s'occupe de votre agent en ce moment : revenir à une version passe par MEGGA.",
  revenirImpossible: "On ne revient qu'à une version publiée, autre que celle en service.",
  revenirOrdre: (n: number) => `La version ${n} est en service. Votre installation l'appliquera dans les prochaines minutes.`,
  revenirAccord: (n: number) => `La version ${n} est en service. Elle s'appliquera chez vous une fois acceptée sur votre installation.`,
  parVous: "Vous",
  // Les alertes dites au client : ses mots, jamais ceux de l'infrastructure de MEGGA ; un genre inconnu, sans son code.
  alertes: {
    ecart: "Version pas encore appliquée",
    porte_injoignable: "Service MEGGA injoignable",
    conteneur_injoignable: "Agent injoignable",
    installation_silencieuse: "Installation sans nouvelles",
    installation_revoquee: "Installation déconnectée",
    installation_absente: "Installation pas encore connectée",
    agent_en_panne: "Agent en panne",
    licence_expiree: "Licence expirée",
    licence_hors_delai: "Licence à renouveler",
    tour_echec: "Réponse impossible",
    envoi_echec: "Message non envoyé",
    vocal_illisible: "Message vocal illisible",
    voix_echec: "Réponse vocale impossible",
    rappel_echec: "Rappel non envoyé",
    mise_a_jour_bloquee: "Mise à jour bloquée",
    envoi_refuse: "Message refusé par WhatsApp",
    message_ancien: "Message reçu trop tard",
    plafond: "Limite du jour atteinte",
    reponse_lente: "Réponse lente",
    fiche_defaut: "Fiche PDF imparfaite",
    fil_echec: "Message non gardé au fil",
    conteneur_demarrage: "Panne au démarrage de l'agent",
    conteneur_transmission: "Message non transmis à l'agent",
    conteneur_rappels: "Rappels en panne",
    ordre_refuse: "Mise à jour refusée par l'installation",
    ordre_echec: "Mise à jour échouée",
    ordre_expire: "Mise à jour expirée",
  } as Record<string, string>,
  autreAlerte: "Autre alerte",

  // Les conversations du client (lot E4.2, nouveau) : à lui seul, jamais à l'équipe de MEGGA
  menuConversations: "Conversations",
  personne: "Personne",
  nombreMessages: "Messages",
  dernierMessage: "Dernier message",
  videConversations: "Aucune conversation pour l'instant.",
  conversationsAvantService: "Aucune conversation : votre agent n'est pas encore en service.",
  videMessages: "Aucun message pour l'instant.",
  plusRecentes: (n: number) => `Les ${n} plus récentes.`,
  recu: "Reçu",
  envoye: "Envoyé",
  genresMessage: { vocal: "Vocal", rappel: "Rappel", modele: "Modèle WhatsApp" } as Record<string, string>,
  conversationsChezVous: "Vos conversations restent sur votre installation : elles se lisent chez vous.",
  // Les réglages du client (lot E4.2, nouveau) : ce que l'agent d'accueil a noté, modifiable d'un geste
  menuReglages: "Réglages",
  modifier: "Modifier",
  enregistrer: "Enregistrer",
  annuler: "Annuler",
  rienNote: "Rien n'est encore noté : racontez votre entreprise dans l'Accueil.",
  preparerReglages: "Préparer l'agent avec ces réglages",
  voix: "Voix",
  outils: "Outils",
  choixDansAccueil: "Le modèle, la voix et les outils se changent en parlant, dans l'Accueil.",
  preparationEnCours: "Préparation en cours",
  manqueEncore: (liste: string) => `Il manque encore ${liste}.`,
  manques: { activite: "l'activité", modele: "le modèle", prenom: "le prénom" } as Record<string, string>,
  modeleDansAccueil: "Le modèle se choisit en parlant, dans l'Accueil.",
  // L'abonnement du client (lot E4.3, nouveau) : à lui seul ; son paiement et son portail chez Stripe
  menuAbonnement: "Abonnement",
  sansAbonnement: "Aucun abonnement pour l'instant : MEGGA vous le propose.",
  forfait: "Forfait",
  conversationsDuMois: "Conversations ce mois-ci",
  prixParMois: "Prix par mois",
  prixParMoisAnnuel: "Prix par mois, payé à l'année",
  conversationsSur: (n: string, total: string) => `${n} sur ${total}`,
  statuts: { essai: "Essai", actif: "Actif", retard: "Paiement en retard", parti: "Résilié" } as Record<string, string>,
  rythmes: { mensuel: "mensuel", annuel: "annuel" } as Record<string, string>,
  payerCarte: "Payer par carte",
  gererPaiement: "Gérer mon paiement",
  gererPaiementDetail: "Votre carte, vos factures, la résiliation : chez Stripe.",
  ouvertureStripe: "Ouverture de Stripe",
  // Le parrainage du client (docs/parrainage.md, nouveau) : à lui seul ; son code, un message prêt, ses nombres, et le code de
  // l'entreprise qui lui a recommandé MEGGA tant qu'il n'a rien payé.
  menuParrainage: "Parrainage",
  parrainageGains: (parrain: string, filleul: string) =>
    `Pour chaque entreprise que vous recommandez : ${parrain} conversations pour vous et ${filleul} pour elle, à son premier abonnement.`,
  parrainagePlafond: (n: string) => `Jusqu'à ${n} parrainages récompensés par année.`,
  parrainageEnPause: "Le parrainage est en pause pour l'instant.",
  votreCodeParrainage: "Votre code de parrainage",
  copierMessage: "Copier le message",
  messageCopie: "Message copié",
  copierMessageALaMain: "La copie n'a pas marché. Sélectionnez le message pour le copier.",
  changerCode: "Changer de code",
  changerCodeTitre: "Changer de code ?",
  changerCodeEffet: "L'ancien code cesse de valoir. Les entreprises déjà inscrites avec lui restent comptées.",
  creerCode: "Créer mon code",
  creerCodeTitre: "Créer votre code de parrainage ?",
  creerCodeEffet: "Vous le donnerez aux entreprises à qui vous recommandez MEGGA.",
  codePret: "Votre nouveau code est prêt.",
  codeSuspendu: "Votre code de parrainage est suspendu par MEGGA.",
  parrainageInscrites: "Entreprises inscrites",
  parrainageRecompenses: "Parrainages récompensés",
  parrainageRestants: "Restants cette année",
  parrainageConfidentialite: "Vous ne voyez jamais qui s'est inscrit, seulement combien.",
  recommande: "Une entreprise vous a recommandé MEGGA ?",
  codeRecu: "Son code de parrainage",
  enregistrerCode: "Enregistrer le code",
  enregistrerCodeQuestion: "Enregistrer ce code de parrainage ?",
  codeIncomplet: "Un code de parrainage a 8 caractères.",
  etatsFilleul: {
    inscrit: "Une entreprise vous a recommandé MEGGA : vos conversations offertes arrivent avec votre premier abonnement.",
    recompense: "Une entreprise vous a recommandé MEGGA : vos conversations offertes ont été ajoutées.",
    plafond: "Une entreprise vous a recommandé MEGGA : vos conversations offertes ont été ajoutées.",
    refuse: "Une entreprise vous a recommandé MEGGA : ce parrainage n'a pas été retenu.",
  } as Record<string, string>,
} as const;
