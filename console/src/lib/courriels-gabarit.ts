// Le gabarit des e-mails de MEGGA Agent, d'après la toile (planches Mail-* et T-Mail-*, lot 2 ; Julien, décembre 2026 : les
// e-mails suivent la toile, plus la maquette v55) : une colonne de 520 px, le logo centré, une carte blanche (titre, phrase,
// récapitulatif, bouton à droite et lien discret à gauche), puis le pied de MEGGA Inc. Aucune mascotte. Deux thèmes, clair
// et Graphite, et « systeme » qui suit l'appareil.
//
// Le module n'importe rien : il est copié tel quel dans la console et importé par la porte.
// Il rend du HTML d'e-mail (tableaux, styles en ligne, aucune position absolue) et la version texte à côté. Les textes fixes
// sont ceux de la toile (ceux de v55 pour un e-mail sans planche), au mot près ; les valeurs arrivent en paramètres,
// passent par `francais` puis sont échappées.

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
const ADRESSE_POSTALE = `MEGGA Inc., ${RUE}, ${VILLE}`;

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
  | { id: "reponse"; agent: AgentParlant; message: string; apercu?: string; lien: string }
  | { id: "valider"; agent: AgentParlant; action: string; lignes: [string, string][]; apercu?: string; lien: string }
  | { id: "a-refus"; agent: Agent; montant: string; date: string; datePause: string; lien: string }
  | { id: "a-pause"; agent: Agent; montant: string; date: string; lien: string }
  | { id: "a-veille"; agent: Agent; date: string; lien: string }
  | { id: "a-effacement"; date: string; lien: string }
  | { id: "a-essai"; offre: string; rythme: Rythme; date: string; prix: string; jours: number; lien: string }
  | { id: "a-renouvellement"; offre: string; rythme: Rythme; date: string; prix: string; jours: number; lien: string }
  | { id: "a-plafond"; plafond: string; lien: string; lienCredits: string }
  | { id: "a-usage"; montant: string; date: string; lien: string }
  | { id: "a-epuises"; fin: string; lien: string; lienUsage?: string }
  | { id: "a-reste"; reste: number; total: number; fin: string; lien: string }
  | { id: "p-inscrit"; credits: number; lien: string }
  | { id: "p-filleul"; credits: number; lien: string; lienParrainer: string }
  | { id: "p-parrain"; credits: number; recompenses: number; plafond: number; lien: string }
  | { id: "p-plafond"; plafond: number; lien: string }
  | { id: "e-inscrit"; conversations: number; lien: string }
  | { id: "e-filleul"; conversations: number; code: string; lien: string }
  | { id: "e-parrain"; conversations: number; recompenses: number; plafond: number; lien: string }
  | { id: "e-plafond"; plafond: number; lien: string }
  | { id: "i-regle"; etat: EtatAlerte; regle: string; entreprise: string; mesure: string; valeur: string; seuil?: string; periode: string; apercu: string; lien: string }
  | { id: "i-relais"; sujet?: string; titre?: string; lignes: [string, string][]; apercu: string; lien: string }
  | { id: "n-bienvenue"; prenom?: string; agent: Agent; finEssai: string; lien: string }
  | { id: "n-achat"; credits: number; montant: string; date: string; carte: Carte; lien: string; lienRecu: string }
  | { id: "n-offerts"; credits: number; lien: string }
  | { id: "n-remboursement"; montant: string; date: string; carte: Carte; lien: string }
  | ({ id: "n-suppression"; lien?: string } & Moment);

export type IdCourriel = DonneesCourriel["id"];

