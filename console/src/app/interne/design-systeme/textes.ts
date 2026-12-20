// Les textes de la pré-production de l'onboarding (onboarding-preprod/index.html, l.370 à 403), copiés
// tels quels : T, OUTILS, FAMILLES, REGLES, SURES, MASC, OFFRES, PAYS, LISTE_K. tests/design-systeme-page.test.ts les compare à la
// pré-production quand elle est sur ce Mac. Les espaces insécables (U+00A0) et fines insécables (U+202F) sont gardées.

export const AF = "[à fournir]";
export const af = (s: string) => `[à fournir : ${s}]`;

export const T = {
  creer: "Créer mon compte", prenom: "Votre prénom", email: "E-mail", mdp: "Mot de passe", pays: "Pays", choisir: "Choisir",
  rechercherPays: "Rechercher un pays", presqueFini: "Presque fini", deja: "Déjà un compte ?",
  verification: "Vérification", codeEnvoye: "Code envoyé à", codeRecu: "Code reçu par e-mail", renvoyer: "Renvoyer le code",
  changerAdresse: "Changer d'adresse", verifier: "Vérifier", continuer: "Continuer", passer: "Passer",
  choisirClone: "Choisissez votre clone", importer: "Importer un avatar", sonPrenom: "Son prénom",
  reglesTitre: "Que ne doit-il jamais faire seul ?", autreRegle: "Autre règle",
  travailTitre: "Que faites-vous dans la vie ?", travail: "Votre travail", autreChose: "Autre chose", corriger: "Corriger", dicter: "Dicter",
  essai: "Votre essai", auMois: "Au mois", aLAnnee: "À l’année", deuxMois: "2 mois offerts", essayer: (o: string) => `Essayer ${o}`,
  toutDeSuite: "Je demande que le service commence tout de suite.",
  outilsTitre: "Quels outils utilisez-vous ?", chercherParmi: (n: string) => `Chercher parmi ${n} intégrations`, ajouter: "Ajouter",
  seConnecter: "Se connecter", pasDeCompte: "Pas encore de compte ?", dejaInscrit: "Cet e-mail a déjà un compte.",
  connexionImpossible: "Connexion impossible.", aucunResultat: "Aucun résultat", effacer: "Effacer",
  mdpCourt: "Le mot de passe fait 8 caractères au moins.", codeFaux: "Code incorrect.",
};
export const NOMBRE_INTEGRATIONS = "1\u00A0739";

