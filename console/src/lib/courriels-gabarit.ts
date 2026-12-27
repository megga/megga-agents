// Le gabarit des e-mails de MEGGA Agent (Julien, 26.12.2026, d'après les maquettes validées) : un bandeau de 600 px en
// dégradé, avec le logo, le titre et une image propre au sujet, puis une carte courte, avec l'information utile et un seul
// bouton à droite, et le pied sur le fond. Une ligne géante du titre porte la réponse (un montant, un nombre, un nom). Deux
// thèmes, clair et Graphite, et « systeme » qui suit l'appareil.
//
// Le module n'importe rien : il est copié tel quel dans la console et importé par la porte.
// Il rend du HTML d'e-mail (tableaux, styles en ligne, aucune position absolue) et la version texte à côté. Les textes fixes
// sont ceux de Julien (`modele`), au mot près ; les valeurs arrivent en paramètres, passent par `francais` puis sont échappées.

/**
 * Toutes les images des e-mails sont servies d'ici (copie de site/public/courriels/). Le site répond à son adresse provisoire
 * tant que megga.ai ne se voit pas (Julien, 02.12.2026, site/README.md) : le jour où megga.ai revient, remettre
 * https://megga.ai ici et dans ADRESSE_POLICES, et rendre au pied ses liens Confidentialité et Conditions (voir PIED).
 */
export const ADRESSE_SITE = "https://megga-ai.api-963.workers.dev";
export const ADRESSE_IMAGES = `${ADRESSE_SITE}/courriels`;
/** Poppins, servie par le site (licence SIL OFL) : aucune requête chez un tiers. */
export const ADRESSE_POLICES = `${ADRESSE_SITE}/polices`;
export const SUPPORT = "support@megga.ai";
const RUE = "584 Castro St, Ste 4108";
const VILLE = "San Francisco, CA 94114";

/** Les deux palettes de la toile (clair, Graphite). */
export type Palette = "clair" | "sombre";
/** Le thème de l'e-mail : celui que le client a choisi dans l'app ; « systeme » suit l'appareil (prefers-color-scheme). */
export type Theme = Palette | "systeme";

/** Les gestes de « Compte modifié » (inventaire du 01.12.2026). Le dernier a son propre e-mail, `s-pasmoi`. */
export const GESTES = [
  "Mot de passe changé",
  "Double authentification activée",
  "Double authentification désactivée",
  "Clé d'accès ajoutée",
  "Clé d'accès supprimée",
  "Clé d'accès renommée",
  "Nouveaux codes de secours",
  "Codes de secours affichés",
  "Code de secours utilisé",
  "Prénom changé",
  "Autres appareils déconnectés",
  "Appareil déconnecté",
  "Cinq codes faux, session fermée",
  "Mot de passe créé",
  "Google lié",
  "Microsoft lié",
  "Apple lié",
  "Google délié",
  "Microsoft délié",
  "Apple délié",
  "Clone ouvert",
] as const;
export type Geste = (typeof GESTES)[number];

/** L'état qui ouvre le titre et le sujet d'une alerte de règle. */
export type EtatAlerte = "Alerte" | "Avertissement" | "Sans données" | "Rétabli" | "Rappel";

/** Les huit mascottes de MEGGA, telles que l'onboarding les nomme : une image de chacune par scène. */
export const MASCOTTES = ["Nilo", "Mimo", "Lumo", "Brio", "Kumo", "Tilo", "Ouma", "Zephi"] as const;
/** L'agent du client : son prénom et sa mascotte, absente quand il a une image importée (l'e-mail n'a alors pas d'image). */
export interface Agent {
  prenom: string;
  mascotte?: (typeof MASCOTTES)[number];
}
/** L'agent qui parle dans un e-mail : sa couleur (fiche de l'agent) colore la bulle. */
export interface AgentParlant extends Agent {
  couleur: string;
}
/**
 * Le rythme de l'abonnement, écrit après l'offre (« Plus, au mois »). Le même type que commun/offres.ts, redit ici : le
 * module n'importe rien, parce que la console en garde une copie à l'octet près, qui ne voit pas commun/offres.ts.
 */
export type Rythme = "mois" | "an";
const RYTHMES: Record<Rythme, string> = { mois: "au mois", an: "à l'année" };
/** Un moyen de paiement : « Visa », « 4242 ». */
export interface Carte {
  marque: string;
  fin: string;
}
/** Une date déjà écrite (« 1er décembre 2026 ») et une heure (« 22:41 ») ; voir `dateFr` et `heureFr`. */
interface Moment {
  date: string;
  heure: string;
}

export type IdCode = "c-inscription" | "c-oubli" | "c-adresse" | "c-nouvelle" | "c-preuve" | "c-equipe";
/** Les codes dont la note dit de changer le mot de passe. */
export type IdCodeNote = "c-adresse" | "c-preuve";

/** Les données de chaque e-mail. `lien` est l'adresse du bouton ; les liens discrets ont leur propre nom. */
export type DonneesCourriel =
  // `sansMotDePasse` : un compte né de Google, Microsoft ou Apple qui n'en a pas créé ; l'e-mail ne lui dit pas de le changer.
  // Obligatoire là où la note parle du mot de passe : un envoi qui l'oublie ne compile pas.
  | { id: Exclude<IdCode, IdCodeNote>; code: string }
  | { id: IdCodeNote; code: string; sansMotDePasse: boolean }
  | ({ id: "s-connexion"; appareil: string; ville?: string; lien: string } & Moment)
  | ({ id: "s-modif"; geste: Geste; appareil?: string; ville?: string; sansMotDePasse?: boolean; lien: string } & Moment)
  | ({ id: "s-pasmoi"; appareil: string; sansMotDePasse?: boolean; lien: string } & Moment)
  | ({ id: "s-mdp"; lien?: string } & Moment)
  | ({ id: "s-adresse"; adresse: string; lien?: string } & Moment)
  | ({ id: "s-nouvelle"; lien: string } & Moment)
  | { id: "reponse"; agent: AgentParlant; message: string; lien: string }
  | { id: "valider"; agent: AgentParlant; action: string; lignes: [string, string][]; lien: string }
  | { id: "a-refus"; agent: Agent; montant: string; date: string; datePause: string; lien: string }
  | { id: "a-pause"; agent: Agent; montant: string; date: string; lien: string }
  | { id: "a-veille"; agent: Agent; date: string; jamais?: boolean; lien: string }
  | { id: "a-effacement"; date: string; lien: string }
  | { id: "a-essai"; offre: string; rythme: Rythme; date: string; prix: string; jours: number; lien: string }
  | { id: "a-renouvellement"; offre: string; rythme: Rythme; date: string; prix: string; jours: number; lien: string }
  | { id: "a-plafond"; agent: Agent; plafond: string; fin: string; lien: string }
  | { id: "a-usage"; agent: Agent; montant: string; date: string; lien: string }
  | { id: "a-epuises"; agent: Agent; fin: string; lien: string }
  | { id: "a-reste"; reste: number; total: number; lien: string }
  // `plein` : le parrain a déjà tous ses parrainages récompensés de l'année, celui-ci ne lui rapportera rien avant janvier.
  | { id: "p-inscrit"; credits: number; plein?: boolean; lien: string }
  | { id: "p-filleul"; credits: number; lien: string; lienParrainer: string }
  | { id: "p-parrain"; credits: number; recompenses: number; plafond: number; lien: string }
  | { id: "p-plafond"; plafond: number; lien: string }
  | { id: "e-inscrit"; conversations: number; plein?: boolean; lien: string }
  | { id: "e-filleul"; conversations: number; code: string; lien: string }
  | { id: "e-parrain"; conversations: number; recompenses: number; plafond: number; lien: string }
  | { id: "e-plafond"; plafond: number; lien: string }
  // `apercu` : envoyé par l'atelier et par la porte, il n'est plus rendu (les maquettes du lot 2 retirent l'aperçu).
  | { id: "i-regle"; etat: EtatAlerte; regle: string; entreprise: string; mesure: string; valeur: string; seuil?: string; periode: string; apercu: string; lien: string }
  | { id: "i-relais"; sujet?: string; titre?: string; lignes: [string, string][]; apercu: string; lien: string }
  | { id: "n-bienvenue"; prenom?: string; agent: Agent; finEssai: string; lien: string }
  | { id: "n-achat"; credits: number; montant: string; date: string; carte: Carte; lien: string; lienRecu: string }
  | { id: "n-offerts"; credits: number; lien: string }
  | { id: "n-remboursement"; montant: string; date: string; carte: Carte; lien: string }
  | ({ id: "n-suppression"; lien?: string } & Moment)
  | ({ id: "n-suppression-clone"; lien?: string } & Moment);

export type IdCourriel = DonneesCourriel["id"];

export interface OptionsCourriel {
  /** Le thème que le client utilise dans l'app (clair par défaut). */
  theme?: Theme;
  /** Où chercher les images (aperçu local avant déploiement). Par défaut ADRESSE_IMAGES. */
  images?: string;
  /** Où chercher Poppins. Par défaut ADRESSE_POLICES. */
  polices?: string;
  /** L'adresse du destinataire, dite au pied si la raison de l'envoi l'appelle. */
  destinataire?: string;
  /** La date d'envoi : l'année du copyright du pied. Par défaut maintenant. */
  date?: Date;
  /** Les textes de TEXTES_A_FOURNIR, remplacés (essais seulement). */
  textes?: Partial<TextesAFournir>;
}

export interface CourrielRendu {
  sujet: string;
  /** Vide quand l'e-mail n'a pas d'aperçu (il répéterait l'objet ou le titre). */
  apercu: string;
  html: string;
  texte: string;
}

// ---------------------------------------------------------------------------------------------------------------------
// Typographie : la fonction _fr de la maquette (gen.py), avec les mois en entier de la toile.

/**
 * Espaces insécables : avant : ; ? ! » %, après «, entre un nombre et son unité (« 1er janvier », « 21 h 40 UTC »), dans
 * une date entière (« 15 novembre 2027 »), dans les milliers, entre « le », « du », « au » ou « jusqu'au » et la date qui
 * suit, autour des points d'un numéro de carte (« Visa •••• 4242 »), et dans quelques groupes figés : « mot de passe »,
 * « mois épuisés », « adresse e-mail », « adresse actuelle », « ancienne adresse », « nouvelle adresse », « nouvel e-mail »
 * et le nom de la section « Activité et appareils ». Ces groupes touchent aussi la bulle de l'agent, qui passe par
 * `francais` : ils n'y changent que des espaces.
 */
