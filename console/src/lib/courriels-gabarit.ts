// Le gabarit des e-mails de MEGGA Agent, dans la nouvelle mise en page (lots 1 et 2, Julien, 20.12.2026, d'après les
// maquettes validées) : une carte de 600 px, le logo dans la carte, le titre, la phrase, le bloc de l'e-mail (code,
// récapitulatif, jauge, bulle de l'agent, demande à valider), le bouton à droite et le lien discret à gauche, puis le pied
// sur le fond (logo, raison de l'envoi, liens, adresse, copyright). Aucune mascotte. Deux thèmes, clair et Graphite, et
// « systeme » qui suit l'appareil.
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
  "Double authentification retirée",
  "Clé d'accès ajoutée",
  "Clé d'accès retirée",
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

/** L'agent du client : son prénom (les e-mails n'ont pas d'image d'agent). */
export interface Agent {
  prenom: string;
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

/** Les données de chaque e-mail. `lien` est l'adresse du bouton ; les liens discrets ont leur propre nom. */
export type DonneesCourriel =
  | { id: IdCode; code: string }
  | ({ id: "s-connexion"; appareil: string; ville?: string; lien: string } & Moment)
  | ({ id: "s-modif"; geste: Geste; appareil?: string; ville?: string; lien: string } & Moment)
  | ({ id: "s-pasmoi"; appareil: string; lien: string } & Moment)
  | ({ id: "s-mdp"; lien?: string } & Moment)
  | ({ id: "s-adresse"; adresse: string; lien?: string } & Moment)
  | ({ id: "s-nouvelle"; lien: string } & Moment)
  | { id: "reponse"; agent: AgentParlant; message: string; lien: string }
  | { id: "valider"; agent: AgentParlant; action: string; lignes: [string, string][]; lien: string }
  | { id: "a-refus"; agent: Agent; montant: string; date: string; datePause: string; lien: string }
  | { id: "a-pause"; agent: Agent; montant: string; date: string; lien: string }
  | { id: "a-veille"; agent: Agent; date: string; lien: string }
  | { id: "a-effacement"; date: string; lien: string }
  | { id: "a-essai"; offre: string; rythme: Rythme; date: string; prix: string; jours: number; lien: string }
  | { id: "a-renouvellement"; offre: string; rythme: Rythme; date: string; prix: string; jours: number; lien: string }
  | { id: "a-plafond"; agent: Agent; plafond: string; lien: string }
  | { id: "a-usage"; montant: string; date: string; lien: string }
  | { id: "a-epuises"; agent: Agent; fin: string; lien: string }
  | { id: "a-reste"; reste: number; total: number; fin: string; lien: string }
  | { id: "p-inscrit"; credits: number; lien: string }
  | { id: "p-filleul"; credits: number; lien: string; lienParrainer: string }
  | { id: "p-parrain"; credits: number; recompenses: number; plafond: number; lien: string }
  | { id: "p-plafond"; plafond: number; lien: string }
  | { id: "e-inscrit"; conversations: number; lien: string }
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

const NOTE_PERSONNE = "Si ce n'est pas vous, ne le donnez à personne.";
const SINON = "Si ce n'est pas vous, choisissez « Ce n'était pas moi » dans Sécurité, Activité et appareils.";
const CONTACTER = "Contacter le support";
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
  "c-oubli": { sujet: "Votre code pour changer de mot de passe", titre: "Changer de mot de passe", intro: "Un code a été demandé depuis « Mot de passe oublié » avec l'e-mail de votre compte MEGGA." },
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
      return { sujet: c.sujet, apercu: d.code + (c.apres ?? ""), titre: c.titre, intro: c.intro, code: d.code, note: c.note, aide: true };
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
    case "s-modif":
      return {
        sujet: `${d.geste} sur votre compte MEGGA`,
        titre: d.geste,
        details: [...(d.appareil ? [["Appareil", d.appareil] as [string, string]] : []), ...(d.ville ? [["Lieu", `Près de ${d.ville}`] as [string, string]] : []), quand(d)],
        corps: [SINON],
        bouton: b("Activité et appareils", d.lien),
        aide: true,
      };
    case "s-pasmoi":
      return {
        sujet: "Appareil déconnecté de votre compte MEGGA",
        titre: "Appareil déconnecté",
        details: [["Appareil", d.appareil], quand(d)],
        corps: ["« Ce n'était pas moi » a été choisi dans Activité et appareils."],
        bouton: b("Changer le mot de passe", d.lien),
        aide: true,
      };
    case "s-mdp":
      return {
        sujet: "Le mot de passe de votre compte MEGGA a changé",
        titre: "Votre mot de passe a changé",
        details: [quand(d)],
        corps: ["Il vient d'être changé avec un code envoyé à cet e-mail. Tous vos appareils sont déconnectés. Si vous n'êtes pas à l'origine de ce changement, contactez MEGGA sans attendre."],
        bouton: b(CONTACTER, d.lien ?? support),
        aide: false,
      };
    case "s-adresse":
      return {
        sujet: "L'e-mail de votre compte MEGGA a changé",
        titre: "Votre e-mail a changé",
        intro: "Vous recevez ce message à l'ancienne adresse de votre compte MEGGA.",
        details: [["Nouvel e-mail", d.adresse], quand(d)],
        corps: ["Si vous n'êtes pas à l'origine de ce changement, contactez MEGGA sans attendre."],
        bouton: b(CONTACTER, d.lien ?? support),
        aide: false,
      };
    case "s-nouvelle":
      return {
        sujet: "Cet e-mail est celui de votre compte MEGGA",
        titre: "Cet e-mail est celui de votre compte",
        intro: "Vous recevez ce message à la nouvelle adresse de votre compte MEGGA.",
        details: [quand(d)],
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
        corps: [`Le paiement de ${d.montant} du ${d.date} n'a pas abouti.`, `${d.agent.prenom} reprend dès le paiement reçu.`],
        bouton: b("Payer", d.lien),
        aide: true,
      };
    case "a-veille":
      // Absent de v55, repris de la toile (Mail-Veille, 30 jours sans visite après une résiliation ; conditions, § 11) :
      // le titre, la phrase et le bouton au signe près, sans mascotte ni récapitulatif.
      return {
        sujet: "Votre compte est en veille",
        titre: "Votre compte est en veille",
        corps: ["Votre abonnement est terminé et vous ne vous êtes pas connecté depuis 30 jours.", `${d.agent.prenom} garde tout jusqu'au ${d.date}.`],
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
        corps: ["Vous ne vous êtes pas connecté depuis 11 mois.", `Connectez-vous avant le ${d.date} pour garder votre compte.`],
        bouton: b("Se connecter", d.lien),
        aide: true,
      };
    case "a-essai":
      // Toile (Mail-Essai) : l'offre suivie de son rythme (« Plus, au mois »).
      return {
        sujet: `Votre essai se termine le ${d.date}`,
        titre: `Votre essai se termine dans ${pluriel(d.jours, "jour")}`,
        details: [["Offre", `${d.offre}, ${RYTHMES[d.rythme]}`], [`Le ${d.date}`, d.prix]],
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
      // Toile (Mail-Plafond) : le plafond dans le titre, sans phrase. La toile n'a pas d'aperçu, et il n'y en a pas (celui
      // de v55 redisait le titre avec un autre mot). Sans « Acheter des crédits » (lot 2) : il menait à la même page que le bouton.
      return {
        sujet: "Plafond du mois atteint",
        titre: `Plafond du mois atteint : ${d.plafond}`,
        corps: ["Vous avez fixé ce plafond pour l'usage.", `${d.agent.prenom} met ses tâches en attente jusqu'au mois prochain.`],
        bouton: b("Changer le plafond", d.lien),
        aide: true,
      };
    case "a-usage":
      return {
        sujet: `Paiement de l'usage refusé, ${d.montant}`,
        titre: "Paiement de l'usage refusé",
        details: [["Montant", d.montant], ["Date", d.date]],
        corps: ["Une tranche de crédits à l'usage n'a pas pu être payée avec la carte de votre abonnement."],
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
      // Toile (Mail-Credits-20) : la date de fin dans le titre. La toile n'a pas d'aperçu, et il n'y en a pas (celui de v55
      // redisait le titre).
      return {
        sujet: "Il vous reste 20 % de vos crédits",
        titre: `Il reste ${pluriel(d.reste, "crédit")} jusqu'au ${d.fin}`,
        bouton: b("Acheter des crédits", d.lien),
        aide: true,
      };
    case "p-inscrit":
      return {
        sujet: "Quelqu'un a rejoint MEGGA grâce à vous",
        titre: "Quelqu'un a rejoint MEGGA grâce à vous",
        corps: [`Une personne s'est inscrite avec votre lien de parrainage. Vous recevrez ${pluriel(d.credits, "crédit")} quand elle s'abonnera.`],
        bouton: b("Mon parrainage", d.lien),
        aide: true,
      };
    case "p-filleul":
      return {
        sujet: `${pluriel(d.credits, "crédit")} offerts pour votre premier abonnement`,
        titre: `${pluriel(d.credits, "crédit")} offerts`,
        intro: "Ces crédits viennent du parrainage qui vous a amené à MEGGA.",
        corps: ["Merci pour votre abonnement. Ces crédits ne périment pas."],
        lien: b("Parrainer à mon tour", d.lienParrainer),
        bouton: b("Voir mes crédits", d.lien),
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
        sujet: "Votre parrainage a bien compté",
        titre: "Votre parrainage a bien compté",
        details: [["Parrainages récompensés", `${d.plafond} sur ${d.plafond} cette année`]],
        corps: ["Merci : la personne que vous avez invitée s'est abonnée. Le plafond revient le 1er janvier."],
        bouton: b("Mon parrainage", d.lien),
        aide: true,
      };
    case "e-inscrit":
      return {
        sujet: "Une entreprise a rejoint MEGGA grâce à vous",
        titre: "Une entreprise a rejoint MEGGA grâce à vous",
        corps: [`Une entreprise que vous avez invitée s'est inscrite chez MEGGA avec votre code de parrainage. Vous recevrez ${pluriel(d.conversations, "conversation")} quand elle s'abonnera.`],
        bouton: b("Ouvrir MEGGA", d.lien),
        aide: true,
      };
    case "e-filleul":
      return {
        sujet: `${pluriel(d.conversations, "conversation")} offertes pour votre premier abonnement`,
        titre: `${pluriel(d.conversations, "conversation")} offertes`,
        corps: ["Merci pour votre premier abonnement. À votre tour, recommandez MEGGA : donnez votre code à une entreprise."],
        parrainCode: ["Votre code de parrainage", d.code],
        bouton: b("Ouvrir MEGGA", d.lien),
        aide: true,
      };
    case "e-parrain":
      return {
        sujet: `Votre parrainage vous rapporte ${pluriel(d.conversations, "conversation")}`,
        titre: `${pluriel(d.conversations, "conversation")} pour vous`,
        details: [["Parrainages récompensés", `${d.recompenses} sur ${d.plafond} cette année`]],
        corps: ["L'entreprise que vous avez invitée s'est abonnée."],
        bouton: b("Ouvrir MEGGA", d.lien),
        aide: true,
      };
    case "e-plafond":
      return {
        sujet: "Votre parrainage a bien compté",
        titre: "Votre parrainage a bien compté",
        details: [["Parrainages récompensés", `${d.plafond} sur ${d.plafond} cette année`]],
        corps: ["L'entreprise que vous avez invitée s'est abonnée, merci. Le plafond revient le 1er janvier."],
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
        sujet: `Vos ${pluriel(d.credits, "crédit")} sont ajoutés`,
        titre: `${pluriel(d.credits, "crédit")} ajoutés`,
        details: [["Montant", d.montant], ["Date", d.date], ["Moyen de paiement", `${d.carte.marque} •••• ${d.carte.fin}`]],
        lien: b("Voir le reçu", d.lienRecu),
        bouton: b("Voir mes crédits", d.lien),
        aide: true,
      };
    case "n-offerts":
      return {
        sujet: `${pluriel(d.credits, "crédit")} offerts par MEGGA`,
        titre: `${pluriel(d.credits, "crédit")} offerts`,
        corps: ["L'équipe MEGGA vient d'ajouter ces crédits à votre compte. Ils ne périment pas."],
        bouton: b("Voir mes crédits", d.lien),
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
        corps: ["Si vous n'êtes pas à l'origine de cette suppression, contactez MEGGA sans attendre."],
        bouton: b(CONTACTER, d.lien ?? support),
        aide: false,
      };
    // Le clone supprimé seul : le compte, qui sert aussi à une entreprise, reste.
    case "n-suppression-clone":
      return {
        sujet: "Votre clone MEGGA est supprimé",
        titre: "Votre clone est supprimé",
        details: [quand(d)],
        corps: ["Si vous n'êtes pas à l'origine de cette suppression, contactez MEGGA sans attendre."],
        bouton: b(CONTACTER, d.lien ?? support),
        aide: false,
      };
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Le rendu HTML.

// ---------------------------------------------------------------------------------------------------------------------
// Le rendu (lots 1 et 2, Julien, 20.12.2026) : carte de 600 px, logo dans la carte, vrai pied sur le fond. Les textes viennent
// de `modele` (ceux de Julien, au mot près) ; la mise en page est celle des maquettes validées.

const attr = (s: string) => echapper(s);

/** La famille d'un e-mail : elle choisit la raison de l'envoi au pied, une par famille. */
export type Famille = "code" | "securite" | "agent" | "abonnement" | "parrainage" | "alerte" | "compte";
const FAMILLES: Record<string, Famille> = { c: "code", s: "securite", a: "abonnement", p: "parrainage", e: "parrainage", i: "alerte", n: "compte" };
const familleDe = (id: IdCourriel): Famille => FAMILLES[id.split("-")[0]] ?? "agent";

/**
 * Les textes que Julien n'a pas encore écrits. Chacun est vide : tant qu'il l'est, le bloc ou la ligne qui le porte ne se
 * rend pas (ni, pour le dernier de la carte d'un code, le filet qui le sépare). Jamais de texte posé à sa place.
 *  - validiteCode : sous le code des six e-mails de code, sa durée de validité (10 minutes partout, console/src/lib/clone-code.ts) ;
 *  - sinonCode : sous le filet de `c-inscription` et de `c-nouvelle`, « si ce n'est pas vous » (dans les deux, l'adresse a
 *    été saisie par quelqu'un d'autre) ;
 *  - sinonOubli : sous le filet de `c-oubli` (quelqu'un a demandé à changer le mot de passe) ;
 *  - sinonEquipe : sous le filet de `c-equipe` (quelqu'un a le mot de passe de la console) ;
 *    `c-adresse` et `c-preuve` ont déjà leur note (« Si ce n'est pas vous, ne le donnez à personne. ») ;
 *  - raisonEnvoi : au pied, pourquoi cet e-mail part, un texte par famille ; « {adresse} » y est remplacé par l'adresse du
 *    destinataire, qui n'entre au pied que par là ;
 *  - libelleCredits : dans la carte de `a-reste`, au-dessus du nombre de crédits restants ;
 *  - libelleFin : dans la carte de `a-reste`, devant la date de fin.
 */
export interface TextesAFournir {
  validiteCode: string;
  sinonCode: string;
  sinonOubli: string;
  sinonEquipe: string;
  raisonEnvoi: Record<Famille, string>;
  libelleCredits: string;
  libelleFin: string;
}
export const TEXTES_A_FOURNIR: TextesAFournir = {
  validiteCode: "",
  sinonCode: "",
  sinonOubli: "",
  sinonEquipe: "",
  raisonEnvoi: { code: "", securite: "", agent: "", abonnement: "", parrainage: "", alerte: "", compte: "" },
  libelleCredits: "",
  libelleFin: "",
};
/** Le « si ce n'est pas vous » de chaque code qui n'a pas de note. */
const SINON_CODE: Partial<Record<IdCourriel, "sinonCode" | "sinonOubli" | "sinonEquipe">> = {
  "c-inscription": "sinonCode",
  "c-nouvelle": "sinonCode",
  "c-oubli": "sinonOubli",
  "c-equipe": "sinonEquipe",
};

/** Les jetons (design/tokens.json : fond.page, fond.carte, fond.champ, texte.*, fond.action, trait.separateur, fond.piste). */
interface Jetons {
  fond: string;
  carte: string;
  champ: string;
  encre: string;
  t2: string;
  bouton: string;
  surBouton: string;
  sep: string;
  piste: string;
}
const JETONS: Record<Palette, Jetons> = {
  clair: { fond: "#F1F1F1", carte: "#FFFFFF", champ: "#F1F1F1", encre: "#010714", t2: "#6C6B6B", bouton: "#0866FF", surBouton: "#FFFFFF", sep: "#E6E6E6", piste: "#E1E1E1" },
  sombre: { fond: "#121416", carte: "#1E2023", champ: "#27292D", encre: "#ECEDEF", t2: "#A0A3AA", bouton: "#0866FF", surBouton: "#FFFFFF", sep: "#2B2D31", piste: "#37393E" },
};
/** Les pastilles pleines de l'état d'une alerte (console/src/app/globals.css, --etat-* ; Graphite : la variante douce). */
const ETATS: Record<Palette, Record<EtatAlerte, string>> = {
  clair: { Alerte: "#C23A3A", Avertissement: "#B5531F", "Sans données": "#5E636C", Rétabli: "#0F7A63", Rappel: "#5B52D6" },
  sombre: { Alerte: "#C9403F", Avertissement: "#BD5A26", "Sans données": "#55595F", Rétabli: "#14806A", Rappel: "#6159E0" },
};

/**
 * Les liens du pied : Aide seul (Julien, 20.12.2026). Confidentialité et Conditions reviendront le jour où megga.ai revient
 * (console/src/lib/liens-legaux.ts), jamais vers l'adresse provisoire du site.
 */
const LIENS_PIED: [string, string][] = [["Aide", `mailto:${SUPPORT}`]];

/**
 * Les coupures de ligne des maquettes : après un mot (ou avant, « avant »), un « \n » dur, un « \r » seulement sur
 * téléphone, ou une espace insécable qui garde deux mots ensemble. Sans effet si le texte n'a pas le mot. Les phrases se
 * coupent aussi d'office après chaque point qui finit une phrase.
 */
type Coupe = readonly [mot: string, signe: "\n" | "\r" | "\u00a0", avant?: "avant"];
const APRES_PAS: Coupe[] = [["n'êtes pas", "\r"]];
const COUPES: Partial<Record<IdCourriel, { titre?: Coupe[]; phrase?: Coupe[] }>> = {
  "c-inscription": { phrase: [["saisie", "\n"]] },
  "c-oubli": { phrase: [["oublié »", "\n"]] },
  "c-adresse": { phrase: [["en cours", "\n"]] },
  "c-nouvelle": { phrase: [["indiquée", "\n"]] },
  "c-preuve": { phrase: [["ce code,", "\n"]] },
  "c-equipe": { phrase: [["mot de passe", "\n"]] },
  "s-connexion": { phrase: [["pas moi »", "\n"]] },
  "s-modif": { phrase: [["pas moi »", "\n"]] },
  "s-pasmoi": { phrase: [["choisi", "\n"]] },
  "s-mdp": { phrase: [...APRES_PAS, ["changement,", "\n"]] },
  "s-adresse": { phrase: [...APRES_PAS, ["changement,", "\n"]] },
  "s-nouvelle": { titre: [["celui", "\n"]], phrase: [["nouvelle adresse", "\n"]] },
  "a-refus": { titre: [["du", "\n", "avant"]], phrase: [["paiement,", "\r"], ["en pause", "\n"]] },
  "a-pause": { phrase: [["n'a", "\n", "avant"], ["dès le paiement", "\u00a0"]] },
  "a-veille": { phrase: [["et vous ne", "\n", "avant"], ["pas connecté", "\r"]] },
  "a-effacement": { titre: [["effacé", "\n"]], phrase: [["pour garder", "\n", "avant"]] },
  "a-essai": { titre: [["termine", "\r"]] },
  "a-renouvellement": { titre: [["renouvelle", "\n"]] },
  "a-plafond": { titre: [["atteint :", "\r"]] },
  "a-usage": { phrase: [["payée", "\n"]] },
  "a-epuises": { titre: [["épuisés", "\n"]], phrase: [["ou jusqu'à", "\n", "avant"], ["ou jusqu'à", "\r"], ["prochain", "\u00a0"], ["achat", "\u00a0"]] },
  "a-reste": { titre: [["jusqu'au", "\n", "avant"]] },
  "p-inscrit": { titre: [["MEGGA", "\n"]] },
  "p-filleul": { phrase: [["du parrainage", "\n"]] },
  "p-plafond": { titre: [["parrainage", "\r"]] },
  "e-inscrit": { titre: [["MEGGA", "\u00a0"]], phrase: [["avez invitée", "\n"]] },
  "e-filleul": { phrase: [["recommandez MEGGA :", "\n"]] },
  "e-plafond": { titre: [["parrainage", "\r"]] },
  "n-bienvenue": { phrase: [["MEGGA", "\r"]] },
  "n-suppression": { phrase: [...APRES_PAS, ["suppression,", "\n"]] },
  "n-suppression-clone": { phrase: [...APRES_PAS, ["suppression,", "\n"]] },
};
const NOTE_COUPES: Coupe[] = [["vous,", "\n"]];

function couper(t: string, coupes: readonly Coupe[] = []): string {
  for (const [mot, signe, avant] of coupes) {
    const i = t.indexOf(avant ? ` ${mot} ` : `${mot} `);
    if (i < 0) continue;
    const espace = avant ? i : i + mot.length;
    t = t.slice(0, espace) + signe + t.slice(espace + 1);
  }
  return t;
}

/** La largeur d'un bouton pour le VML d'Outlook : le texte en Poppins 500 à 14 px, plus 24 px de côtés. */
const largeurBouton = (texte: string) => Math.ceil((largeur(texte) * 14) / 14.5) + 24;

/** « e-mail » ne se coupe pas au trait d'union (« Nouvel e- | mail ») : Chromium y coupe une colonne étroite. */
const sansCoupe = (html: string) => html.replace(/e-mail/g, '<span style="white-space:nowrap;">e-mail</span>');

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

/** Les e-mails dont la ligne « Parrainages récompensés » se lit sur une jauge (récompenses sur plafond). */
const JAUGE_PARRAINAGES: ReadonlySet<IdCourriel> = new Set(["p-parrain", "p-plafond", "e-parrain", "e-plafond"]);

/** Le texte de la phrase : l'intro et le corps, une ligne par phrase, avec les coupures de la maquette. */
const phraseDe = (id: IdCourriel, m: Modele) =>
  couper([m.intro, ...(m.corps ?? [])].filter(Boolean).join("\n").replace(/\. (?=\p{Lu})/gu, ".\n"), COUPES[id]?.phrase);

/** Le « si ce n'est pas vous » d'un code : sa note, sinon le texte de Julien (vide tant qu'il ne l'a pas écrit). */
const sinonDe = (id: IdCourriel, m: Modele, textes: TextesAFournir) => {
  const cle = SINON_CODE[id];
  return (m.note ?? (cle ? textes[cle] : "")).trim();
};

/** Les liens du pied : aucun sur une alerte interne, sans « Aide » quand le bouton écrit déjà au support. */
const liensDuPied = (id: IdCourriel, m: Modele) => (familleDe(id) === "alerte" ? [] : m.aide ? LIENS_PIED : []);

function htmlCourriel(d: DonneesCourriel, m: Modele, theme: Theme, ctx: Contexte): string {
  const palette: Palette = theme === "sombre" ? "sombre" : "clair";
  const systeme = theme === "systeme";
  const j = JETONS[palette];
  // Le thème de l'appareil, quand le client a choisi « systeme » ; sinon le thème choisi, reposé tel quel.
  const nuitPalette: Palette = systeme ? "sombre" : palette;
  const nuit = JETONS[nuitPalette];
  const schema = systeme ? "light dark" : palette === "sombre" ? "dark only" : "light only";
  const id = d.id;
  const police = (poids: 400 | 500, taille: number, ligne: number) => `font-family:${POPPINS};font-weight:${poids};font-size:${taille}px;line-height:${ligne}px;mso-line-height-rule:exactly;`;
  const T = (s: string) => sansCoupe(echapper(lier(francais(s))));
  /** Un texte de plusieurs lignes : « \n » saute une ligne, « \r » seulement sur téléphone. */
  const lignes = (s: string) => s.split("\n").map((l) => l.split("\r").map(T).join(' <br class="m-br" style="display:none;">')).join("<br>");
  const grand = id === "n-bienvenue";
  const champ = (rayon: number, contenu: string) =>
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="c-champ" bgcolor="${j.champ}" style="width:100%;background-color:${j.champ};border-radius:${rayon}px;border-collapse:separate;"><tr>${contenu}</tr></table>`;
  const petit = (t: string, haut = "") => `<div class="c-t2" style="${haut}${police(400, 14, 21)}color:${j.t2};">${T(t)}</div>`;
  /** Une jauge de 8 px sans rond : piste pleine, remplissage au bleu d'action ; vide, elle garde sa hauteur. */
  const jauge = (p: number) =>
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:16px;"><tr><td class="c-piste" bgcolor="${j.piste}" style="background-color:${j.piste};border-radius:4px;font-size:0;line-height:0;">` +
    (p
      ? `<table role="presentation" width="${p}%" cellpadding="0" cellspacing="0" border="0" style="width:${p}%;"><tr><td class="c-bouton" height="8" bgcolor="${j.bouton}" style="height:8px;background-color:${j.bouton};border-radius:4px;font-size:0;line-height:0;">&nbsp;</td></tr></table>`
      : `<div style="height:8px;font-size:0;line-height:0;">&nbsp;</div>`) +
    `</td></tr></table>`;

  const pile: string[] = [];
  const ajouter = (h: string, haut: number, cls = "") => pile.push(`<tr><td${cls ? ` class="${cls}"` : ""} style="padding-top:${haut}px;">${h}</td></tr>`);

  // L'état d'une alerte : une pastille pleine au-dessus du titre, qui ne le redit pas (le texte brut garde « Alerte : … »).
  const etat = d.id === "i-regle" ? d.etat : null;
  if (etat)
    ajouter(
      `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;"><tr><td class="c-etat" bgcolor="${ETATS[palette][etat]}" style="background-color:${ETATS[palette][etat]};border-radius:8px;padding:3px 8px;${police(500, 12, 16)}color:#FFFFFF;white-space:nowrap;">${T(etat)}</td></tr></table>`,
      32,
      "m-haut",
    );
  const titre = couper(d.id === "i-regle" ? d.regle : m.titre, COUPES[id]?.titre);
  ajouter(
    `<h1 class="m-titre${grand ? " m-grand" : ""}" style="margin:0;${police(400, grand ? 36 : 28, grand ? 44 : 36)}letter-spacing:-0.01em;color:${j.encre};text-align:left;"><span class="c-encre" style="color:${j.encre};">${lignes(titre)}</span></h1>`,
    etat ? 12 : grand ? 56 : 32,
    etat ? "" : grand ? "m-haut-grand" : "m-haut",
  );

  const phrase = phraseDe(id, m);
  if (phrase) ajouter(`<p class="c-encre" style="margin:0;${police(400, grand ? 18 : 16, grand ? 28 : 24)}color:${j.encre};text-align:left;">${lignes(phrase)}</p>`, 16);

  if (m.code) {
    // Le code d'un seul tenant (un double clic le sélectionne), lu chiffre par chiffre ; fond champ, rayon 10, 32 px en 500.
    const chiffres = m.code.replace(/\s/g, "").split("").join(" ");
    ajouter(
      champ(10, `<td align="center" class="m-code c-encre" style="padding:24px 0 24px 0.3em;${police(500, 32, 40)}letter-spacing:0.3em;color:${j.encre};text-align:center;"><span role="text" aria-label="${echapper(chiffres)}">${echapper(m.code)}</span></td>`),
      24,
    );
    const validite = ctx.textes.validiteCode.trim();
    if (validite) ajouter(`<p class="c-t2" style="margin:0;${police(400, 14, 21)}color:${j.t2};text-align:left;">${T(validite)}</p>`, 16);
    const sinon = sinonDe(id, m, ctx.textes);
    if (sinon) {
      ajouter(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td class="c-sep" height="1" style="height:1px;font-size:0;line-height:0;background-color:${j.sep};border-top:1px solid ${j.sep};">&nbsp;</td></tr></table>`, 24);
      ajouter(`<p class="c-t2" style="margin:0;${police(400, 14, 21)}color:${j.t2};text-align:left;">${lignes(m.note ? couper(sinon, NOTE_COUPES) : sinon)}</p>`, 16);
    }
  }

  if (m.details?.length && id === "n-bienvenue") {
    // Lot 1 : des cases côte à côte, libellé gris au-dessus de la valeur ; elles s'empilent sous 480 px.
    const n = m.details.length;
    const cases = m.details.map(([l, v], i) => `<td class="m-pile${i === 0 && n > 1 ? " m-pile-1 c-bc" : ""}" width="${Math.floor(100 / n)}%" valign="top" style="width:${Math.floor(100 / n)}%;padding:16px 20px;${i === 0 && n > 1 ? `border-right:1px solid ${j.carte};` : ""}text-align:left;"><div class="c-t2" style="${police(400, 13, 18)}color:${j.t2};">${T(l)}</div><div class="c-encre" style="padding-top:4px;${police(500, 16, 24)}color:${j.encre};">${T(v)}</div></td>`);
    ajouter(champ(12, cases.join("")), 32);
  } else if (m.details?.length && JAUGE_PARRAINAGES.has(id) && "plafond" in d && typeof d.plafond === "number") {
    // Les parrainages récompensés de l'année : la ligne du récapitulatif, et sa jauge (récompenses sur plafond).
    const [[l, v]] = m.details;
    const fait = "recompenses" in d ? d.recompenses : d.plafond;
    ajouter(
      champ(12, `<td class="m-bloc" style="padding:20px 24px;text-align:left;">${petit(l)}<div class="c-encre" style="padding-top:2px;${police(500, 16, 24)}color:${j.encre};">${T(v)}</div>${jauge(part(fait, d.plafond))}</td>`),
      24,
    );
  } else if (m.details?.length || m.demande) {
    // Le récapitulatif en lignes : libellé gris à gauche (38 %), valeur à droite ; un filet de la couleur de la carte entre
    // deux lignes ; sous 480 px, le libellé passe au-dessus de la valeur. Le titre d'une demande à valider ouvre le bloc.
    const tete = m.demande ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;"><tr><td class="c-encre" style="padding:16px 0 14px;${police(500, 16, 24)}color:${j.encre};text-align:left;">${T(m.demande.titre)}</td></tr></table>` : "";
    const rangs = (m.demande?.lignes ?? m.details!).map(
      ([l, v], i) =>
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"${i === 0 && !tete ? "" : ' class="c-bc"'} style="width:100%;${i === 0 && !tete ? "" : `border-top:1px solid ${j.carte};`}"><tr>` +
        `<td class="m-l c-t2" width="38%" valign="baseline" style="width:38%;vertical-align:baseline;padding:14px 12px 14px 0;${police(400, 14, 21)}color:${j.t2};text-align:left;">${T(l)}</td>` +
        `<td class="m-v c-encre" valign="baseline" style="vertical-align:baseline;padding:14px 0;${police(500, 16, 21)}color:${j.encre};text-align:left;${v.includes("@") ? "overflow-wrap:anywhere;word-break:break-word;" : ""}">${T(v)}</td></tr></table>`,
    );
    ajouter(champ(12, `<td class="m-bloc-r" style="padding:2px 20px;">${tete}${rangs.join("")}</td>`), 24);
  }

  if (d.id === "a-reste") {
    // Le chiffre clé en 48/56, la jauge, la date de fin.
    const libCredits = ctx.textes.libelleCredits.trim();
    const libFin = ctx.textes.libelleFin.trim();
    ajouter(
      champ(
        12,
        `<td class="m-bloc" style="padding:24px;text-align:left;">` +
          (libCredits ? petit(libCredits) : "") +
          `<div class="c-encre m-chiffre" style="${libCredits ? "padding-top:4px;" : ""}${police(500, 48, 56)}letter-spacing:-0.02em;color:${j.encre};">${T(nombre(d.reste))}</div>` +
          jauge(part(d.reste, d.total)) +
          `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:20px;"><tr><td class="c-t2" valign="baseline" style="${police(400, 14, 21)}color:${j.t2};text-align:left;vertical-align:baseline;">${libFin ? T(libFin) : ""}</td><td class="c-encre" valign="baseline" align="right" style="${police(500, 16, 24)}color:${j.encre};text-align:right;vertical-align:baseline;white-space:nowrap;">${T(d.fin)}</td></tr></table>` +
          `</td>`,
      ),
      24,
    );
  }

  if (m.parrainCode) {
    // Le code de parrainage : le bloc du code, à gauche, son libellé au-dessus ; d'un seul tenant, sélectionnable.
    const [l, code] = m.parrainCode;
    ajouter(
      champ(10, `<td class="m-bloc" style="padding:20px 24px;text-align:left;">${petit(l)}<div class="c-encre m-cp" style="padding-top:4px;${police(500, 24, 32)}letter-spacing:0.08em;color:${j.encre};word-break:break-all;overflow-wrap:anywhere;">${echapper(code)}</div></td>`),
      24,
    );
  }

  if (m.bulle) {
    // Le message de l'agent : une bulle à sa couleur (fiche de l'agent), texte blanc, coin bas gauche resserré. Le texte de
    // l'agent ne passe que par `francais` et `heureLiee`.
    ajouter(
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;"><tr><td bgcolor="${m.bulle.couleur}" style="background-color:${m.bulle.couleur};border-radius:18px 18px 18px 6px;padding:14px 18px;${police(400, 16, 24)}color:#FFFFFF;text-align:left;">${echapper(heureLiee(francais(m.bulle.texte)))}</td></tr></table>`,
      24,
    );
  }

  if (m.bouton) {
    // 36 px de haut, 12 px de côté, 14 px, rayon 10, à droite. Sous Outlook pour Windows, un rectangle VML (Word ne lit pas
    // le rayon d'un lien) ; ailleurs, un lien dans une cellule colorée. Le lien discret, à gauche : le tableau s'écrit de
    // droite à gauche, le bouton d'abord dans le code ; sous 360 px, le lien passe sous le bouton.
    const url = attr(m.bouton.url);
    const t = T(m.bouton.texte);
    const a = `<a href="${url}" style="display:inline-block;padding:9px 12px;${police(500, 14, 18)}color:${j.surBouton};text-decoration:none;text-align:center;white-space:nowrap;border-radius:10px;">${t}</a>`;
    const bouton =
      `<!--[if mso]><v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${url}" style="height:36px;v-text-anchor:middle;width:${largeurBouton(m.bouton.texte)}px;" arcsize="28%" stroke="f" fillcolor="${j.bouton}"><w:anchorlock/><center style="color:${j.surBouton};font-family:'Segoe UI',Arial,sans-serif;font-size:14px;font-weight:bold;">${t}</center></v:roundrect><![endif]-->` +
      `<!--[if !mso]><!--><table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;"><tr><td class="c-bouton" align="center" bgcolor="${j.bouton}" style="background-color:${j.bouton};border-radius:10px;">${a}</td></tr></table><!--<![endif]-->`;
    const actions = m.lien
      ? `<table role="presentation" dir="rtl" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;"><tr><td class="m-act-b" dir="ltr" align="right" valign="middle" width="1" style="white-space:nowrap;">${bouton}</td>` +
        `<td class="m-act-l" dir="ltr" align="left" valign="middle" style="padding-right:16px;text-align:left;"><a class="c-t2" href="${attr(m.lien.url)}" style="display:inline-block;${police(500, 14, 18)}color:${j.t2};text-decoration:none;white-space:nowrap;">${T(m.lien.texte)}</a></td></tr></table>`
      : `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;"><tr><td class="m-act-b" align="right" valign="middle" style="white-space:nowrap;">${bouton}</td></tr></table>`;
    ajouter(actions, 32, "m-actions");
  }

  // Un logo : celui du thème ; en « systeme », les deux, celui du Graphite masqué par défaut (Gmail et les messageries sans
  // prefers-color-scheme ne montrent que le clair). Word ne lit pas display:none sur une image : la version cachée lui est retirée.
  const logo = (nom: "logo-carte" | "logo-pied", w: number, h: number, bloc: "block" | "inline-block", alt: string) => {
    const balise = (t: Palette, cache: boolean) =>
      `<img${systeme ? ` class="${nom === "logo-carte" ? "m-img" : "m-pimg"}-${t}"` : ""} src="${attr(`${ctx.images}/${nom}-${t}.png`)}" width="${w}" height="${h}" alt="${alt}" style="display:${cache ? "none" : bloc};width:${w}px;height:${h}px;border:0;outline:none;text-decoration:none;${nom === "logo-carte" ? "margin-left:-1.5px;" : ""}${cache ? "max-height:0;overflow:hidden;mso-hide:all;" : ""}">`;
    return systeme ? balise("clair", false) + `<!--[if !mso]><!-->${balise("sombre", true)}<!--<![endif]-->` : balise(palette, false);
  };

  // Le pied, sur le fond, centré : le logo en petit, la raison de l'envoi (avec l'adresse du destinataire, seulement si elle
  // est écrite), les liens, l'adresse postale en deux lignes, le copyright. La raison sociale n'est dite que dans le copyright.
  const ligne = (t: string) => francais(t).split(", ").map((p) => echapper(p.replace(/ /g, "\u00a0"))).join(", ");
  const liensPied = liensDuPied(id, m);
  const liens = liensPied.map(([t, u], i) => `<td class="m-lien" style="padding-right:${i < liensPied.length - 1 ? 20 : 0}px;white-space:nowrap;"><a class="c-t2" href="${attr(u)}" style="color:${j.t2};text-decoration:underline;">${T(t)}</a></td>`).join("");
  const raison = raisonDuPied(ctx.textes.raisonEnvoi[familleDe(id)], ctx.destinataire);
  const pied =
    `<tr><td class="m-pied" style="padding:32px 40px 0;${police(400, 12, 18)}color:${j.t2};text-align:center;">` +
    `<div style="font-size:0;line-height:0;text-align:center;">${logo("logo-pied", 81, 21, "inline-block", "")}</div>` +
    (raison ? `<div class="c-t2" style="padding-top:16px;${police(400, 12, 18)}color:${j.t2};text-align:center;">${raison.html}</div>` : "") +
    (liens ? `<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="margin:12px auto 0;"><tr>${liens}</tr></table>` : "") +
    `<div class="c-t2" style="padding-top:12px;${police(400, 12, 18)}color:${j.t2};text-align:center;">${ligne(RUE)}<br>${ligne(VILLE)}</div>` +
    `<div class="c-t2" style="padding-top:12px;${police(400, 12, 18)}color:${j.t2};text-align:center;">© ${ctx.annee}\u00a0MEGGA\u00a0Inc. Tous\u00a0droits\u00a0réservés.</div>` +
    `</td></tr>`;

  const apercu = m.apercu ? uneLigneSeule(francais(m.apercu)) : "";
  const preheader = apercu
    ? `<div style="display:none;max-height:0;max-width:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${j.fond};opacity:0;">${echapper(apercu)}${"&#847;&zwnj;&nbsp;".repeat(60)}</div>\n`
    : "";

  // Les couleurs du thème sont reposées dans le mode sombre de l'appareil et derrière [data-ogsb] / [data-ogsc] (Outlook.com
  // et l'app Outlook) : le thème du client reste le thème de l'e-mail, quel que soit le réglage de la messagerie. En
  // « systeme », c'est le Graphite qui se pose alors. Le bloc sombre vient après celui du téléphone : ses filets l'emportent.
  const pose = (fb: string, fc: string) =>
    `${fb}.c-fond{background-color:${nuit.fond}!important;}${fb}.c-carte{background-color:${nuit.carte}!important;}${fb}.c-champ{background-color:${nuit.champ}!important;}${fb}.c-piste{background-color:${nuit.piste}!important;}${fb}.c-bouton{background-color:${nuit.bouton}!important;}${fb}.c-sep{background-color:${nuit.sep}!important;border-top-color:${nuit.sep}!important;}${fb}.c-bc{border-color:${nuit.carte}!important;}` +
    (etat ? `${fb}.c-etat{background-color:${ETATS[nuitPalette][etat]}!important;}` : "") +
    `${fc}.c-encre{color:${nuit.encre}!important;}${fc}.c-t2,${fc}.c-t2 a{color:${nuit.t2}!important;}`;
  const images = systeme
    ? `.m-img-clair,.m-pimg-clair{display:none!important;}.m-img-sombre{display:block!important;max-height:none!important;overflow:visible!important;}.m-pimg-sombre{display:inline-block!important;max-height:none!important;overflow:visible!important;}`
    : "";

  return `<!DOCTYPE html>
<html lang="fr" dir="ltr" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<meta name="x-apple-disable-message-reformatting">
<meta name="format-detection" content="telephone=no, date=no, address=no, email=no, url=no">
<meta name="color-scheme" content="${schema}">
<meta name="supported-color-schemes" content="${schema}">
<title>${echapper(uneLigneSeule(francais(m.sujet)))}</title>
<!--[if mso]><noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript><style>td,th,div,p,a,h1,span{font-family:'Segoe UI',Arial,sans-serif!important;}</style><![endif]-->
<style>
:root{color-scheme:${schema};supported-color-schemes:${schema};}
body{margin:0!important;padding:0!important;width:100%!important;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;}
img{border:0;outline:none;text-decoration:none;-ms-interpolation-mode:bicubic;}
@media only screen and (max-width:479px){
.m-out{padding:16px 8px 32px!important;}
.m-pad{padding:32px 20px!important;}
.m-pied{padding:32px 20px 0!important;}
.m-titre{font-size:24px!important;line-height:32px!important;}
.m-titre.m-grand{font-size:28px!important;line-height:36px!important;}
.m-haut{padding-top:24px!important;}
.m-haut-grand{padding-top:40px!important;}
.m-code{font-size:28px!important;line-height:36px!important;padding:20px 0 20px 0.3em!important;}
.m-chiffre{font-size:40px!important;line-height:48px!important;}
.m-bloc{padding:20px!important;}
.m-bloc-r{padding:2px 16px!important;}
.m-cp{font-size:20px!important;line-height:28px!important;}
.m-actions{padding-top:24px!important;}
.m-lien{padding-top:13px!important;padding-bottom:13px!important;}
.m-act-l a{padding:13px 0!important;}
.m-br{display:inline!important;}
.m-pile{display:block!important;width:auto!important;}
.m-pile-1{border-right:0!important;border-bottom:1px solid ${j.carte}!important;}
.m-l,.m-v{display:block!important;width:auto!important;}
.m-l{padding:14px 0 0!important;font-size:13px!important;line-height:18px!important;}
.m-v{padding:2px 0 14px!important;}
}
@media only screen and (max-width:359px){
.m-titre{font-size:22px!important;line-height:28px!important;}
.m-act-b,.m-act-l{display:block!important;width:100%!important;}
.m-act-l{padding:12px 0 0!important;}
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
<tr><td class="m-out" align="center" style="padding:32px 16px 48px;">
<!--[if mso]><table role="presentation" width="600" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;margin:0 auto;">
<tr><td>
<table role="presentation" class="c-carte" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${j.carte}" style="width:100%;background-color:${j.carte};border-radius:14px;border-collapse:separate;">
<tr><td class="m-pad" style="padding:40px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;">
<tr><td align="left" style="font-size:0;line-height:0;">${logo("logo-carte", 117, 28, "block", "MEGGA")}</td></tr>
${pile.join("\n")}
</table>
</td></tr>
</table>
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
  if (d.id === "a-reste") {
    if (ctx.textes.libelleCredits.trim()) contenu.push(`${ctx.textes.libelleCredits.trim()} : ${nombre(d.reste)}`);
    if (ctx.textes.libelleFin.trim()) contenu.push(`${ctx.textes.libelleFin.trim()} : ${d.fin}`);
  }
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