export type NomLogo = "gmail" | "googlecalendar" | "outlook" | "hubspot" | "stripe" | "whatsapp" | "dropbox" | "trello" | "linkedin";
export const OUTILS: [string, NomLogo][] = [
  ["WhatsApp", "whatsapp"], ["HubSpot", "hubspot"], ["Stripe", "stripe"], ["Dropbox", "dropbox"], ["Gmail", "gmail"],
  ["Trello", "trello"], ["LinkedIn", "linkedin"], ["Outlook", "outlook"],
];
export const FAMILLES = [AF, "Messages", "Agenda et visio", "Fichiers", "Ventes", "Compta", "Réseaux", "Organisation", "Toutes"];
export const REGLES: [string, string[]?][] = [
  ["Envoyer un message"], ["Payer"], ["Supprimer"], ["Accepter un rendez-vous", ["agenda"]],
  ["Parler de mes tarifs", ["ventes", "compta"]], ["Répondre le week-end", ["messages"]],
];
export const SURES = 3;
export const MASC = ["Nilo", "Mimo", "Lumo", "Brio", "Kumo", "Tilo", "Ouma", "Zephi"];
export const OFFRES: [string, [string, number][]][] = [
  ["Plus", [["400 crédits par mois", 1], ["Environ 20 h rendues", 1], ["1 tâche à la fois", 1], ["Réflexion approfondie", 0], ["Support par e-mail", 1]]],
  ["Pro", [["2\u202F000 crédits par mois", 1], ["Environ 100 h rendues", 1], ["3 tâches à la fois", 1], ["Réflexion approfondie", 1], ["Support prioritaire", 1]]],
  ["Ultra", [["4\u202F500 crédits par mois", 1], ["Environ 225 h rendues", 1], ["10 tâches à la fois", 1], ["Réflexion approfondie", 1], ["Support dédié", 1]]],
];
export const PAYS = [
  "Afghanistan", "Afrique du Sud", "Albanie", "Algérie", "Allemagne", "Andorre", "Angola", "Anguilla", "Antarctique",
  "Antigua-et-Barbuda", "Arabie saoudite", "Argentine", "Arménie", "Aruba", "Australie", "Autriche", "Azerbaïdjan",
  "Bahamas", "Bahreïn", "Bangladesh", "Barbade", "Belgique", "Belize", "Bénin", "Bermudes", "Bhoutan", "Biélorussie",
  "Bolivie", "Bosnie-Herzégovine", "Botswana", "Brésil", "Brunei", "Bulgarie", "Burkina Faso", "Burundi", "Cambodge",
  "Cameroun", "Canada", "Cap-Vert", "Chili", "Chine", "Chypre", "Colombie", "Comores", "Congo-Brazzaville",
  "Congo-Kinshasa", "Corée du Nord", "Corée du Sud", "Costa Rica", "Côte d’Ivoire", "Croatie", "Cuba", "Curaçao",
  "Danemark", "Djibouti", "Dominique", "Égypte", "Émirats arabes unis", "Équateur", "Érythrée", "Espagne", "Estonie",
  "Eswatini", "État de la Cité du Vatican", "États-Unis", "Éthiopie", "Fidji", "Finlande", "France", "Gabon", "Gambie",
  "Géorgie", "Géorgie du Sud-et-les Îles Sandwich du Sud", "Ghana", "Gibraltar", "Grèce", "Grenade", "Groenland",
  "Guadeloupe", "Guam", "Guatemala", "Guernesey", "Guinée", "Guinée équatoriale", "Guinée-Bissau", "Guyana",
  "Guyane française", "Haïti", "Honduras", "Hong Kong", "Hongrie", "Île Bouvet", "Île Christmas", "Île de Man",
  "Île Norfolk", "Îles Åland", "Îles Caïmans", "Îles Cocos", "Îles Cook", "Îles Féroé", "Îles Heard-et-MacDonald",
  "Îles Malouines", "Îles Mariannes du Nord", "Îles Marshall", "Îles mineures éloignées des États-Unis",
  "Îles Pitcairn", "Îles Salomon", "Îles Turques-et-Caïques", "Îles Vierges britanniques",
  "Îles Vierges des États-Unis", "Inde", "Indonésie", "Irak", "Iran", "Irlande", "Islande", "Israël", "Italie",
  "Jamaïque", "Japon", "Jersey", "Jordanie", "Kazakhstan", "Kenya", "Kirghizstan", "Kiribati", "Koweït", "La Réunion",
  "Laos", "Lesotho", "Lettonie", "Liban", "Liberia", "Libye", "Liechtenstein", "Lituanie", "Luxembourg", "Macao",
  "Macédoine du Nord", "Madagascar", "Malaisie", "Malawi", "Maldives", "Mali", "Malte", "Maroc", "Martinique",
  "Maurice", "Mauritanie", "Mayotte", "Mexique", "Micronésie", "Moldavie", "Monaco", "Mongolie", "Monténégro",
  "Montserrat", "Mozambique", "Myanmar (Birmanie)", "Namibie", "Nauru", "Népal", "Nicaragua", "Niger", "Nigeria",
  "Niue", "Norvège", "Nouvelle-Calédonie", "Nouvelle-Zélande", "Oman", "Ouganda", "Ouzbékistan", "Pakistan", "Palaos",
  "Panama", "Papouasie-Nouvelle-Guinée", "Paraguay", "Pays-Bas", "Pays-Bas caribéens", "Pérou", "Philippines",
  "Pologne", "Polynésie française", "Porto Rico", "Portugal", "Qatar", "République centrafricaine",
  "République dominicaine", "Roumanie", "Royaume-Uni", "Russie", "Rwanda", "Sahara occidental", "Saint-Barthélemy",
  "Saint-Christophe-et-Niévès", "Saint-Marin", "Saint-Martin", "Saint-Martin (partie néerlandaise)",
  "Saint-Pierre-et-Miquelon", "Saint-Vincent-et-les Grenadines", "Sainte-Hélène", "Sainte-Lucie", "Salvador", "Samoa",
  "Samoa américaines", "Sao Tomé-et-Principe", "Sénégal", "Serbie", "Seychelles", "Sierra Leone", "Singapour",
  "Slovaquie", "Slovénie", "Somalie", "Soudan", "Soudan du Sud", "Sri Lanka", "Suède", "Suisse", "Suriname",
  "Svalbard et Jan Mayen", "Syrie", "Tadjikistan", "Taïwan", "Tanzanie", "Tchad", "Tchéquie",
  "Terres australes françaises", "Territoire britannique de l’océan Indien", "Territoires palestiniens", "Thaïlande",
  "Timor oriental", "Togo", "Tokelau", "Tonga", "Trinité-et-Tobago", "Tunisie", "Turkménistan", "Turquie", "Tuvalu",
  "Ukraine", "Uruguay", "Vanuatu", "Venezuela", "Viêt Nam", "Wallis-et-Futuna", "Yémen", "Zambie", "Zimbabwe"
];
/** La recherche ignore les accents et la casse : « etats » trouve États-Unis. */
export const sansAccent = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("fr");
export const LISTE_K = ["Connexion", "Vos accords", "Votre métier", "Vos outils", "Votre clone", "Ses limites", "Portrait", "Abonnement"];

/** Les infos de l'écran 8 (PP l.466). */
export const INFOS: [string, string, string][] = [
  ["calendar-day", "[JJ.MM.AAAA]", AF],
  ["bell", "Rappel le [JJ.MM]", ""],
  ["arrow-right-from-bracket", "Résilier dans Réglages", ""],
];
/** Les textes des écrans qui ne sont pas des constantes de la PP (l.411, l.457 à 463, l.476, l.478). */
export const PP = {
  conditions: ["J'accepte les ", "conditions d'utilisation"],
  confidentialite: ["J'ai lu la ", "politique de confidentialité"],
  ou: "ou",
  specialistes: "283 spécialistes",
  annot6: "un agenda coché à l'écran 4",
  annot8: "proposé : prélèvement, rappel, résiliation",
  nonCompris: "non compris",
  fait: "fait",
  passee: "passée",
  etapes: "Étapes",
  familles: "Familles",
  offres: "Offres",
  facturation: "Facturation",
};