export function francais(s: string): string {
  s = s.replace(/ ([:;?!»%])/g, "\u00a0$1");
  s = s.replace(/(\d(?:er)?) (h|min|jours?|mois|CHF|€|UTC|crédits?|conversations?|janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre)/g, "$1\u00a0$2");
  s = s.replace(/(janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre) (\d{4})/g, "$1\u00a0$2");
  s = s.replace(/(\d) (\d{3})/g, "$1\u00a0$2");
  s = s.replace(/(\d\u00a0h) (\d)/g, "$1\u00a0$2");
  s = s.replace(/(\d\u00a0h\u00a0\d+) (UTC)/g, "$1\u00a0$2");
  s = s.replace(/(^|[\s(])(le|du|au|jusqu'au) (\d)/gi, "$1$2\u00a0$3");
  s = s.replace(/(\S) (•+) (\d)/g, "$1\u00a0$2\u00a0$3");
  s = s.replace(/mot de passe|mois épuisés|adresse e-mail|adresse actuelle|ancienne adresse|nouvelle adresse|nouvel e-mail|Activité et appareils/gi, (m) => m.replace(/ /g, "\u00a0"));
  return s.replace(/(«) /g, "$1\u00a0");
}

export function echapper(s: string): string {
  if (!/[&<>"']/.test(s)) return s;
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/**
 * Les petits mots qui ne finissent jamais une ligne : ils vont avec le mot qui les suit. Les auxiliaires restent avec leur
 * participe (« a amené », « n'a pas abouti »), le pronom avec son verbe (« vous a amené »), la négation avec la suite.
 */
const PETITS_MOTS =
  "à|au|aux|de|du|des|le|la|les|un|une|en|se|a|et|ou|par|pour|sur|dans|chez|votre|vos|ce|cet|cette|son|sa|ses|il|elle|" +
  "ces|nos|notre|mon|ma|mes|leur|leurs|d'un|d'une|avec|sans|avant|après|depuis|comme|vers|quand|si|que|" +
  "je|on|ils|vous|nous|qui|ne|est|sont|sera|ont|avez|été|être|d'être|n'a|n'est|n'êtes|n'était|n'ont|s'est|" +
  "lui|pas|jusqu'au|jusqu'à";
const PETIT_MOT = new RegExp(`(^|[ \u00a0])(${PETITS_MOTS}) `, "gi");

/**
 * Lier chaque petit mot au suivant par une espace insécable (« Votre essai se termine » ne se coupe pas après « se »,
 * « Plus, au mois » pas après « au »), dans le titre, les phrases, les libellés et les valeurs (décision de Julien : une
 * phrase ne se coupe pas plus au milieu d'un groupe qu'un titre). La bulle de l'agent ne passe pas par `lier` (seulement
 * `francais` et `heureLiee`). Seules les espaces changent : aucun signe visible n'est ajouté ni retiré.
 */
export function lier(s: string): string {
  let avant: string;
  do {
    avant = s;
    s = s.replace(PETIT_MOT, "$1$2\u00a0");
  } while (s !== avant);
  // « pas » en fin de proposition ne commence pas une ligne (« Ils ne périment | pas. » non).
  s = s.replace(/ (pas[.,;:!?])/gi, "\u00a0$1");
  // « MEGGA. » ne reste pas seul sur la dernière ligne ; « Moyen | de paiement » ne se coupe pas. Ici plutôt que dans
  // `francais`, que la bulle traverse aussi.
  return s.replace(/([Cc]ompte) MEGGA/g, "$1\u00a0MEGGA").replace(/moyen[ \u00a0]de[ \u00a0]paiement/gi, (m) => m.replace(/ /g, "\u00a0"));
}

/**
 * La largeur approchée d'un texte en Poppins à 14,5 px, jamais sous la vraie : pour chaque signe de Latin-1 (U+0020 à
 * U+00FF) et quelques autres (’ « … » • €, les tirets demi et cadratin), la plus large des graisses 400 et 500 relevée dans Chromium, arrondie au
 * dixième au-dessus. Un autre signe latin compte comme la plus large des lettres (æ, 16 px) ; un signe hors de l'alphabet
 * latin (idéogramme, emoji, flèche), 18 px. Chaque signe n'apparaît qu'une fois. Elle donne la largeur du bouton d'Outlook
 * pour Windows (`largeurBouton`).
 */
export const SIGNES: [string, number][] = [
  ["\u00ad", 0], ["'", 2.5], ["¹", 3.1], [",", 3.3], [".", 3.5], [":´\u00b7‘’", 3.6], ["`", 3.8],
  [" Iijl\u00a0ÌÍÎÏìíîï", 3.9], ["¸", 4.1], [";", 4.5], ["¨", 4.6], ["!\"|¡¦", 4.7], ["f", 4.9], ["²³", 5], ["1", 5.1],
  ["t", 5.4], ["r", 5.6], ["¯", 5.7], ["°“”", 6.2], ["Lº", 6.5], ["ª•", 6.7], ["z", 6.9], ["[]«»", 7.1], ["()", 7.2],
  ["x", 7.3], ["*", 7.4], ["/F{}®", 7.5], ["EÈÉÊË", 7.6], ["s", 7.8], ["?¿", 7.9], ["¤", 8], ["Zk~", 8.1],
  ["7JT", 8.2], ["2v§", 8.4], ["-yýÿ\u2011", 8.5], [">", 8.6], ["3PÞ", 8.7], ["SY¥Ý", 8.8], ["<cç", 8.9], ["eèéêë", 9],
  ["BKR¶", 9.2], ["0589oðòóôõöø…", 9.3], ["46£", 9.4], ["$^hnu¬µñùúûü", 9.5], ["X", 9.6], ["abdgpq¼àáâãäå÷þ", 9.9],
  ["UV¢ÙÚÛÜ", 10.1], ["A½ÀÁÂÃÄÅ×ß", 10.2], ["DH\u2013", 10.3], ["+\\±", 10.4], ["NÑ", 10.5], ["Ð", 10.6], ["¾", 10.8],
  ["&", 11.1], ["=CGÇ", 11.3], ["OÒÓÔÕÖØ", 11.4], ["Q©", 11.5], ["%_", 11.6], ["€", 11.8], ["w", 12], ["#", 12.7],
  ["M", 12.8], ["Æ\u2014", 13.4], ["W", 14.5], ["@", 14.9], ["m", 15.1], ["œ", 15.7], ["Œ", 15.8], ["æ", 16],
];
const LARGEURS = new Map(SIGNES.flatMap(([g, l]) => [...g].map((c) => [c, l] as const)));
export function largeur(s: string): number {
  let l = 0;
  for (const c of s) l += LARGEURS.get(c) ?? (c.codePointAt(0)! > 0x24f ? 18 : 16);
  return l;
}

/**
 * Le texte de l'agent (la bulle) garde le traitement de `francais` ; seul le petit mot devant une heure s'y lie (« à 10 h »
 * ne finit pas une ligne). Une seule passe, sans retour en arrière : le temps reste linéaire, quel que soit le texte.
 */
export const heureLiee = (s: string) => s.replace(/(^|[\s(])(à|dès|vers|de|avant|après) (?=\d{1,2}\u00a0h(?![\p{L}\d]))/giu, "$1$2\u00a0");

/** 1200 → « 1 200 » (l'espace devient insécable dans `francais`). */
export function nombre(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

const pluriel = (n: number, mot: string) => `${nombre(n)} ${mot}${Math.abs(n) >= 2 ? "s" : ""}`;
/** « 1 crédit offert », « 100 crédits offerts ». */
const accord = (n: number, mot: string, suite: string) => `${pluriel(n, mot)} ${suite}${Math.abs(n) >= 2 ? "s" : ""}`;

const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

/** Une date comme la toile : « 1er décembre 2026 », ou « 4 décembre » sans l'année. `fuseau` : « Europe/Zurich », etc. */
export function dateFr(d: Date, fuseau = "UTC", annee = true): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: fuseau, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(d).map((x) => [x.type, x.value]));
  const jour = Number(p.day);
  return `${jour === 1 ? "1er" : jour} ${MOIS[Number(p.month) - 1]}${annee ? ` ${p.year}` : ""}`;
}

/** « 22:41 ». */
export function heureFr(d: Date, fuseau = "UTC"): string {
  return new Intl.DateTimeFormat("fr-FR", { timeZone: fuseau, hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
}

const POPPINS = "Poppins, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

// ---------------------------------------------------------------------------------------------------------------------
// Le modèle commun : ce que la carte affiche, une fois les données de l'e-mail lues.

interface Lien {
  texte: string;
  url: string;
}
interface Modele {
  sujet: string;
  /** Absent quand il répéterait l'objet ou le titre : aucun texte caché, la messagerie montre le début de l'e-mail. */
  apercu?: string;
  titre: string;
  intro?: string;
  details?: [string, string][];
  corps?: string[];
  /** Le code de vérification, d'un seul tenant (il se copie tel quel). */
  code?: string;
  parrainCode?: [string, string];
  bulle?: { texte: string; couleur: string };
  demande?: { titre: string; lignes: [string, string][] };
  note?: string;
  bouton?: Lien;
  lien?: Lien;
  /** Le lien « Aide » du pied (sans lui quand le bouton écrit déjà au support, et sur les alertes internes). */
  aide: boolean;
}

const NOTE_PERSONNE = "Si ce n'est pas vous, ne le donnez à personne et changez votre mot de passe.";
const NOTE_SANS_MOT_DE_PASSE = "Si ce n'est pas vous, ne le donnez à personne.";
const SINON = "Si ce n'est pas vous, choisissez « Ce n'était pas moi » dans Sécurité, Activité et appareils.";
/** La même, plus courte, dans la carte : le bouton y mène déjà à Activité et appareils. */
const SINON_COURT = "Si ce n'est pas vous,\nchoisissez « Ce n'était pas moi ».";
const SINON_SUPPORT = "Si ce n'est pas vous, contactez le support.";
/** Une protection ajoutée par un autre : fermer son appareil ne la retire pas, seul le support le peut. */
const SINON_ACTIVITE_SUPPORT = "Si ce n'est pas vous, choisissez « Ce n'était pas moi », puis contactez le support.";
const SINON_MOT_DE_PASSE = "Si ce n'est pas vous, changez votre mot de passe.";
const CONTACTER = "Contacter le support";
const CHANGER = "Changer le mot de passe";
const ABSENCE = "Votre dernière connexion date de plus de 11 mois.";
const AVANT_CETTE_DATE = "Connectez-vous avant cette date pour garder votre compte.";
/** Le plafond de l'année atteint : quand les parrainages rapportent de nouveau (« des crédits », « des conversations »). */
const deNouveau = (quoi: "crédits" | "conversations") => `Vos parrainages rapportent de nouveau des ${quoi} dès le 1er janvier.`;
/** Ces gestes nomment l'appareil qui les a faits, pas celui qui est déconnecté. */
const DEPUIS: ReadonlySet<Geste> = new Set<Geste>(["Appareil déconnecté", "Autres appareils déconnectés"]);
/** Ces gestes ajoutent une protection que « Ce n'était pas moi » ne retire pas. */
const PROTECTION: ReadonlySet<Geste> = new Set<Geste>(["Double authentification activée", "Clé d'accès ajoutée"]);
/**
 * Ce que la personne peut faire si la modification ne vient pas d'elle. Son mot de passe changé, elle en pose un nouveau par
 * « Mot de passe oublié », qui ferme toutes les sessions. Cinq codes faux ont fermé la session, qui n'est plus dans la liste
 * des appareils : le même chemin, ou le support si le compte n'a pas de mot de passe. Une protection ajoutée : « Ce n'était
 * pas moi », puis le support. Partout ailleurs, « Ce n'était pas moi ».
 */
const issueDe = (geste: Geste, sansMotDePasse?: boolean): "support" | "motDePasse" | "protection" | "activite" =>
  geste === "Mot de passe changé"
    ? "motDePasse"
    : geste === "Cinq codes faux, session fermée"
      ? sansMotDePasse
        ? "support"
        : "motDePasse"
      : PROTECTION.has(geste)
        ? "protection"
        : "activite";
const quand = (m: Moment): [string, string] => ["Quand", `${m.date}, ${m.heure}`];

/** Une adresse de lien ou d'image : https ou mailto ; http seulement vers la machine locale (essais de la console). */
function verifierUrl(url: string): string {
  // http seulement en local : localhost, ses sous-domaines (app.localhost, celui des essais de la console) et 127.0.0.1.
  if (!/^(https:\/\/[^/\\]|mailto:|http:\/\/(([a-z0-9-]+\.)*localhost|127\.0\.0\.1)(:\d{1,5})?([/?#]|$))/i.test(url)) throw new Error(`Adresse refusée dans un e-mail : ${url.slice(0, 40)}`);
  return url;
}

/**
 * Le sujet et le texte caché tiennent sur une ligne, lisibles tels quels : aucun caractère de commande (C0, C1), séparateur
 * de ligne, marque de sens d'écriture (U+202A à U+202E, U+2066 à U+2069) ni caractère invisible (U+200B à U+200F, U+FEFF).
 */
const uneLigneSeule = (s: string) => s.replace(/[\x00-\x1f\x7f-\x9f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, " ");

function verifierCouleur(c: string): string {
  if (!/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(c)) throw new Error(`Couleur refusée dans un e-mail : ${c.slice(0, 20)}`);
  return c;
}

const CODES: Record<IdCode, { sujet: string; titre: string; intro: string; apres?: string; note?: string }> = {
  "c-inscription": { sujet: "Votre code pour créer votre compte MEGGA", titre: "Créer votre compte", intro: "Cette adresse vient d'être saisie sur la page d'inscription de MEGGA." },
  "c-oubli": { sujet: "Votre code pour changer le mot de passe", titre: CHANGER, intro: "Un code a été demandé depuis « Mot de passe oublié » avec l'e-mail de votre compte MEGGA." },
  "c-adresse": { sujet: "Votre code pour changer d'e-mail", titre: "Changer d'e-mail", intro: "Un changement d'adresse e-mail est en cours sur votre compte MEGGA. Ce code part à l'adresse actuelle.", apres: ", adresse actuelle", note: NOTE_PERSONNE },
  "c-nouvelle": { sujet: "Votre code pour confirmer cet e-mail", titre: "Confirmer cet e-mail", intro: "Cette adresse a été indiquée comme nouvel e-mail d'un compte MEGGA.", apres: ", nouvelle adresse" },
  "c-preuve": { sujet: "Votre code pour confirmer votre identité", titre: "Confirmer votre identité", intro: "Une action sur votre compte MEGGA demande ce code, envoyé à l'adresse du compte.", note: NOTE_PERSONNE },
  "c-equipe": { sujet: "Votre code de connexion à la console", titre: "Connexion à la console", intro: "Une connexion à la console avec votre mot de passe attend ce code pour s'ouvrir." },
};

function modele(d: DonneesCourriel): Modele {
  const support = `mailto:${SUPPORT}`;
  const b = (texte: string, url: string): Lien => ({ texte, url: verifierUrl(url) });
  switch (d.id) {
    case "c-inscription":
    case "c-oubli":
    case "c-adresse":
    case "c-nouvelle":
    case "c-preuve":
    case "c-equipe": {
      const c = CODES[d.id];
      // Le code d'un seul tenant, dans l'aperçu comme dans la carte : un double clic le sélectionne.
      return { sujet: c.sujet, apercu: d.code + (c.apres ?? ""), titre: c.titre, intro: c.intro, code: d.code, note: c.note && "sansMotDePasse" in d && d.sansMotDePasse ? NOTE_SANS_MOT_DE_PASSE : c.note, aide: true };
    }
    case "s-connexion":
      return {
        sujet: "Nouvelle connexion à votre compte MEGGA",
        titre: "Nouvelle connexion",
        details: [["Appareil", d.appareil], ...(d.ville ? [["Lieu", `Près de ${d.ville}`] as [string, string]] : []), quand(d)],
        corps: [`Votre compte MEGGA vient de s'ouvrir sur un nouvel appareil. ${SINON}`],
        bouton: b("Activité et appareils", d.lien),
        aide: true,
      };
    case "s-modif": {
      const issue = issueDe(d.geste, d.sansMotDePasse);
      return {
        sujet: `${d.geste} sur votre compte MEGGA`,
        titre: d.geste,
        details: [...(d.appareil ? [[DEPUIS.has(d.geste) ? "Depuis" : "Appareil", d.appareil] as [string, string]] : []), ...(d.ville ? [["Lieu", `Près de ${d.ville}`] as [string, string]] : []), quand(d)],
        corps: [{ support: SINON_SUPPORT, motDePasse: SINON_MOT_DE_PASSE, protection: SINON_ACTIVITE_SUPPORT, activite: SINON }[issue]],
        bouton: issue === "support" ? b(CONTACTER, support) : b(issue === "motDePasse" ? CHANGER : "Activité et appareils", d.lien),
        aide: issue !== "support",
      };
    }
    case "s-pasmoi":
      return {
        sujet: "Appareil déconnecté de votre compte MEGGA",
        titre: "Appareil déconnecté",
        details: [["Appareil", d.appareil], quand(d)],
        corps: ["« Ce n'était pas moi » a été choisi dans Activité et appareils."],
        bouton: b(d.sansMotDePasse ? "Créer un mot de passe" : CHANGER, d.lien),
        aide: true,
      };
    case "s-mdp":
      return {
        sujet: "Le mot de passe de votre compte MEGGA a changé",
        titre: "Votre mot de passe a changé",
        details: [quand(d)],
        corps: ["Il vient d'être changé avec un code envoyé à cet e-mail. Tous vos appareils sont déconnectés. Si vous n'êtes pas à l'origine de ce changement, contactez le support."],
        bouton: b(CONTACTER, d.lien ?? support),
        aide: false,
      };
    case "s-adresse":
      return {
        sujet: "L'e-mail de votre compte MEGGA a changé",
        titre: "Votre e-mail a changé",
        intro: "Vous recevez ce message à l'ancienne adresse de votre compte MEGGA.",
        details: [["Nouvel e-mail", d.adresse], quand(d)],
        corps: ["Si vous n'êtes pas à l'origine de ce changement, contactez le support."],
        bouton: b(CONTACTER, d.lien ?? support),
        aide: false,
      };
    case "s-nouvelle":
      return {
        sujet: "Cet e-mail est celui de votre compte MEGGA",
        titre: "Cet e-mail est celui de votre compte",
        details: [quand(d)],
        corps: ["Vos autres appareils sont déconnectés."],
        bouton: b("Ouvrir MEGGA", d.lien),
        aide: true,
      };
    case "reponse":
      return {
        sujet: `${d.agent.prenom} vous a répondu`,
        titre: `${d.agent.prenom} vous a répondu`,
        bulle: { texte: d.message, couleur: verifierCouleur(d.agent.couleur) },
        bouton: b("Répondre", d.lien),
        aide: true,
      };
    case "valider":
      return {
        sujet: `${d.agent.prenom} attend votre accord`,
        titre: `${d.agent.prenom} attend votre accord`,
        demande: { titre: d.action, lignes: d.lignes },
        bouton: b("Voir et valider", d.lien),
        aide: true,
      };
    case "a-refus":
      // Toile (Mail-Paiement-refuse) : le montant et la date dans le titre, la phrase dit quand l'agent se met en pause.
      return {
        sujet: `Paiement de ${d.montant} refusé`,
        titre: `Le paiement de ${d.montant} du ${d.date} a été refusé`,
        corps: [`Sans paiement, ${d.agent.prenom} se met en pause le ${d.datePause}.`],
        bouton: b("Payer", d.lien),
        aide: true,
      };
    case "a-pause":
      return {
        sujet: `${d.agent.prenom} est en pause`,
        titre: `${d.agent.prenom} est en pause`,
        corps: [`Le paiement de ${d.montant} du ${d.date} a été refusé.`, `${d.agent.prenom} reprend dès le paiement reçu.`],
        bouton: b("Payer", d.lien),
        aide: true,
      };
    case "a-veille":
      // Absent de v55, repris de la toile (Mail-Veille, 30 jours sans visite après une résiliation ; conditions, § 11) :
      // le titre, la phrase et le bouton au signe près, sans mascotte ni récapitulatif. `jamais` : un compte jamais abonné,
      // dont aucun abonnement n'est terminé (Julien, 26.12.2026).
      return {
        sujet: "Votre compte est en veille",
        titre: "Votre compte est en veille",
        corps: [d.jamais ? "Vous ne vous êtes pas connecté depuis 30 jours." : "Votre abonnement est terminé et vous ne vous êtes pas connecté depuis 30 jours.", `${d.agent.prenom} garde tout jusqu'au ${d.date}.`, AVANT_CETTE_DATE],
        bouton: b("Choisir une offre", d.lien),
        aide: true,
      };
    case "a-effacement":
      // Absent de v55, repris de la toile (Mail-Effacement, onze mois sans retour après une résiliation ; conditions, § 11) :
      // l'objet, le titre et le bouton au signe près, sans mascotte. La toile n'a pas d'aperçu, et il n'y en a pas
      // (il redirait l'objet).
      return {
        sujet: `Votre compte sera effacé le ${d.date}`,
        titre: "Votre compte sera effacé dans 1 mois",
        // Julien, 20.12.2026 : la raison et la date limite, sous le titre.
        corps: [ABSENCE, `Connectez-vous avant le ${d.date} pour garder votre compte.`],
        bouton: b("Se connecter", d.lien),
        aide: true,
      };
    case "a-essai":
      // Toile (Mail-Essai) : l'offre suivie de son rythme (« Plus, au mois »).
      return {
        sujet: `Votre essai se termine le ${d.date}`,
        titre: `Votre essai se termine dans ${pluriel(d.jours, "jour")}`,
        details: [["Offre", `${d.offre}, ${RYTHMES[d.rythme]}`], [`Premier paiement le ${d.date}`, d.prix]],
        corps: ["Vous pouvez résilier avant cette date."],
        bouton: b("Gérer mon abonnement", d.lien),
        aide: true,
      };
    case "a-renouvellement":
      return {
        sujet: `Votre abonnement se renouvelle le ${d.date}`,
        titre: `Votre abonnement se renouvelle dans ${pluriel(d.jours, "jour")}`,
        // Toile (Mail-Renouvellement) : l'offre suivie de son rythme (« Plus, à l'année »), comme a-essai.
        details: [["Offre", `${d.offre}, ${RYTHMES[d.rythme]}`], [`Le ${d.date}`, d.prix]],
        // Absente de v55, reprise de la toile (Mail-Renouvellement), dont la note la rattache à l'avis de non-reconduction
        // (loi Chatel, conditions, § 9) ; comme toute phrase, elle vient avant le récapitulatif. Le délai du rappel
        // (30 jours, abonnement.ts) et la forme de l'avis ne sont pas jugés ici.
        corps: ["Vous pouvez résilier avant cette date."],
        bouton: b("Gérer mon abonnement", d.lien),
        aide: true,
      };
    case "a-plafond":
      // Toile (Mail-Plafond) : le plafond dans le titre. La phrase dit la fin de la période des crédits, où l'usage repart de
      // zéro ; elle ne dit pas qui a fixé le plafond, qui a une valeur par défaut (Julien, 26.12.2026). La toile n'a pas d'aperçu, et il n'y en a pas (celui
      // de v55 redisait le titre avec un autre mot). Sans « Acheter des crédits » (lot 2) : il menait à la même page que le bouton.
      return {
        sujet: "Plafond du mois atteint",
        titre: `Plafond du mois atteint : ${d.plafond}`,
        corps: [`${d.agent.prenom} met ses tâches en attente jusqu'au ${d.fin}.`],
        bouton: b("Changer le plafond", d.lien),
        aide: true,
      };
    case "a-usage":
      return {
        sujet: `Paiement de l'usage refusé, ${d.montant}`,
        titre: "Paiement de l'usage refusé",
        details: [["Montant", d.montant], ["Date", d.date]],
        corps: [`${d.agent.prenom} met ses tâches en attente.`],
        bouton: b("Gérer mon abonnement", d.lien),
        aide: true,
      };
    case "a-epuises":
      // Toile (Mail-Credits-epuises) : « du mois » dans l'objet et le titre, la date de fin dans le titre. La toile n'a pas
      // d'aperçu, et il n'y en a pas (celui de v55 redisait le titre). Sans « Continuer à l'usage » (lot 2) : il menait à la
      // même page que le bouton.
      return {
        sujet: "Vos crédits du mois sont épuisés",
        titre: `Crédits du mois épuisés jusqu'au ${d.fin}`,
        corps: [`${d.agent.prenom} met ses tâches en attente jusqu'au ${d.fin}, ou jusqu'à votre prochain achat de crédits.`],
        bouton: b("Acheter des crédits", d.lien),
        aide: true,
      };
    case "a-reste":
      // Le nombre exact, et sans date : l'e-mail part à 20 % ou moins, et compte les crédits achetés et offerts, qui ne
      // périment pas (Julien, 26.12.2026).
      return {
        sujet: `Il vous reste ${pluriel(d.reste, "crédit")}`,
        titre: `Il vous reste ${pluriel(d.reste, "crédit")}`,
        bouton: b("Acheter des crédits", d.lien),
        aide: true,
      };
    case "p-inscrit":
      return {
        sujet: "Quelqu'un a rejoint MEGGA grâce à vous",
        titre: "Quelqu'un a rejoint MEGGA grâce à vous",
        corps: ["Une personne s'est inscrite avec votre lien de parrainage.", d.plein ? deNouveau("crédits") : `Vous recevrez ${pluriel(d.credits, "crédit")} quand elle s'abonnera.`],
        bouton: b("Mon parrainage", d.lien),
        aide: true,
      };
    case "p-filleul":
      return {
        sujet: `${accord(d.credits, "crédit", "offert")} pour votre premier abonnement`,
        titre: accord(d.credits, "crédit", "offert"),
        intro: "Ces crédits viennent du parrainage qui vous a amené à MEGGA.",
        corps: ["Merci pour votre abonnement. Ces crédits ne périment pas."],
        lien: b("Parrainer à mon tour", d.lienParrainer),
        bouton: b("Ouvrir MEGGA", d.lien),
        aide: true,
      };
    case "p-parrain":
      return {
        sujet: `Votre parrainage vous rapporte ${pluriel(d.credits, "crédit")}`,
        titre: `${pluriel(d.credits, "crédit")} pour vous`,
        details: [["Parrainages récompensés", `${d.recompenses} sur ${d.plafond} cette année`]],
        corps: ["La personne que vous avez invitée s'est abonnée. Ces crédits ne périment pas."],
        bouton: b("Voir mes crédits", d.lien),
        aide: true,
      };
    case "p-plafond":
      return {
        sujet: "Plafond de parrainages atteint",
        titre: "Plafond de parrainages atteint",
        details: [["Parrainages récompensés", `${d.plafond} sur ${d.plafond} cette année`]],
        corps: ["La personne que vous avez invitée s'est abonnée, merci.", deNouveau("crédits")],
        bouton: b("Mon parrainage", d.lien),
        aide: true,
      };
    case "e-inscrit":
      return {
        sujet: "Une entreprise a rejoint MEGGA grâce à vous",
        titre: "Une entreprise a rejoint MEGGA grâce à vous",
        corps: ["Une entreprise que vous avez invitée s'est inscrite chez MEGGA avec votre code de parrainage.", d.plein ? deNouveau("conversations") : `Vous recevrez ${pluriel(d.conversations, "conversation")} quand elle s'abonnera.`],
        bouton: b("Ouvrir MEGGA", d.lien),
        aide: true,
      };
    case "e-filleul":
      return {
        sujet: `${accord(d.conversations, "conversation", "offerte")} pour votre premier abonnement`,
        titre: accord(d.conversations, "conversation", "offerte"),
        corps: ["Elles s'ajoutent au mois en cours. Merci pour votre premier abonnement. À votre tour, recommandez MEGGA : donnez votre code à une entreprise."],
        parrainCode: ["Votre code de parrainage", d.code],
        bouton: b("Ouvrir MEGGA", d.lien),
        aide: true,
      };
    case "e-parrain":
      return {
        sujet: `Votre parrainage vous rapporte ${pluriel(d.conversations, "conversation")}`,
        titre: `${pluriel(d.conversations, "conversation")} pour vous`,
        details: [["Parrainages récompensés", `${d.recompenses} sur ${d.plafond} cette année`]],
        corps: ["Elles s'ajoutent au mois en cours.", "L'entreprise que vous avez invitée s'est abonnée."],
        bouton: b("Ouvrir MEGGA", d.lien),
        aide: true,
      };
    case "e-plafond":
      return {
        sujet: "Plafond de parrainages atteint",
        titre: "Plafond de parrainages atteint",
        details: [["Parrainages récompensés", `${d.plafond} sur ${d.plafond} cette année`]],
        corps: ["L'entreprise que vous avez invitée s'est abonnée, merci.", deNouveau("conversations")],
        bouton: b("Ouvrir MEGGA", d.lien),
        aide: true,
      };
    case "i-regle":
      return {
        sujet: `${d.etat} : ${d.regle}, ${d.entreprise}`,
        titre: `${d.etat} : ${d.regle}`,
        details: [["Entreprise", d.entreprise], [d.mesure, d.valeur], ...(d.seuil ? [["Seuil", d.seuil] as [string, string]] : []), ["Période", d.periode]],
        bouton: b("Voir les alertes", d.lien),
        aide: false,
      };
    case "i-relais":
      return {
        sujet: d.sujet ?? "Atelier : alertes de la base",
        titre: d.titre ?? "Alertes de la base de l'atelier",
        details: d.lignes,
        bouton: b("Voir la base", d.lien),
        aide: false,
      };
    case "n-bienvenue":
      return {
        sujet: "Bienvenue chez MEGGA",
        apercu: `Votre clone ${d.agent.prenom}, essai jusqu'au ${d.finEssai}`,
        titre: d.prenom ? `Bienvenue, ${d.prenom}` : "Bienvenue",
        intro: "Votre compte MEGGA vient d'être créé.",
        details: [["Votre clone", d.agent.prenom], ["Essai", `Jusqu'au ${d.finEssai}`]],
        bouton: b("Commencer", d.lien),
        aide: true,
      };
    case "n-achat":
      return {
        sujet: d.credits >= 2 ? `Vos ${pluriel(d.credits, "crédit")} sont ajoutés` : "Votre crédit est ajouté",
        titre: accord(d.credits, "crédit", "ajouté"),
        details: [["Montant", d.montant], ["Date", d.date], ["Moyen de paiement", `${d.carte.marque} •••• ${d.carte.fin}`]],
        lien: b("Voir le reçu", d.lienRecu),
        bouton: b("Voir mes crédits", d.lien),
        aide: true,
      };
    case "n-offerts":
      return {
        sujet: `${accord(d.credits, "crédit", "offert")} par MEGGA`,
        titre: accord(d.credits, "crédit", "offert"),
        corps: ["L'équipe MEGGA vient d'ajouter ces crédits à votre compte. Ils ne périment pas."],
        bouton: b("Ouvrir MEGGA", d.lien),
        aide: true,
      };
    case "n-remboursement":
      return {
        sujet: `Remboursement de ${d.montant}`,
        titre: `Remboursement de ${d.montant}`,
        details: [["Montant", d.montant], ["Date", d.date], ["Moyen de paiement", `${d.carte.marque} •••• ${d.carte.fin}`]],
        bouton: b("Gérer mon abonnement", d.lien),
        aide: true,
      };
    case "n-suppression":
      return {
        sujet: "Votre compte MEGGA est supprimé",
        titre: "Votre compte est supprimé",
        details: [quand(d)],
        corps: ["Si vous n'êtes pas à l'origine de cette suppression, contactez le support."],
        bouton: b(CONTACTER, d.lien ?? support),
        aide: false,
      };
    // Le clone supprimé seul : le compte, qui sert aussi à une entreprise, reste.
    case "n-suppression-clone":
      return {
        sujet: "Votre clone MEGGA est supprimé",
        titre: "Votre clone est supprimé",
        details: [quand(d)],
        corps: ["Si vous n'êtes pas à l'origine de cette suppression, contactez le support."],
        bouton: b(CONTACTER, d.lien ?? support),
        aide: false,
      };
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Le rendu : le bandeau et la carte (Julien, 26.12.2026). Les textes viennent de `modele` ; `mise` dit ce que chaque e-mail
// montre, et ne garde que ce que le titre ou le dessin ne disent pas déjà.

const attr = (s: string) => echapper(s);

/** La famille d'un e-mail : elle choisit la raison de l'envoi au pied, une par famille. */
export type Famille = "code" | "securite" | "agent" | "abonnement" | "parrainage" | "alerte" | "compte";
const FAMILLES: Record<string, Famille> = { c: "code", s: "securite", a: "abonnement", p: "parrainage", e: "parrainage", i: "alerte", n: "compte" };
const familleDe = (id: IdCourriel): Famille => FAMILLES[id.split("-")[0]] ?? "agent";

/**
 * Les textes que Julien n'a pas encore écrits, et `validiteCode`, qu'il a validé le 26.12.2026. Tant qu'un texte est vide,
 * le bloc ou la ligne qui le porte ne se rend pas (ni, pour le dernier de la carte d'un code, le filet qui le sépare).
 * Jamais de texte posé à sa place.
 *  - validiteCode : sous le code des six e-mails de code, sa durée de validité (10 minutes partout, console/src/lib/clone-code.ts) ;
 *  - sinonCode : sous le filet de `c-inscription` et de `c-nouvelle`, « si ce n'est pas vous » (dans les deux, l'adresse a
 *    été saisie par quelqu'un d'autre) ;
 *  - sinonOubli : sous le filet de `c-oubli` (quelqu'un a demandé à changer le mot de passe) ;
 *  - sinonEquipe : sous le filet de `c-equipe` (quelqu'un a le mot de passe de la console) ;
 *    `c-adresse` et `c-preuve` ont déjà leur note (NOTE_PERSONNE) ;
 *  - raisonEnvoi : au pied, pourquoi cet e-mail part, un texte par famille ; « {adresse} » y est remplacé par l'adresse du
 *    destinataire, qui n'entre au pied que par là.
 */
export interface TextesAFournir {
  validiteCode: string;
  sinonCode: string;
  sinonOubli: string;
  sinonEquipe: string;
  raisonEnvoi: Record<Famille, string>;
}
export const TEXTES_A_FOURNIR: TextesAFournir = {
  validiteCode: "Valable 10 minutes.",
  sinonCode: "",
  sinonOubli: "",
  sinonEquipe: "",
  raisonEnvoi: { code: "", securite: "", agent: "", abonnement: "", parrainage: "", alerte: "", compte: "" },
};
/** Le « si ce n'est pas vous » de chaque code qui n'a pas de note. */
const SINON_CODE: Partial<Record<IdCourriel, "sinonCode" | "sinonOubli" | "sinonEquipe">> = {
  "c-inscription": "sinonCode",
  "c-nouvelle": "sinonCode",
  "c-oubli": "sinonOubli",
  "c-equipe": "sinonEquipe",
};

/** Les couleurs de la carte et du fond, selon le thème. `plein` : le remplissage d'une jauge ; `ticket` : le reçu. */
interface Jetons {
  fond: string;
  carte: string;
  champ: string;
  encre: string;
  t2: string;
  piste: string;
  ticket: string;
}
const JETONS: Record<Palette, Jetons> = {
  clair: { fond: "#F1F1F1", carte: "#FFFFFF", champ: "#F1F1F1", encre: "#010714", t2: "#6C6B6B", piste: "#D3D3D6", ticket: "#ECECEE" },
  sombre: { fond: "#121416", carte: "#1E2023", champ: "#27292D", encre: "#ECEDEF", t2: "#A0A3AA", piste: "#45484E", ticket: "#33363B" },
};
const BLEU = "#0866FF";
/** L'encre du bandeau et du calendrier : la même dans les deux thèmes, le bandeau garde ses couleurs. */
const SUR = "#010714";
/**
 * Les trois bandeaux : deux couleurs en dégradé, et la couleur unie des messageries qui n'ont pas de dégradé (Outlook,
 * Yahoo). Rose : le compte et les cadeaux ; eau : les crédits ; lilas : l'abonnement, la sécurité, l'effacement.
 */
type Fond = "rose" | "eau" | "lilas";
const FONDS: Record<Fond, readonly [string, string, string]> = {
  rose: ["#F8D1C9", "#DDCCFF", "#EBCFE4"],
  eau: ["#8DC8FF", "#9DFFCA", "#95E4E5"],
  lilas: ["#CCEDFF", "#C9A9FF", "#CBCBFF"],
};
/** Les pastilles pleines de l'état d'une alerte (console/src/app/globals.css, --etat-*), posées sur le bandeau. */
const ETATS: Record<EtatAlerte, string> = { Alerte: "#C23A3A", Avertissement: "#B5531F", "Sans données": "#5E636C", Rétabli: "#0F7A63", Rappel: "#5B52D6" };

/**
 * Les images du bandeau (site/public/courriels/bandeau-<nom>.png) : 600 px de large, fond transparent, le dégradé passe
 * dessous. Le nombre est leur hauteur affichée ; le fichier fait le double.
 */
const IMAGES = {
  "bienvenue-brio": 362,
  "bienvenue-kumo": 372,
  "bienvenue-lumo": 433,
  "bienvenue-mimo": 364,
  "bienvenue-nilo": 385,
  "bienvenue-ouma": 353,
  "bienvenue-tilo": 409,
  "bienvenue-zephi": 282,
  cadenas: 270,
  carte: 240,
  enveloppe: 250,
  essai: 332,
  filleul: 342,
  inscrit: 332,
  offerts: 342,
  ordinateur: 300,
  "ordinateur-eteint": 300,
  parrain: 342,
  "pause-brio": 302,
  "pause-kumo": 302,
  "pause-lumo": 302,
  "pause-mimo": 302,
  "pause-nilo": 302,
  "pause-ouma": 302,
  "pause-tilo": 302,
  "pause-zephi": 302,
  telephone: 300,
  "telephone-eteint": 300,
} as const;
type Image = keyof typeof IMAGES;
/** L'image de l'agent dans une scène, d'après sa mascotte ; aucune quand il a une image importée. */
const scene = (genre: "bienvenue" | "pause", a: Agent): Image | undefined => (a.mascotte && (MASCOTTES as readonly string[]).includes(a.mascotte) ? (`${genre}-${a.mascotte.toLowerCase()}` as Image) : undefined);
/** L'appareil dessiné : un téléphone quand son nom en dit un, sinon un ordinateur. */
const appareilDe = (nom: string): "telephone" | "ordinateur" => (/iphone|ipad|android/i.test(nom) ? "telephone" : "ordinateur");

/**
 * Les liens du pied : Aide seul (Julien, 20.12.2026). Confidentialité et Conditions reviendront le jour où megga.ai revient
 * (console/src/lib/liens-legaux.ts), jamais vers l'adresse provisoire du site.
 */
const LIENS_PIED: [string, string][] = [["Aide", `mailto:${SUPPORT}`]];

/**
 * Les coupures de ligne des phrases : après un mot (ou avant, « avant »), un « \n » dur ou un « \r » seulement sur
 * téléphone. Sans effet si la phrase n'a pas le mot. Chaque phrase commence sa propre ligne.
 */
type Coupe = readonly [mot: string, signe: "\n" | "\r", avant?: "avant"];
const CONTACT: Coupe[] = [["changement,", "\n"], ["suppression,", "\n"]];
const DE_NOUVEAU: Coupe[] = [["de nouveau", "\r", "avant"], ["dès", "\n", "avant"]];
const COUPES: Partial<Record<IdCourriel, Coupe[]>> = {
  "c-inscription": [["saisie", "\n"]],
  "c-oubli": [["oublié »", "\n"]],
  "c-adresse": [["e-mail est en cours", "\n"]],
  "c-nouvelle": [["indiquée", "\n"]],
  "c-preuve": [["ce code,", "\n"]],
  "c-equipe": [["mot de passe", "\n"]],
  "s-pasmoi": [["choisi", "\n"]],
  "s-mdp": [["avec un code", "\n", "avant"], ...CONTACT],
  "s-adresse": [["à l'ancienne", "\n", "avant"], ...CONTACT],
  "a-pause": [["du", "\n", "avant"], ["dès", "\r", "avant"]],
  "p-filleul": [["du parrainage", "\n"]],
  "p-parrain": [["invitée", "\r"]],
  "p-plafond": [["invitée", "\r"], ...DE_NOUVEAU],
  "e-filleul": [["premier", "\r", "avant"], ["recommandez MEGGA :", "\n"]],
  "e-parrain": [["invitée", "\r"]],
  "e-plafond": [["invitée", "\r"], ...DE_NOUVEAU],
  "n-offerts": [["d'ajouter", "\r"]],
  "n-suppression": CONTACT,
  "n-suppression-clone": CONTACT,
};

function couper(t: string, coupes: readonly Coupe[] = []): string {
  for (const [mot, signe, avant] of coupes) {
    const i = t.indexOf(avant ? ` ${mot} ` : `${mot} `);
    if (i < 0) continue;
    const espace = avant ? i : i + mot.length;
    t = t.slice(0, espace) + signe + t.slice(espace + 1);
  }
  return t;
}

/** La largeur d'un bouton pour le VML d'Outlook : le texte en Poppins 500 à 16 px, plus 48 px de côtés. */
const largeurBouton = (texte: string) => Math.ceil((largeur(texte) * 16) / 14.5) + 48;

/** « e-mail » ne se coupe pas au trait d'union (« Nouvel e- | mail ») : Chromium y coupe une colonne étroite. */
const sansCoupe = (html: string) => html.replace(/e-mail/g, '<span style="white-space:nowrap;">e-mail</span>');

/** Un texte affiché : typographie française, petits mots liés, puis échappé. */
const T = (s: string) => sansCoupe(echapper(lier(francais(s))));

/** « {adresse} » remplacé par le destinataire ; null quand il manque ou que la raison n'est pas écrite. */
function raisonDuPied(raison: string, destinataire?: string): { html: string; texte: string } | null {
  const t = raison.trim();
  if (!t) return null;
  const morceaux = t.split("{adresse}");
  if (morceaux.length > 1 && !destinataire) return null;
  const a = destinataire ?? "";
  return {
    html: morceaux.map((x) => echapper(francais(x))).join(`<span style="white-space:nowrap;">${echapper(a)}</span>`),
    texte: francais(morceaux.join(a)),
  };
}

interface Contexte {
  images: string;
  polices: string;
  annee: number;
  destinataire?: string;
  textes: TextesAFournir;
}

/** La part d'une jauge, bornée de 0 à 100 ; une part non nulle reste visible (1 % au moins). */
const part = (n: number, total: number) => {
  if (!(total > 0) || !(n > 0)) return 0;
  return Math.min(100, Math.max(1, Math.round((n / total) * 100)));
};

/** Les phrases de l'e-mail, une par paragraphe, avec leurs coupures. */
const phrasesDe = (id: IdCourriel, m: Modele) =>
  [m.intro, ...(m.corps ?? [])]
    .filter((x): x is string => !!x)
    .flatMap((x) => x.split(/(?<=\.) (?=\p{Lu})/u))
    .map((x) => couper(x, COUPES[id]));

/** Le « si ce n'est pas vous » d'un code : sa note, sinon le texte de Julien (vide tant qu'il ne l'a pas écrit). */
const sinonDe = (id: IdCourriel, m: Modele, textes: TextesAFournir) => {
  const cle = SINON_CODE[id];
  return (m.note ?? (cle ? textes[cle] : "")).trim();
};

/** Les liens du pied : aucun sur une alerte interne, sans « Aide » quand le bouton écrit déjà au support. */
const liensDuPied = (id: IdCourriel, m: Modele) => (familleDe(id) === "alerte" ? [] : m.aide ? LIENS_PIED : []);

/**
 * Le titre du bandeau, ligne par ligne. « petite » accompagne ; « titre » est le titre d'un e-mail sans chiffre ;
 * « geante » porte la réponse (un montant, un nombre, un nom), une seule par e-mail.
 */
interface Ligne {
  t: string;
  genre: "petite" | "titre" | "geante";
}
const geante = (t: string): Ligne => ({ t, genre: "geante" });
/** La largeur de `t` à `taille` px, avec l'approche de -0,03 em des titres. */
const largeurTitre = (t: string, taille: number) => (largeur(francais(t)) * taille) / 14.5 - 0.03 * taille * ([...t].length - 1);
/** Les places : la largeur utile sur ordinateur, à 360 px et à 320 px de large. */
const PLACES = [520, 288, 264] as const;
const TAILLES = {
  titre: [[48, 44, 40, 36], [30, 27, 24, 22], [27, 24, 22, 20]],
  geante: [[88, 72, 56, 48, 40, 32], [56, 48, 40, 36, 30, 26, 22], [48, 40, 36, 30, 26, 22, 20]],
} as const;
/** Pour chaque place, la plus grande taille où toutes les lignes tiennent ; `tient` : aucune ne se coupe. */
function taillesDe(genre: "titre" | "geante", textes: string[]): { px: number; tient: boolean }[] {
  return PLACES.map((place, i) => {
    const pas = TAILLES[genre][i];
    const px = pas.find((p) => textes.every((t) => largeurTitre(t, p) <= place));
    return { px: px ?? pas[pas.length - 1], tient: px !== undefined };
  });
}
/** Un titre sur une ligne s'il y tient à 48 px, sinon sur deux, coupé au plus équilibré (jamais après un petit mot). */
function enDeux(t: string): Ligne[] {
  const ligne = (x: string): Ligne => ({ t: x, genre: "titre" });
  const s = lier(francais(t));
  if (largeurTitre(s, 48) <= PLACES[0]) return [ligne(t)];
  const mots = s.split(" ");
  let meilleur: [string, string] | null = null;
  let mini = Infinity;
  for (let i = 1; i < mots.length; i++) {
    const [a, b] = [mots.slice(0, i).join(" "), mots.slice(i).join(" ")];
    const large = Math.max(largeurTitre(a, 48), largeurTitre(b, 48));
    if (large < mini) [mini, meilleur] = [large, [a, b]];
  }
  return meilleur ? meilleur.map(ligne) : [ligne(t)];
}

/** « 15 novembre 2027 » : la feuille du calendrier (jour, puis mois et année) ; null si la date s'écrit autrement. */
const feuilleDe = (date: string) => /^(1er|\d{1,2})[ \u00a0](\p{L}+(?:[ \u00a0]\d{4})?)$/u.exec(date)?.slice(1, 3) ?? null;

/** Ce que l'e-mail affiche : son bandeau, puis les blocs de sa carte. */
interface Mise {
  fond: Fond;
  titre: (string | Ligne)[];
  image?: Image;
  /** La feuille du calendrier, sous le titre. */
  feuille?: string[];
  etat?: EtatAlerte;
  blocs: Bloc[];
}
type Bloc =
  | { b: "textes"; t: string[] }
  | { b: "gris"; t: string }
  | { b: "valeur"; t: string; gris?: string }
  | { b: "mesure"; l: string; v: string }
  | { b: "code"; t: string }
  | { b: "codeParrain"; l: string; t: string }
  | { b: "bulle"; t: string; couleur: string }
  | { b: "rangs"; l: [string, string][] }
  | { b: "ticket"; valeur?: [string, string]; l: [string, string][] }
  | { b: "barre"; p: number }
  | { b: "cases"; n: number; sur: number }
  // Le bouton, seul à droite ; `cote` : ce qui le précède sur la même rangée (le bouton passe dessous sur téléphone).
  | { b: "action"; cote?: Bloc };

/** Les seules phrases écrites ici : celles que le bandeau ou le dessin raccourcissent (voir `modele` pour les entières). */
function mise(d: DonneesCourriel, m: Modele, textes: TextesAFournir): Mise {
  const phrases: Bloc[] = phrasesDe(d.id, m).length ? [{ b: "textes", t: phrasesDe(d.id, m) }] : [];
  const action: Bloc = { b: "action" };
  const aCote = (cote: Bloc): Bloc[] => [{ b: "action", cote }];
  const moment = (x: Moment) => `${x.date}, ${x.heure}`;
  const lieu = (ville?: string) => (ville ? `Près de ${ville}` : undefined);
  /** « 3 sur 10 », puis ce que ce nombre compte. */
  const compte = (n: number, sur: number): Bloc[] => [{ b: "cases", n, sur }, { b: "valeur", t: `${n} sur ${sur}`, gris: "Parrainages récompensés\rcette année" }];
  const recu = (carte: Carte, date: string, montant?: string): Bloc => ({ b: "ticket", valeur: montant ? ["Montant", montant] : undefined, l: [["Date", date], ["Moyen de paiement", `${carte.marque} •••• ${carte.fin}`]] });
  const simple = (fond: Fond, blocs: Bloc[], image?: Image): Mise => ({ fond, titre: enDeux(m.titre), image, blocs });
  switch (d.id) {
    case "c-inscription":
    case "c-oubli":
    case "c-adresse":
    case "c-nouvelle":
    case "c-preuve":
    case "c-equipe": {
      const sinon = couper(sinonDe(d.id, m, textes), [["vous,", "\r"], ["personne", "\n"]]);
      const validite = textes.validiteCode.trim();
      return simple(d.id === "c-inscription" || d.id === "c-nouvelle" ? "rose" : "lilas", [
        { b: "code", t: d.code },
        ...(validite ? [{ b: "gris", t: validite } as const] : []),
        { b: "textes", t: [...phrasesDe(d.id, m), ...(sinon ? [sinon] : [])] },
      ]);
    }
    case "s-connexion":
      return simple("lilas", [{ b: "valeur", t: d.appareil, gris: [lieu(d.ville), moment(d)].filter(Boolean).join("\n") }, { b: "textes", t: [SINON_COURT] }, action], appareilDe(d.appareil));
    case "s-modif":
      return simple(
        "lilas",
        [
          d.appareil ? { b: "valeur", t: DEPUIS.has(d.geste) ? `Depuis ${d.appareil}` : d.appareil, gris: [lieu(d.ville), moment(d)].filter(Boolean).join("\n") } : { b: "valeur", t: d.date, gris: [d.heure, lieu(d.ville)].filter(Boolean).join("\n") },
          { b: "textes", t: [issueDe(d.geste, d.sansMotDePasse) === "activite" ? SINON_COURT : couper(m.corps![0], [["vous,", "\n"], ["pas moi »,", "\n"]])] },
          action,
        ],
        d.geste === "Prénom changé" || d.geste === "Clone ouvert" ? undefined : "cadenas",
      );
    case "s-pasmoi":
      return simple("lilas", [{ b: "valeur", t: d.appareil, gris: moment(d) }, ...phrases, action], `${appareilDe(d.appareil)}-eteint`);
    case "s-mdp":
      return simple("lilas", [{ b: "valeur", t: d.date, gris: d.heure }, ...phrases, action], "cadenas");
    case "s-adresse":
      return simple("lilas", [{ b: "valeur", t: d.adresse, gris: moment(d) }, ...phrases, action], "enveloppe");
    case "s-nouvelle":
      return simple("lilas", [{ b: "valeur", t: d.date, gris: d.heure }, ...phrases, action], "enveloppe");
    case "reponse":
      return { fond: "rose", titre: [geante(d.agent.prenom), "vous a répondu"], blocs: [{ b: "bulle", t: m.bulle!.texte, couleur: m.bulle!.couleur }, action] };
    case "valider":
      return { fond: "rose", titre: [geante(d.agent.prenom), "attend votre accord"], blocs: [{ b: "valeur", t: d.action }, { b: "rangs", l: d.lignes }, action] };
    case "a-refus":
      return { fond: "lilas", titre: ["Paiement de", geante(d.montant), `refusé le ${d.date}`], image: "carte", blocs: aCote({ b: "textes", t: [`Sans paiement,\n${d.agent.prenom} se met en pause\rle ${d.datePause}.`] }) };
    case "a-pause":
      return { fond: "lilas", titre: [geante(d.agent.prenom), "est en pause"], image: scene("pause", d.agent), blocs: aCote(phrases[0]) };
    case "a-veille":
      return simple("lilas", [{ b: "textes", t: [d.jamais ? "Vous ne vous êtes pas connecté\rdepuis 30 jours." : "Votre abonnement est terminé\net vous ne vous êtes pas connecté\rdepuis 30 jours.", `${d.agent.prenom} garde tout\rjusqu'au ${d.date}.`, couper(AVANT_CETTE_DATE, [["date", "\n"]])] }, action], scene("pause", d.agent));
    case "a-effacement": {
      const feuille = feuilleDe(d.date);
      return { fond: "lilas", titre: ["Votre compte sera effacé le", ...(feuille ? [] : [geante(d.date)])], feuille: feuille ?? undefined, blocs: aCote({ b: "textes", t: [couper(ABSENCE, [["connexion", "\n"]]), couper(AVANT_CETTE_DATE, [["date", "\n"]])] }) };
    }
    case "a-essai":
      return { fond: "lilas", titre: ["Votre essai se termine dans", geante(pluriel(d.jours, "jour"))], image: "essai", blocs: [{ b: "valeur", t: d.prix, gris: `Premier paiement le ${d.date}\n${d.offre}, ${RYTHMES[d.rythme]}` }, ...phrases, action] };
    case "a-renouvellement":
      return { fond: "lilas", titre: ["Votre abonnement\rse renouvelle dans", geante(pluriel(d.jours, "jour"))], blocs: [{ b: "valeur", t: d.prix, gris: `Le ${d.date}\n${d.offre}, ${RYTHMES[d.rythme]}` }, ...phrases, action] };
    case "a-plafond":
      return { fond: "eau", titre: ["Plafond du mois atteint", geante(d.plafond)], blocs: [{ b: "barre", p: 100 }, { b: "textes", t: [`${d.agent.prenom} met ses tâches en attente\rjusqu'au ${d.fin}.`] }, action] };
    case "a-usage":
      return { fond: "lilas", titre: ["Paiement de l'usage", geante(d.montant), `refusé le ${d.date}`], image: "carte", blocs: [...phrases, action] };
    case "a-epuises":
      return { fond: "eau", titre: ["Crédits du mois", geante("épuisés"), `jusqu'au ${d.fin}`], blocs: [{ b: "barre", p: 0 }, { b: "textes", t: [`${d.agent.prenom} met ses tâches en attente\rjusqu'à cette date,\nou jusqu'à votre prochain\rachat de crédits.`] }, action] };
    case "a-reste":
      return { fond: "eau", titre: ["Il vous reste", geante(nombre(d.reste)), d.reste >= 2 ? "crédits" : "crédit"], blocs: [{ b: "barre", p: part(d.reste, d.total) }, action] };
    case "p-inscrit":
      return simple("eau", aCote({ b: "textes", t: [d.plein ? couper(deNouveau("crédits"), [["de nouveau", "\n", "avant"], ["dès", "\n", "avant"]]) : `Vous recevrez ${pluriel(d.credits, "crédit")}\nquand cette personne s'abonnera.`] }), "inscrit");
    case "e-inscrit":
      return simple("eau", aCote({ b: "textes", t: [d.plein ? couper(deNouveau("conversations"), [["de nouveau", "\n", "avant"], ["dès", "\n", "avant"]]) : `Vous recevrez ${pluriel(d.conversations, "conversation")}\nquand cette entreprise s'abonnera.`] }), "inscrit");
    case "p-filleul":
      return { fond: "rose", titre: [geante(nombre(d.credits)), d.credits >= 2 ? "crédits offerts" : "crédit offert"], image: "filleul", blocs: [...phrases, action] };
    case "p-parrain":
      return { fond: "eau", titre: [geante(nombre(d.credits)), `${d.credits >= 2 ? "crédits" : "crédit"} pour vous`], image: "parrain", blocs: [...phrases, ...compte(d.recompenses, d.plafond), action] };
    case "e-parrain":
      return { fond: "eau", titre: [geante(nombre(d.conversations)), `${d.conversations >= 2 ? "conversations" : "conversation"} pour vous`], image: "parrain", blocs: [...phrases, ...compte(d.recompenses, d.plafond), action] };
    case "p-plafond":
    case "e-plafond":
      return simple("eau", [...compte(d.plafond, d.plafond), ...phrases, action]);
    case "e-filleul":
      return { fond: "rose", titre: [geante(nombre(d.conversations)), d.conversations >= 2 ? "conversations offertes" : "conversation offerte"], image: "offerts", blocs: [...phrases, { b: "codeParrain", l: m.parrainCode![0], t: d.code }, action] };
    case "i-regle":
      return { fond: "lilas", etat: d.etat, titre: enDeux(d.regle), blocs: [{ b: "mesure", l: d.mesure, v: d.valeur }, { b: "rangs", l: m.details!.filter(([, v], i) => !(i === 1 && v === d.valeur)) }, action] };
    case "i-relais":
      return simple("lilas", [{ b: "rangs", l: d.lignes }, action]);
    case "n-bienvenue":
      return { fond: "rose", titre: [{ t: d.prenom ? "Bienvenue," : "Bienvenue", genre: "titre" }, ...(d.prenom ? [{ t: d.prenom, genre: "titre" } as const] : [])], image: scene("bienvenue", d.agent), blocs: aCote({ b: "valeur", t: d.agent.prenom, gris: `Essai jusqu'au ${d.finEssai}` }) };
    case "n-achat":
      return { fond: "eau", titre: [geante(nombre(d.credits)), d.credits >= 2 ? "crédits ajoutés" : "crédit ajouté"], blocs: [recu(d.carte, d.date, d.montant), action] };
    case "n-offerts":
      return { fond: "rose", titre: [geante(nombre(d.credits)), d.credits >= 2 ? "crédits offerts" : "crédit offert"], image: "offerts", blocs: [...phrases, action] };
    case "n-remboursement":
      return { fond: "eau", titre: ["Remboursement de", geante(d.montant)], blocs: [recu(d.carte, d.date), action] };
    case "n-suppression":
    case "n-suppression-clone":
      return simple("lilas", [{ b: "valeur", t: d.date, gris: d.heure }, ...phrases, action]);
  }
}

/** L'espace au-dessus d'un bloc : 32 avant le bouton, 24 entre deux groupes, 16 sous des cases. */
const espaceAvant = (b: Bloc, avant?: Bloc) => (!avant ? 0 : b.b === "action" ? 32 : avant.b === "cases" ? 16 : 24);

function htmlCourriel(d: DonneesCourriel, m: Modele, theme: Theme, ctx: Contexte): string {
  const palette: Palette = theme === "sombre" ? "sombre" : "clair";
  const systeme = theme === "systeme";
  const j = JETONS[palette];
  // Le thème de l'appareil, quand le client a choisi « systeme » ; sinon le thème choisi, reposé tel quel.
  const nuit = JETONS[systeme ? "sombre" : palette];
  const schema = systeme ? "light dark" : palette === "sombre" ? "dark only" : "light only";
  const x = mise(d, m, ctx.textes);

  // Les tailles : celles du téléphone en ligne (Gmail sur un compte d'ailleurs retire les styles), celles de l'ordinateur par
  // les classes `t-*`, reposées à partir de 481 px et dans Outlook pour Windows, celles des petits écrans sous 341 px.
  const corps = (poids: 400 | 500, taille: number, ligne: number) => `font-family:${POPPINS};font-weight:${poids};font-size:${taille}px;line-height:${ligne}px;mso-line-height-rule:exactly;`;
  const texte = (classe: string, poids: 400 | 500, taille: number, ligne: number, couleur: "encre" | "t2", contenu: string, haut = 0) =>
    `<div class="c-${couleur} ${classe}" style="${haut ? `padding-top:${haut}px;` : ""}${corps(poids, taille, ligne)}color:${j[couleur]};text-align:left;">${contenu}</div>`;
  /** Un texte de plusieurs lignes : « \n » saute une ligne, « \r » seulement sur téléphone. */
  const lignes = (s: string) => s.split("\n").map((l) => l.split("\r").map(T).join(' <!--[if !mso]><!--><br class="m-br"><!--<![endif]-->')).join("<br>");
  /** Une adresse ou une mesure plus longue que la carte se coupe, même quand la messagerie retire la feuille de style. */
  const secable = (contenu: string) => `<span style="overflow-wrap:anywhere;word-break:break-word;">${contenu}</span>`;
  const phrase = (s: string, haut = 0) => texte("t-x", 400, 16, 24, "encre", lignes(s), haut);
  const libelle = (s: string) => texte("t-l", 400, 14, 20, "t2", T(s));
  const table = (contenu: string, plus = "", classe = "") => `<table role="presentation"${classe ? ` class="${classe}"` : ""} width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;${plus}">${contenu}</table>`;
  const boite = (classe: string, fond: string, rayon: string, marge: string, contenu: string, cls = "") =>
    table(`<tr><td class="${classe}${cls ? ` ${cls}` : ""}" bgcolor="${fond}" style="background-color:${fond};border-radius:${rayon};padding:${marge};text-align:left;">${contenu}</td></tr>`, "border-collapse:separate;");
  const plein = (classe: string, fond: string, h: number, rayon: number) => `class="${classe}" height="${h}" bgcolor="${fond}" style="height:${h}px;background-color:${fond};border-radius:${rayon}px;font-size:0;line-height:0;"`;
  const barre = (p: number) =>
    table(
      `<tr><td ${plein("c-piste", j.piste, 16, 8)}>` +
        (p ? `<table role="presentation" width="${p}%" cellpadding="0" cellspacing="0" border="0" style="width:${p}%;border-collapse:separate;"><tr><td ${plein("c-plein", j.encre, 16, 8)}>&nbsp;</td></tr></table>` : "&nbsp;") +
        `</td></tr>`,
      "border-collapse:separate;",
    );

  /** Une image des deux thèmes : celle du thème ; en « systeme », les deux, celle du Graphite masquée par défaut. */
  const deuxThemes = (nom: string, h: number) => {
    const balise = (t: Palette, cache: boolean) =>
      `<img${systeme ? ` class="m-${t}"` : ""} src="${attr(`${ctx.images}/${nom}-${t}.png`)}" width="520" height="${h}" alt="" style="display:${cache ? "none" : "block"};width:100%;height:${h}px;border:0;${cache ? "max-height:0;overflow:hidden;mso-hide:all;" : ""}">`;
    return systeme ? balise("clair", false) + `<!--[if !mso]><!-->${balise("sombre", true)}<!--<![endif]-->` : balise(palette, false);
  };

  const bouton = (l: Lien) => {
    // 48 px de haut, 24 px de côté, 16 px, rayon 10. Sous Outlook pour Windows, un rectangle VML (Word ne lit pas le rayon d'un
    // lien) ; ailleurs, un lien dans une cellule colorée.
    const url = attr(l.url);
    const t = T(l.texte);
    return (
      `<!--[if mso]><v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${url}" style="height:48px;v-text-anchor:middle;width:${largeurBouton(l.texte)}px;" arcsize="21%" stroke="f" fillcolor="${BLEU}"><w:anchorlock/><center style="color:#FFFFFF;font-family:'Segoe UI',Arial,sans-serif;font-size:16px;font-weight:bold;">${t}</center></v:roundrect><![endif]-->` +
      `<!--[if !mso]><!--><table role="presentation" align="right" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;"><tr><td class="c-bouton" align="center" bgcolor="${BLEU}" style="background-color:${BLEU};border-radius:10px;"><a href="${url}" style="display:inline-block;padding:14px 24px;${corps(500, 16, 20)}color:#FFFFFF;text-decoration:none;text-align:center;white-space:nowrap;border-radius:10px;">${t}</a></td></tr></table><!--<![endif]-->`
    );
  };

  const rendre = (b: Bloc): string => {
    switch (b.b) {
      case "textes":
        return b.t.map((t, i) => phrase(t, i ? 8 : 0)).join("");
      case "gris":
        return texte("t-x", 400, 16, 24, "t2", lignes(b.t));
      case "valeur":
        return texte("t-v", 500, 20, 28, "encre", b.t.includes("@") ? secable(T(b.t)) : T(b.t)) + (b.gris ? texte("t-x", 400, 16, 24, "t2", lignes(b.gris), 4) : "");
      case "mesure":
        return libelle(b.l) + texte("t-n", 400, 32, 40, "encre", secable(T(b.v)), 4);
      case "code": {
        // Le code d'un seul tenant (un double clic le sélectionne), lu chiffre par chiffre. Le code long (douze chiffres, après
        // trop d'erreurs) est plus petit, à l'écran d'un ordinateur aussi : en 40 px il dépasserait d'un téléphone.
        const serre = b.t.replace(/\s/g, "");
        const chiffres = serre.split("").join(" ");
        const long = serre.length > 8;
        return table(`<tr><td class="c-champ c-encre${long ? "" : " t-c"}" align="center" bgcolor="${j.champ}" style="background-color:${j.champ};border-radius:12px;padding:22px 0 22px 0.1em;${long ? corps(400, 24, 32) : corps(400, 40, 48)}letter-spacing:0.1em;color:${j.encre};text-align:center;white-space:nowrap;"><span role="text" aria-label="${echapper(chiffres)}">${echapper(b.t)}</span></td></tr>`, "border-collapse:separate;");
      }
      case "codeParrain":
        return boite("c-champ", j.champ, "12px", "20px 24px", libelle(b.l) + texte("t-v", 500, 20, 28, "encre", `<span style="letter-spacing:0.08em;word-break:break-all;">${echapper(b.t)}</span>`, 4));
      case "bulle":
        // Le message de l'agent : une bulle à sa couleur (fiche de l'agent), coin bas gauche resserré. Il ne passe que par
        // `francais` et `heureLiee`.
        return table(`<tr><td class="t-x" bgcolor="${b.couleur}" style="background-color:${b.couleur};border-radius:18px 18px 18px 6px;padding:18px 20px;${corps(400, 16, 24)}color:#FFFFFF;text-align:left;">${echapper(heureLiee(francais(b.t)))}</td></tr>`, "border-collapse:separate;");
      case "rangs":
        return boite("c-champ", j.champ, "12px", "20px 24px", b.l.map(([l, v], i) => (i ? `<div style="height:16px;font-size:0;line-height:16px;">&nbsp;</div>` : "") + libelle(l) + texte("t-x", 400, 16, 24, "encre", T(v), 4)).join(""));
      case "ticket": {
        const cases = b.l.map(([l, v], i) => `<td class="m-col${i ? " m-col-2" : ""}" valign="top" style="display:block;${i ? "padding-top:16px;" : ""}text-align:left;">${libelle(l)}${texte("t-x", 400, 16, 24, "encre", T(v), 4)}</td>`).join("");
        const haut = b.valeur ? libelle(b.valeur[0]) + texte("t-v", 500, 20, 28, "encre", T(b.valeur[1]), 4) + `<div style="height:20px;font-size:0;line-height:20px;">&nbsp;</div>` : "";
        return boite("c-ticket", j.ticket, "12px 12px 0 0", "24px 24px 16px", haut + table(`<tr>${cases}</tr>`)) + deuxThemes("ticket", 10);
      }
      case "barre":
        return barre(b.p);
      case "cases": {
        // Une case par parrainage ; au-delà de douze, elles seraient trop fines : une barre.
        if (!(b.sur >= 1 && b.sur <= 12)) return barre(part(b.n, b.sur));
        const vide = `<td class="m-es" width="4" style="width:4px;font-size:0;line-height:0;">&nbsp;</td>`;
        return table(`<tr>${Array.from({ length: b.sur }, (_, i) => `<td ${i < b.n ? plein("c-plein", j.encre, 32, 6) : plein("c-piste", j.piste, 32, 6)}>&nbsp;</td>`).join(vide)}</tr>`, "border-collapse:separate;table-layout:fixed;");
      }
      case "action": {
        if (!m.bouton) return b.cote ? rendre(b.cote) : "";
        if (b.cote) return table(`<tr><td class="m-col" valign="bottom" style="display:block;text-align:left;">${rendre(b.cote)}</td><td class="m-col m-col-b" align="right" valign="bottom" style="display:block;padding-top:24px;">${bouton(m.bouton)}</td></tr>`);
        if (!m.lien) return table(`<tr><td align="right">${bouton(m.bouton)}</td></tr>`);
        // Le lien discret, à gauche du bouton : le tableau s'écrit de droite à gauche, le bouton d'abord dans le code. Quand
        // les deux ne tiennent pas côte à côte sur un téléphone, le lien passe sous le bouton.
        const besoin = largeurBouton(m.bouton.texte) + 16 + (largeur(m.lien.texte) * 14) / 14.5;
        const serre = besoin > PLACES[1];
        const c = serre ? "display:block;" : "";
        const classe = serre ? ' class="m-col m-col-l"' : besoin > PLACES[2] ? ' class="m-serre"' : "";
        const lien = `<a class="c-t2" href="${attr(m.lien.url)}" style="display:inline-block;padding:14px 0;${corps(400, 14, 20)}color:${j.t2};text-decoration:underline;white-space:nowrap;">${T(m.lien.texte)}</a>`;
        return table(`<tr><td${classe.replace(" m-col-l", "")} dir="ltr" align="right" valign="middle" style="${c}">${bouton(m.bouton)}</td><td${classe} dir="ltr" valign="middle" style="${c}text-align:${serre ? "right" : "left"};">${lien}</td></tr>`).replace("<table ", '<table dir="rtl" ');
      }
    }
  };

  // Le bandeau. Une seule famille de lignes grandit (« titre » ou « geante ») : ses tailles valent pour toutes ses lignes.
  const [c1, c2, uni] = FONDS[x.fond];
  const titre = x.titre.map((l): Ligne => (typeof l === "string" ? { t: l, genre: "petite" } : l));
  const grandes = titre.filter((l) => l.genre !== "petite");
  const tailles = grandes.length ? taillesDe(grandes[0].genre as "titre" | "geante", grandes.map((l) => l.t)) : [];
  const [ordi, tel, petit] = tailles;
  // Une ligne géante dont une lettre descend (« épuisés ») s'écarte de la ligne qui la suit.
  const descend = titre.some((l, i) => l.genre === "geante" && i < titre.length - 1 && /[gjpqyç,]/.test(l.t));
  const lh = (l: { px: number }) => l.px + (l.px > 48 ? 12 : 8) + (descend ? 8 : 0);
  // Une ligne garde ses mots ensemble là où elle tient ; ailleurs elle se coupe, au milieu d'un mot s'il est seul.
  const tient = (l: { tient: boolean }) => (l.tient ? "white-space:nowrap" : "white-space:normal");
  const h1 =
    `<h1 class="c-sur t-p" style="margin:0;${corps(400, 20, 28).replace("exactly", "at-least")}color:${SUR};text-align:left;">` +
    titre
      .map((l) =>
        l.genre === "petite"
          ? `<span class="c-sur t-p" style="${corps(400, 20, 28).replace("exactly", "at-least")}color:${SUR};">${lignes(l.t)}</span>`
          : `<span class="c-sur t-g" style="${corps(400, tel.px, lh(tel)).replace("exactly", "at-least")}letter-spacing:-0.03em;${tient(tel)};overflow-wrap:anywhere;color:${SUR};">${T(l.t)}</span>`,
      )
      .join("<br>") +
    `</h1>`;
  const etat = x.etat
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;"><tr><td class="c-etat" bgcolor="${ETATS[x.etat]}" style="background-color:${ETATS[x.etat]};border-radius:8px;padding:6px 12px;${corps(500, 14, 20)}color:#FFFFFF;white-space:nowrap;">${T(x.etat)}</td></tr></table><div style="height:16px;font-size:0;line-height:16px;">&nbsp;</div>`
    : "";
  const feuille = x.feuille
    ? `<table role="presentation" width="208" cellpadding="0" cellspacing="0" border="0" style="width:208px;margin-top:28px;border-collapse:separate;"><tr><td class="c-noir" height="36" bgcolor="${SUR}" style="height:36px;background-color:${SUR};border-radius:14px 14px 0 0;font-size:0;line-height:0;">&nbsp;</td></tr>` +
      `<tr><td class="c-blanc" align="center" bgcolor="#FFFFFF" style="background-color:#FFFFFF;border-radius:0 0 14px 14px;padding:12px 0 18px;text-align:center;"><div class="c-sur" style="${corps(400, 72, 84)}letter-spacing:-0.03em;color:${SUR};">${T(x.feuille[0])}</div><div class="c-sur" style="${corps(400, 17, 26)}color:${SUR};">${T(x.feuille[1])}</div></td></tr></table>`
    : "";
  const image = x.image
    ? `<tr><td style="font-size:0;line-height:0;"><img src="${attr(`${ctx.images}/bandeau-${x.image}.png`)}" width="600" height="${IMAGES[x.image]}" alt="" style="display:block;width:100%;height:auto;border:0;border-radius:0 0 14px 14px;"></td></tr>`
    : "";
  const bandeau =
    `<tr><td class="c-bandeau" bgcolor="${uni}" style="background:${uni} linear-gradient(90deg,${c1},${c2});border-radius:14px;">` +
    table(
      `<tr><td class="m-px" style="padding:36px 24px 0;font-size:0;line-height:0;"><img src="${attr(`${ctx.images}/logo-bandeau.png`)}" width="112" height="24" alt="MEGGA" style="display:block;width:112px;height:24px;border:0;"></td></tr>` +
        `<tr><td class="m-px m-titre" style="padding:44px 24px ${x.image ? 16 : x.feuille ? 48 : 40}px;">${etat}${h1}${feuille}</td></tr>${image}`,
    ) +
    `</td></tr>`;

  const blocs = x.blocs.map((b, i) => `<tr><td style="padding-top:${espaceAvant(b, x.blocs[i - 1])}px;">${rendre(b)}</td></tr>`).join("\n");

  // Le pied, sur le fond, à gauche : la raison de l'envoi (avec l'adresse du destinataire, seulement si elle est écrite),
  // l'aide, l'adresse postale en deux lignes, le copyright.
  const pied13 = (contenu: string, haut: number) => (contenu ? `<div class="c-t2" style="padding-top:${haut}px;${corps(400, 13, 20)}color:${j.t2};text-align:left;">${contenu}</div>` : "");
  const raison = raisonDuPied(ctx.textes.raisonEnvoi[familleDe(d.id)], ctx.destinataire);
  const liens = liensDuPied(d.id, m)
    .map(([t, u]) => `<a class="c-t2" href="${attr(u)}" style="color:${j.t2};text-decoration:underline;">${T(t)}</a>`)
    .join("&nbsp;&nbsp; ");
  const insecable = (t: string) => echapper(francais(t).replace(/ /g, "\u00a0")).replace(/,\u00a0/g, ", ");
  const pied = `<tr><td class="m-px" style="padding:32px 24px 0;">${pied13(raison?.html ?? "", 0)}${pied13(liens, raison ? 16 : 0)}${pied13(`${insecable(RUE)}<br>${insecable(VILLE)}`, liens || raison ? 16 : 0)}${pied13(`© ${ctx.annee}\u00a0MEGGA\u00a0Inc.<br>Tous\u00a0droits\u00a0réservés.`, 16)}</td></tr>`;

  const apercu = m.apercu ? uneLigneSeule(francais(m.apercu)) : "";
  const preheader = apercu
    ? `<div style="display:none;max-height:0;max-width:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${j.fond};opacity:0;">${echapper(apercu)}${"&#847;&zwnj;&nbsp;".repeat(60)}</div>\n`
    : "";

  // Les couleurs du thème sont reposées dans le mode sombre de l'appareil et derrière [data-ogsb] / [data-ogsc] (Outlook.com
  // et l'app Outlook) : le thème du client reste le thème de l'e-mail, quel que soit le réglage de la messagerie. En
  // « systeme », c'est le Graphite qui se pose alors. Le bandeau, le calendrier et le bouton gardent les leurs.
  const pose = (fb: string, fc: string) => {
    const fonds: [string, string][] = [["fond", nuit.fond], ["carte", nuit.carte], ["champ", nuit.champ], ["ticket", nuit.ticket], ["piste", nuit.piste], ["plein", nuit.encre], ["bouton", BLEU], ["bandeau", uni], ["blanc", "#FFFFFF"], ["noir", SUR]];
    if (x.etat) fonds.push(["etat", ETATS[x.etat]]);
    return fonds.map(([c, v]) => `${fb}.c-${c}{background-color:${v}!important;}`).join("") + `${fc}.c-encre{color:${nuit.encre}!important;}${fc}.c-t2{color:${nuit.t2}!important;}${fc}.c-sur{color:${SUR}!important;}`;
  };
  const images = systeme ? `.m-clair{display:none!important;}.m-sombre{display:block!important;max-height:none!important;overflow:visible!important;}` : "";
  const taille = (c: string, px: number, ligne: number) => `.${c}{font-size:${px}px!important;line-height:${ligne}px!important;}`;
  const grande = (t?: { px: number; tient: boolean }) => (t ? `.t-g{font-size:${t.px}px!important;line-height:${lh(t)}px!important;${tient(t)}!important;}` : "");
  const ordinateur =
    `.m-px{padding-left:40px!important;padding-right:40px!important;}.m-titre{padding-top:64px!important;}.m-corps{padding:36px 40px 40px!important;}` +
    taille("t-p", 24, 32) + grande(ordi) + taille("t-x", 17, 26) + taille("t-v", 24, 32) + taille("t-n", 56, 64) + taille("t-c", 56, 64) +
    `.m-col{display:table-cell!important;}.m-col-2{padding:0 0 0 24px!important;}.m-col-b{padding:0 0 0 16px!important;}.m-col-l{text-align:left!important;}.m-es{width:6px!important;}`;

  return `<!DOCTYPE html>
<html lang="fr" dir="ltr" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<meta name="x-apple-disable-message-reformatting">
<meta name="format-detection" content="telephone=no, date=no, address=no, email=no, url=no">
<meta name="color-scheme" content="light only">
<meta name="supported-color-schemes" content="${schema}">
<title>${echapper(uneLigneSeule(francais(m.sujet)))}</title>
<!--[if mso]><noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript><style>td,th,div,p,a,h1,span{font-family:'Segoe UI',Arial,sans-serif!important;}${ordinateur}</style><![endif]-->
<style>
:root{color-scheme:${schema};supported-color-schemes:${schema};}
body{margin:0!important;padding:0!important;width:100%!important;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;}
img{border:0;outline:none;text-decoration:none;-ms-interpolation-mode:bicubic;}
@media only screen and (min-width:481px){
.m-out{padding:32px 16px 48px!important;}
.m-br{display:none!important;}
${ordinateur}
}
@media only screen and (max-width:340px){
.m-px{padding-left:16px!important;padding-right:16px!important;}
.m-corps{padding:28px 16px!important;}
.m-serre{display:block!important;text-align:right!important;}
${taille("t-p", 18, 26)}${grande(petit)}${taille("t-x", 15, 23)}
}
@media (prefers-color-scheme:dark){${pose("", "")}${images}}
</style>
<style>
${pose("[data-ogsb] ", "[data-ogsc] ")}
</style>
<style>
@font-face{font-family:"Poppins";font-style:normal;font-weight:400;src:url(${attr(ctx.polices)}/poppins-400.woff2) format("woff2");}
@font-face{font-family:"Poppins";font-style:normal;font-weight:500;src:url(${attr(ctx.polices)}/poppins-500.woff2) format("woff2");}
</style>
</head>
<body class="c-fond" bgcolor="${j.fond}" style="margin:0;padding:0;background-color:${j.fond};color:${j.encre};-webkit-font-smoothing:antialiased;">
<div role="article" aria-roledescription="e-mail" aria-label="${echapper(uneLigneSeule(francais(m.sujet)))}" lang="fr" dir="ltr">
${preheader}<table role="presentation" class="c-fond" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${j.fond}" style="width:100%;background-color:${j.fond};">
<tr><td class="m-out" align="center" style="padding:12px 12px 40px;">
<!--[if mso]><table role="presentation" width="600" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;margin:0 auto;border-collapse:separate;">
${bandeau}
<tr><td height="12" style="height:12px;font-size:0;line-height:0;">&nbsp;</td></tr>
<tr><td class="c-carte m-corps" bgcolor="${j.carte}" style="background-color:${j.carte};border-radius:14px;padding:28px 24px;">
${table(blocs)}
</td></tr>
${pied}
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</div>
</body>
</html>
`;
}

/** La version texte : les mêmes blocs dans le même ordre, liens en clair, le même pied. */
function texteCourriel(d: DonneesCourriel, m: Modele, ctx: Contexte): string {
  const blocs: string[][] = [[m.titre]];
  const phrases = [m.intro, ...(m.corps ?? [])].filter(Boolean);
  if (phrases.length) blocs.push([phrases.join(" ")]);
  const contenu: string[] = [];
  if (m.code) {
    contenu.push(m.code);
    if (ctx.textes.validiteCode.trim()) contenu.push(ctx.textes.validiteCode.trim());
    const sinon = sinonDe(d.id, m, ctx.textes);
    if (sinon) contenu.push(sinon);
  }
  if (m.demande) contenu.push(m.demande.titre, ...m.demande.lignes.map(([a, v]) => `${a} : ${v}`));
  for (const [a, v] of m.details ?? []) contenu.push(`${a} : ${v}`);
  if (m.parrainCode) contenu.push(`${m.parrainCode[0]} : ${m.parrainCode[1]}`);
  if (m.bulle) contenu.push(m.bulle.texte);
  if (contenu.length) blocs.push(contenu);
  const actions: string[] = [];
  if (m.bouton) actions.push(`${m.bouton.texte} : ${m.bouton.url.replace(/^mailto:/, "")}`);
  if (m.lien) actions.push(`${m.lien.texte} : ${m.lien.url}`);
  if (actions.length) blocs.push(actions);
  const raison = raisonDuPied(ctx.textes.raisonEnvoi[familleDe(d.id)], ctx.destinataire);
  const pied = [...(raison ? [raison.texte] : []), ...liensDuPied(d.id, m).map(([t, u]) => `${t} : ${u.replace(/^mailto:/, "")}`)];
  if (pied.length) blocs.push(pied);
  blocs.push([RUE, VILLE, `© ${ctx.annee} MEGGA Inc. Tous droits réservés.`]);
  return blocs.map((b) => b.map(francais).join("\n")).join("\n\n");
}

// ---------------------------------------------------------------------------------------------------------------------

/** Rendre un e-mail : le sujet, le texte caché de la boîte de réception, le HTML et la version texte. */
export function rendreCourriel(d: DonneesCourriel, o: OptionsCourriel = {}): CourrielRendu {
  const images = (o.images ?? ADRESSE_IMAGES).replace(/\/+$/, "");
  const polices = (o.polices ?? ADRESSE_POLICES).replace(/\/+$/, "");
  const m = modele(d);
  const destinataire = o.destinataire ? uneLigneSeule(o.destinataire).trim() : undefined;
  const ctx: Contexte = { images, polices, annee: (o.date ?? new Date()).getUTCFullYear(), destinataire: destinataire || undefined, textes: { ...TEXTES_A_FOURNIR, ...o.textes } };
  return { sujet: uneLigneSeule(francais(m.sujet)), apercu: m.apercu ? uneLigneSeule(francais(m.apercu)) : "", html: htmlCourriel(d, m, o.theme ?? "clair", ctx), texte: texteCourriel(d, m, ctx) };
}
