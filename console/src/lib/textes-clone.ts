// Les textes visibles de l'espace du clone (lot C1.4b), à part de textes.ts : tous seront relus avec le spécialiste des
// textes à la fin des lots (décision de Julien du 22.11.2026). Règles : français, courts, ni point médian, ni tiret long
// ou demi-cadratin, aucune phrase d'aide ou de réassurance.

export const TC = {
  // L'inscription
  titre: "Créer mon compte",
  prenom: "Votre prénom",
  courriel: "E-mail",
  motDePasse: "Mot de passe",
  pays: "Pays",
  choisirPays: "Choisir",
  // La recherche du choix du pays (pré-production de l'onboarding K) ; sans résultat, « Aucun résultat » de la recherche (recherche.aucun).
  rechercherPays: "Rechercher un pays",
  rechercher: "Rechercher",
  // « Presque fini » (toile v252, lot 1 de l'audit) : deux cases, chacune avec le lien vers son texte, sur le site. La première
  // dit aussi l'âge : si sa phrase change, la version de l'accord « majeur » change avec elle (lib/accords.ts).
  accordConditions: { avant: "J'ai 18 ans ou plus et j'accepte les ", lien: "conditions d'utilisation" },
  accordConfidentialite: { avant: "J'ai lu la ", lien: "politique de confidentialité" },
  // La vérification du courriel
  codeCourrielTitre: "Code reçu par e-mail",
  renvoyer: "Renvoyer le code",
  dejaUnCompte: "Déjà un compte ?",
  // Après Google, Microsoft ou Apple (toile Connexion, « Presque fini », 29.11.2026)
  presqueFini: "Presque fini",
  changerDeCompte: "Changer de compte",
  changerAdresse: "Changer d'adresse",
  verificationTitre: "Vérification",
  codeEnvoyeA: "Code envoyé à",
  nouveauCodeEnvoyeA: "Nouveau code envoyé à",
  seConnecter: "Se connecter",
  // La sécurité : les clés d'accès et la double authentification
  // L'activité et les alertes (docs/clone-agent/24, étape 3).
  activiteTitre: "Activité et appareils",
  activiteRecente: "Activité récente",
  activiteVide: "Rien pour l'instant.",
  activiteIndisponible: "L'activité ne se lit pas pour l'instant. Réessayez plus tard.",
  activiteGenres: {
    connexion: "Connexion",
    mot_de_passe: "Mot de passe changé",
    mot_de_passe_oublie: "Mot de passe réinitialisé par e-mail",
    double_authentification: "Double authentification activée",
    double_authentification_retiree: "Double authentification désactivée",
    cle_ajoutee: "Clé d'accès ajoutée",
    cle_retiree: "Clé d'accès supprimée",
    cle_renommee: "Clé d'accès renommée",
    codes_secours: "Nouveaux codes de secours",
    codes_secours_vus: "Codes de secours affichés",
    code_secours: "Code de secours utilisé",
    nom: "Prénom changé",
    courriel: "E-mail changé",
    sessions_fermees: "Autres appareils déconnectés",
    appareil_deconnecte: "Appareil déconnecté",
    codes_faux: "Cinq codes faux, session fermée",
    pas_moi: "Appareil déconnecté (« Ce n'était pas moi »)",
    mot_de_passe_cree: "Mot de passe créé",
    google_lie: "Google lié",
    microsoft_lie: "Microsoft lié",
    apple_lie: "Apple lié",
    google_delie: "Google délié",
    microsoft_delie: "Microsoft délié",
    apple_delie: "Apple délié",
    clone_ouvert: "Clone ouvert",
  } as Record<string, string>,
  activiteAutre: "Modification du compte",
  presDe: (ville: string) => `près de ${ville}`,
  appareilInconnu: "Appareil inconnu",
  pasMoi: "Ce n'était pas moi",
  pasMoiConfirmer: (appareil: string) => `Déconnecter ${appareil} ?`,
  pasMoiEffet: "Cet appareil est déconnecté tout de suite. Changez ensuite votre mot de passe.",
  pasMoiFait: "Appareil déconnecté. Changez maintenant votre mot de passe : vos autres appareils seront déconnectés aussi.",
  // Un compte né de Google, Microsoft ou Apple, sans mot de passe : il en crée un (lot 4 de l'audit)
  pasMoiEffetCreer: "Cet appareil est déconnecté tout de suite. Créez ensuite un mot de passe.",
  pasMoiFaitCreer: "Appareil déconnecté. Créez maintenant un mot de passe : vos autres appareils seront déconnectés aussi.",
  motDePasseChangeAutres: "Mot de passe changé. Vos autres appareils sont déconnectés.",
  // Changer de courriel (docs/clone-agent/24) : un code à l'adresse actuelle, un code à la nouvelle, la confirmation.
  adresseTitre: "Changer d'e-mail",
  adresseActuelle: "E-mail du compte",
  adresseChanger: "Changer d'e-mail",
  adresseDebut: (courriel: string) => `Un code part d'abord à ${courriel}.`,
  adresseRecevoir: "Recevoir le code",
  adresseCodeRecu: (courriel: string) => `Le code reçu à ${courriel}`,
  adresseNouvelle: "Nouvel e-mail",
  adresseConfirmer: (avant: string, apres: string) => `Remplacer ${avant} par ${apres} ?`,
  adresseRemplacer: "Remplacer",
  adresseChangee: "E-mail changé. Vos autres appareils sont déconnectés.",
  adresseIdentique: "C'est déjà l'e-mail du compte.",
  adresseIndisponible: "Cet e-mail ne peut pas servir. Choisissez-en un autre.",
  adresseExpiree: "Le délai est passé. Recommencez.",
  // La page Sécurité (docs/clone-agent/24, étape 1).
  nomTitre: "Prénom",
  nomChamp: "Votre prénom",
  nomEnregistrer: "Enregistrer",
  nomConfirmer: (prenom: string) => `Vous appeler ${prenom} ?`,
  nomChange: "Prénom changé.",
  nomInvalide: "Des lettres seulement, 40 au plus.",
  nomParSecurite: "Le prénom se change dans Sécurité.",
  motDePasseTitre: "Mot de passe",
  motDePasseAutres: "Déconnecter les autres appareils",
  motDePasseConfirmer: "Changer le mot de passe ?",
  motDePasseChange: "Mot de passe changé.",
  // Un compte né de Google, Microsoft ou Apple, sans mot de passe (29.11.2026)
  motDePasseCreer: "Créer un mot de passe",
  motDePasseCreerConfirmer: "Créer ce mot de passe ?",
  motDePasseCree: "Mot de passe créé.",
  motDePasseCreeAutres: "Mot de passe créé. Vos autres appareils sont déconnectés.",
  // Comptes liés : se connecter aussi avec Google, Microsoft ou Apple (toile Réglages, Compte et sécurité, 29.11.2026)
  comptesLies: "Comptes liés",
  lier: "Lier",
  delier: "Délier",
  delierConfirmer: (nom: string) => `Délier votre compte ${nom} ?`,
  lieLe: (date: string) => `lié le ${date}`,
  lienFait: (nom: string) => `${nom} lié.`,
  delieFait: (nom: string) => `${nom} délié.`,
  lienDeja: "Ce compte est déjà lié.",
  lienDernier: "Créez d'abord un mot de passe.",
  lienAutreCompte: "Ce compte est déjà lié à un autre compte MEGGA.",
  secoursTitre: "Codes de secours",
  secoursVoir: "Voir les codes",
  // Comme la toile (Réglages, Compte et sécurité) : de nouveaux codes, après la preuve, jamais le mot de passe (lot 4 de l'audit)
  secoursNouveaux: "Nouveaux codes",
  secoursRemplacerConfirmer: "Remplacer vos codes de secours ?",
  secoursRemplacer: "Remplacer",
  secoursCopies: "Copiés",
  secoursRestants: (n: number) => (n > 1 ? `${n} codes encore valables` : n === 1 ? "1 code encore valable" : "Aucun code encore valable"),
  secoursSansDouble: "Ils viennent avec la double authentification.",
  secoursMasquer: "Masquer",
  deconnecter: "Déconnecter",
  deconnecterConfirmer: (appareil: string) => `Déconnecter ${appareil} ?`,
  deconnecterAutres: "Déconnecter tous les autres",
  deconnecterAutresConfirmer: "Déconnecter tous les autres appareils ?",
  deconnecterEffet: "Cet appareil devra se reconnecter.",
  deconnecterAutresEffet: "Ils devront se reconnecter. Celui-ci reste connecté.",
  appareilDeconnecte: "Appareil déconnecté.",
  autresDeconnectes: "Autres appareils déconnectés.",
  // Le mot de passe oublié (docs/clone-agent/24, étape 4) : un code par courriel, puis le nouveau mot de passe.
  oubliLien: "Mot de passe oublié", // comme la toile (A. Connexion)
  oubliTitre: "Mot de passe oublié",
  oubliRecevoir: "Recevoir un code",
  oubliRetour: "Retour à la connexion", // comme la toile (C. Mot de passe oublié), sous la carte
  oubliCodeParti: (courriel: string) => `Si ${courriel} a un compte, un code vient d'y partir.`,
  oubliChanger: "Changer le mot de passe",
  oubliFait: "Mot de passe changé. Tous vos appareils sont déconnectés.",
  // La première protection, dans la nouvelle DA (toile Connexion, E. Double authentification, 29.11.2026)
  premiereTitre: "Sécurisez votre compte",
  premiereCle: "Clé d'accès",
  premiereAppli: "Application d'authentification",
  recommande: "Recommandé",
  confirmerMotDePasse: "Votre mot de passe",
  continuer: "Continuer",
  codeQr: "Code QR", // la maquette du 22.12.2026, pour les lecteurs d'écran
  cle: "Clé",
  code: "Code à 6 chiffres",
  verifier: "Vérifier",
  codesSecours: "Codes de secours",
  codesNotes: "J'ai noté mes codes",
  codesNotesConfirmer: "Avez-vous noté vos codes de secours ?",
  passer: "Passer",
  // La connexion avec code
  codeTitre: "Code de connexion",
  codeAppli: "Le code de votre application",
  codeSecours: "Utiliser un code de secours",
  codeSecoursChamp: "Code de secours",
  // L'espace
  seDeconnecter: "Se déconnecter",
  seDeconnecterConfirmer: "Vous déconnecter ?",
  annuler: "Annuler",
  // La conversation
  /** Le nom du champ de la conversation (la toile, Main : `<label class="sr" for="message">`), sans texte d'attente. */
  ecrire: "Votre message",
  envoyer: "Envoyer",
  plusAnciens: "Messages plus anciens",
  sansReponse: "Pas encore de réponse.",
  enAttente: "Votre clone écrit",
  // La tâche confiée à un agent, dans le fil (maquette et textes validés par Julien le 24.12.2026). « à » et le prénom ne se
  // séparent pas en fin de ligne.
  confiee: {
    enCours: (clone: string, agent: string, objet?: string) => (objet ? `${clone} confie à\u00A0${agent} ${objet}` : `${clone} confie une tâche à\u00A0${agent}`),
    faite: (clone: string, agent: string, objet?: string) => (objet ? `${clone} a confié à\u00A0${agent} ${objet}` : `${clone} a confié une tâche à\u00A0${agent}`),
    arretee: "Arrêtée",
    interrompue: "Interrompue",
  },
  reglages: "Réglages",
  // Les pièces jointes d'un message (lot H ; toile, Main : .joindre, .pj-plateau, .doc-msg)
  pieces: {
    joindre: "Joindre un document",
    plateau: "Pièces jointes",
    retirer: (nom: string) => `Supprimer ${nom}`,
    envoi: "Envoi",
    /** Le bouton qui ouvre une pièce du fil, et celui qui ferme son aperçu (la toile, docOuvrirLib et .vd-x). */
    ouvrir: (nom: string) => `Voir l’aperçu de ${nom}`,
    fermerApercu: "Fermer l’aperçu",
    /** Le genre affiché, tiré de l'extension (la toile, typeDoc) ; une autre extension s'affiche en capitales, 3 lettres au plus. */
    genres: { pdf: "PDF", doc: "DOC", docx: "DOC", txt: "DOC", rtf: "DOC", odt: "DOC", xls: "XLS", xlsx: "XLS", csv: "XLS", png: "PNG", jpg: "JPG", jpeg: "JPG", webp: "JPG", gif: "JPG", heic: "JPG" } as Record<string, string>,
    /** La toile sépare le genre et la taille d'un point médian, exclu des textes de la console : la virgule le remplace, à trancher. */
    meta: (genre: string, taille: string) => `${genre}, ${taille}`,
    /** La taille d'un fichier (la toile, tailleTxt). */
    taille: (o: number) => (o < 1024 ? `${o} o` : o < 1048576 ? `${Math.round(o / 1024)} Ko` : `${(o / 1048576).toFixed(1).replace(".", ",")} Mo`),
    // Les pièces d'un mail à valider, et du journal (proposé le 25.12.2026, à relire par Julien)
    ligne: (nom: string, meta: string) => `${nom} (${meta})`,
    sansNom: "Pièce au nom illisible",
    tailleInconnue: "taille inconnue",
    /** Des pièces qui ne sont plus là, dans l'aperçu et au « oui » ; ou une pièce qui n'a plus le droit de partir. */
    disparues: (n: number) => (n > 1 ? `${n} pièces jointes de ce mail n'existent plus. Écartez-le, puis redemandez-le.` : "Une pièce jointe de ce mail n'existe plus. Écartez-le, puis redemandez-le."),
    refusee: "Une pièce jointe de ce mail ne peut pas être envoyée. Écartez-le, puis redemandez-le.",
    /** Le nom de la rangée : une pièce, ou plusieurs. */
    duMail: (n: number) => (n > 1 ? "Pièces jointes" : "Pièce jointe"),
    tropLourde: (mo: number) => `Plus de ${mo} Mo`,
    typeRefuse: "Type non pris en charge",
    illisible: "Illisible",
    // Pas dans la toile : à valider par Julien (repris de textes existants)
    nomInvalide: "Vérifiez les champs.",
    tropDePieces: "Vérifiez les champs.",
    tropLourdes: "Vérifiez les champs.",
    /** Les documents de l'agent, ou du compte, pleins (repris de etatsSource.plafond). */
    documentsPleins: "Limite atteinte",
  },
  // La coquille du logiciel (toile, Rail et barre du bas ; lot 5 de l'audit)
  vosAgents: "Vos agents",
  navigation: "Navigation",
  conversations: "Conversations",
  votreClone: "Votre clone",
  /** Dans la barre, pour qui a aussi l'agent de son entreprise : le lien vers cet espace (docs/clones-et-agents.md, règle 7 ; proposé le 22.12.2026). */
  votreEntreprise: "Votre entreprise",
  /** Sous son visage, dans sa fiche : ce qui le distingue des autres agents (docs/clones-et-agents.md ; proposé le 22.12.2026, à relire par Julien). */
  cloneFait: "Il a appris de vous.",
  rabattreBarre: "Rabattre la barre",
  ouvrirBarre: "Ouvrir la barre",
  toutesConversations: "Toutes les conversations",
  // Les agents (lot A du multi-agents ; toile, Nouveau, Rail et la fiche de Main)
  agents: {
    nouvelAgent: "Nouvel agent",
    fermer: "Fermer",
    sonPrenom: "Son prénom",
    // Ce qu'un agent a appris : son métier, le mot de la Marketplace (docs/clones-et-agents.md, règle 2 ; la toile écrit
    // « Sa spécialité » et « Spécialités »).
    saSpecialite: "Son métier",
    specialites: "Métiers",
    autre: "Autre",
    /** La spécialité d'un agent créé sans en choisir une (la toile, Nouveau : son rôle). */
    generaliste: "Généraliste",
    retirer: (nom: string) => `Retirer «\u00A0${nom}\u00A0»`,
    /** Vos propres mots, proposés en dernier dans la liste des spécialités. */
    vosMots: (texte: string) => `«\u00A0${texte}\u00A0»`,
    sonImage: "Son image",
    sonImageMascotte: (nom: string) => `Son image\u00A0: ${nom}`,
    aRecadrer: "Son image, à recadrer",
    mascottes: "Mascottes",
    votreGalerie: "Votre galerie",
    choisirPhoto: "Choisir une photo",
    zoom: "Zoom",
    pivoter: "Pivoter",
    changerPhoto: "Changer de photo",
    creer: "Créer",
    renommer: "Renommer",
    sonNom: "Son nom",
    image: "Image",
    couleur: "Couleur",
    // Sa voix (la toile, Main : .f-voix). Les noms et les caractères des voix viennent de la porte.
    voix: "Voix",
    vitesse: "Vitesse",
    normale: "Normale",
    langue: "Langue",
    /** Une langue que la porte propose sans nom ici ne se montre pas. */
    langues: { auto: "Automatique", fr: "Français", en: "Anglais", de: "Allemand", it: "Italien", es: "Espagnol" } as Record<string, string>,
    supprimerConfirmer: (prenom: string) => `Supprimer ${prenom} et tout ce qu’il garde\u00A0?`,
    // Les refus de la porte (pas dans la toile : à valider par Julien)
    prenomRefuse: "Prénom refusé.",
    specialiteRefusee: "Métier refusé.",
    imageRefusee: "Image refusée.",
    tropDAgents: (n: number) => `${n} agents au plus.`,
    // La conversation d'un agent (docs/clones-et-agents.md, lot 2 ; textes proposés le 22.12.2026, à relire par Julien).
    /** L'annonce pendant qu'il répond, comme « Votre clone écrit ». */
    ecrit: (prenom: string) => `${prenom} écrit`,
    /** L'agent de l'adresse n'existe pas, ou plus. */
    introuvable: "Cet agent n’existe plus.",
    // Sa fiche : ce qu'il a appris, un métier, là où le clone a appris de vous ; et ce qu'il tient du clone.
    sait: "Il connaît son métier, et ce que votre clone sait de vous.",
  },
  // Les états communs (toile, Main, réglage « Réseau » ; lot 5 de l'audit)
  chargement: "Chargement",
  souci: "Un souci est survenu.",
  conversationIndisponible: "La conversation ne s'affiche pas.",
  horsLigne: "Hors ligne",
  nonEnvoye: "Non envoyé",
  sessionExpiree: "Session expirée",
  seReconnecter: "Se reconnecter",
  // « À bientôt », après la déconnexion (toile, Pièces : Deconnexion)
  aBientotTitre: "À bientôt",
  aBientot: (prenom: string) => `À bientôt, ${prenom}`,
  // Les Réglages en bento (toile, Reglages ; lot 5 de l'audit) : une seule place pour chaque réglage
  sectionsReglages: {
    general: "Général",
    portrait: "Portrait",
    autonomie: "Autonomie",
    applications: "Applications",
    confidentialite: "Confidentialité",
    compte: "Compte et sécurité",
    utilisation: "Utilisation",
    forfait: "Forfait et crédits",
    aide: "Aide",
  } as Record<string, string>,
  fermerReglages: "Fermer les réglages",
  groupeCompte: "Compte",
  apparence: "Apparence",
  langueRegion: "Langue et région",
  theme: "Thème",
  themes: { clair: "Clair", sombre: "Sombre", systeme: "Système" } as Record<string, string>,
  themeVersSombre: "Passer au thème sombre",
  themeVersClair: "Passer au thème clair",
  vosBulles: "Vos bulles",
  couleursBulles: { neutre: "Neutre", bleu: "Bleu", violet: "Violet", rose: "Rose", rouge: "Rouge", orange: "Orange", ambre: "Ambre", vert: "Vert", turquoise: "Turquoise" } as Record<string, string>,
  orthographe: "Vérifier l'orthographe pendant la saisie",
  // Réglages, Général, sous « Votre entreprise » : le pont avec l'agent de l'entreprise (docs/pont-agent-clone.md). Les nombres
  // sont ceux du clone (BORNES_PONT.parJour et partDuMois, et le prix d'une réponse préparée).
  questionsEntreprise: "Recevoir les questions de l'agent de mon entreprise",
  questionsEntrepriseSous: "Votre clone prépare la réponse, vous la validez avant l'envoi. 2 crédits par question. Au plus 10 questions par jour, et un quart des crédits compris dans votre forfait. Ce quart dépensé, les questions restent sur WhatsApp jusqu'au retour de vos crédits. Celles qui arrivent pendant une pause y restent aussi.",
  copierAdresse: "Copier l'adresse e-mail",
  adresseCopiee: "Adresse copiée",
  garderConversations: "Garder vos conversations",
  conservations: { "30_jours": "30 jours", "1_an": "1 an", toujours: "Toujours" } satisfies Record<string, string>,
  toutesVosDonnees: "Toutes vos données",
  supprimerLeCompte: "Supprimer le compte",
  supprimerLeClone: "Supprimer le clone",
  supprimer: "Supprimer",
  // Aide (toile, Réglages › Aide ; lot 4 de l'audit) : écrire à MEGGA, l'identifiant à donner au support
  aideEcrireAMegga: "Écrire à MEGGA",
  aideEcrire: "Écrire",
  identifiantSupport: "Identifiant de support",
  // Les textes légaux, sur le site (lot 1 de l'audit) : un lien, jamais une page du logiciel.
  conditionsUtilisation: "Conditions d’utilisation",
  politiqueConfidentialite: "Politique de confidentialité",
  // La connexion de Gmail ou d'Outlook (toile v250) : l'accord exprès pour les données sensibles, suivi du lien vers la politique.
  accordBoite: "J'accepte que mon clone lise mes e-mails, données sensibles comprises.",
  // Les comptes et le portrait (lots C2.3 et C2.4)
  services: { gmail: "Gmail", google_agenda: "Agenda Google", outlook: "Outlook", outlook_agenda: "Agenda Outlook" } as Record<string, string>,
  brancher: (s: string) => `Connecter ${s}`,
  brancherConfirmer: (s: string) => `Connecter ${s} ?`,
  // L'autorisation d'agir (lot C4.2)
  brancheAgir: (s: string) => `${s} connecté, actions autorisées`,
  autoriserActions: "Autoriser les actions",
  autoriserConfirmer: (s: string) => `Autoriser votre clone à agir dans ${s} ?`,
  compteRefuse: "Compte non connecté.",
  erreurBranchement: "Connexion impossible.",
  erreurSecret: "Jamais de mot de passe ni de code.",
  accepter: "Accepter",
  refuser: "Refuser",
  acceptee: "Acceptée",
  sections: { faits: "Vous", personnes: "Vos proches", regles: "Vos règles", missions: "Vos missions" } as const,
  aConfirmer: "À confirmer",
  retirer: "Retirer",
  retirerConfirmer: "Retirer cette ligne ?",
  corriger: "Corriger",
  portraitVide: "Rien pour l'instant.",
  sources: {
    dit: "Dit par vous",
    accueil: "Dit par vous",
    mail_recu: "Lu dans vos mails",
    mail_envoye: "Lu dans vos mails",
    clone: "Noté par votre clone",
    ingestion: "Lu dans vos mails",
    gmail_envoyes: "Lu dans vos mails",
    gmail_recus: "Lu dans vos mails reçus",
  } as Record<string, string>,
  luDans: (n: number, recus = false) => `Lu dans ${n} mails${recus ? " reçus" : ""}`,
  // Les écrans Portrait, Comptes et Autonomie (lot C2.4)
  retour: "Retour",
  fournisseurs: { google: "Google", microsoft: "Microsoft" } as Record<string, string>,
  debrancherConfirmer: (f: string) => `Déconnecter votre compte ${f} ?`,
  debranche: "Compte déconnecté.",
  debrancheNonConfirme: "Compte déconnecté ici. Google n'a pas encore confirmé.",
  domaines: { mails: "Mails", agenda: "Agenda", administratif: "Administratif" } as Record<string, string>,
  niveaux: { observer: "Observer", proposer: "Proposer", agir: "Agir et rendre compte" } as Record<string, string>,
  enregistrer: "Enregistrer",
  // Mes sources, les brouillons, les questions (lot C3.4)
  genresSource: { gmail_envoyes: "Mails envoyés", gmail_recus: "Mails reçus", agenda: "Agenda" } as Record<string, string>,
  etatsSource: { non_choisie: "Non lue", en_cours: "Lecture en cours", finie: "Lue", arretee: "Arrêtée", plafond: "Limite atteinte", a_rebrancher: "Compte à reconnecter" } as Record<string, string>,
  periode: "Période",
  mois: (n: number) => (n === 1 ? "1 mois" : `${n} mois`),
  lire: "Lire",
  // Le nom d'une source dans une phrase, avec son article.
  sourceDans: { gmail_envoyes: "vos mails envoyés", gmail_recus: "vos mails reçus", agenda: "votre agenda" } as Record<string, string>,
  arreter: "Arrêter",
  effacerSource: "Effacer",
  effacerSourceConfirmer: (s: string) => `Arrêter et effacer tout ce qui vient de ${s} ?`,
  lus: (lus: number, sur: number) => (sur > lus ? `${lus} sur ${sur}` : `${lus}`),
  aucuneBoite: "Aucune boîte mail connectée.",
  appris: (a: { personnes: number; faits: number }) =>
    [
      a.personnes ? `${a.personnes} ${a.personnes > 1 ? "contacts reconnus" : "contact reconnu"}` : "",
      a.faits ? `${a.faits} ${a.faits > 1 ? "faits notés" : "fait noté"}` : "",
    ]
      .filter(Boolean)
      .join(", "),
  premierService: "Des réponses à vos mails",
  preparer: "Préparer",
  preparation: "Préparation en cours",
  aucunBrouillon: "Aucun mail n'attend de réponse.",
  garder: "Garder",
  ecarter: "Écarter",
  garde: "Gardé",
  copier: "Copier",
  copie: "Copié",
  // Le menu d'un message (toile, Main : menuMsg) : son nom pour les lecteurs d'écran, ses lignes, sa note.
  menuMessage: {
    votre: "Votre message",
    de: (nom: string) => `Message de ${nom}`,
    copier: "Copier",
    telecharger: "Télécharger",
    copie: "Copié",
    // La réponse d'un agent remise au clone (docs/clones-et-agents.md, levier 2 ; proposé le 22.12.2026, à relire par Julien) :
    // la ligne du menu, puis ce qui arrive dans la saisie du clone, que le titulaire complète et envoie lui-même.
    transmettreA: (nom: string) => `Transmettre à ${nom}`,
    /** L'en-tête de ce qui arrive dans la saisie ; le texte le suit (lib/clone-menu.ts, texteTransmis). */
    transmis: (prenom: string) => `${prenom} a répondu\u00A0:\n\n`,
  },
  // Le menu d'un agent dans la barre (toile, Rail : menuDe).
  menuRail: {
    ouvrirFiche: "Ouvrir la fiche",
    renommer: "Renommer",
  },
  ouvrirGmail: "Ouvrir dans Gmail",
  questions: "Questions",
  oui: "Oui",
  non: "Non",
  rebrancher: (s: string) => `Reconnecter ${s}`,
  rebrancherConfirmer: (s: string) => `Reconnecter ${s} ?`,
  // Le jeu « Qui a écrit ça ? » (lot C3.5)
  jeu: "Qui a écrit ça ?",
  rejouer: "Rejouer",
  reessayer: "Réessayer",
  enPause: "Votre clone est en pause.",
  limiteDuJour: "Limite du jour atteinte.",
  reponseA: "Réponse A",
  reponseB: "Réponse B",
  laMienne: "C’est la mienne",
  laMienneDe: (x: string) => `C’est la mienne : ${x}`,
  laVotre: "La vôtre",
  cloche: "Ce qui cloche dans l’autre",
  bienVu: "Bien vu.",
  rate: "C’était l’autre.",
  suivant: "Tour suivant",
  voirResultat: "Voir le résultat",
  resultat: (trompes: number, tours: number) =>
    trompes > 0 ? `Votre clone vous a trompé ${trompes} fois sur ${tours}.` : tours === 1 ? "Vous avez reconnu votre réponse." : `Vous avez reconnu vos ${tours} réponses.`,
  jeuLimite: "Trois parties par jour.",
  jeuAucun: "Pas assez de réponses dans votre boîte.",
  // La file « À valider » et le journal (lot C4.1)
  aValider: "À valider",
  /** Sous l'origine d'une action à valider : qui l'a préparée, le clone ou un agent (proposé le 22.12.2026, à relire par Julien). */
  preparePar: (prenom: string) => `Préparé par ${prenom}`,
  /** Une routine à relais : le clone écrit d'après ce qu'un agent lui a remis, et cet agent a pu lire des contenus d'autres. */
  prepareDApres: (clone: string, agent: string | null) => `Préparé par ${clone}, d'après le travail ${agent ? `de\u00A0${agent}` : "d'un de vos agents"}`,
  /** Ce qu'il faut vérifier avant de valider (30.12.2026, à relire par Julien). */
  signaux: {
    inconnu: "Un destinataire est nouveau pour votre clone. Vérifiez son adresse.",
    non_verifie: "Votre clone n'a pas pu vérifier qui verra cela. Vérifiez avant de valider.",
    lien: "Un lien est nouveau pour votre clone. Vérifiez où il mène.",
  },
  relaisPrudence: "Ce travail a pu s'appuyer sur des messages reçus. Vérifiez le destinataire, les liens et les montants.",
  journal: "Journal",
  // La planche Marketplace (textes de la toile, au signe près).
  marketplace: {
    titre: "Marketplace",
    compte: (n: number) => `${n} agents`,
    chercher: "Chercher un métier",
    domaines: "Domaines",
    tous: "Tous",
    pourVous: "Pour vous",
    // Les cinq familles, par leur clé dans l'adresse (clone-marketplace-familles.json).
    familles: {
      "marketing-ventes-design": "Marketing, ventes et design",
      "finance-gestion": "Finance et gestion",
      "metiers-sante": "Métiers et santé",
      "savoirs-recherche": "Savoirs et recherche",
      technique: "Technique",
    } as Record<string, string>,
    toutVoir: "Tout voir",
    vide: "Aucun métier trouvé",
    ajouter: "Ajouter",
    ouvrir: "Ouvrir",
    annuler: "Annuler",
    fait: "Ce qu’il fait pour vous",
    quand: "Quand l’appeler",
    fermer: "Fermer",
    // La planche écrit une espace simple avant les deux-points ; la console met l'insécable (textes.test.ts).
    voir: (nom: string) => `Voir la fiche\u00A0: ${nom}`,
  },
  // La planche Recherche (textes de la toile, au signe près).
  recherche: {
    chercher: "Chercher",
    champ: "Chercher dans le logiciel",
    effacer: "Effacer",
    annuler: "Annuler",
    resultats: "Résultats",
    recentes: "Recherches récentes",
    voirLes: (n: number) => `Voir les ${n}`,
    voirPlus: "Voir plus",
    aucun: "Aucun résultat",
    retirer: (r: string) => `Retirer « ${r} »`,
    // Une routine trouvée (la planche Recherche) : « Prévu », puis quand. La planche les sépare par un point médian, que la
    // console n'écrit pas : une virgule, comme pour Utilisation.
    prevu: (quand: string) => `Prévu, ${quand.charAt(0).toLowerCase()}${quand.slice(1)}`,
    // Une ligne du portrait trouvée (la planche Recherche) : la section des Réglages, puis son groupe (« Portrait, Vos proches ») ;
    // une virgule pour le point médian de la planche, comme « Prévu ».
    dans: (section: string, groupe: string) => `${section}, ${groupe}`,
    // Messages et Documents (la planche Recherche, au signe près) ; le point médian de la planche devient une virgule.
    messages: "Messages",
    documents: "Documents",
    vous: "Vous",
    // Les lignes des Réglages qu'on cherche (la planche Recherche, `IX.reglages`), au signe près, seulement celles qui ont une
    // place dans les Réglages de la console : [titre, mots qui la trouvent aussi].
    reglages: {
      theme: ["Thème", "clair sombre mode apparence couleurs"],
      bulles: ["Vos bulles", "couleur messages apparence"],
      orthographe: ["Vérifier l’orthographe pendant la saisie", "correcteur fautes"],
      deconnexion: ["Se déconnecter", "déconnexion quitter sortir"],
      // Pas dans la planche (proposé le 25.12.2026, à relire par Julien).
      pause: ["Mettre en pause", "arrêter stop suspendre reprendre"],
      portrait: ["Portrait", "ce qu’il sait souvenirs mémoire"],
      autonomie: ["Autonomie", "accord seul demander permission"],
      applications: ["Applications", "connecter intégrations outils comptes"],
      garder: ["Garder vos conversations", "historique durée effacer"],
      donnees: ["Toutes vos données", "exporter télécharger copie"],
      supprimer: ["Supprimer le compte", "fermer effacer mon compte"],
      // À la place de la précédente, pour un compte dont le clone se supprime seul (lignesReglages).
      supprimerClone: ["Supprimer le clone", "fermer effacer mon compte"],
      coordonnees: ["Nom et coordonnées", "nom e-mail mail téléphone"],
      cles: ["Clés d’accès", "passkey empreinte face id"],
      motDePasse: ["Mot de passe", "changer mot de passe"],
      doubleAuthentification: ["Double authentification", "deux facteurs application d’authentification code"],
      appareils: ["Appareils connectés", "ordinateur téléphone session"],
      activite: ["Activité récente", "connexions alerte sécurité"],
      utilisation: ["Utilisation", "consommation crédits jours agents applications"],
      forfait: ["Forfait et crédits", "offre abonnement prix crédits"],
      abonnement: ["Abonnement", "carte paiement essai résilier stripe"],
      factures: ["Factures", "reçus paiements carte"],
      acheter: ["Acheter des crédits", "crédits épuisés recharge achat"],
      usage: ["Continuer à l’usage", "crédits épuisés dépassement"],
      plafond: ["Plafond du mois", "limite dépenses"],
    } satisfies Record<string, readonly [string, string]>,
  },
  // La toile, À valider : le titre de l'écran vide, sans point.
  rienAValider: "Rien à valider",
  // Les dernières heures d'une carte (la toile, lot 2, choix de Julien du 29.11.2026).
  plusQue: (heures: number) => `Plus que ${heures} h`,
  // Le nom du champ du texte en édition (la toile, À valider : une étiquette pour les lecteurs d'écran seulement).
  leTexte: "Le texte",
  // La toile, Journal : `.vide-j`, sous la tête du clone.
  journalVide: "Rien pour l’instant",
  // La tâche en cours dans « Fait » (la toile) : « En cours » sur sa ligne, « Arrêter » quand elle est ouverte, « Arrêtée » après.
  journalArretee: "Arrêtée",
  // La toile, Journal : la ligne de confidentialité d'une tâche ouverte (`conf`, et MASQ pour une tâche vue par un partenaire).
  // Sans élément masqué, la première moitié du texte de la toile, seule.
  journalResteeChezMegga: "Restée chez MEGGA",
  journalVuePartenaire: (masques: number) =>
    masques > 0 ? `Vue par un partenaire IA externe, ${masques} ${masques > 1 ? "éléments masqués" : "élément masqué"}` : "Vue par un partenaire IA externe",
  // ---------------------------------------------------------------------------------------------------------------------
  // Proposé, à valider par Julien (lot J3 du Journal, 31.12.2026). Aucun texte de ce bloc n'est de lui : le Journal par tâche
  // reçoit des clés (titres, étapes, causes) dont il n'a pas encore écrit les phrases.
  // ---------------------------------------------------------------------------------------------------------------------
  journalPropose: {
    // Le titre d'un passage de tri, selon son moment ; puis celui d'une tâche dont le titre ne se lit plus.
    tri: {
      nuit: "Trier les mails de la nuit",
      matin: "Trier les mails du matin",
      apres_midi: "Trier les mails de l’après-midi",
      soir: "Trier les mails du soir",
    } as Record<string, string>,
    sansTitre: "Une tâche",
    // Les étapes d'une tâche ouverte qui ont abouti : au passé, le nom d'abord. `n` : combien d'actions la ligne regroupe.
    etapes: {
      envoyer_mail: (a: string, n: number) => (n > 1 ? `${n} mails envoyés` : a ? `Mail envoyé à ${a}` : "Mail envoyé"),
      archiver_mail: (de: string, n: number) => (n > 1 ? `${n} mails archivés` : de ? `Mail de ${de} archivé` : "Mail archivé"),
      etiqueter_mail: (de: string, n: number) => (n > 1 ? `${n} mails étiquetés` : de ? `Mail de ${de} étiqueté` : "Mail étiqueté"),
      creer_evenement: (titre: string, n: number) => (n > 1 ? `${n} événements créés` : titre ? `Événement «\u00A0${titre}\u00A0» créé` : "Événement créé"),
      modifier_evenement: (titre: string, n: number) => (n > 1 ? `${n} événements modifiés` : titre ? `Événement «\u00A0${titre}\u00A0» modifié` : "Événement modifié"),
      // `reponse` : ce qui a été répondu, quand le clone le dit (accepted, declined, tentative).
      repondre_invitation: (titre: string, n: number, reponse = "") =>
        n > 1 ? `${n} réponses envoyées`
        : reponse === "accepted" ? (titre ? `Invitation «\u00A0${titre}\u00A0» acceptée` : "Invitation acceptée")
        : reponse === "declined" ? (titre ? `Invitation «\u00A0${titre}\u00A0» déclinée` : "Invitation déclinée")
        : reponse === "tentative" ? (titre ? `Réponse «\u00A0Peut-être\u00A0» envoyée pour «\u00A0${titre}\u00A0»` : "Réponse «\u00A0Peut-être\u00A0» envoyée")
        : titre ? `Réponse envoyée pour «\u00A0${titre}\u00A0»` : "Réponse envoyée",
      lire_mail: (n: number) => (n > 1 ? `${n} mails lus` : "1 mail lu"),
      confier: (agent: string) => (agent ? `Tâche confiée à ${agent}` : "Tâche confiée"),
      // Une action dans une application dont le geste n'a pas encore son texte.
      application: (application: string, n: number) => (n > 1 ? `${n} actions dans ${application}` : `Action dans ${application}`),
    },
    // Une étape qui n'a pas abouti : l'action comme À valider la dit, puis son issue, par les mots des résultats.
    etapeIssue: (action: string, issue: string) => `${action}, ${issue}`,
    etapeIssuePlusieurs: (action: string, issue: string, n: number) => `${action}, ${issue}, ${n} fois`,
    // La cause d'un « Échec » ou d'un « À vérifier », en dernière étape. `application` : celle de l'étape en cause, si elle est connue.
    causes: {
      sans_reponse: (application: string) => `${application || "L’application"} n’a pas répondu`,
      sans_reponse_a_verifier: (application: string) => (application ? `L’action est peut-être faite, à vérifier dans ${application}` : "L’action est peut-être faite, à vérifier"),
      erreur_application: (application: string) => `${application || "L’application"} a refusé`,
      reponse_retiree: (application: string) => (application ? `La réponse de ${application} a été écartée` : "La réponse de l’application a été écartée"),
      hors_forme: (application: string) => (application ? `La réponse de ${application} n’était pas lisible` : "La réponse de l’application n’était pas lisible"),
      coupe_megga: "MEGGA avait arrêté le clone",
      limite_jour: "La limite du jour était atteinte",
      passerelle: "Une panne de notre côté",
      modele_erreur: "Une panne de notre côté",
      modele_refus: "Le clone n’a pas pu traiter cette demande",
      routine_panne: "La routine n’a pas pu se lancer",
      interrompue: "La tâche a été interrompue",
    },
  },
  // La toile, Journal : les deux vues (`.vues`), et « Prévu », les routines du titulaire.
  journalVue: "Vue",
  fait: "Fait",
  prevu: {
    titre: "Prévu",
    filtres: "Agent",
    tous: "Tous",
    nouvelle: "Nouvelle routine",
    plein: (n: number) => `${n} routines au plus`,
    liste: "Routines",
    aucune: "Aucune routine",
    erreur: "Le Journal ne s’affiche pas.",
    qui: "Qui",
    /** Qui, pour un agent qui ne peut plus travailler (la toile sépare le nom d'un point médian, que le dépôt n'écrit pas). */
    quiParti: (nom: string) => `${nom}, supprimé`,
    consigne: "Consigne",
    prochaine: "Prochaine",
    derniere: "Dernière",
    reponse: "Réponse",
    // La routine à relais (docs/clones-et-agents.md, levier 5) : l'agent prépare, le clone propose, la personne valide.
    relais: "Relais",
    passerLeRelais: (clone: string) => `Passer le relais à\u00A0${clone}`,
    relaisSous: (agent: string, clone: string) => `${agent} prépare, ${clone} écrit les messages et vous les propose dans À\u00A0valider. Une tâche de plus à chaque fois.`,
    relaisEtat: (clone: string, etat: string) => `${clone}, ${etat}`,
    relaisSansRemise: "rien reçu",
    relaisIncomplet: "Relais non passé",
    voir: "Voir",
    mettreEnPause: "Mettre en pause",
    reprendre: "Reprendre",
    supprimerQuestion: (texte: string) => `Supprimer « ${texte} » ?`,
    modifierTitre: "Modifier la routine",
    creer: "Créer",
    quand: "Quand",
    types: { une: "Une fois", jour: "Chaque jour", semaine: "Chaque semaine", mois: "Chaque mois" },
    jour: "Jour",
    jourDuMois: "Jour du mois",
    leJour: (n: number) => `Le ${n === 1 ? "1er" : n}`,
    /** La dernière occurrence : son jour et son heure, puis ce qui lui est arrivé (la toile les sépare d'un point médian). */
    derniereEtat: (quand: string, etat: string) => `${quand}, ${etat}`,
    // L'état d'une routine (la toile, ETATS et la ligne) ; « Arrêtée par vous » : la toile, une tâche arrêtée dans « Fait ».
    etats: {
      faite: "Faite",
      a_valider: "À valider",
      pause: (nom: string) => `${nom} en pause`,
      coupee: "Arrêtée par MEGGA",
      attente: "Crédits épuisés",
      plafond: "Plafond atteint",
      en_retard: "Manquée",
      panne: "Échec",
      indisponible: "Agent supprimé",
      arretee: "Arrêtée par vous",
    },
    terminee: "Terminée",
    enPause: "En pause",
    // « Lancer maintenant » (la toile, .rt-act) : le bouton, puis « Lancée » éteint ; la ligne dit « En cours » et la dernière
    // fois « Maintenant », jusqu'à ce que le clone note l'occurrence.
    lancer: "Lancer maintenant",
    lancee: "Lancée",
    enCours: "En cours",
    maintenant: "Maintenant",
  },
  actions: {
    repondre: (x: string) => `Répondre à ${x}`,
    ecrire: (x: string) => `Écrire à ${x}`,
    // Sans nom : la question d'un visiteur, passée par l'agent de l'entreprise (docs/pont-agent-clone.md).
    repondreVisiteur: "Répondre à un visiteur",
    archiverDe: (x: string) => `Archiver le mail de ${x}`,
    archiver: "Archiver un mail",
    creer: (titre: string) => `Créer « ${titre} »`,
    etiqueterDe: (x: string) => `Étiqueter le mail de ${x}`,
    etiqueter: "Étiqueter un mail",
    modifier: (titre: string) => `Modifier « ${titre} »`,
    modifierUn: "Modifier un événement",
    repondreInvitation: {
      accepted: (titre: string) => (titre ? `Accepter « ${titre} »` : "Accepter une invitation"),
      declined: (titre: string) => (titre ? `Décliner « ${titre} »` : "Décliner une invitation"),
      tentative: (titre: string) => (titre ? `Répondre « Peut-être » à « ${titre} »` : "Répondre « Peut-être » à une invitation"),
    } as Record<string, (titre: string) => string>,
    // Un outil tiers (lot C4.6a du clone) : son nom chez l'éditeur, et l'éditeur.
    tiers: (outil: string, serveur: string) => `Utiliser ${outil} sur ${serveur}`,
    autre: "Une action",
  },
  causes: {
    demande: (t: string) => `Votre demande : « ${t} »`,
    mail: (de: string, sujet: string) => (sujet ? `Mail de ${de} : ${sujet}` : `Mail de ${de}`),
    mailRecu: "Un mail reçu",
    mission: "Une de vos missions",
    // Brouillon, texte à écrire par Julien.
    routine: "Une de vos routines",
    // Une action proposée par une routine qui a un titre (la toile, À valider, 03.12.2026).
    routineTitre: (titre: string) => `Routine « ${titre} »`,
    regle: "Une de vos règles",
    entreprise: "Question reçue par l'agent de votre entreprise",
  },
  // La routine dite (toile « Logiciel du clone », Main : roCarte et horaire) : la carte de la conversation, et sa phrase de « Quand ».
  routine: {
    sous: "Routine",
    acceptee: "Routine acceptée",
    refusee: "Routine refusée",
    // Brouillon, texte à écrire par Julien.
    fermee: "Routine fermée",
    qui: "Qui",
    prochaine: "Prochaine",
    joursGroupe: "Jours",
    /** Les pastilles des jours, du lundi au dimanche : leur lettre, et leur nom lu par un lecteur d'écran. */
    pastilles: [
      ["L", "Lundi"],
      ["M", "Mardi"],
      ["M", "Mercredi"],
      ["J", "Jeudi"],
      ["V", "Vendredi"],
      ["S", "Samedi"],
      ["D", "Dimanche"],
    ],
    /** Les jours dans une phrase, du dimanche (0) au samedi (6). */
    jours: ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"],
    mois: ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."],
    aujourdhui: "Aujourd’hui",
    demain: "Demain",
    hier: "Hier",
    date: (jour: string, n: number, mois: string) => `${jour} ${n} ${mois}`,
    /** Le même, avec l'année, quand ce n'est pas l'année en cours (décision de Julien du 13.12.2026). */
    dateAnnee: (jour: string, n: number, mois: string, annee: number) => `${jour} ${n} ${mois} ${annee}`,
    instant: (jour: string, heure: string) => `${jour}, ${heure}`,
    heure: (h: number, mn: number) => `${h} h${mn ? ` ${String(mn).padStart(2, "0")}` : ""}`,
    chaqueJour: (heure: string) => `Chaque jour, ${heure}`,
    enSemaine: (heure: string) => `En semaine, ${heure}`,
    chaque: (jours: string, heure: string) => `Chaque ${jours}, ${heure}`,
    chaqueMois: (jour: number, heure: string) => `Chaque mois, le ${jour === 1 ? "1er" : jour}, ${heure}`,
    liste: (debut: string, dernier: string) => `${debut} et ${dernier}`,
    // Dans la bulle, avec la carte : la demande était plus fréquente que permis ; ou, sans carte, les 20 routines atteintes.
    borneJour: "Une fois par jour au plus.",
    borneMois: "Le 28 au plus.",
    pleines: "Vous avez déjà 20 routines.",
    // Brouillon, texte à écrire par Julien.
    listeAgents: "Agent",
    // Brouillon, texte à écrire par Julien.
    listeHeures: "Heure",
    // Brouillon, texte à écrire par Julien.
    agentIndisponible: "Cet agent n'est plus disponible.",
    // Brouillon, texte à écrire par Julien.
    enDouble: "Cette routine existe déjà.",
    // Brouillon, texte à écrire par Julien.
    datePassee: "Cette date est passée.",
  },
  // Les règles du titulaire dans le Portrait (proposé le 25.12.2026, à relire par Julien). Ce que chacune fait suit le moteur
  // (clone/src/titulaire/regles.ts et autonomie.ts).
  regles: {
    ajouter: "Ajouter une règle",
    ajouterCourt: "Ajouter",
    texte: "Votre règle",
    exemple: "Ne jamais écrire à ma banque",
    mots: "Mots à bloquer",
    motsFacultatifs: "Mots à bloquer, si vous les connaissez",
    exempleMots: "banque, conseiller",
    separer: "Séparez-les par des virgules.",
    aideMotsFacultatifs: "Séparez-les par des virgules. Sans mots, votre clone en cherche dans votre règle et vous les fait confirmer.",
    ou: "Où elle s'applique",
    partout: "Partout",
    /** Pour le moteur, un e-mail envoyé par une autre application que la messagerie n'est pas un mail : il est « administratif ». */
    aideOu: "Vos applications connectées, hors boîte mail et agenda, relèvent d'«\u00A0Administratif\u00A0» ou de «\u00A0Partout\u00A0».",
    titreMots: "Mots à bloquer pour cette règle",
    attente: "Votre clone cherche les mots à bloquer. D'ici là, il suit cette règle sans rien bloquer.",
    /**
     * Ce que ses mots bloquent, selon où elle s'applique : le moteur ne regarde que les actions de ce domaine. sera : à la saisie ;
     * attend : trouvés, pas encore confirmés ; refuse : confirmés. « autre » : un domaine que l'écran ne propose pas.
     */
    lieux: {
      partout: {
        sera: "Votre clone refusera toute action qui en contient un.",
        attend: "Une action qui en contient un attend votre accord. Confirmez, et elle sera refusée.",
        refuse: (mots: string) => `Votre clone refuse toute action qui contient\u00A0: ${mots}.`,
      },
      mails: {
        sera: "Votre clone refusera tout e-mail qui en contient un.",
        attend: "Un e-mail qui en contient un attend votre accord. Confirmez, et il sera refusé.",
        refuse: (mots: string) => `Votre clone refuse tout e-mail qui contient\u00A0: ${mots}. Vos autres applications connectées ne sont pas concernées.`,
      },
      agenda: {
        sera: "Votre clone refusera tout événement qui en contient un.",
        attend: "Un événement qui en contient un attend votre accord. Confirmez, et il sera refusé.",
        refuse: (mots: string) => `Votre clone refuse tout événement qui contient\u00A0: ${mots}. Vos autres applications connectées ne sont pas concernées.`,
      },
      administratif: {
        sera: "Dans vos applications connectées, hors boîte mail et agenda, votre clone refusera toute action qui en contient un.",
        attend: "Dans vos applications connectées, hors boîte mail et agenda, une action qui en contient un attend votre accord. Confirmez, et elle sera refusée.",
        refuse: (mots: string) => `Dans vos applications connectées, hors boîte mail et agenda, votre clone refuse toute action qui contient\u00A0: ${mots}.`,
      },
      autre: {
        sera: "Votre clone refusera certaines actions qui en contiennent un.",
        attend: "Certaines actions qui en contiennent un attendent votre accord. Confirmez, et elles seront refusées.",
        refuse: (mots: string) => `Votre clone refuse certaines actions qui contiennent\u00A0: ${mots}.`,
      },
    },
    trouves: (mots: string) => `Mots trouvés\u00A0: ${mots}.`,
    /** Sous le texte d'une règle qu'on corrige : ses mots venaient de l'ancien texte. */
    corriger: {
      proposee: "Si vous changez le texte, votre clone cherche de nouveaux mots. Tant qu'il ne les a pas trouvés, cette règle ne bloque rien.",
      active: "Si vous changez le texte, votre clone cherche de nouveaux mots. Tant qu'il ne les a pas trouvés, cette règle ne bloque rien, sauf si vous aviez donné ses mots en l'ajoutant.",
    },
    consigne: "Votre clone suit cette règle, sans mot qui bloque une action.",
    confirmer: "Confirmer",
    changer: "Changer les mots",
    choisir: "Choisir des mots à bloquer",
    rienBloquer: "Ne rien bloquer",
    motsRefuses: "Deux lettres au moins par mot, 200 signes en tout, sans parenthèses ni signes de recherche.",
    /** Le moteur refuse une règle qui porte une donnée sensible, la santé ou un enfant par exemple (contientA, instance.ts). */
    tropPersonnelle: "Cette règle contient un détail trop personnel. Redites-la avec un mot plus général.",
    pasPrete: "Votre clone cherche encore les mots.",
    introuvable: "Cette règle n'existe plus.",
    dejaConfirmee: "Cette règle est déjà confirmée.",
  },
  // La pause du clone par son titulaire (proposé le 25.12.2026, à relire par Julien). Chaque phrase suit le moteur : la décision
  // d'une action (clone/src/titulaire/autonomie.ts), les envois (mains.ts), les routines (routines.ts), les accords
  // (validation.ts), les reprises et les questions à choix (reprise.ts, question.ts), les mails en attente (arret.ts). Un
  // comportement qui change là-bas se corrige ici.
  pause: {
    ligne: "Pause",
    mettre: "Mettre en pause",
    reprendre: "Reprendre",
    etats: {
      marche: "Votre clone travaille selon votre réglage d'autonomie.",
      pause: "En pause. Aucune action ne part, il répond encore à vos messages.",
      megga: "Arrêté par MEGGA, qui seul peut le relancer.",
    },
    inconnu: "L'état de votre clone ne s'affiche pas.",
    // Sous le geste, toujours visible : la pause se pose au clic, sans confirmation (choix de Julien du 29.11.2026).
    details: [
      {
        titre: "Ce qui s'arrête",
        texte: "Les e-mails, les routines, l'usage de vos applications connectées et toute autre action, de votre clone comme de vos agents. Vous pouvez écarter une action à valider, mais ni la valider, ni répondre à une question à choix.",
      },
      {
        titre: "Ce qui est perdu",
        texte: "La demande en cours, une demande prête à reprendre, les e-mails qui devaient partir pendant la pause et les routines manquées. Une action à valider expire à sa date, une question à choix au bout de 48 heures.",
      },
      {
        titre: "Ce qui continue",
        texte: "Votre clone et vos agents répondent à vos messages, avec vos crédits. Vos e-mails et votre agenda sont encore lus, et votre clone apprend de ce que vous lui donnez. Votre abonnement court toujours.",
      },
    ],
    avis: {
      pause: "Votre clone est en pause\u00A0: aucune action ne part, ni de lui ni de vos agents.",
      megga: "MEGGA a arrêté votre clone. Il reprendra quand MEGGA le relancera.",
    },
  },
  // La question à choix dans le fil (proposé le 25.12.2026, à relire par Julien) : ses états, et pourquoi une réponse est refusée.
  choix: {
    repondu: "Répondu",
    fermee: "Question fermée",
    /** Pour les lecteurs d'écran, devant l'option choisie. */
    votreChoix: "Votre choix\u00A0: ",
    /** Crédits épuisés, plafond atteint, essai fini ou facture impayée : cette page dit lequel. */
    cloneAttend: "Votre clone est arrêté. Voyez Forfait et crédits, dans les réglages.",
    agentEnPause: "Cet agent est en pause.",
    agentArchive: "Cet agent est archivé.",
  },
  a: "À",
  objet: "Objet",
  question: "Question",
  sujet: "Sujet",
  quand: "Quand",
  invites: "Invités",
  plage: (debut: string, fin: string) => `${debut} à ${fin}`,
  archiver: "Archiver",
  inviter: "Inviter",
  etiqueter: "Étiqueter",
  modifier: "Modifier",
  envoyerReponse: "Envoyer la réponse",
  etiquette: "Étiquette",
  avant: "Avant",
  apres: "Après",
  nouveauTitre: "Nouveau titre",
  creerEvenement: "Créer",
  expiree: "Expirée",
  dejaTraitee: "Déjà traitée.",
  // La réponse à un visiteur (docs/pont-agent-clone.md) : 1 500 signes, comme sur WhatsApp.
  reponseLongue: "Réponse trop longue : 1 500 signes au plus.",
  // Le plancher (décision de Thomas du 26.11.2026) : un engagement se valide après une authentification forte récente ; sans
  // clé ni application, après le code reçu par e-mail (décision de Julien du 29.11.2026, Q6 de l'audit).
  preuvePlancher: "Confirmez votre identité pour valider cet engagement.",
  cloneCoupe: "Votre clone est arrêté par MEGGA.",
  actionsNonAutorisees: "Actions non autorisées dans Mes comptes.",
  aRebrancher: "Compte à reconnecter.",
  envoiEnCours: "Envoi en cours",
  annulerEnvoi: "Annuler l'envoi",
  annulerEnvoiConfirmer: "Annuler l'envoi de ce mail ?",
  envoiAnnule: "Envoi annulé.",
  dejaParti: "Plus annulable.",
  laisserPartir: "Laisser partir",
  autorisationRefusee: "Autorisation refusée.",
  mailIntrouvable: "Ce mail n'est plus dans la boîte.",
  // Sans nom de fournisseur : Google ou Microsoft (lot C4.5 du clone).
  compteDebranche: "Compte déconnecté.",
  reponsePerdue: "Pas de réponse de votre compte.",
  ouvrir: "Ouvrir",
  signature: "Signature",
  regleInterdit: "Une de vos règles l'interdit.",
  valider: "Valider",
  // Un engagement hors du plancher : il se confirme ; au plancher, la preuve d'identité en tient lieu.
  engagerConfirmer: "Valider cette action ?",
  genresAction: {
    "mails:envoyer": "Mails à envoyer",
    "mails:agir": "Mails à ranger",
    "agenda:agir": "Événements à créer",
    "agenda:envoyer": "Envois de l'agenda",
  } as Record<string, string>,
  toutValider: (n: number) => `Tout valider (${n})`,
  lotPartiel: (faits: number, n: number) => `${faits} sur ${n} validés.`,
  resultats: {
    fait: "Fait",
    valide: "Validé",
    valide_lot: "Validé en lot",
    // Ce que Google en dit (lot C4.2) : à la place du résultat quand rien n'est parti.
    en_attente: "Envoi en cours",
    annule: "Annulé",
    echec: "Échec",
    incertain: "À vérifier",
    retouche: "Validé avec vos retouches",
    refuse: "Écarté",
    expire: "Expiré",
    observer: "Observé",
    refuser: "Bloqué",
  } as Record<string, string>,
  // Mes données
  telechargerConfirmer: "Télécharger toutes vos données ?",
  telechargerBouton: "Télécharger",
  // Supprimer le compte (décision de Julien du 27.11.2026) : pourquoi, des précisions, la confirmation, puis l'identité.
  pourquoiPartir: "Pourquoi partez-vous ?",
  pourquoiSupprimerClone: "Pourquoi supprimez-vous votre clone ?",
  raisonsDepart: {
    cher: "Trop cher",
    "plus-besoin": "Je n’en ai plus besoin",
    attentes: "Il ne fait pas ce que j’attendais",
    complique: "Trop compliqué à utiliser",
    donnees: "Je m’inquiète pour mes données",
    "autre-service": "Je passe à un autre service",
    autre: "Autre",
  },
  precisions: "Précisions",
  supprimerConfirmer: "Supprimer définitivement votre compte ?",
  // Un compte qui a aussi une place dans une entreprise : le clone seul (décision de Julien du 22.12.2026).
  supprimerCloneConfirmer: "Supprimer définitivement votre clone ?",
  supprimerBouton: "Supprimer définitivement",
  // Ce qui s'arrête avec le compte (la toile, Reglages) : l'abonnement ou l'essai ; rien sans abonnement.
  abonnementArrete: (offre: string) => `Votre abonnement ${offre} s’arrête aussi.`,
  essaiArrete: "Votre essai s’arrête aussi.",
  // Les refus
  erreurChamps: "Vérifiez les champs.",
  erreurDejaInscrit: "Cet e-mail a déjà un compte.",
  erreurMotDePasseCourt: "Le mot de passe fait 8 caractères au moins.",
  erreurCode: "Code incorrect.",
  erreurMotDePasse: "Mot de passe incorrect.",
  erreurIndisponible: "Le clone n'est pas encore ouvert.",
  inscriptionFermee: "Inscriptions fermées pour le moment.",
  erreurTropDeDemandes: "Trop de demandes.",
  erreurTropVite: "Trop de messages.",
  erreurTropDInscriptions: "Trop d'inscriptions en même temps. Réessayez dans une minute.",
  erreurPageAncienne: "Cette page a changé. Rechargez-la pour continuer.",
  erreurGenerale: "Un souci est survenu. Réessayez.",
  // Les outils tiers (lots C4.6a et C4.6b du clone)
  nOutils: (n: number) => (n > 1 ? `${n} outils` : `${n} outil`),
  outilAChange: "Sa liste a changé",
  horsCatalogue: "Plus proposé",
  accepterListeConfirmer: (s: string) => `Accepter la nouvelle liste de ${s} ?`,
  outilsAjoutes: "Nouveaux",
  outilsModifies: "Changés",
  outilsRetires: "Retirés",
  outilRefuse: "Outil non connecté.",
  outilsStrict: "Aucun outil tiers au niveau Strict.",
  outilsAChange: "La liste a encore changé.",
  outilDejaBranche: "Déjà connecté.",
  plafondOutils: "Limite d'outils atteinte ce mois-ci.",
  outilInterdit: "Le service a refusé.",
  outilEnAttente: "Outil en attente de votre accord.",
  outilARebrancher: "Connexion à refaire.",
  // Une application à connecter, proposée par le clone dans la conversation (sa carte, puis la fenêtre).
  laissezUtiliser: (s: string) => `Laissez votre clone utiliser ${s}`,
  connecter: "Connecter",
  reconnecter: "Reconnecter",
  connectee: "Connectée",
  gerer: "Gérer",
  seConnecterA: (s: string) => `Se connecter à ${s}`,
  connexionEnCours: "Connexion…",
  connexionAnnulee: "Connexion annulée",
  neRepondPas: (s: string) => `${s} ne répond pas`,
  accesExpire: "Accès expiré",
  // Ce que l'accès permet, dans la fenêtre : la lecture libre, tout le reste soumis à votre accord (C4.6).
  droitsConnexion: (s: string, chezApplication: boolean) => [
    { k: "Lecture", v: "Toujours autorisé" },
    { k: "Écriture", v: "Approbation nécessaire" },
    { k: "Suppression", v: "Approbation nécessaire" },
    ...(chezApplication ? [{ k: "Mot de passe", v: `Saisi chez ${s}` }] : []),
  ],
  // Une application à clé (sous-lot 26.8, toile Main et Applications, cx-fen) : chaque champ nommé dans le champ, puis la
  // réponse de l'application sous les champs.
  champsCle: {
    adresse: "Adresse",
    jeton: "Jeton d’API",
    base: "Base de données",
    identifiant: "Identifiant",
    cleApi: "Clé d’API",
    adresseBoutique: "Adresse de la boutique",
    cleClient: "Clé client",
    secretClient: "Secret client",
    adresseSite: "Adresse du site",
    motDePasseApplication: "Mot de passe d’application",
  },
  avisCle: {
    refusee: (s: string) => `Clé refusée par ${s}.`,
    essais: "Trop d’essais.",
    indispo: (s: string) => `${s} ne répond pas.`,
    refus: (s: string) => `Connexion refusée dans ${s}.`,
  },
  // Ce qu'un outil peut faire, selon MEGGA : montré avant d'accepter une liste qui a changé.
  genresOutil: { lire: "Lit", preparer: "Prépare", agir: "Agit", envoyer: "Envoie", engager: "Engage" } as Record<string, string>,
  outilSansReponse: "Pas de réponse du service.",
  outilDisparu: "Cet outil n'est plus connecté.",
  // Le parrainage (docs/parrainage.md) : l'inscription avec le code du lien d'un parrain (sans champ), puis l'écran Parrainage du menu.
  parrainageIgnore: "Le code de parrainage n'a pas été reconnu. Votre compte est créé.",
  parrainage: "Parrainage",
  parrainageGains: "Ce que chacun gagne",
  gainParrain: (n: string) => `Vous : ${n} crédits quand la personne invitée s'abonne.`,
  gainFilleul: (n: string) => `La personne invitée : ${n} crédits à son premier abonnement.`,
  creditsSansFin: "Les crédits offerts ne périment pas.",
  plafondAnnee: (n: string) => `Jusqu'à ${n} parrainages récompensés par année.`,
  votreLien: "Votre lien",
  votreCode: (code: string) => `Votre code : ${code}`,
  copierLien: "Copier le lien",
  lienCopie: "Lien copié",
  copierALaMain: "La copie n’a pas marché. Sélectionnez le lien pour le copier.",
  partager: "Partager",
  partageTexte: "Créez votre clone MEGGA avec mon lien : des crédits offerts à votre premier abonnement.",
  parrainageInscrits: "Inscrits",
  parrainageRecompenses: "Récompensés",
  parrainageRestants: "Restants cette année",
  changerCode: "Changer de code",
  changerCodeConfirmer: "Changer de code ? L'ancien lien ne vaudra plus.",
  creerCode: "Créer mon code",
  creerCodeConfirmer: "Créer votre code de parrainage ?",
  codeChange: "Votre nouveau code est prêt.",
  parrainageSuspendu: "Votre code de parrainage est suspendu par MEGGA.",
  parrainageConfidentialite: "Vous ne voyez jamais qui s'est inscrit, seulement combien.",
  // Apprendre : le mode Learning et le learning score (docs/clone-agent/20-learning.md), d'après la toile du logiciel.
  apprendre: {
    titre: "Apprendre",
    mode: "Mode Learning",
    eteint: "Éteint",
    jours: (n: number) => `${n} jour${n > 1 ? "s" : ""} d’apprentissage`,
    libelle: "learning score",
    plafond: "plafond 99 %",
    semaine: (x: string) => `${x} cette semaine`,
    erosion: (x: string, pluriel: boolean) => `−${x} point${pluriel ? "s" : ""} sans apprendre`,
    prochainPas: "Le prochain pas",
    sait: "Ce qu’il sait de vous",
    noms: { ecriture: "Écriture", decisions: "Décisions", connaissances: "Connaissances", habitudes: "Habitudes", fidelite: "Fidélité" } as Record<string, string>,
    aides: { ecriture: "son style, ses exemples", decisions: "comment vous tranchez", connaissances: "votre vie, vos proches", habitudes: "vos horaires, vos rituels", fidelite: "le jeu, vos validations" } as Record<string, string>,
    jours90: "Les 90 derniers jours",
    observe: "Ce que le mode Learning observe",
    comptes: "Vos comptes en direct",
    comptesVal: "Ce que vous envoyez, votre agenda",
    ecran: "Votre écran",
    ecranVal: "Les applications utilisées, et quand",
    oublier: "Oublier",
    oublierConfirmer: "Oublier ce que votre clone a vu de votre écran ?",
    jouer: "Jouer une partie",
    repondre: (n: number) => `Répondre à ${n} question${n > 1 ? "s" : ""}`,
    allumer: "Allumer",
    valider: "Valider vos propositions",
    sources: "Choisir vos sources",
    connecter: "Connecter",
    boite: "Votre boîte mail",
    passer: "Passer",
    envoyer: "Envoyer",
    toujoursVrai: "Toujours vrai",
    votreReponse: "Votre réponse",
    refusSecret: "Réponse refusée : mot de passe, code ou clé.",
    plafondJour: "Quinze réponses par jour.",
    terminer: "Terminer",
    encore: (n: number) => `Encore ${n} question${n > 1 ? "s" : ""}`,
    questions: "Questions",
    fermer: "Fermer",
  },
  // Utilisation (docs/clone-agent/25) : les crédits de la période, jour par jour, par application et par agent, d'après la toile.
  utilisation: {
    titre: "Utilisation",
    creditsDuMois: "Crédits du mois",
    sur: (n: string) => `sur ${n}`,
    /** Le temps rendu : en minutes sous une heure, en heures au-delà. */
    rendu: (minutes: number) => {
      const [n, unite] = minutes < 60 ? [minutes, "min"] : [Math.round(minutes / 60), "h"];
      return `Environ ${n}\u00a0${unite} rendue${n > 1 ? "s" : ""}`;
    },
    renouvellement: (d: string) => `renouvellement le ${d}`,
    /** Pendant l'essai (lot 3 de l'audit) : ses 50 crédits, et sa fin à la place du renouvellement. */
    creditsEssai: "Crédits de l’essai",
    finEssai: (d: string) => `fin de l’essai le ${d}`,
    /** Sans abonnement : ce qui a été dépensé, sans forfait ni renouvellement. */
    creditsUtilises: "Crédits utilisés",
    /** Un abonnement résilié : jusqu'où l'accès reste ouvert, à la place du renouvellement. */
    accesJusquAu: (d: string) => `accès jusqu’au ${d}`,
    /** Ce que l'usage a payé au-delà de l'offre dans la période (« Continuer à l'usage »). */
    auDela: (credits: string, prix: string) => `Au-delà\u00A0: ${credits}\u00A0crédits, ${prix}`,
    agents: "Agents",
    applications: "Applications",
    repartition: "Répartition des crédits",
    aujourdhui: "Aujourd’hui",
    credits: (n: string) => `${n} crédit${n === "1" || n === "0" ? "" : "s"}`,
    jauge: (u: string, total: string) => `${u} crédit${u === "1" || u === "0" ? "" : "s"} sur ${total}`,
    autres: "Autres",
  },
  // La coquille de l'onboarding K (pré-production validée par Julien le 20.12.2026) : la liste des étapes, pour les lecteurs
  // d'écran seulement (Julien, 29.12.2026), et le nom de l'étape dans le titre de l'onglet. Deux listes : celle de l'inscription
  // par Google, Microsoft ou Apple (K), et celle du repli par e-mail (R).
  onboarding: {
    etapes: "Étapes",
    fait: "fait",
    passee: "passée",
    listeK: ["Connexion", "Vos accords", "Votre métier", "Vos outils", "Votre clone", "Ses limites", "Portrait", "Abonnement"],
    listeR: ["Connexion", "Votre e-mail", "Votre métier", "Vos outils", "Votre clone", "Ses limites", "Portrait", "Abonnement"],
    titreOnglet: (etape: string) => `${etape} | MEGGA`,
    ou: "ou",
    // Les trois boutons de la connexion (pré-production, écran 1) : le nom du fournisseur seul, à côté de son logo.
    fournisseurs: { google: "Google", microsoft: "Microsoft", apple: "Apple" },
  },
  // L'onboarding (lot 6 de l'audit ; toile « Logiciel du clone », page Onboarding, v270, validée par Julien) : une question par
  // écran, avant le logiciel.
  premiersPas: {
    // Le premier écran, avant les questions : ce qu'est un clone, et ce qui le distingue d'un agent (docs/clones-et-agents.md).
    // Trois phrases dites par Nilo : l'espace simple est la seule place où une ligne se coupe.
    presentation: {
      onglet: "Présentation",
      titre: "Votre clone",
      phrases: [
        "Il\u00A0apprend\u00A0de\u00A0vous.",
        "Il\u00A0ne\u00A0paie\u00A0rien sans\u00A0votre\u00A0accord.",
        "Il\u00A0confie\u00A0des\u00A0tâches aux\u00A0agents.",
      ],
      commencer: "Commencer",
    },
    choisirClone: "Choisissez votre clone",
    importerAvatar: "Importer un avatar",
    avatarTitre: "Votre avatar",
    sonPrenom: "Son prénom",
    choisirImage: "Choisir une image",
    changerImage: "Changer d'image",
    formatRefuse: "Format non pris en charge",
    travailTitre: "Que faites-vous dans la vie ?",
    travail: "Votre travail",
    // La dictée de l'écran 3 (lot O4) : le nom du bouton, celui de la pré-production, et les trois refus.
    dictee: {
      dicter: "Dicter",
      plafondCompte: "Limite de dictée atteinte",
      plafondAdresse: "Limite de dictée atteinte sur ce réseau",
      indisponible: "Dictée indisponible",
      // Lu par les lecteurs d'écran seulement, sur le bouton éteint (choix de Julien, 20.12.2026).
      microRefuse: "Micro refusé ou introuvable",
    },
    autreChose: "Autre chose",
    outilsTitre: "Quels outils utilisez-vous ?",
    chercherParmi: (n: string) => `Chercher parmi ${n} intégrations`,
    familles: "Familles",
    famille: {
      pourVous: "Pour vous",
      messages: "Messages",
      agenda: "Agenda et visio",
      fichiers: "Fichiers",
      ventes: "Ventes",
      compta: "Compta",
      reseaux: "Réseaux",
      organisation: "Organisation",
      toutes: "Toutes",
    },
    effacer: "Effacer",
    aucunResultat: "Aucun résultat",
    reglesTitre: "Que ne doit-il jamais faire seul ?",
    regles: {
      envoyer_message: "Envoyer un message",
      payer: "Payer",
      supprimer: "Supprimer",
      accepter_rdv: "Accepter un rendez-vous",
      parler_tarifs: "Parler de mes tarifs",
      repondre_week_end: "Répondre le week-end",
    },
    autreRegle: "Autre règle",
    // La construction, après le Portrait (écran 7), et son échec
    seConstruit: (nom: string) => (nom ? `${nom} se construit` : "Votre clone se construit"),
    construction: {
      reponses: "Vos réponses",
      competences: "Ses compétences",
      outils: "Ses outils",
      missions: "Ses premières missions",
    },
    sur: (n: number, total: number) => `${n} sur ${total}`,
    aucun: "aucun",
    echec: "Échec",
    /** L'état d'une étape, pour les lecteurs d'écran (l'écran le montre par une icône). */
    etatEtape: { fait: "fait", en_cours: "en cours", attente: "en attente" },
    // Le Portrait (écran 7, lot O5b ; pré-production du 20.12.2026) : textes validés par Julien le 22.12.2026. « Corriger »,
    // « Ajouter », « Autre chose », « Continuer » et « Réessayer » sont ceux qui existent déjà.
    portrait: {
      // Les gluons (U+2060) gardent « voulez-vous » sur une seule ligne.
      titre: "Que voulez\u2060-\u2060vous confier\u00A0?",
      // « Vos agents » : docs/clones-et-agents.md, règle 2, un seul mot, « agent ».
      equipe: "Vos agents",
      taches: "Pour votre clone",
      livrable: "Un exemple pour votre métier",
      vide: "Métier et outils non renseignés",
      echec: "Un souci est survenu.",
      plafond: "Limite atteinte",
      chercher: "Chercher un métier",
      correction: "Que faut-il changer\u00A0?",
      autre: "Autre tâche",
      etapeAgents: "Vos agents",
      statutEnCours: "Propositions en préparation",
      statutPret: "Propositions prêtes",
      statutEchec: "Un souci est survenu.",
      statutPlafond: "Propositions prêtes, limite d'exemples atteinte",
      // Le nombre est BORNES_PORTRAIT.specialistes (clone-premiers-pas.ts), comparé dans les essais.
      statutLimite: "20 agents au plus",
    },
  },
  // « Votre essai » (lot 3 de l'audit ; toile O7c-Essai-Offres et T-Essai) : les offres, au mois ou à l'année.
  essai: {
    titre: "Votre essai",
    titreSans: "Votre offre",
    gratuit: (prix: string, jours: number) => `${prix} pendant ${jours}\u00A0jours`,
    /** La bascule du rythme, pour les lecteurs d'écran (la pré-production). */
    rythme: "Facturation",
    /** Le groupe des trois offres, pour les lecteurs d'écran (la pré-production). */
    offres: "Offres",
    auMois: "Au mois",
    aLAnnee: "À l’année",
    deuxMois: "2 mois offerts",
    parMois: "par mois",
    parAn: (total: string) => `par mois, ${total} par an`,
    essayer: (offre: string) => `Essayer ${offre}`,
    choisir: (offre: string) => `Choisir ${offre}`,
    toutDeSuite: "Je demande que le service\u00A0commence tout de suite.",
    /** Les informations sous les offres (la pré-production, écran 8) : le premier prélèvement, le rappel, la résiliation. */
    prelevement: "Premier paiement",
    rappel: (date: string) => `Rappel le ${date}`,
    resilier: "Résilier dans Réglages",
    noms: { plus: "Plus", pro: "Pro", ultra: "Ultra" },
    /** Les lignes de chaque offre (la toile ; décision H : la lecture des mails à l'onboarding n'y est plus). */
    lignes: {
      plus: [["400 crédits par mois", true], ["Environ 20 h rendues", true], ["1 tâche à la fois", true], ["Réflexion approfondie", false], ["Support par e-mail", true]],
      pro: [["2\u202F000 crédits par mois", true], ["Environ 100 h rendues", true], ["3 tâches à la fois", true], ["Réflexion approfondie", true], ["Support prioritaire", true]],
      ultra: [["4\u202F500 crédits par mois", true], ["Environ 225 h rendues", true], ["10 tâches à la fois", true], ["Réflexion approfondie", true], ["Support dédié", true]],
    } as Record<"plus" | "pro" | "ultra", readonly (readonly [string, boolean])[]>,
    /** Pour les lecteurs d'écran, devant une ligne que l'offre n'a pas. */
    sansCela: "Non compris\u00A0: ",
  },
  // Le logiciel qui attend (lot 3 de l'audit, 3.5 ; la toile, Main) : l'avis de l'argent en tête de la conversation.
  attente: {
    vingt: (reste: number, nombre: string, date: string) => `Il reste ${nombre} crédit${reste > 1 ? "s" : ""} jusqu’au ${date}.`,
    credits: (date: string | null) => (date ? `Crédits du mois épuisés jusqu’au ${date}.` : "Crédits du mois épuisés."),
    plafond: (montant: string | null) => (montant ? `Plafond du mois atteint\u00A0: ${montant}.` : "Plafond du mois atteint."),
    essai: (n: number) => `Les ${n} crédits de l’essai sont épuisés.`,
    impaye: (montant: string, date: string | null) => (date ? `Le paiement de ${montant} du ${date} a été refusé.` : `Le paiement de ${montant} a été refusé.`),
    pause: (nom: string, montant: string, date: string | null) =>
      date ? `${nom} est en pause\u00A0: le paiement de ${montant} du ${date} n’a pas abouti.` : `${nom} est en pause\u00A0: le paiement de ${montant} n’a pas abouti.`,
    abonnement: "Votre abonnement est terminé.",
    changerPlafond: "Changer le plafond",
    choisirOffre: "Choisir une offre",
    fermer: "Fermer",
  },
  // Réglages, Forfait et crédits (lot 3 de l'audit, 3.4 ; la toile, Reglages) : l'abonnement, les offres, les crédits épuisés.
  forfait: {
    abonnement: "Abonnement",
    /** Le nom de l'abonnement en tête : l'essai, ou l'offre et son rythme. */
    essaiDe: (offre: string) => `Essai de ${offre}`,
    auMois: (offre: string) => `${offre}, au mois`,
    aLAnnee: (offre: string) => `${offre}, à l’année`,
    jusquAu: (date: string, prix: string, an: boolean) => `Jusqu’au ${date}, puis ${prix} ${an ? "par an" : "par mois"}`,
    prochainPaiement: (prix: string, date: string) => `Prochain paiement\u00A0: ${prix} le ${date}`,
    paiementRefuseLe: (prix: string, date: string) => `Paiement de ${prix} refusé le ${date}`,
    enPause: (prix: string) => `En pause, ${prix} à payer`,
    resilie: (date: string) => `Résilié, accès jusqu’au ${date}`,
    annule: (date: string) => `Annulé, accès jusqu’au ${date}`,
    aucunAbonnement: "Aucun abonnement",
    reprendre: "Reprendre",
    payer: "Payer",
    payerMontant: (prix: string) => `Payer ${prix}`,
    creditsEssaiEpuises: "Crédits de l’essai épuisés",
    commencerMaintenant: "Commencer maintenant",
    commencerConfirmer: (offre: string, prix: string) => `Commencer ${offre} maintenant, ${prix}\u00A0?`,
    /** Les offres : le rythme, puis chaque offre et son geste. */
    paiement: "Paiement",
    mensuel: "Mensuel",
    annuel: "Annuel",
    passerA: (offre: string) => `Passer à ${offre}`,
    passerAnnuel: "Passer à l'annuel",
    passerMensuel: "Passer au mensuel",
    votreOffre: "Votre offre",
    votreClone: "Votre clone",
    service: "Service",
    /** Ce que fait le clone de chaque offre (les offres ne promettent que ce qu'il sait faire, Q10 ; décision H). */
    clone: {
      plus: ["400 crédits par mois", "Environ 20 h rendues", "1 tâche à la fois"],
      pro: ["2\u202F000 crédits par mois", "Environ 100 h rendues", "3 tâches à la fois"],
      ultra: ["4\u202F500 crédits par mois", "Environ 225 h rendues", "10 tâches à la fois"],
    } as Record<"plus" | "pro" | "ultra", readonly string[]>,
    reflexion: "Réflexion approfondie",
    support: { plus: "Support par e-mail", pro: "Support prioritaire", ultra: "Support dédié" } as Record<"plus" | "pro" | "ultra", string>,
    /** Les crédits épuisés (Q3) : acheter, continuer à l'usage sous un plafond, sinon le clone attend. */
    creditsEpuises: "Crédits épuisés",
    acheterDesCredits: "Acheter des crédits",
    acheter: "Acheter",
    achetes: (n: string) => `${n} crédits achetés`,
    continuerUsage: "Continuer à l’usage",
    usageConfirmer: (centimes: string, plafond: string | null) =>
      `Continuer à l’usage, ${centimes} centimes le crédit, ${plafond ? `jusqu’à ${plafond} par mois` : "sans plafond"}\u00A0?`,
    plafondDuMois: "Plafond du mois",
    aucun: "Aucun",
    /** La fenêtre d'achat. */
    credits: "Crédits",
    paquet: (n: string) => `${n} crédits`,
    paiementRefuse: "Paiement refusé.",
    /** Choisir une offre sans abonnement, hors de Suisse : ce qui sera payé, puis la demande de commencer tout de suite. */
    aujourdhui: "Aujourd’hui",
    puisChaqueMois: "Puis chaque mois",
    puisChaqueAnnee: "Puis chaque année",
    /** Le parrainage (la toile, Reglages, .pp-carte) : la carte cadeau, ce qu'il a rapporté, la fenêtre qui invite. */
    parrainage: "Parrainage",
    parrainageTitre: (offert: string, recu: string) => `Offrez ${offert} crédits, recevez-en ${recu}`,
    parrainageQuand: "Dès que la personne invitée s’abonne",
    inviter: "Inviter quelqu’un",
    creditsOfferts: "Crédits offerts",
    /**
     * Sous « Crédits offerts » : la toile sépare les deux nombres d'un point médian, que la console n'écrit pas (une virgule).
     * Les nombres arrivent écrits (milliers groupés), avec leur valeur pour l'accord.
     */
    parrainageNombres: (inscrits: string, nInscrits: number, abonnements: string, nAbonnements: number) =>
      `${inscrits} ${nInscrits > 1 ? "inscriptions" : "inscription"}, ${abonnements} ${nAbonnements > 1 ? "abonnements" : "abonnement"}`,
  },
  // Applications (la toile, Applications.dc.html) : le catalogue, les applications connectées, la page d'une application.
  applis: {
    rechercher: (n: string) => `Rechercher parmi plus de ${n} applications`,
    chercher: "Chercher une application",
    rechercherCourt: "Rechercher une application",
    connectees: (n: number) => `${n} connectée${n > 1 ? "s" : ""}`,
    recommande: "Recommandé pour vous",
    afficherLes: (n: string) => `Afficher les ${n} applications`,
    nApplications: (n: string, k: number) => `${n} application${k > 1 ? "s" : ""}`,
    aucune: "Aucune application",
    retour: "Applications",
    titreConnectees: "Applications connectées",
    verifiee: "Application vérifiée",
    deconnecterQuestion: (nom: string) => `Déconnecter ${nom} ?`,
    fermer: "Fermer",
    informations: "Informations",
    connexion: "Connexion",
    avecCompte: (nom: string) => `Avec votre compte ${nom}`,
    cleApi: "Clé d’API",
  },
} as const;