export interface OptionsCourriel {
  /** Le thème que le client utilise dans l'app (clair par défaut). */
  theme?: Theme;
  /** Où chercher les images (aperçu local avant déploiement). Par défaut ADRESSE_IMAGES. */
  images?: string;
  /** Où chercher Poppins. Par défaut ADRESSE_POLICES. */
  polices?: string;
  /** Les e-mails de la nouvelle mise en page (NOUVELLE_DA) : l'adresse du destinataire, dite au pied si la raison de l'envoi l'appelle. */
  destinataire?: string;
  /** La date d'envoi : l'année du copyright du pied (NOUVELLE_DA). Par défaut maintenant. */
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
export const francais = (s: string) => francaisAvec(s, true);

/** `francais`, avec ou sans les groupes figés ajoutés en décembre 2026 (tous sauf « mot de passe » et « mois épuisés »). */
function francaisAvec(s: string, nouveaux: boolean): string {
  s = s.replace(/ ([:;?!»%])/g, "\u00a0$1");
  s = s.replace(/(\d(?:er)?) (h|min|jours?|CHF|€|UTC|crédits?|conversations?|janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre)/g, "$1\u00a0$2");
  s = s.replace(/(janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre) (\d{4})/g, "$1\u00a0$2");
  s = s.replace(/(\d) (\d{3})/g, "$1\u00a0$2");
  s = s.replace(/(\d\u00a0h) (\d)/g, "$1\u00a0$2");
  s = s.replace(/(\d\u00a0h\u00a0\d+) (UTC)/g, "$1\u00a0$2");
  s = s.replace(/(^|[\s(])(le|du|au|jusqu'au) (\d)/gi, "$1$2\u00a0$3");
  s = s.replace(/(\S) (•+) (\d)/g, "$1\u00a0$2\u00a0$3");
  s = s.replace(nouveaux ? /mot de passe|mois épuisés|adresse e-mail|adresse actuelle|ancienne adresse|nouvelle adresse|nouvel e-mail|Activité et appareils/gi : /mot de passe|mois épuisés/gi, (m) => m.replace(/ /g, "\u00a0"));
  return s.replace(/(«) /g, "$1\u00a0");
}

export function echapper(s: string): string {
  if (!/[&<>"']/.test(s)) return s;
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

const T = (s: string) => echapper(francais(s));

/**
 * Les petits mots qui ne finissent jamais une ligne : ils vont avec le mot qui les suit. Les auxiliaires restent avec leur
 * participe (« a amené », « n'a pas abouti »), le pronom avec son verbe (« vous a amené »), la négation avec la suite.
 */
const PETITS_MOTS =
  "à|au|aux|de|du|des|le|la|les|un|une|en|se|a|et|ou|par|pour|sur|dans|chez|votre|vos|ce|cet|cette|son|sa|ses|il|elle|" +
  "ces|nos|notre|mon|ma|mes|leur|leurs|d'un|d'une|avec|sans|avant|après|depuis|comme|vers|quand|si|que|" +
  "je|on|ils|vous|nous|qui|ne|est|sont|sera|ont|avez|été|être|d'être|n'a|n'est|n'êtes|n'était|n'ont|s'est";
/** Dans un libellé du récapitulatif, « jusqu'au » et « pas » restent sécables. */
const PETIT_MOT = new RegExp(`(^|[ \u00a0])(${PETITS_MOTS}|lui) `, "gi");
/** Les petits mots d'avant décembre 2026, sans « lui » : ce que le récapitulatif lie partout (voir `recapTexte`). */
const PETIT_MOT_ANCIEN = new RegExp(`(^|[ \u00a0])(${PETITS_MOTS}) `, "gi");
/** Dans le titre, les phrases et les valeurs, « pas » et « jusqu'au » vont aussi avec le mot qui suit. */
const PETIT_MOT_TITRE = new RegExp(`(^|[ \u00a0])(${PETITS_MOTS}|lui|pas|jusqu'au|jusqu'à) `, "gi");

/**
 * Lier chaque petit mot au suivant par une espace insécable (« Votre essai se termine » ne se coupe pas après « se »,
 * « Plus, au mois » pas après « au »). Le titre, les phrases, les libellés et les valeurs du récapitulatif (décision de
 * Julien : une phrase ne se coupe pas plus au milieu d'un groupe qu'un titre). La bulle de réponse ne passe pas par `lier`
 * (seulement `francais` et `heureLiee`). Seules les espaces changent : aucun signe visible n'est ajouté ni retiré.
 */
export const lier = (s: string, titre = true) => lierAvec(s, titre, true);

/** `lier`, avec ou sans les liaisons ajoutées en décembre 2026 (« lui », « compte MEGGA », « moyen de paiement »). */
function lierAvec(s: string, titre: boolean, nouveaux: boolean): string {
  const petits = titre ? PETIT_MOT_TITRE : nouveaux ? PETIT_MOT : PETIT_MOT_ANCIEN;
  let avant: string;
  do {
    avant = s;
    s = s.replace(petits, "$1$2\u00a0");
  } while (s !== avant);
  // « pas » en fin de proposition ne commence pas une ligne (« Ils ne périment | pas. » non).
  s = s.replace(/ (pas[.,;:!?])/gi, "\u00a0$1");
  // « MEGGA. » ne reste pas seul sur la dernière ligne ; « Moyen | de paiement » ne se coupe pas. Ici plutôt que dans
  // `francais`, que la bulle traverse aussi.
  if (nouveaux) s = s.replace(/([Cc]ompte) MEGGA/g, "$1\u00a0MEGGA").replace(/moyen[ \u00a0]de[ \u00a0]paiement/gi, (m) => m.replace(/ /g, "\u00a0"));
  // Dans le récapitulatif, une date entière ne se coupe pas : c'est l'article qui la précède qui cède (« Le | 31 décembre
  // 2026 »), sans quoi la ligne déborde à 320 px.
  return titre ? s : s.replace(/(^|[ \u00a0])(le|du|au)\u00a0(?=\d+(?:er)?\u00a0\S+\u00a0\d{4})/gi, "$1$2 ");
}

/**
 * La largeur approchée d'un texte en Poppins à 14,5 px, jamais sous la vraie : pour chaque signe de Latin-1 (U+0020 à
 * U+00FF) et quelques autres (’ « … » • €, les tirets demi et cadratin), la plus large des graisses 400 et 500 relevée dans Chromium, arrondie au
 * dixième au-dessus. Un autre signe latin compte comme la plus large des lettres (æ, 16 px) ; un signe hors de l'alphabet
 * latin (idéogramme, emoji, flèche), 18 px. Chaque signe n'apparaît qu'une fois. Elle sert à savoir si une valeur du
 * récapitulatif tient à côté de son libellé, et si un morceau d'adresse tient sur une ligne.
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
/** La largeur du plus long morceau qui ne se coupe pas (les espaces ordinaires seules coupent). */
const plusLongMorceau = (s: string) => Math.max(0, ...s.split(" ").map(largeur));
/** La ligne du récapitulatif à 320 et à 360 px d'écran : 320 − 2 × 16 (marge) − 2 × 22 (carte) − 2 × 16 (bloc gris). */
const LIGNE_320 = 212;
const LIGNE_360 = 252;
/** Ce que la ligne du récapitulatif perd sur la largeur de l'écran au téléphone : 2 × 16 + 2 × 22 + 2 × 16. */
const MARGES_TELEPHONE = 108;
/**
 * Les paliers d'empilement du récapitulatif, en largeur d'écran : une ligne s'empile jusqu'au premier palier au-dessus
 * de la largeur où elle cesse de tenir, au plus 6 px plus tôt pour les exemples ; au-delà de 470 px, sur tout le
 * téléphone (« m-pile »). Choisis sur les exemples : « 9 900 CHF » à côté d'une date (348), un appareil ou une date
 * avec l'heure (355), « Visa •••• 4242 » qui tient dès 375 px (373), « 21 h 40 UTC » (429), les parrainages (470).
 */
const PALIERS = [331, 348, 355, 373, 429, 470];

/**
 * Le texte de l'agent (la bulle) garde le traitement de `francais` ; seul le petit mot devant une heure s'y lie (« à 10 h »
 * ne finit pas une ligne). Une seule passe, sans retour en arrière : le temps reste linéaire, quel que soit le texte.
 */
export const heureLiee = (s: string) => s.replace(/(^|[\s(])(à|dès|vers|de|avant|après) (?=\d{1,2}\u00a0h(?![\p{L}\d]))/giu, "$1$2\u00a0");

/**
 * Un libellé ou une valeur du récapitulatif, en trois états du même texte (même longueur : seules les espaces changent).
 * `lie` passe par `francais` et `lier` ; `ancien` par les liaisons d'avant décembre 2026 (libellés et valeurs liés comme
 * des libellés, « jusqu'au » sécable dans une valeur, sans « lui », « compte MEGGA », « moyen de paiement » ni les groupes
 * figés récents) ; `base` par ce même `francais` d'avant, sans `lier`.
 *
 * Un groupe tient sur une ligne de téléphone s'il mesure au plus 212 px (320 px d'écran). Un groupe d'`ancien` qui tient
 * reste entier partout : téléphone, ordinateur, volet d'une messagerie web, messagerie sans media query. Un groupe que
 * seul `lie` forme et qui tient est entier au téléphone (« m-nc ») et se coupe ailleurs comme `ancien`, pour que rien n'y
 * soit plus large qu'avant. De 212 à 252 px, un groupe n'est entier qu'au téléphone de 360 à 479 px (« m-nc-l ») ; au-delà,
 * il se coupe partout comme l'état suivant. Rend le HTML, et le texte tel qu'il se coupe au téléphone de 360 px.
 */
function recapTexte(etats: [lie: string, ancien: string, base: string], k = 0, a = 0, b = etats[0].length): { html: string; tel: string } {
  const html: string[] = [];
  const tel: string[] = [];
  const s = etats[k];
  for (let x = a; x <= b; ) {
    let y = s.indexOf(" ", x);
    if (y < 0 || y > b) y = b;
    const g = s.slice(x, y);
    const l = largeur(g);
    if (k === 2 || !g.includes("\u00a0") || (l <= LIGNE_320 && (k === 1 || g === etats[1].slice(x, y)))) {
      html.push(echapper(g));
      tel.push(g);
    } else {
      let j = k + 1;
      while (j < 2 && etats[j].slice(x, y) === g) j++;
      const dedans = recapTexte(etats, j, x, y);
      html.push(l <= LIGNE_360 ? `<span class="${l <= LIGNE_320 ? "m-nc" : "m-nc-l"}">${dedans.html}</span>` : dedans.html);
      tel.push(l <= LIGNE_360 ? g : dedans.tel);
    }
    x = y + 1;
  }
  return { html: html.join(" "), tel: tel.join(" ") };
}

/** Les trois états d'un libellé ou d'une valeur du récapitulatif pour `recapTexte`. */
const etatsRecap = (t: string, valeur: boolean): [string, string, string] => {
  const sansJusque = (s: string) => (valeur ? s.replace(/(jusqu'au|jusqu'à)\u00a0/gi, "$1 ") : s);
  const base = sansJusque(francaisAvec(t, false));
  return [lier(francais(t), valeur), sansJusque(lierAvec(base, false, false)), base];
};

/** « e-mail » ne se coupe pas au trait d'union (« Nouvel e- | mail ») : Chromium y coupe une colonne étroite. */
const sansCoupe = (html: string) => html.replace(/e-mail/g, '<span style="white-space:nowrap;">e-mail</span>');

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

// ---------------------------------------------------------------------------------------------------------------------
// Les jetons des deux thèmes. Le clair est celui des planches (fond #F3F6FB, phrase #3A3F48, récapitulatif sur le fond,
// traits #D9E3F0) ; le Graphite reprend les variables sombres de la toile (app.css : --c-fond, --c-carte, --c-champ,
// --c-texte, --c-texte-15, --c-texte-2, --c-texte-3, --c-trait, --c-accent). Que des aplats : Outlook ne lit pas rgba.

interface Jetons {
  fond: string;
  carte: string;
  /** Le bloc gris du récapitulatif, du code et de la demande. */
  champ: string;
  encre: string;
  /** La phrase de la carte. */
  texte: string;
  /** Les libellés du récapitulatif, les liens du pied. */
  doux: string;
  /** Le pied, la note. */
  faible: string;
  bleu: string;
  lien: string;
  /** Le trait entre deux lignes du récapitulatif. */
  trait: string;
}

const JETONS: Record<Palette, Jetons> = {
  clair: { fond: "#f3f6fb", carte: "#ffffff", champ: "#f3f6fb", encre: "#010714", texte: "#3a3f48", doux: "#5e636c", faible: "#6b717c", bleu: "#05379a", lien: "#05379a", trait: "#d9e3f0" },
  sombre: { fond: "#121416", carte: "#1e2023", champ: "#27292d", encre: "#ecedef", texte: "#c9cbd1", doux: "#a0a3aa", faible: "#7c7f87", bleu: "#0866ff", lien: "#6ea3ff", trait: "#37393e" },
};

const POPPINS = "Poppins, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

// ---------------------------------------------------------------------------------------------------------------------
// Les mesures de la toile (.ml, .ml.tel).

const COLONNE = 520;
/** Sous 480 px d'écran, la mise en page du téléphone (T-Mail-*) : marges, carte et titre resserrés, lien sous le bouton. */
const ECRAN_TELEPHONE = 479;
const ECART = 18; // l'écart entre deux blocs de la carte
const ECART_ACTIONS = 24; // 18 + 6 au-dessus du bouton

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
  code?: string;
  /** Le code dans la version texte, d'un seul tenant (il se copie tel quel). */
  codeTexte?: string;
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
const pres = (ville?: string) => (ville ? `près de ${ville}` : "");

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

/** Couper un message pour le texte caché : 60 caractères au plus, à un espace, sans ponctuation finale, puis « … ». */
function resume(s: string, max = 60): string {
  if (s.length <= max) return s;
  const coupe = s.slice(0, max + 1);
  const fin = coupe.lastIndexOf(" ");
  return (fin > 0 ? coupe.slice(0, fin) : s.slice(0, max)).replace(/[\s:;,.!?]+$/, "") + "…";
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
      // Six chiffres en deux groupes, comme la maquette (« 482 913 ») ; la version texte garde le code d'un seul tenant.
      const groupe = /^\d{6}$/.test(d.code) ? `${d.code.slice(0, 3)}\u00a0${d.code.slice(3)}` : d.code;
      return { sujet: c.sujet, apercu: groupe + (c.apres ?? ""), titre: c.titre, intro: c.intro, code: groupe, codeTexte: d.code, note: c.note, aide: true };
    }
    case "s-connexion":
      return {
        sujet: "Nouvelle connexion à votre compte MEGGA",
        apercu: [d.appareil, pres(d.ville)].filter(Boolean).join(", "),
        titre: "Nouvelle connexion",
        details: [["Appareil", d.appareil], ...(d.ville ? [["Lieu", `Près de ${d.ville}`] as [string, string]] : []), quand(d)],
        corps: [`Votre compte MEGGA vient de s'ouvrir sur un nouvel appareil. ${SINON}`],
        bouton: b("Activité et appareils", d.lien),
        aide: true,
      };
    case "s-modif":
      return {
        sujet: `${d.geste} sur votre compte MEGGA`,
        apercu: [d.appareil, pres(d.ville)].filter(Boolean).join(", "),
        titre: d.geste,
        details: [...(d.appareil ? [["Appareil", d.appareil] as [string, string]] : []), ...(d.ville ? [["Lieu", `Près de ${d.ville}`] as [string, string]] : []), quand(d)],
        corps: [SINON],
        bouton: b("Activité et appareils", d.lien),
        aide: true,
      };
    case "s-pasmoi":
      return {
        sujet: "Appareil déconnecté de votre compte MEGGA",
        apercu: `${d.appareil}, à ${d.heure}`,
        titre: "Appareil déconnecté",
        details: [["Appareil", d.appareil], quand(d)],
        corps: ["« Ce n'était pas moi » a été choisi dans Activité et appareils."],
        bouton: b("Changer le mot de passe", d.lien),
        aide: true,
      };
    case "s-mdp":
      return {
        sujet: "Le mot de passe de votre compte MEGGA a changé",
        apercu: `Changé le ${d.date} à ${d.heure}, depuis « Mot de passe oublié »`,
        titre: "Votre mot de passe a changé",
        details: [quand(d)],
        corps: ["Il vient d'être changé avec un code envoyé à cet e-mail. Tous vos appareils sont déconnectés. Si vous n'êtes pas à l'origine de ce changement, contactez MEGGA sans attendre."],
        bouton: b(CONTACTER, d.lien ?? support),
        aide: false,
      };
    case "s-adresse":
      return {
        sujet: "L'e-mail de votre compte MEGGA a changé",
        apercu: `Nouvel e-mail : ${d.adresse}`,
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
        apercu: `Changement fait le ${d.date} à ${d.heure}`,
        titre: "Cet e-mail est celui de votre compte",
        intro: "Vous recevez ce message à la nouvelle adresse de votre compte MEGGA.",
        details: [quand(d)],
        bouton: b("Ouvrir MEGGA", d.lien),
        aide: true,
      };
    case "reponse":
      return {
        sujet: `${d.agent.prenom} vous a répondu`,
        apercu: d.apercu ?? resume(d.message),
        titre: `${d.agent.prenom} vous a répondu`,
        bulle: { texte: d.message, couleur: verifierCouleur(d.agent.couleur) },
        bouton: b("Répondre", d.lien),
        aide: true,
      };
    case "valider":
      return {
        sujet: `${d.agent.prenom} attend votre accord`,
        apercu: d.apercu ?? d.action,
        titre: `${d.agent.prenom} attend votre accord`,
        demande: { titre: d.action, lignes: d.lignes },
        bouton: b("Voir et valider", d.lien),
        aide: true,
      };
    case "a-refus":
      // Toile (Mail-Paiement-refuse) : le montant et la date dans le titre, la phrase dit quand l'agent se met en pause.
      // La toile n'a pas d'aperçu : celui de v55 reste.
      return {
        sujet: `Paiement de ${d.montant} refusé`,
        apercu: `Abonnement MEGGA, échéance du ${d.date}`,
        titre: `Le paiement de ${d.montant} du ${d.date} a été refusé`,
        corps: [`Sans paiement, ${d.agent.prenom} se met en pause le ${d.datePause}.`],
        bouton: b("Payer", d.lien),
        aide: true,
      };
    case "a-pause":
      return {
        sujet: `${d.agent.prenom} est en pause`,
        apercu: `Abonnement impayé, ${d.montant} du ${d.date}`,
        titre: `${d.agent.prenom} est en pause`,
        corps: [`Le paiement de ${d.montant} du ${d.date} n'a pas abouti.`],
        bouton: b("Payer", d.lien),
        aide: true,
      };
    case "a-veille":
      // Absent de v55, repris de la toile (Mail-Veille, 30 jours sans visite après une résiliation ; conditions, § 11) :
      // le titre, la phrase et le bouton au signe près, sans mascotte ni récapitulatif. L'aperçu redit la phrase.
      return {
        sujet: "Votre compte est en veille",
        apercu: `${d.agent.prenom} garde tout jusqu'au ${d.date}.`,
        titre: "Votre compte est en veille",
        corps: [`${d.agent.prenom} garde tout jusqu'au ${d.date}.`],
        bouton: b("Choisir une offre", d.lien),
        aide: true,
      };
    case "a-effacement":
      // Absent de v55, repris de la toile (Mail-Effacement, onze mois sans retour après une résiliation ; conditions, § 11) :
      // l'objet, le titre et le bouton au signe près, sans phrase ni mascotte. La toile n'a pas d'aperçu, et il n'y en a pas
      // (il redirait l'objet).
      return {
        sujet: `Votre compte sera effacé le ${d.date}`,
        titre: "Votre compte sera effacé dans un mois",
        bouton: b("Se connecter", d.lien),
        aide: true,
      };
    case "a-essai":
      // Toile (Mail-Essai) : l'offre suivie de son rythme (« Plus, au mois »). La toile n'a pas d'aperçu : celui de v55 reste.
      return {
        sujet: `Votre essai se termine le ${d.date}`,
        apercu: `Offre ${d.offre}, ${d.prix} le ${d.date}`,
        titre: `Votre essai se termine dans ${pluriel(d.jours, "jour")}`,
        details: [["Offre", `${d.offre}, ${RYTHMES[d.rythme]}`], [`Le ${d.date}`, d.prix]],
        bouton: b("Gérer mon abonnement", d.lien),
        aide: true,
      };
    case "a-renouvellement":
      return {
        sujet: `Votre abonnement se renouvelle le ${d.date}`,
        apercu: `Offre ${d.offre}, ${d.prix}`,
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
      // de v55 redisait le titre avec un autre mot).
      return {
        sujet: "Plafond du mois atteint",
        titre: `Plafond du mois atteint : ${d.plafond}`,
        lien: b("Acheter des crédits", d.lienCredits),
        bouton: b("Changer le plafond", d.lien),
        aide: true,
      };
    case "a-usage":
      return {
        sujet: `Paiement de l'usage refusé, ${d.montant}`,
        apercu: `Tranche de crédits à l'usage, ${d.date}`,
        titre: "Paiement de l'usage refusé",
        details: [["Montant", d.montant], ["Date", d.date]],
        corps: ["Une tranche de crédits à l'usage n'a pas pu être payée avec la carte de votre abonnement."],
        bouton: b("Gérer mon abonnement", d.lien),
        aide: true,
      };
    case "a-epuises":
      // Toile (Mail-Credits-epuises) : « du mois » dans l'objet et le titre, la date de fin dans le titre. La toile n'a pas
      // d'aperçu, et il n'y en a pas (celui de v55 redisait le titre).
      return {
        sujet: "Vos crédits du mois sont épuisés",
        titre: `Crédits du mois épuisés jusqu'au ${d.fin}`,
        lien: d.lienUsage ? b("Continuer à l'usage", d.lienUsage) : undefined,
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
        apercu: `${pluriel(d.credits, "crédit")} pour vous quand elle s'abonnera`,
        titre: "Quelqu'un a rejoint MEGGA grâce à vous",
        corps: [`Une personne s'est inscrite avec votre lien de parrainage. Vous recevrez ${pluriel(d.credits, "crédit")} quand elle s'abonnera.`],
        bouton: b("Mon parrainage", d.lien),
        aide: true,
      };
    case "p-filleul":
      return {
        sujet: `${pluriel(d.credits, "crédit")} offerts pour votre premier abonnement`,
        apercu: "Ajoutés à votre compte grâce au parrainage",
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
        apercu: "La personne que vous avez invitée s'est abonnée",
        titre: `${pluriel(d.credits, "crédit")} pour vous`,
        details: [["Parrainages récompensés", `${d.recompenses} sur ${d.plafond} cette année`]],
        corps: ["La personne que vous avez invitée s'est abonnée. Ces crédits ne périment pas."],
        bouton: b("Voir mes crédits", d.lien),
        aide: true,
      };
    case "p-plafond":
      return {
        sujet: "Votre parrainage a bien compté",
        apercu: `${d.plafond} parrainages récompensés atteints cette année`,
        titre: "Votre parrainage a bien compté",
        details: [["Parrainages récompensés", `${d.plafond} sur ${d.plafond} cette année`]],
        corps: ["Merci : la personne que vous avez invitée s'est abonnée. Le plafond revient le 1er janvier."],
        bouton: b("Mon parrainage", d.lien),
        aide: true,
      };
    case "e-inscrit":
      return {
        sujet: "Une entreprise a rejoint MEGGA grâce à vous",
        apercu: `${pluriel(d.conversations, "conversation")} pour vous à son abonnement`,
        titre: "Une entreprise a rejoint MEGGA grâce à vous",
        corps: [`Une entreprise que vous avez invitée s'est inscrite chez MEGGA avec votre code de parrainage. Vous recevrez ${pluriel(d.conversations, "conversation")} quand elle s'abonnera.`],
        bouton: b("Ouvrir MEGGA", d.lien),
        aide: true,
      };
    case "e-filleul":
      return {
        sujet: `${pluriel(d.conversations, "conversation")} offertes pour votre premier abonnement`,
        apercu: `Votre code de parrainage : ${d.code}`,
        titre: `${pluriel(d.conversations, "conversation")} offertes`,
        corps: ["Merci pour votre premier abonnement. À votre tour, recommandez MEGGA : donnez votre code à une entreprise."],
        parrainCode: ["Votre code de parrainage", d.code],
        bouton: b("Ouvrir MEGGA", d.lien),
        aide: true,
      };
    case "e-parrain":
      return {
        sujet: `Votre parrainage vous rapporte ${pluriel(d.conversations, "conversation")}`,
        apercu: "L'entreprise que vous avez invitée s'est abonnée",
        titre: `${pluriel(d.conversations, "conversation")} pour vous`,
        details: [["Parrainages récompensés", `${d.recompenses} sur ${d.plafond} cette année`]],
        corps: ["L'entreprise que vous avez invitée s'est abonnée."],
        bouton: b("Ouvrir MEGGA", d.lien),
        aide: true,
      };
    case "e-plafond":
      return {
        sujet: "Votre parrainage a bien compté",
        apercu: `${d.plafond} parrainages récompensés atteints cette année`,
        titre: "Votre parrainage a bien compté",
        details: [["Parrainages récompensés", `${d.plafond} sur ${d.plafond} cette année`]],
        corps: ["L'entreprise que vous avez invitée s'est abonnée, merci. Le plafond revient le 1er janvier."],
        bouton: b("Ouvrir MEGGA", d.lien),
        aide: true,
      };
    case "i-regle":
      return {
        sujet: `${d.etat} : ${d.regle}, ${d.entreprise}`,
        apercu: d.apercu,
        titre: `${d.etat} : ${d.regle}`,
        details: [["Entreprise", d.entreprise], [d.mesure, d.valeur], ...(d.seuil ? [["Seuil", d.seuil] as [string, string]] : []), ["Période", d.periode]],
        bouton: b("Voir les alertes", d.lien),
        aide: false,
      };
    case "i-relais":
      return {
        sujet: d.sujet ?? "Atelier : alertes de la base",
        apercu: d.apercu,
        titre: d.titre ?? "Alertes de la base de l'atelier",
        details: d.lignes,
        bouton: b("Voir la base", d.lien),
        aide: false,
      };
    case "n-bienvenue":
      return {
        sujet: "Bienvenue chez MEGGA",
        apercu: `Votre agent ${d.agent.prenom}, essai jusqu'au ${d.finEssai}`,
        titre: d.prenom ? `Bienvenue, ${d.prenom}` : "Bienvenue",
        intro: "Votre compte MEGGA vient d'être créé.",
        details: [["Votre agent", d.agent.prenom], ["Essai", `Jusqu'au ${d.finEssai}`]],
        bouton: b("Commencer", d.lien),
        aide: true,
      };
    case "n-achat":
      return {
        sujet: `Vos ${pluriel(d.credits, "crédit")} sont ajoutés`,
        apercu: `${d.montant} payés le ${d.date}`,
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
        apercu: `Remboursés le ${d.date} sur votre ${d.carte.marque} ${d.carte.fin}`,
        titre: `Remboursement de ${d.montant}`,
        details: [["Montant", d.montant], ["Date", d.date], ["Moyen de paiement", `${d.carte.marque} •••• ${d.carte.fin}`]],
        bouton: b("Gérer mon abonnement", d.lien),
        aide: true,
      };
    case "n-suppression":
      return {
        sujet: "Votre compte MEGGA est supprimé",
        apercu: `Supprimé le ${d.date} à ${d.heure}`,
        titre: "Votre compte est supprimé",
        details: [quand(d)],
        corps: ["Si vous n'êtes pas à l'origine de cette suppression, contactez MEGGA sans attendre."],
        bouton: b(CONTACTER, d.lien ?? support),
        aide: false,
      };
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Le rendu HTML.

const attr = (s: string) => echapper(s);

/**
 * Les traits d'un point d'écran (Julien, liserés très fins). En ligne, une bordure d'un pixel : Gmail, Outlook pour Windows
 * et Yahoo ignorent box-shadow, ils la gardent. Ailleurs, cette feuille la remplace par une ombre de 0,5 px, un seul point
 * d'écran, comme le `--fin` de la toile. Elle passe par un sélecteur d'attribut, que ces messageries ne lisent pas, dans un
 * bloc à part pour qu'un refus n'emporte rien d'autre. La carte n'a pas de contour : la toile n'en a pas.
 */
function traitsFins(j: Jetons): string {
  return `[data-m="trait"]{border-top:0!important;box-shadow:inset 0 0.5px 0 ${j.trait}!important;}`;
}

/**
 * Chaque couleur posée en ligne porte aussi une classe de son rôle (m-encre, m-carte…). Le thème « systeme » s'en sert :
 * le HTML est celui du clair, et `@media (prefers-color-scheme: dark)` repasse chaque rôle aux jetons Graphite.
 */
function sombreSysteme(): string {
  const g = JETONS.sombre;
  return (
    `@media (prefers-color-scheme:dark){` +
    `.m-fond{background-color:${g.fond}!important;}` +
    `.m-fond-c{color:${g.fond}!important;}` +
    `.m-carte{background-color:${g.carte}!important;}` +
    `.m-champ{background-color:${g.champ}!important;}` +
    `.m-bleu{background-color:${g.bleu}!important;}` +
    `.m-encre{color:${g.encre}!important;}` +
    `.m-texte{color:${g.texte}!important;}` +
    `.m-doux{color:${g.doux}!important;}` +
    `.m-faible{color:${g.faible}!important;}` +
    `.m-lien{color:${g.lien}!important;}` +
    `.m-trait{border-top-color:${g.trait}!important;box-shadow:inset 0 0.5px 0 ${g.trait}!important;}` +
    `.m-img-clair{display:none!important;}` +
    `.m-img-sombre{display:block!important;max-height:none!important;overflow:visible!important;}` +
    `}`
  );
}

function html(m: Modele, theme: Theme, images: string, polices: string): string {
  const palette: Palette = theme === "sombre" ? "sombre" : "clair";
  const j = JETONS[palette];
  const systeme = theme === "systeme";
  const police = (poids: 400 | 500, taille: number, ligne: number) => `font-family:${POPPINS};font-weight:${poids};font-size:${taille}px;line-height:${ligne}px;`;
  const classes = (...c: string[]) => (c.filter(Boolean).length ? ` class="${c.filter(Boolean).join(" ")}"` : "");

  /**
   * Le logo, opaque : celui du thème ; en « systeme », les deux, celui du Graphite masqué par défaut (Gmail et les
   * messageries sans prefers-color-scheme ne montrent que le clair, sans trou ni doublon). Le logo de la toile est en SVG,
   * que Gmail et Outlook n'affichent pas : le même, en PNG.
   */
  const logo = () => {
    const balise = (t: Palette, cache: boolean) =>
      `<img${classes(systeme ? `m-img-${t}` : "")} src="${attr(`${images}/logo-${t}.png`)}" width="83" height="18" alt="MEGGA" style="display:${cache ? "none" : "block"};margin:0 auto;width:83px;height:18px;border:0;outline:none;text-decoration:none;${cache ? "max-height:0;overflow:hidden;mso-hide:all;" : ""}">`;
    // Word (Outlook pour Windows) ne lit pas display:none sur une image : la version cachée lui est retirée.
    return systeme ? balise("clair", false) + `<!--[if !mso]><!-->${balise("sombre", true)}<!--<![endif]-->` : balise(palette, false);
  };

  /**
   * Une adresse e-mail : elle ne se coupe qu'après « @ » ou un point de la partie avant le dernier « @ », jamais au trait
   * d'union (on le lirait comme une césure) ni dans le domaine (« exemple. | ch » non). Au téléphone, chaque morceau qui
   * tient sur une ligne de 320 px est insécable (« m-nc ») ; un morceau qui ne tient que sur une ligne de 360 px l'est de
   * 360 à 479 px (« m-nc-l ») ; un plus large garde le droit de se couper n'importe où. Ailleurs (l'ordinateur, le volet
   * d'une messagerie web, une messagerie sans media query), aucun morceau n'est insécable : la cellule se coupe là où le
   * navigateur le peut, au trait d'union compris, et en dernier recours n'importe où. L'adresse ne déborde jamais.
   * Le découpage est linéaire : un seul « @ » cherché, puis les points de la partie locale.
   */
  const adresseCoupee = (a: string) => {
    const arobase = a.lastIndexOf("@");
    const morceaux: string[] = [];
    let debut = 0;
    for (let i = 0; i < arobase; i++) {
      if (a[i] === "." || a[i] === "@") {
        morceaux.push(a.slice(debut, i + 1));
        debut = i + 1;
      }
    }
    if (arobase >= 0) morceaux.push(a.slice(debut, (debut = arobase + 1)));
    if (debut < a.length) morceaux.push(a.slice(debut));
    let html = "";
    for (const [k, m] of morceaux.entries()) {
      const l = largeur(m);
      html += (k ? "<wbr>" : "") + (l > LIGNE_360 ? echapper(m) : `<span class="${l > LIGNE_320 ? "m-nc-l" : "m-nc"}">${echapper(m)}</span>`);
    }
    return html;
  };

  /** Les paliers (`PALIERS`) où une ligne de ce message s'empile : une media query chacun, six au plus. */
  const seuils = new Set<number>();
  /** Un bloc gris arrondi de lignes « libellé à gauche, valeur à droite » (.ml-recap), avec un titre au besoin. */
  /**
   * `pile` : au téléphone, la valeur passe sous son libellé (le code de parrainage : ni le code ni son libellé ne tiennent
   * côte à côte à 320 px sans se couper).
   */
  const recap = (lignes: [string, string][], titre?: string, pile = false) => {
    const rangs = lignes
      .map(([l, v], i) => {
        // Chaque ligne est son propre tableau, comme les lignes flex de la toile : un long libellé ne serre pas la valeur
        // d'une autre ligne. Le trait entre deux lignes, jamais au-dessus de la première (.ml-l+.ml-l). Libellé et valeur
        // ne se coupent qu'entre deux groupes (`lier`) ; un mot seul (un code, « MEGGA-4F2K », un numéro de facture) jamais,
        // pas même au trait d'union ; une adresse e-mail ne se coupe qu'après « @ » ou un point.
        const libelle = recapTexte(etatsRecap(l, false));
        const valeur = lier(francais(v));
        const adresse = v.includes("@");
        const rendu = recapTexte(etatsRecap(v, true));
        // La valeur passe sous son libellé (décision de Julien) aux largeurs d'écran où elle prendrait deux lignes à côté de
        // lui, comparées à la ligne du téléphone (l'écran moins 108 px) ; au-delà de 479 px, rien ne s'empile. La largeur
        // approchée n'est jamais sous la vraie. Le tableau ne garde une valeur sécable sur une ligne que si le libellé
        // entier tient aussi sur la sienne ; une valeur insécable (« Visa •••• 4242 », « 1 280 CHF ») tient dès que le plus
        // long morceau du libellé tient. Un libellé qui porte une date entière (« Le 31 décembre 2026 ») compte entier : il
        // ne se coupe pas après « Le » à côté de sa valeur. Le code de parrainage passe dessous sur tout le téléphone.
        const secable = adresse || /[ -]/.test(rendu.tel) || /\d\s+\S+\s+\d{4}/.test(l);
        const besoin = pile ? Infinity : (secable ? largeur(libelle.tel) : plusLongMorceau(libelle.tel)) + 16 + largeur(valeur);
        const ecran = Math.ceil(besoin) + MARGES_TELEPHONE - 1;
        const palier = PALIERS.find((e) => e >= ecran);
        const dessous = besoin <= LIGNE_320 ? "" : palier ? `m-p${palier}` : "m-pile";
        if (palier && dessous) seuils.add(palier);
        const trait = (role: string) => (i ? ` class="m-trait ${role}" data-m="trait"` : ` class="${role}"`);
        const role = (r: string, p: string) => (dessous ? `${r} ${p.replace("m-pile", dessous)}` : r);
        const bord = i ? `border-top:1px solid ${j.trait};` : "";
        return (
          `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:separate;border-spacing:0;"><tr><td${trait(role("m-doux", "m-pile-l"))} valign="top" style="padding:11px 16px 11px 0;${bord}${police(400, 14.5, 21)}color:${j.doux};text-align:left;">${sansCoupe(libelle.html)}</td>` +
          `<td${trait(role("m-encre", "m-pile-v"))} valign="top" align="right" style="padding:11px 0;${bord}${police(500, 14.5, 21)}color:${j.encre};text-align:right;font-variant-numeric:tabular-nums;${adresse ? "overflow-wrap:anywhere;word-break:break-word;" : /\s/.test(v.trim()) ? "" : "white-space:nowrap;"}">${adresse ? adresseCoupee(valeur) : rendu.html}</td></tr></table>`
        );
      })
      .join("");
    const tete = titre ? `<div class="m-encre" style="padding:11px 0 0;${police(500, 14.5, 21)}color:${j.encre};">${T(titre)}</div>` : "";
    return (
      `<table class="m-champ" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${j.champ}" style="width:100%;background-color:${j.champ};border-radius:14px;border-collapse:separate;"><tr><td style="padding:4px 16px;">` +
      `${tete}${rangs}</td></tr></table>`
    );
  };
  const phrase = (p: string, couleur = j.texte, classe = "m-texte", taille: [number, number] = [15, 24]) =>
    `<div class="${classe}" style="${police(400, taille[0], taille[1])}color:${couleur};text-align:left;">${sansCoupe(echapper(lier(francais(p))))}</div>`;

  // Les blocs de la carte, dans l'ordre de la toile : titre, phrases, récapitulatif, puis le reste et les actions.
  const blocs: { html: string; haut: number }[] = [];
  const pousser = (h: string, haut = ECART) => blocs.push({ html: h, haut: blocs.length ? haut : 0 });

  pousser(`<h1 class="m-titre m-encre" style="margin:0;${police(500, 24, 31)}letter-spacing:-0.5px;color:${j.encre};text-align:left;text-wrap:balance;">${sansCoupe(echapper(lier(francais(m.titre))))}</h1>`);
  for (const p of [...(m.intro ? [m.intro] : []), ...(m.corps ?? [])]) pousser(phrase(p));
  if (m.details?.length) pousser(recap(m.details));
  if (m.code) {
    pousser(
      `<table class="m-champ" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${j.champ}" style="width:100%;background-color:${j.champ};border-radius:14px;border-collapse:separate;"><tr><td class="m-encre" align="center" style="padding:16px 0 16px 0.28em;${police(500, 30, 45)}letter-spacing:0.28em;font-variant-numeric:tabular-nums;color:${j.encre};text-align:center;">${echapper(m.code)}</td></tr></table>`,
    );
  }
  if (m.parrainCode) pousser(recap([m.parrainCode], undefined, true));
  if (m.bulle) {
    pousser(
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;"><tr><td bgcolor="${m.bulle.couleur}" style="background-color:${m.bulle.couleur};border-radius:18px 18px 18px 6px;padding:12px 16px;${police(400, 15, 22)}color:#ffffff;text-align:left;">${echapper(heureLiee(francais(m.bulle.texte)))}</td></tr></table>`,
    );
  }
  if (m.demande) pousser(recap(m.demande.lignes, m.demande.titre));
  if (m.note) pousser(phrase(m.note, j.faible, "m-faible", [13, 21]));

  if (m.bouton) {
    // Bouton à droite, lien discret à gauche (règle « boutons à droite »). Le tableau est écrit de droite à gauche : le
    // bouton vient d'abord dans le code, et au téléphone les deux cellules s'empilent, le bouton dessus, le lien dessous,
    // à gauche (le flex-wrap: wrap-reverse de la toile). Le bouton est un lien dans une cellule pleine : il se voit et se
    // clique même sans styles (Outlook garde la cellule, les autres le lien rembourré).
    const bouton =
      `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;margin-left:auto;"><tr>` +
      `<td class="m-bleu" align="center" bgcolor="${j.bleu}" style="background-color:${j.bleu};border-radius:40px;mso-padding-alt:9px 12px;">` +
      `<a class="m-bouton" href="${attr(m.bouton.url)}" style="display:inline-block;padding:9px 12px;${police(500, 14, 18)}color:#ffffff;text-decoration:none;text-align:center;white-space:nowrap;border-radius:40px;">${T(m.bouton.texte)}</a>` +
      `</td></tr></table>`;
    const lien = m.lien
      ? `<td class="m-act-lien" dir="ltr" align="left" valign="middle" style="padding-right:20px;text-align:left;"><a class="m-lien" href="${attr(m.lien.url)}" style="${police(500, 14, 18)}color:${j.lien};text-decoration:none;">${T(m.lien.texte)}</a></td>`
      : "";
    pousser(
      `<table role="presentation" dir="rtl" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;"><tr>` +
        `<td class="m-act-bouton" dir="ltr" align="right" valign="middle" width="1" style="white-space:nowrap;">${bouton}</td>${lien}</tr></table>`,
      ECART_ACTIONS,
    );
  }

  const carte = blocs.map((b) => `<tr><td style="padding-top:${b.haut}px;">${b.html}</td></tr>`).join("\n");

  const lienPied = (texte: string, url: string, dernier: boolean) =>
    `<a class="m-doux" href="${attr(url)}" style="display:inline-block;${dernier ? "" : "margin-right:16px;"}color:${j.doux};text-decoration:underline;text-underline-offset:2px;">${T(texte)}</a>`;
  const liens = PIED.filter(() => m.aide);
  // L'adresse ne se coupe qu'après une virgule (« San | Francisco » non).
  const adresse = francais(ADRESSE_POSTALE).split(", ").map((p) => echapper(p.replace(/ /g, "\u00a0"))).join(", ");
  const pied =
    `<div>${adresse}</div>` +
    (liens.length ? `<div style="padding-top:6px;">${liens.map(([t, u], i) => lienPied(t, u, i === liens.length - 1)).join("")}</div>` : "");

  // « clair only » et « dark only » : les messageries qui respectent color-scheme ne recolorent pas ; « systeme » annonce
  // les deux, et suit l'appareil. Plusieurs blocs <style> : une messagerie qui en rejette un (Gmail jette un bloc entier
  // quand une règle lui déplaît) garde les autres ; la mise en page du téléphone ne dépend ni des polices ni du sombre.
  const schema = systeme ? "light dark" : `${palette === "sombre" ? "dark" : "light"} only`;
  const tel =
    `@media only screen and (max-width:${ECRAN_TELEPHONE}px){` +
    `.m-corps{padding:28px 16px 32px!important;}` +
    `.m-carte{border-radius:18px!important;}` +
    `.m-carte-pad{padding:26px 22px!important;}` +
    `.m-titre{font-size:22px!important;line-height:28px!important;}` +
    `.m-act-bouton,.m-act-lien{display:block!important;width:100%!important;}` +
    `.m-act-lien{padding:12px 0 0!important;}` +
    `.m-pile-l,.m-pile-v{display:block!important;width:auto!important;text-align:left!important;}` +
    `.m-pile-l{padding:11px 0 0!important;}.m-pile-v{padding:2px 0 11px!important;}` +
    `.m-pile-v.m-trait{border-top:0!important;box-shadow:none!important;}` +
    `.m-nc,.m-nc-l{white-space:nowrap!important;}` +
    `}` +
    `@media only screen and (max-width:359px){.m-nc-l{white-space:normal!important;}}`;
  // Les paliers d'empilement dans leur propre bloc : une messagerie qui le rejette ne perd que l'empilement.
  const paliers = [...seuils]
      .sort((a, b) => b - a)
      .map(
        (e) =>
          `@media only screen and (max-width:${e}px){` +
          `.m-p${e}-l,.m-p${e}-v{display:block!important;width:auto!important;text-align:left!important;}` +
          `.m-p${e}-l{padding:11px 0 0!important;}.m-p${e}-v{padding:2px 0 11px!important;}` +
          `.m-p${e}-v.m-trait{border-top:0!important;box-shadow:none!important;}` +
          `}`,
      )
      .join("");

  const preheader = m.apercu
    ? `<div class="m-fond-c" style="display:none;max-height:0;max-width:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${j.fond};opacity:0;">` +
      echapper(uneLigneSeule(francais(m.apercu))) + "&#847;&zwnj;&nbsp;".repeat(60) + "</div>\n"
    : "";

  return `<!DOCTYPE html>
<html lang="fr" dir="ltr" xmlns="http://www.w3.org/1999/xhtml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="format-detection" content="telephone=no, date=no, address=no, email=no, url=no">
<meta name="color-scheme" content="${schema}">
<meta name="supported-color-schemes" content="${schema}">
<title>${echapper(uneLigneSeule(francais(m.sujet)))}</title>
<!--[if mso]><noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript><![endif]-->
<style>
:root{color-scheme:${schema};supported-color-schemes:${schema};}
body{margin:0!important;padding:0!important;width:100%!important;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;}
img{border:0;outline:none;text-decoration:none;-ms-interpolation-mode:bicubic;}
a{text-decoration:none;}
${tel}
</style>
${paliers ? `<style>\n${paliers}\n</style>\n` : ""}<style>
@font-face{font-family:"Poppins";font-style:normal;font-weight:400;src:url(${attr(polices)}/poppins-400.woff2) format("woff2");}
@font-face{font-family:"Poppins";font-style:normal;font-weight:500;src:url(${attr(polices)}/poppins-500.woff2) format("woff2");}
</style>
<style>
${traitsFins(j)}
</style>
${systeme ? `<style>\n${sombreSysteme()}\n</style>\n` : ""}</head>
<body class="m-fond m-encre" bgcolor="${j.fond}" style="margin:0;padding:0;background-color:${j.fond};color:${j.encre};-webkit-font-smoothing:antialiased;">
${preheader}<table class="m-fond" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${j.fond}" style="width:100%;background-color:${j.fond};">
<tr><td class="m-corps" align="center" style="padding:40px 24px 44px;">
<!--[if mso]><table role="presentation" width="${COLONNE}" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:${COLONNE}px;margin:0 auto;">
<tr><td align="center" style="font-size:0;line-height:0;">${logo()}</td></tr>
<tr><td style="padding-top:22px;">
<table class="m-carte" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${j.carte}" style="width:100%;background-color:${j.carte};border-radius:20px;border-collapse:separate;">
<tr><td class="m-carte-pad" style="padding:36px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;">
${carte}
</table>
</td></tr>
</table>
</td></tr>
<tr><td class="m-faible" align="left" style="padding:22px 4px 0;${police(400, 12.5, 18)}color:${j.faible};text-align:left;">${pied}</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</body>
</html>`;
}

/**
 * Les liens du pied de la mise en page de la toile. La toile y met aussi Confidentialité et Conditions, vers megga.ai : ils
 * reviennent ici le jour où megga.ai revient (Julien, décembre 2026), jamais vers l'adresse provisoire du site. Les e-mails de
 * NOUVELLE_DA ont déjà leur pied complet (LIENS_PIED, vers ADRESSE_SITE : lot 1, 20.12.2026) ; à la reprise de megga.ai,
 * changer ADRESSE_SITE suffit pour eux.
 */
const PIED: [string, string][] = [["Aide", `mailto:${SUPPORT}`]];

// ---------------------------------------------------------------------------------------------------------------------
// La version texte : les mêmes blocs, dans le même ordre, séparés par une seule ligne vide.

function texteSeul(m: Modele): string {
  const blocs: string[][] = [[m.titre]];
  const phrases = [...(m.intro ? [m.intro] : []), ...(m.corps ?? [])];
  if (phrases.length) blocs.push(phrases);
  const contenu: string[] = [];
  for (const [a, v] of m.details ?? []) contenu.push(`${a} : ${v}`);
  if (m.code) contenu.push(m.codeTexte ?? m.code);
  if (m.parrainCode) contenu.push(`${m.parrainCode[0]} : ${m.parrainCode[1]}`);
  if (m.bulle) contenu.push(m.bulle.texte);
  if (m.demande) contenu.push(m.demande.titre, ...m.demande.lignes.map(([a, v]) => `${a} : ${v}`));
  if (m.note) contenu.push(m.note);
  if (contenu.length) blocs.push(contenu);
  const actions: string[] = [];
  if (m.bouton) actions.push(`${m.bouton.texte} : ${m.bouton.url.replace(/^mailto:/, "")}`);
  if (m.lien) actions.push(`${m.lien.texte} : ${m.lien.url}`);
  if (actions.length) blocs.push(actions);
  blocs.push([ADRESSE_POSTALE, ...PIED.filter(() => m.aide).map(([t, u]) => `${t} : ${u.replace(/^mailto:/, "")}`)]);
  return blocs.map((b) => b.map(francais).join("\n")).join("\n\n");
}

// ---------------------------------------------------------------------------------------------------------------------
// La nouvelle mise en page (lot 1, Julien, 20.12.2026) : carte de 600 px, logo dans la carte, vrai pied sur le fond. Elle ne
// s'applique qu'aux e-mails de NOUVELLE_DA ; les autres gardent la mise en page de la toile ci-dessus, jusqu'à leur lot.
// Les textes viennent de `modele` (ceux de Julien, au mot près) ; la mise en page est celle des maquettes validées.

/** Les e-mails déjà rendus dans la nouvelle mise en page. Ajouter ici les suivants, par petits lots. */
const NOUVELLE_DA: ReadonlySet<string> = new Set(["c-inscription", "n-bienvenue", "a-reste"]);
type IdNouvelle = "c-inscription" | "n-bienvenue" | "a-reste";

/**
 * Les textes que Julien n'a pas encore écrits. Chacun est vide : tant qu'il l'est, le bloc ou la ligne qui le porte ne se
 * rend pas (ni, pour le dernier de la carte du code, le filet qui le sépare). Jamais de texte posé à sa place.
 *  - validiteCode : sous le code de `c-inscription`, ce que dit sa durée de validité ;
 *  - sinonCode : sous le filet de `c-inscription`, « si ce n'est pas vous » ;
 *  - raisonEnvoi : au pied, pourquoi cet e-mail part, un texte par e-mail ; « {adresse} » y est remplacé par l'adresse du
 *    destinataire, qui n'entre au pied que par là ;
 *  - libelleCredits : dans la carte de `a-reste`, au-dessus du nombre de crédits restants ;
 *  - libelleFin : dans la carte de `a-reste`, devant la date de fin.
 */
export interface TextesAFournir {
  validiteCode: string;
  sinonCode: string;
  raisonEnvoi: Record<IdNouvelle, string>;
  libelleCredits: string;
  libelleFin: string;
}
export const TEXTES_A_FOURNIR: TextesAFournir = {
  validiteCode: "",
  sinonCode: "",
  raisonEnvoi: { "c-inscription": "", "n-bienvenue": "", "a-reste": "" },
  libelleCredits: "",
  libelleFin: "",
};

/** Les jetons de la nouvelle mise en page (design/tokens.json : fond.page, fond.carte, fond.champ, texte.*, fond.action, trait.separateur, fond.piste). */
interface JetonsDA {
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
const JETONS_DA: Record<Palette, JetonsDA> = {
  clair: { fond: "#F1F1F1", carte: "#FFFFFF", champ: "#F1F1F1", encre: "#010714", t2: "#6C6B6B", bouton: "#0866FF", surBouton: "#FFFFFF", sep: "#E6E6E6", piste: "#E1E1E1" },
  sombre: { fond: "#121416", carte: "#1E2023", champ: "#27292D", encre: "#ECEDEF", t2: "#A0A3AA", bouton: "#0866FF", surBouton: "#FFFFFF", sep: "#2B2D31", piste: "#37393E" },
};

/** Les liens du pied : Aide, puis Confidentialité et Conditions (pages du site, console/src/lib/liens-legaux.ts). */
const LIENS_PIED: [string, string][] = [
  ["Aide", `mailto:${SUPPORT}`],
  ["Confidentialité", `${ADRESSE_SITE}/confidentialite/`],
  ["Conditions", `${ADRESSE_SITE}/conditions/`],
];

/** Insérer une coupure de ligne après un mot (un « \n » dur, ou « \r » : seulement sur téléphone) ; sans effet si le texte change. */
const coupeApres = (texte: string, mot: string, signe: "\n" | "\r") => texte.replace(new RegExp(`(${mot}) `), `$1${signe}`);

/** La largeur d'un bouton pour le VML d'Outlook : le texte en Poppins 500 à 14 px, plus 24 px de côtés. */
const largeurBouton = (texte: string) => Math.ceil((largeur(texte) * 14) / 14.5) + 24;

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

interface ContexteDA {
  images: string;
  polices: string;
  annee: number;
  destinataire?: string;
  textes: TextesAFournir;
}

/** Le jaune de la jauge : la part qui reste, bornée de 0 à 100 ; une part non nulle reste visible (1 % au moins). */
const partRestante = (reste: number, total: number) => {
  if (!(total > 0) || !(reste > 0)) return 0;
  return Math.min(100, Math.max(1, Math.round((reste / total) * 100)));
};

function htmlDA(d: DonneesCourriel, m: Modele, theme: Theme, ctx: ContexteDA): string {
  const palette: Palette = theme === "sombre" ? "sombre" : "clair";
  const systeme = theme === "systeme";
  const j = JETONS_DA[palette];
  const g = JETONS_DA.sombre;
  // Le thème de l'appareil, quand le client a choisi « systeme » ; sinon le thème choisi, reposé tel quel.
  const nuit = systeme ? g : j;
  const schema = systeme ? "light dark" : palette === "sombre" ? "dark only" : "light only";
  const id = d.id as IdNouvelle;
  const police = (poids: 400 | 500, taille: number, ligne: number) => `font-family:${POPPINS};font-weight:${poids};font-size:${taille}px;line-height:${ligne}px;mso-line-height-rule:exactly;`;
  const T = (s: string) => echapper(lier(francais(s)));
  /** Un texte de plusieurs lignes : « \n » saute une ligne, « \r » seulement sur téléphone. */
  const lignes = (s: string) => s.split("\n").map((l) => l.split("\r").map(T).join(' <br class="m-br" style="display:none;">')).join("<br>");
  const grand = id === "n-bienvenue";

  const pile: string[] = [];
  const ajouter = (h: string, haut: number, cls = "") => pile.push(`<tr><td${cls ? ` class="${cls}"` : ""} style="padding-top:${haut}px;">${h}</td></tr>`);

  let titre = m.titre;
  if (id === "a-reste") titre = coupeApres(titre, "crédits?", "\n");
  ajouter(
    `<h1 class="m-titre${grand ? " m-grand" : ""}" style="margin:0;${police(400, grand ? 36 : 28, grand ? 44 : 36)}letter-spacing:-0.01em;color:${j.encre};text-align:left;"><span class="c-encre" style="color:${j.encre};">${lignes(titre)}</span></h1>`,
    grand ? 56 : 32,
    grand ? "m-haut-grand" : "m-haut",
  );

  if (m.intro) {
    const intro = id === "c-inscription" ? coupeApres(m.intro, "saisie", "\n") : id === "n-bienvenue" ? coupeApres(m.intro, "MEGGA", "\r") : m.intro;
    ajouter(`<p class="c-encre" style="margin:0;${police(400, grand ? 18 : 16, grand ? 28 : 24)}color:${j.encre};text-align:left;">${lignes(intro)}</p>`, 16);
  }

  if (m.codeTexte) {
    // Le code d'un seul tenant (un double clic le sélectionne), lu chiffre par chiffre ; fond champ, rayon 10, 32 px en 500.
    const chiffres = m.codeTexte.replace(/\s/g, "").split("").join(" ");
    ajouter(
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="c-champ" bgcolor="${j.champ}" style="width:100%;background-color:${j.champ};border-radius:10px;border-collapse:separate;"><tr><td align="center" class="m-code c-encre" style="padding:24px 0 24px 0.3em;${police(500, 32, 40)}letter-spacing:0.3em;color:${j.encre};text-align:center;"><span role="text" aria-label="${echapper(chiffres)}">${echapper(m.codeTexte)}</span></td></tr></table>`,
      24,
    );
    const validite = ctx.textes.validiteCode.trim();
    if (validite) ajouter(`<p class="c-t2" style="margin:0;${police(400, 14, 21)}color:${j.t2};text-align:left;">${T(validite)}</p>`, 16);
    const sinon = ctx.textes.sinonCode.trim();
    if (sinon) {
      ajouter(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td class="c-sep" height="1" style="height:1px;font-size:0;line-height:0;background-color:${j.sep};border-top:1px solid ${j.sep};">&nbsp;</td></tr></table>`, 24);
      ajouter(`<p class="c-t2" style="margin:0;${police(400, 14, 21)}color:${j.t2};text-align:left;">${T(sinon)}</p>`, 16);
    }
  }

  if (m.details?.length) {
    // Le récapitulatif : des cases, libellé gris au-dessus de la valeur ; elles s'empilent sous 480 px.
    const cases = m.details.map(([l, v], i) => `<td class="m-pile${i === 0 && m.details!.length > 1 ? " m-pile-1" : ""}" width="${Math.floor(100 / m.details!.length)}%" valign="top" style="width:${Math.floor(100 / m.details!.length)}%;padding:16px 20px;${i === 0 && m.details!.length > 1 ? `border-right:1px solid ${j.carte};` : ""}text-align:left;"><div class="c-t2" style="${police(400, 13, 18)}color:${j.t2};">${T(l)}</div><div class="c-encre" style="padding-top:4px;${police(500, 16, 24)}color:${j.encre};">${T(v)}</div></td>`);
    ajouter(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="c-champ" bgcolor="${j.champ}" style="width:100%;background-color:${j.champ};border-radius:12px;border-collapse:separate;"><tr>${cases.join("")}</tr></table>`, 32);
  }

  if (d.id === "a-reste") {
    // Le chiffre clé en 48/56, la jauge de 8 px sans rond (piste pleine, remplissage au bleu d'action), la date de fin.
    const part = partRestante(d.reste, d.total);
    const libCredits = ctx.textes.libelleCredits.trim();
    const libFin = ctx.textes.libelleFin.trim();
    const remplissage = part
      ? `<table role="presentation" width="${part}%" cellpadding="0" cellspacing="0" border="0" style="width:${part}%;"><tr><td class="c-bouton" height="8" bgcolor="${j.bouton}" style="height:8px;background-color:${j.bouton};border-radius:4px;font-size:0;line-height:0;">&nbsp;</td></tr></table>`
      : `<div style="height:8px;font-size:0;line-height:0;">&nbsp;</div>`;
    ajouter(
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="c-champ" bgcolor="${j.champ}" style="width:100%;background-color:${j.champ};border-radius:12px;border-collapse:separate;"><tr><td class="m-bloc" style="padding:24px;text-align:left;">` +
        (libCredits ? `<div class="c-t2" style="${police(400, 14, 21)}color:${j.t2};">${T(libCredits)}</div>` : "") +
        `<div class="c-encre m-chiffre" style="${libCredits ? "padding-top:4px;" : ""}${police(500, 48, 56)}letter-spacing:-0.02em;color:${j.encre};">${T(nombre(d.reste))}</div>` +
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:16px;"><tr><td class="c-piste" bgcolor="${j.piste}" style="background-color:${j.piste};border-radius:4px;font-size:0;line-height:0;">${remplissage}</td></tr></table>` +
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:20px;"><tr><td class="c-t2" valign="baseline" style="${police(400, 14, 21)}color:${j.t2};text-align:left;vertical-align:baseline;">${libFin ? T(libFin) : ""}</td><td class="c-encre" valign="baseline" align="right" style="${police(500, 16, 24)}color:${j.encre};text-align:right;vertical-align:baseline;white-space:nowrap;">${T(d.fin)}</td></tr></table>` +
        `</td></tr></table>`,
      24,
    );
  }

  if (m.bouton) {
    // 36 px de haut, 12 px de côté, 14 px, rayon 10, à droite. Sous Outlook pour Windows, un rectangle VML (Word ne lit pas
    // le rayon d'un lien) ; ailleurs, un lien dans une cellule colorée.
    const url = attr(m.bouton.url);
    const t = T(m.bouton.texte);
    const a = `<a href="${url}" style="display:inline-block;padding:9px 12px;${police(500, 14, 18)}color:${j.surBouton};text-decoration:none;text-align:center;white-space:nowrap;border-radius:10px;">${t}</a>`;
    const bouton =
      `<!--[if mso]><v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${url}" style="height:36px;v-text-anchor:middle;width:${largeurBouton(m.bouton.texte)}px;" arcsize="28%" stroke="f" fillcolor="${j.bouton}"><w:anchorlock/><center style="color:${j.surBouton};font-family:'Segoe UI',Arial,sans-serif;font-size:14px;font-weight:bold;">${t}</center></v:roundrect><![endif]-->` +
      `<!--[if !mso]><!--><table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;"><tr><td class="c-bouton" align="center" bgcolor="${j.bouton}" style="background-color:${j.bouton};border-radius:10px;">${a}</td></tr></table><!--<![endif]-->`;
    ajouter(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;"><tr><td class="m-act-b" align="right" valign="middle" style="white-space:nowrap;">${bouton}</td></tr></table>`, 32, "m-actions");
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
  const liens = LIENS_PIED.map(([t, u], i) => `<td class="m-lien" style="padding-right:${i < LIENS_PIED.length - 1 ? 20 : 0}px;white-space:nowrap;"><a class="c-t2" href="${attr(u)}" style="color:${j.t2};text-decoration:underline;">${T(t)}</a></td>`).join("");
  const raison = raisonDuPied(ctx.textes.raisonEnvoi[id], ctx.destinataire);
  const pied =
    `<tr><td class="m-pied" style="padding:32px 40px 0;${police(400, 12, 18)}color:${j.t2};text-align:center;">` +
    `<div style="font-size:0;line-height:0;text-align:center;">${logo("logo-pied", 81, 21, "inline-block", "")}</div>` +
    (raison ? `<div class="c-t2" style="padding-top:16px;${police(400, 12, 18)}color:${j.t2};text-align:center;">${raison.html}</div>` : "") +
    `<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="margin:12px auto 0;"><tr>${liens}</tr></table>` +
    `<div class="c-t2" style="padding-top:12px;${police(400, 12, 18)}color:${j.t2};text-align:center;">${ligne(RUE)}<br>${ligne(VILLE)}</div>` +
    `<div class="c-t2" style="padding-top:12px;${police(400, 12, 18)}color:${j.t2};text-align:center;">© ${ctx.annee}\u00a0MEGGA\u00a0Inc. Tous\u00a0droits\u00a0réservés.</div>` +
    `</td></tr>`;

  const apercu = m.apercu ? uneLigneSeule(francais(m.apercu)) : "";
  const preheader = apercu
    ? `<div style="display:none;max-height:0;max-width:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${j.fond};opacity:0;">${echapper(apercu)}${"&#847;&zwnj;&nbsp;".repeat(60)}</div>\n`
    : "";

  // Les couleurs du thème sont reposées dans le mode sombre de l'appareil et derrière [data-ogsb] / [data-ogsc] (Outlook.com
  // et l'app Outlook) : le thème du client reste le thème de l'e-mail, quel que soit le réglage de la messagerie. En
  // « systeme », c'est le Graphite qui se pose alors.
  const pose = (fb: string, fc: string) =>
    `${fb}.c-fond{background-color:${nuit.fond}!important;}${fb}.c-carte{background-color:${nuit.carte}!important;}${fb}.c-champ{background-color:${nuit.champ}!important;}${fb}.c-piste{background-color:${nuit.piste}!important;}${fb}.c-bouton{background-color:${nuit.bouton}!important;}${fb}.c-sep{background-color:${nuit.sep}!important;border-top-color:${nuit.sep}!important;}${fc}.c-encre{color:${nuit.encre}!important;}${fc}.c-t2,${fc}.c-t2 a{color:${nuit.t2}!important;}`;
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
@media (prefers-color-scheme:dark){${pose("", "")}${images}}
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
.m-actions{padding-top:24px!important;}
.m-lien{padding-top:13px!important;padding-bottom:13px!important;}
.m-br{display:inline!important;}
.m-pile{display:block!important;width:auto!important;}
.m-pile-1{border-right:0!important;border-bottom:1px solid ${j.carte}!important;}
}
@media only screen and (max-width:359px){
.m-titre{font-size:22px!important;line-height:28px!important;}
}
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

/** La version texte de la nouvelle mise en page : les mêmes blocs dans le même ordre, le même pied. */
function texteDA(d: DonneesCourriel, m: Modele, ctx: ContexteDA): string {
  const id = d.id as IdNouvelle;
  const blocs: string[][] = [[m.titre.replace(/[\n\r]/g, " ")]];
  if (m.intro) blocs.push([m.intro]);
  const contenu: string[] = [];
  for (const [a, v] of m.details ?? []) contenu.push(`${a} : ${v}`);
  if (m.codeTexte) contenu.push(m.codeTexte);
  if (m.codeTexte && ctx.textes.validiteCode.trim()) contenu.push(ctx.textes.validiteCode.trim());
  if (m.codeTexte && ctx.textes.sinonCode.trim()) contenu.push(ctx.textes.sinonCode.trim());
  if (d.id === "a-reste") {
    if (ctx.textes.libelleCredits.trim()) contenu.push(`${ctx.textes.libelleCredits.trim()} : ${nombre(d.reste)}`);
    if (ctx.textes.libelleFin.trim()) contenu.push(`${ctx.textes.libelleFin.trim()} : ${d.fin}`);
  }
  if (contenu.length) blocs.push(contenu);
  if (m.bouton) blocs.push([`${m.bouton.texte} : ${m.bouton.url.replace(/^mailto:/, "")}`]);
  const raison = raisonDuPied(ctx.textes.raisonEnvoi[id], ctx.destinataire);
  if (raison) blocs.push([raison.texte]);
  blocs.push(LIENS_PIED.map(([t, u]) => `${t} : ${u.replace(/^mailto:/, "")}`));
  blocs.push([RUE, VILLE, `© ${ctx.annee} MEGGA Inc. Tous droits réservés.`]);
  return blocs.map((b) => b.map(francais).join("\n")).join("\n\n");
}

// ---------------------------------------------------------------------------------------------------------------------

/** Rendre un e-mail : le sujet, le texte caché de la boîte de réception, le HTML et la version texte. */
export function rendreCourriel(d: DonneesCourriel, o: OptionsCourriel = {}): CourrielRendu {
  const images = (o.images ?? ADRESSE_IMAGES).replace(/\/+$/, "");
  const polices = (o.polices ?? ADRESSE_POLICES).replace(/\/+$/, "");
  const m = modele(d);
  if (NOUVELLE_DA.has(d.id)) {
    // Le code d'inscription se lit d'un seul tenant, dans l'aperçu comme dans la carte.
    if ("code" in d) m.apercu = d.code;
    const destinataire = o.destinataire ? uneLigneSeule(o.destinataire).trim() : undefined;
    const ctx: ContexteDA = { images, polices, annee: (o.date ?? new Date()).getUTCFullYear(), destinataire: destinataire || undefined, textes: { ...TEXTES_A_FOURNIR, ...o.textes } };
    return { sujet: uneLigneSeule(francais(m.sujet)), apercu: m.apercu ? uneLigneSeule(francais(m.apercu)) : "", html: htmlDA(d, m, o.theme ?? "clair", ctx), texte: texteDA(d, m, ctx) };
  }
  return { sujet: uneLigneSeule(francais(m.sujet)), apercu: m.apercu ? uneLigneSeule(francais(m.apercu)) : "", html: html(m, o.theme ?? "clair", images, polices), texte: texteSeul(m) };
}
