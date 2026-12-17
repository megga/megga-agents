// Le gabarit des e-mails de MEGGA Agent, d'après la maquette validée par Julien (version 55, 02.12.2026) : une colonne de
// 560 px, le logo, une courte accroche, une carte (mascotte en coin ou visage de l'agent, titre, contenu, bouton à droite et
// lien discret à gauche), puis le pied. Deux thèmes, clair et Graphite, et « systeme » qui suit l'appareil.
//
// Le module n'importe rien : il est copié tel quel dans la console, importé par la porte et porté en Python pour l'atelier.
// Il rend du HTML d'e-mail (tableaux, styles en ligne, aucune position absolue) et la version texte à côté. Les textes fixes
// sont ceux de la maquette, au mot près ; les valeurs arrivent en paramètres, passent par `francais` puis sont échappées.

/**
 * Toutes les images des e-mails sont servies d'ici (copie de site/public/courriels/). Le site répond à son adresse provisoire
 * tant que megga.ai ne se voit pas (Julien, 02.12.2026, site/README.md) : le jour où megga.ai revient, remettre
 * https://megga.ai ici et dans ADRESSE_POLICES, avec les liens légaux.
 */
export const ADRESSE_IMAGES = "https://megga-ai.api-963.workers.dev/courriels";
/** Poppins, servie par le site (licence SIL OFL) : aucune requête chez un tiers. */
export const ADRESSE_POLICES = "https://megga-ai.api-963.workers.dev/polices";
export const SUPPORT = "support@megga.ai";
const ADRESSE_POSTALE = "584 Castro St, San Francisco, CA 94114";

/** Les deux palettes de la maquette. */
export type Palette = "clair" | "sombre";
/** Le thème de l'e-mail : celui que le client a choisi dans l'app ; « systeme » suit l'appareil (prefers-color-scheme). */
export type Theme = Palette | "systeme";
export const MASCOTTES = ["nilo", "brio", "kumo", "lumo", "mimo", "ouma", "tilo", "zephi"] as const;
export type Mascotte = (typeof MASCOTTES)[number];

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

/** L'agent du client : une de nos mascottes, ou sa propre image (adresse https, carrée), prioritaire. */
export interface Agent {
  prenom: string;
  mascotte?: Mascotte;
  image?: string;
}
/** L'agent qui parle dans un e-mail : sa couleur (fiche de l'agent) colore la bulle. */
export interface AgentParlant extends Agent {
  couleur: string;
}
/** Le rythme de l'abonnement, écrit après l'offre (« Plus, au mois »). */
export type Rythme = "mois" | "an";
const RYTHMES: Record<Rythme, string> = { mois: "au mois", an: "à l'année" };
/** Un moyen de paiement : « Visa », « 4242 ». */
export interface Carte {
  marque: string;
  fin: string;
}
/** Une date déjà écrite (« 1 déc. 2026 ») et une heure (« 22:41 ») ; voir `dateFr` et `heureFr`. */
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
  | { id: "a-renouvellement"; offre: string; date: string; prix: string; jours: number; lien: string }
  | { id: "a-plafond"; plafond: string; lien: string; lienCredits: string }
  | { id: "a-usage"; montant: string; date: string; lien: string }
  | { id: "a-epuises"; fin: string; lien: string; lienUsage?: string }
  | { id: "a-reste"; reste: number; fin: string; lien: string; lienUsage?: string }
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
  /** L'année du pied de page. Par défaut l'année en cours. */
  annee?: number;
}

export interface CourrielRendu {
  sujet: string;
  apercu: string;
  html: string;
  texte: string;
}

// ---------------------------------------------------------------------------------------------------------------------
// Typographie : la fonction _fr de la maquette (gen.py), au caractère près.

/** Espaces insécables : avant : ; ? ! », après «, entre un nombre et son unité, dans les milliers, dans « 21 h 40 ». */
export function francais(s: string): string {
  s = s.replace(/ ([:;?!»])/g, "\u00a0$1");
  s = s.replace(/(\d) (h|min|CHF|€|crédits?|conversations?|janv\.|févr\.|mars|avr\.|mai|juin|juil\.|août|sept\.|oct\.|nov\.|déc\.)/g, "$1\u00a0$2");
  s = s.replace(/(\d) (\d{3})/g, "$1\u00a0$2");
  s = s.replace(/(\d\u00a0h) (\d)/g, "$1\u00a0$2");
  return s.replace(/(«) /g, "$1\u00a0");
}

export function echapper(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

const T = (s: string) => echapper(francais(s));

/** 1200 → « 1 200 » (l'espace devient insécable dans `francais`). */
export function nombre(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

const pluriel = (n: number, mot: string) => `${nombre(n)} ${mot}${Math.abs(n) >= 2 ? "s" : ""}`;

const MOIS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];

/** Une date comme la maquette : « 1 déc. 2026 », ou « 4 déc. » sans l'année. `fuseau` : « Europe/Zurich », etc. */
export function dateFr(d: Date, fuseau = "UTC", annee = true): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: fuseau, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${Number(p.day)} ${MOIS[Number(p.month) - 1]}${annee ? ` ${p.year}` : ""}`;
}

/** « 22:41 ». */
export function heureFr(d: Date, fuseau = "UTC"): string {
  return new Intl.DateTimeFormat("fr-FR", { timeZone: fuseau, hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
}

// ---------------------------------------------------------------------------------------------------------------------
// Les chasses de Poppins Medium à 24 px (sans interlettrage), mesurées une fois dans Chromium (02.12.2026), en 1/100 px.
// Elles servent à couper le titre du téléphone à la main.

const JEU = " !\"#$%&'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~àâäáãåçéèêëíìîïñóòôöõúùûüýÿœæÀÂÄÁÃÅÇÉÈÊËÍÌÎÏÑÓÒÔÖÕÚÙÛÜÝŸŒÆß’‘“”«»…–—•·\u00a0\u202f€£°%×";
const CHASSES = [624,770,775,2093,1560,1906,1826,413,1181,1181,1210,1714,540,1404,578,1234,1538,840,1385,1426,1553,1534,1541,1344,1531,1524,588,730,1469,1858,1416,1291,2460,1673,1512,1855,1702,1258,1236,1855,1692,634,1354,1519,1066,2117,1730,1882,1428,1889,1517,1450,1354,1656,1666,2398,1584,1452,1339,1164,1721,1162,1570,1915,610,1627,1627,1440,1627,1481,797,1627,1558,634,634,1330,634,2494,1558,1531,1627,1627,922,1282,893,1558,1382,1980,1198,1397,1130,1238,778,1238,1327,1627,1627,1627,1627,1627,1627,1440,1481,1481,1481,1481,634,634,634,634,1558,1531,1531,1531,1531,1531,1558,1558,1558,1558,1397,1397,2549,2604,1673,1673,1673,1673,1673,1673,1855,1258,1258,1258,1258,634,634,634,634,1730,1882,1882,1882,1882,1882,1656,1656,1656,1656,1452,1733,2590,2210,1678,581,581,1013,1013,1174,1174,1531,1699,2218,1109,586,624,312,1925,1550,1025,1906,1678];
const CHASSE = new Map<string, number>([...JEU].map((c, i) => [c, CHASSES[i] / 100]));
/** Un caractère absent de la table compte comme un « W » : on coupe trop tôt plutôt que trop tard. */
const CHASSE_INCONNUE = 23.98;
const INTERLETTRAGE = -0.6;

/** La largeur d'un texte en Poppins Medium 24 px, interlettrage -0,6 px compris. */
export function largeurTitre(s: string): number {
  let l = 0;
  for (const c of s) l += (CHASSE.get(c) ?? CHASSE_INCONNUE) + INTERLETTRAGE;
  return l;
}

/**
 * Couper un titre en lignes de `largeur` px au plus, comme `text-wrap: balance` : le moins de lignes possible, puis les
 * lignes les plus égales entre elles. Les espaces insécables ne coupent pas ;
 * un mot plus long que la largeur reste seul sur sa ligne.
 */
export function couperTitre(titre: string, largeur: number): string[] {
  // Un groupe insécable (« 200 conversations ») ne se coupe jamais (Julien, 02.12.2026), même plus large que la ligne.
  const mots = francais(titre).split(" ").filter(Boolean);
  const espace = largeurTitre(" ");
  const remplir = (l: number) => {
    const lignes: string[][] = [];
    let ligne: string[] = [];
    let w = 0;
    for (const m of mots) {
      const lm = largeurTitre(m);
      if (ligne.length && w + espace + lm > l) {
        lignes.push(ligne);
        ligne = [m];
        w = lm;
      } else {
        w += (ligne.length ? espace : 0) + lm;
        ligne.push(m);
      }
    }
    if (ligne.length) lignes.push(ligne);
    return lignes;
  };
  const n = remplir(largeur).length;
  // Puis, à nombre de lignes égal, les lignes les plus égales : la plus petite somme des carrés des vides (comme Chromium).
  const larg = mots.map(largeurTitre);
  const ligne = (i: number, k: number) => larg.slice(i, k).reduce((a, b) => a + b, 0) + espace * (k - i - 1);
  const memo = new Map<string, { cout: number; coupes: number[] }>();
  const meilleur = (i: number, reste: number): { cout: number; coupes: number[] } => {
    const cle = `${i}/${reste}`;
    const vu = memo.get(cle);
    if (vu) return vu;
    let r = { cout: Infinity, coupes: [] as number[] };
    if (reste === 1) {
      const w = ligne(i, mots.length);
      if (w <= largeur || mots.length - i === 1) r = { cout: (largeur - w) ** 2, coupes: [] };
    } else {
      for (let k = i + 1; k <= mots.length - reste + 1; k++) {
        const w = ligne(i, k);
        if (w > largeur && k - i > 1) break;
        const suite = meilleur(k, reste - 1);
        const cout = (largeur - w) ** 2 + suite.cout;
        if (cout < r.cout) r = { cout, coupes: [k, ...suite.coupes] };
      }
    }
    memo.set(cle, r);
    return r;
  };
  const { cout, coupes } = meilleur(0, n);
  if (!Number.isFinite(cout)) return remplir(largeur).map((l) => l.join(" "));
  const bornes = [0, ...coupes, mots.length];
  return bornes.slice(1).map((fin, i) => mots.slice(bornes[i], fin).join(" "));
}

// ---------------------------------------------------------------------------------------------------------------------
// Les jetons des deux thèmes (maquette, .clair et .sombre). Les traits à 8 % et 7 % sont posés à plat sur la couleur
// qu'ils bordent : Outlook ne lit pas rgba, et un aplat se tient mieux dans les messageries.

interface Jetons {
  fond: string;
  carte: string;
  champ: string;
  encre: string;
  doux: string;
  faible: string;
  bleu: string;
  lien: string;
  /** Le trait sur la carte (récapitulatif), sur le fond (bord de la carte), sur un champ (demande). */
  trait: string;
  traitFond: string;
  traitChamp: string;
  /** La barre du pied, à 45 % du faible sur le fond. */
  barre: string;
}

const JETONS: Record<Palette, Jetons> = {
  clair: { fond: "#f7fafe", carte: "#ffffff", champ: "#e8eef6", encre: "#010714", doux: "#5e636c", faible: "#6b717c", bleu: "#05379a", lien: "#05379a", trait: "#ebebec", traitFond: "#e3e7eb", traitChamp: "#d6dce4", barre: "#b8bcc4" },
  sombre: { fond: "#121416", carte: "#1e2023", champ: "#27292d", encre: "#ecedef", doux: "#a0a3aa", faible: "#7c7f87", bleu: "#0866ff", lien: "#6ea3ff", trait: "#2e3032", traitFond: "#232426", traitChamp: "#36383c", barre: "#424449" },
};

const POPPINS = "Poppins, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const FIGTREE = "Figtree, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

// ---------------------------------------------------------------------------------------------------------------------
// Les mesures de la maquette.

const COLONNE = 520; // 560 px moins 20 px de chaque côté
const PAD_X = 32; // la carte : 36 32 32
const PAD_HAUT = 36;
const PAD_BAS = 32;
const ECART = 20; // l'écart entre deux blocs de la carte
const LIGNE_TITRE = 30;
const TITRE_MAX = 330;
/** Sous 480 px d'écran, la carte fait moins de 440 px : c'est le téléphone de la maquette. */
const ECRAN_TELEPHONE = 479;
/** Sous 360 px d'écran, la carte de la maquette ne tient plus telle quelle (voir `etroit`). */
const ECRAN_ETROIT = 359;
/**
 * La carte sur l'iPhone de 390 px où Julien a validé la maquette : l'écran moins les 20 px de chaque côté de la colonne.
 * Le titre du téléphone est coupé pour cette largeur ; sur un écran plus étroit, il se replie de lui-même.
 */
export const CARTE_TELEPHONE = 390 - 40;
/** La carte la plus étroite qu'on vise (iPhone de 375 px), pour les messageries qui ignorent @media. */
const CARTE_ETROITE = 375 - 40;
/** La carte d'un écran de 320 px (iPhone SE de première génération), pour la troisième coupure du titre. */
const CARTE_MINI = 320 - 40;
/** Sous 360 px : titre à côté de la mascotte en 20/26 px, carte à 20 px de marge intérieure. */
const TITRE_ETROIT = 20;
const LIGNE_ETROITE = 26;
const PAD_X_ETROIT = 20;

/** Une mascotte en coin : son image (sans thème ni extension), sa largeur et sa hauteur affichées, ses réglages. */
interface Scene {
  image: string;
  largeur: number;
  hauteur: number;
  gauche: number;
  titreMin?: number;
  titreMax?: number;
}

// Les vingt scènes de la maquette v55 (largeur, ratio, gauche, titre_min, titre_max), hauteur = largeur × ratio arrondie.
const sc = (image: string, largeur: number, ratio: number, gauche = 6, titreMin?: number, titreMax?: number): Scene => ({ image, largeur, hauteur: Math.round(largeur * ratio), gauche, titreMin, titreMax });
const PLAFOND = sc("a-plafond", 123, 790 / 930, 8, 74, 230);
const REFUS = sc("a-refus", 115, 800 / 905, 6, 78);
const INSCRIT = sc("p-inscrit", 116, 800 / 980, 6, 72);
const FILLEUL = sc("p-filleul", 124, 800 / 880, 20, 82);
const PARRAIN = sc("p-parrain", 128, 800 / 760, 14, 96);
const SCENES: Partial<Record<IdCourriel, Scene>> = {
  "a-refus": REFUS,
  "a-usage": { ...REFUS, titreMax: 250 },
  "a-pause": sc("a-pause", 138, 810 / 920, 6, 88),
  "a-essai": sc("a-essai", 112, 1150 / 1300),
  "a-renouvellement": sc("a-renouvellement", 106, 820 / 930),
  "a-plafond": PLAFOND,
  "a-epuises": sc("a-epuises", 142, 760 / 860, 6, 96),
  "a-reste": sc("a-reste", 118, 700 / 880, 6, 72),
  "p-inscrit": INSCRIT,
  "p-filleul": FILLEUL,
  "p-parrain": PARRAIN,
  "p-plafond": PLAFOND,
  "e-inscrit": INSCRIT,
  "e-filleul": { ...FILLEUL, titreMax: 250 },
  "e-parrain": PARRAIN,
  "e-plafond": PLAFOND,
  "n-bienvenue": sc("n-bienvenue", 144, 760 / 1110, 12, 72),
  "n-achat": sc("n-achat", 130, 700 / 920, 8, 72, 230),
  "n-offerts": sc("n-offerts", 112, 820 / 880, 8, 76),
  "n-remboursement": sc("n-remboursement", 112, 1, 8, 80, 240),
};

/** Les e-mails qui ne portent jamais de mascotte : codes, sécurité, alertes internes, suppression du compte. */
const SANS_MASCOTTE = /^(c-|s-|i-|n-suppression$)/;

// ---------------------------------------------------------------------------------------------------------------------
// Le modèle commun : ce que la carte affiche, une fois les données de l'e-mail lues.

interface Lien {
  texte: string;
  url: string;
}
interface Modele {
  sujet: string;
  apercu: string;
  titre: string;
  intro?: string;
  scene?: Scene & { fichier: string };
  visage?: string;
  jauge?: [number, string];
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
  /** « Besoin d'aide ? » au pied. */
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

/** Le visage rond d'un agent : son image à lui, sinon la mascotte. */
function visageAgent(a: Agent, images: string): string {
  if (a.image) return verifierUrl(a.image);
  return `${images}/visage-${a.mascotte ?? "nilo"}.png`;
}

/**
 * Un groupe de mots qui ne se coupe pas (espaces insécables) : les titres repris de la toile, plus longs que ceux de v55,
 * se replient à côté de la mascotte, et une ligne se coupe au sens, jamais au milieu d'un groupe (« du | mois »).
 */
const lie = (s: string) => s.replace(/ /g, "\u00a0");

/** Le point final d'une phrase ; après une abréviation (« 30 nov. »), son point suffit. */
const finDePhrase = (s: string) => (s.endsWith(".") ? s : `${s}.`);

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

function modele(d: DonneesCourriel, images: string): Modele {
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
        visage: visageAgent(d.agent, images),
        bulle: { texte: d.message, couleur: verifierCouleur(d.agent.couleur) },
        bouton: b("Répondre", d.lien),
        aide: true,
      };
    case "valider":
      return {
        sujet: `${d.agent.prenom} attend votre accord`,
        apercu: d.apercu ?? d.action,
        titre: `${d.agent.prenom} attend votre accord`,
        visage: visageAgent(d.agent, images),
        demande: { titre: d.action, lignes: d.lignes },
        bouton: b("Voir et valider", d.lien),
        aide: true,
      };
    case "a-refus":
      // Repris de la toile (Mail-Paiement-refuse, T-Mail-Paiement-refuse) : le montant et la date passent dans le titre, la
      // phrase dit quand l'agent se met en pause ; ni accroche ni récapitulatif. La mascotte, l'aperçu et la ligne d'aide
      // restent ceux de v55, que la toile n'a pas.
      return {
        sujet: `Paiement de ${d.montant} refusé`,
        apercu: `Abonnement MEGGA, échéance du ${d.date}`,
        titre: `Le paiement ${lie(`de ${d.montant}`)} ${lie(`du ${d.date}`)} ${lie("a été refusé")}`,
        corps: [finDePhrase(`Sans paiement, ${d.agent.prenom} se met en pause le ${d.datePause}`)],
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
        ...agentEnScene(d.id, d.agent),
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
      // l'objet, le titre et le bouton au signe près, sans phrase ni mascotte. La toile n'a pas d'aperçu : il redit l'objet.
      return {
        sujet: `Votre compte sera effacé le ${d.date}`,
        apercu: `Votre compte sera effacé le ${d.date}`,
        titre: "Votre compte sera effacé dans un mois",
        bouton: b("Se connecter", d.lien),
        aide: true,
      };
    case "a-essai":
      // Repris de la toile (Mail-Essai, T-Mail-Essai) : l'offre suivie de son rythme (« Plus, au mois »). Le reste était
      // déjà celui de la toile ; la mascotte, l'aperçu et la ligne d'aide restent ceux de v55, que la toile n'a pas.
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
        details: [["Offre", d.offre], [`Le ${d.date}`, d.prix]],
        // Absente de v55, reprise de la toile (Mail-Renouvellement), dont la note la rattache à l'avis de non-reconduction
        // (loi Chatel, conditions, § 9). Le reste suit v55, mise en page comprise : la phrase vient sous le récapitulatif,
        // comme a-usage. Le délai du rappel (30 jours, abonnement.ts) et la forme de l'avis ne sont pas jugés ici.
        corps: ["Vous pouvez résilier avant cette date."],
        bouton: b("Gérer mon abonnement", d.lien),
        aide: true,
      };
    case "a-plafond":
      // Repris de la toile (Mail-Plafond, T-Mail-Plafond) : le plafond passe dans le titre, sans jauge ni phrase. La
      // mascotte, l'aperçu et la ligne d'aide restent ceux de v55, que la toile n'a pas.
      return {
        sujet: "Plafond du mois atteint",
        apercu: `Plafond de l'usage : ${d.plafond}`,
        titre: `${lie("Plafond du mois")} atteint : ${d.plafond}`,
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
      // Repris de la toile (Mail-Credits-epuises, T-Mail-Credits-epuises) : « du mois » dans l'objet et le titre, la date
      // de fin dans le titre, sans jauge. La mascotte, l'aperçu et la ligne d'aide restent ceux de v55, que la toile n'a pas.
      return {
        sujet: "Vos crédits du mois sont épuisés",
        apercu: `Crédits épuisés jusqu'au ${d.fin}`,
        titre: `${lie("Crédits du mois")} épuisés ${lie(`jusqu'au ${d.fin}`)}`,
        lien: d.lienUsage ? b("Continuer à l'usage", d.lienUsage) : undefined,
        bouton: b("Acheter des crédits", d.lien),
        aide: true,
      };
    case "a-reste":
      // Repris de la toile (Mail-Credits-20, T-Mail-Credits-20) : la date de fin passe dans le titre, sans jauge. La
      // mascotte, l'aperçu et la ligne d'aide restent ceux de v55, que la toile n'a pas.
      return {
        sujet: "Il vous reste 20 % de vos crédits",
        apercu: `Il reste ${pluriel(d.reste, "crédit")} jusqu'au ${d.fin}`,
        titre: `Il reste ${pluriel(d.reste, "crédit")} ${lie(`jusqu'au ${d.fin}`)}`,
        lien: d.lienUsage ? b("Continuer à l'usage", d.lienUsage) : undefined,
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
        bouton: b(`Parler à ${d.agent.prenom}`, d.lien),
        aide: true,
        ...agentEnScene(d.id, d.agent),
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
        apercu: "Offerts par l'équipe MEGGA",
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

/** « Pause » et « Bienvenue » : la scène de la mascotte de l'agent ; le visage rond seulement si le client a mis son image. */
function agentEnScene(id: "a-pause" | "n-bienvenue", a: Agent): Pick<Modele, "visage" | "scene"> {
  if (a.image) return { visage: verifierUrl(a.image) };
  const s = SCENES[id]!;
  const m = a.mascotte ?? "nilo";
  return { scene: { ...s, fichier: m === "nilo" ? s.image : `${s.image}-${m}` } };
}

// ---------------------------------------------------------------------------------------------------------------------
// Le rendu HTML.

const attr = (s: string) => echapper(s);

/** La mise en page d'une mascotte en coin : ordinateur (titre centré) et téléphone (titre à droite, coupé à la main). */
interface Coin {
  s: Scene & { fichier: string };
  cote: number; // la cellule de la mascotte (gauche + largeur)
  droite: number; // la cellule vide à droite, de même largeur sauf ajustement de quelques pixels
  titreMax: number;
  decalage: number; // le titre descend au milieu de son titre_min, sur ordinateur
  apresOrdi: number; // l'écart qui suit la rangée du titre, sur ordinateur
  apresTel: number;
  largeurTel: number;
  hautTel: number;
  gaucheTel: number;
  /** Le haut du titre du téléphone sous le bord de la carte (36 px) : ses yeux. */
  pt: number;
  lignesTel: string[];
  /** La largeur pour laquelle ces lignes sont coupées. */
  dispoTel: number;
  /**
   * Sous 360 px : les lignes du titre, coupées pour une carte de 280 px, leur taille (20 px, moins quand un groupe insécable
   * ne tiendrait pas à côté de la mascotte), leur interligne, l'écart qui suit, et l'écran sous lequel ce titre remplace
   * celui du téléphone (359 px, ou 389 px quand le groupe insécable dépasse la largeur du titre du téléphone).
   */
  lignesEtroit: string[];
  dispoEtroit: number;
  apresEtroit: number;
  tailleEtroite: number;
  ligneEtroite: number;
  basculeEtroit: number;
  /** Entre 360 et 389 px, la taille, l'interligne et l'écart du titre étroit, quand il bascule dès 389 px. */
  bande?: { taille: number; ligne: number; apres: number };
}

function coin(s: Scene & { fichier: string }, titre: string, recapSuit: boolean): Coin {
  const cote = s.gauche + s.largeur;
  const titreMax = s.titreMax ?? TITRE_MAX;
  // Ordinateur : la cellule du titre est la carte moins deux fois la mascotte. Un titre qui tient sur une ligne dans la
  // maquette mais déborde de quelques pixels ici rogne la cellule vide de droite (décalage de 8 px au plus).
  let centre = COLONNE - 2 * cote;
  let droite = cote;
  const une = largeurTitre(francais(titre)) + 2;
  if (une > centre && une - centre <= 16 && une <= titreMax) {
    droite = cote - Math.ceil(une - centre);
    centre = COLONNE - cote - droite;
  }
  const lignesOrdi = couperTitre(titre, Math.min(centre, titreMax)).length;
  const marge = ECART + (recapSuit ? 14 : 0);
  const hautTitre = Math.max(lignesOrdi * LIGNE_TITRE, s.titreMin ?? 0);
  // Le titre est centré en hauteur dans son titre_min (align-items: center de la maquette).
  const decalage = Math.round((hautTitre - lignesOrdi * LIGNE_TITRE) / 2);
  const apresOrdi = Math.max(0, PAD_HAUT + hautTitre + marge - Math.max(10 + s.hauteur, PAD_HAUT + decalage + lignesOrdi * LIGNE_TITRE));
  // Téléphone (maquette v43 et v55) : mascotte à 80 %, titre à 10 px d'elle, première ligne à la hauteur des yeux.
  const largeurTel = Math.round(s.largeur * 0.8);
  const hautTel = Math.round(largeurTel * (s.hauteur / s.largeur));
  const gaucheTel = Math.max(0, Math.round(10 - largeurTel * 0.1));
  const pt = Math.max(0, Math.round(10 + hautTel * 0.3 - 36 - 14));
  const mh = Math.max(0, Math.round(10 + hautTel * 0.95 - 36));
  const dispoTel = dispoTelephone(s);
  const lignesTel = couperTitre(titre, dispoTel);
  const blocTel = pt + lignesTel.length * LIGNE_TITRE;
  const apresTel = Math.max(0, PAD_HAUT + Math.max(mh, blocTel) + marge - Math.max(10 + hautTel, PAD_HAUT + blocTel));
  // Sous 360 px : même mascotte, même place du titre, carte de 280 px et titre en 20 px. La coupure se calcule en unités
  // du titre de 24 px (les chasses de la table), la largeur ramenée à cette taille.
  const dispoEtroit = dispoTelephone(s, CARTE_MINI);
  // Un groupe insécable plus large que la place à côté de la mascotte (« 200 conversations ») ne se coupe pas : le titre
  // étroit prend la taille qui le fait tenir. La place réelle va de la mascotte au bord de la carte, moins 8 px (mesuré à
  // 320 px : 153 px pour e-filleul, 156 px pour e-parrain), et il prend le relais sous 390 px (la largeur de la maquette) :
  // plus étroit, celui du téléphone élargirait la carte (8 px de défilement mesurés à 375 px).
  const groupeMax = Math.max(...francais(titre).split(" ").filter(Boolean).map(largeurTitre));
  const dispoReel = (carte: number) => carte - (s.gauche + largeurTel) - 8;
  const serre = groupeMax > (dispoEtroit * 24) / TITRE_ETROIT;
  const tailleEtroite = serre ? Math.min(TITRE_ETROIT, Math.floor((24 * dispoReel(CARTE_MINI)) / groupeMax)) : TITRE_ETROIT;
  const ligneEtroite = Math.round((tailleEtroite * LIGNE_ETROITE) / TITRE_ETROIT);
  const lignesEtroit = serre ? couperTitre(titre, (dispoReel(CARTE_MINI) * 24) / tailleEtroite) : couperTitre(titre, (dispoEtroit * 24) / TITRE_ETROIT);
  const basculeEtroit = groupeMax > dispoTel ? CARTE_TELEPHONE + 40 - 1 : ECRAN_ETROIT;
  const apres = (lignes: number, ligne: number) => {
    const bloc = pt + lignes * ligne;
    return Math.max(0, PAD_HAUT + Math.max(mh, bloc) + marge - Math.max(10 + hautTel, PAD_HAUT + bloc));
  };
  const apresEtroit = apres(lignesEtroit.length, ligneEtroite);
  // Entre 360 et 389 px, le même titre étroit en plus grand : la taille qui fait tenir le groupe à 360 px (21 px pour
  // « 200 conversations »), tant que ses lignes sont les mêmes qu'en dessous ; sous 360 px, il redescend à tailleEtroite.
  let bande: { taille: number; ligne: number; apres: number } | undefined;
  if (basculeEtroit > ECRAN_ETROIT) {
    // 6 px de marge : à 360 px, la cellule du titre est un peu plus étroite que ce calcul (3 px de défilement mesurés sans).
    const place = dispoReel(ECRAN_ETROIT + 1 - 40) - 6;
    const taille = Math.min(24, Math.floor((24 * place) / groupeMax));
    const lignes = couperTitre(titre, (place * 24) / taille);
    const ligne = Math.round((taille * LIGNE_ETROITE) / TITRE_ETROIT);
    if (taille > tailleEtroite && lignes.join("|") === lignesEtroit.join("|")) bande = { taille, ligne, apres: apres(lignes.length, ligne) };
  }
  return { s, cote, droite, titreMax, decalage, apresOrdi, apresTel, largeurTel, hautTel, gaucheTel, pt, lignesTel, dispoTel, lignesEtroit, dispoEtroit, apresEtroit, tailleEtroite, ligneEtroite, basculeEtroit, bande };
}

/** La largeur disponible pour le titre du téléphone (exposée pour les essais). */
export function largeurTitreTelephone(id: IdCourriel): number | undefined {
  const s = SCENES[id];
  return s ? dispoTelephone(s) : undefined;
}

/**
 * La largeur du titre du téléphone, comme la maquette la donne au navigateur (gen.py, --pl) : la carte moins ses 32 px de
 * droite, moins le début du titre (gauche + 90 % de la mascotte réduite + 10 px), et jamais plus que titre_max.
 */
function dispoTelephone(s: Scene, carte = CARTE_TELEPHONE): number {
  const largeurTel = Math.round(s.largeur * 0.8);
  const debut = PAD_X + Math.max(0, Math.round(s.gauche + largeurTel * 0.9 + 10 - PAD_X));
  return Math.min(s.titreMax ?? TITRE_MAX, carte - PAD_X - debut);
}

function styleTitre(): string {
  return `margin:0;font-family:${POPPINS};font-weight:500;font-size:24px;line-height:${LIGNE_TITRE}px;letter-spacing:-0.6px;`;
}

/**
 * Les contours d'un point d'écran (Julien, liserés très fins). En ligne, une bordure d'un pixel : Gmail, Outlook pour
 * Windows et Yahoo ignorent box-shadow, ils la gardent (Julien, 02.12.2026 : « garde la bordure dans Gmail »). Ailleurs,
 * cette feuille la remplace par une ombre de 0,5 px, qui fait un seul point d'écran. Elle passe par des sélecteurs
 * d'attribut, que ces messageries ne lisent pas, dans un bloc à part pour qu'un refus n'emporte rien d'autre.
 */
function ombresFines(j: Jetons): string {
  return (
    `[data-m="carte"]{border:0!important;box-shadow:0 0 0 0.5px ${j.traitFond}!important;}` +
    `[data-m="trait"]{border-left:0!important;box-shadow:inset 0.5px 0 0 ${j.trait}!important;}` +
    `[data-m="trait-champ"]{border-top:0!important;box-shadow:inset 0 0.5px 0 ${j.traitChamp}!important;}`
  );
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
    `.m-carte{background-color:${g.carte}!important;border-color:${g.traitFond}!important;box-shadow:0 0 0 0.5px ${g.traitFond}!important;}` +
    `.m-champ{background-color:${g.champ}!important;}` +
    `.m-bleu{background-color:${g.bleu}!important;}` +
    `.m-encre{color:${g.encre}!important;}` +
    `.m-doux{color:${g.doux}!important;}` +
    `.m-faible{color:${g.faible}!important;}` +
    `.m-lien{color:${g.lien}!important;}` +
    `.m-barre{color:${g.barre}!important;}` +
    `.m-trait{border-left-color:${g.trait}!important;box-shadow:inset 0.5px 0 0 ${g.trait}!important;}` +
    `.m-trait-champ{border-top-color:${g.traitChamp}!important;box-shadow:inset 0 0.5px 0 ${g.traitChamp}!important;}` +
    `.m-img-clair{display:none!important;}` +
    `.m-img-sombre{display:block!important;max-height:none!important;overflow:visible!important;}` +
    `}`
  );
}

function html(m: Modele, theme: Theme, images: string, polices: string, annee: number): { html: string; coin?: Coin } {
  const palette: Palette = theme === "sombre" ? "sombre" : "clair";
  const j = JETONS[palette];
  const systeme = theme === "systeme";
  const recapSuit = !!m.details?.length && !m.jauge;
  const c = m.scene ? coin(m.scene, m.titre, recapSuit) : undefined;
  const texte = `font-family:${FIGTREE};`;
  const classes = (...c: string[]) => (c.filter(Boolean).length ? ` class="${c.filter(Boolean).join(" ")}"` : "");

  /**
   * Une image opaque (logo, mascotte) : celle du thème ; en « systeme », les deux, celle du Graphite masquée par défaut
   * (Gmail et les messageries sans prefers-color-scheme ne montrent que le clair, sans trou ni doublon).
   */
  const imageOpaque = (fichier: (t: Palette) => string, classe: string, w: number, h: number, alt: string) => {
    const balise = (t: Palette, cache: boolean) =>
      `<img${classes(classe, systeme ? `m-img-${t}` : "")} src="${attr(fichier(t))}" width="${w}" height="${h}" alt="${alt}" style="display:${cache ? "none" : "block"};width:${w}px;height:${h}px;border:0;outline:none;text-decoration:none;${cache ? "max-height:0;overflow:hidden;mso-hide:all;" : ""}">`;
    // Word (Outlook pour Windows) ne lit pas display:none sur une image : la version cachée lui est retirée.
    return systeme ? balise("clair", false) + `<!--[if !mso]><!-->${balise("sombre", true)}<!--<![endif]-->` : balise(palette, false);
  };

  // Les blocs de la carte, dans l'ordre de la maquette : titre, jauge, récapitulatif, texte, code, bulle, demande, note, bouton.
  const blocs: { html: string; haut: number; classe?: string; brut?: boolean }[] = [];

  if (c) {
    const s = c.s;
    // Sans feuille de style (messageries qui ignorent @media), le téléphone garde la mise en page de l'ordinateur : une
    // largeur minimale empêche alors le titre de tomber à un mot par ligne (la cellule vide de droite cède la place).
    const mini = Math.max(0, Math.min(200, CARTE_ETROITE - c.cote - 16));
    const titreOrdi = `<h1 class="m-t-ordi m-encre" style="${styleTitre()}color:${j.encre};min-width:${mini}px;max-width:${c.titreMax}px;margin:0 auto;text-align:center;text-wrap:balance;">${T(m.titre)}</h1>`;
    const titreTel =
      `<div class="m-t-tel" style="display:none;max-height:0;overflow:hidden;mso-hide:all;">` +
      `<table role="presentation" align="left" cellpadding="0" cellspacing="0" border="0"><tr><td class="m-t-lignes m-encre" style="${styleTitre()}color:${j.encre};text-align:center;">` +
      c.lignesTel.map((l) => echapper(l)).join("<br>") +
      `</td></tr></table></div>` +
      // Sous 360 px, une troisième coupure : toujours collée à la mascotte, aussi large que sa ligne la plus longue.
      `<div class="m-t-etroit" style="display:none;max-height:0;overflow:hidden;mso-hide:all;">` +
      `<table role="presentation" align="left" cellpadding="0" cellspacing="0" border="0"><tr><td class="m-t-etroit-l m-encre" style="${styleTitre()}font-size:${(c.bande ?? { taille: c.tailleEtroite }).taille}px;line-height:${(c.bande ?? { ligne: c.ligneEtroite }).ligne}px;letter-spacing:-0.5px;color:${j.encre};text-align:center;">` +
      c.lignesEtroit.map((l) => echapper(l)).join("<br>") +
      `</td></tr></table></div>`;
    blocs.push({
      brut: true,
      haut: 0,
      html:
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>` +
        `<td class="m-coin-g" valign="top" width="${s.largeur}" style="width:${s.largeur}px;padding:10px 0 0 ${s.gauche}px;">` +
        imageOpaque((t) => `${images}/${s.fichier}-${t}.png`, "m-coin-img", s.largeur, s.hauteur, "") +
        `</td>` +
        `<td class="m-coin-t" valign="top" align="center" style="padding:${PAD_HAUT + c.decalage}px 0 0;">${titreOrdi}${titreTel}</td>` +
        `<td class="m-coin-d" width="${c.droite}" style="width:${c.droite}px;font-size:0;line-height:0;">&nbsp;</td>` +
        `</tr></table>`,
    });
  } else if (m.visage) {
    // Visage et titre côte à côte, centrés ensemble ; un titre trop long pour la carte passe sur deux lignes.
    blocs.push({
      haut: PAD_HAUT,
      html:
        `<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto;"><tr>` +
        `<td valign="middle" width="44" style="width:44px;padding-right:12px;"><img class="m-champ" src="${attr(m.visage)}" width="44" height="44" alt="" style="display:block;width:44px;height:44px;border:0;border-radius:50%;background-color:${j.champ};"></td>` +
        `<td valign="middle"><h1 class="m-encre" style="${styleTitre()}color:${j.encre};max-width:${TITRE_MAX}px;text-align:center;text-wrap:balance;">${T(m.titre)}</h1></td>` +
        `</tr></table>`,
    });
  } else {
    blocs.push({ haut: PAD_HAUT, html: `<h1 class="m-encre" style="${styleTitre()}color:${j.encre};max-width:${TITRE_MAX}px;margin:0 auto;text-align:center;text-wrap:balance;">${T(m.titre)}</h1>` });
  }

  // L'écart du premier bloc après une mascotte en coin est calculé (rangée du titre, hauteur de la mascotte, titre_min).
  let premier = true;
  const pousser = (h: string, recap = false) => {
    const haut = c && premier ? c.apresOrdi : ECART + (recap && m.scene ? 14 : 0);
    blocs.push({ html: h, haut, classe: c && premier ? "m-apres" : undefined });
    premier = false;
  };

  if (m.jauge) {
    const [p, legende] = m.jauge;
    const plein = (largeur: string) =>
      `<td class="m-bleu"${largeur ? ` width="${largeur}"` : ""} bgcolor="${j.bleu}" style="${largeur ? `width:${largeur};` : ""}height:8px;background-color:${j.bleu};border-radius:99px;font-size:0;line-height:0;">&nbsp;</td>`;
    const piste = p <= 0 ? `<td style="height:8px;font-size:0;line-height:0;">&nbsp;</td>` : p >= 100 ? plein("") : `${plein(`${p}%`)}<td style="font-size:0;line-height:0;">&nbsp;</td>`;
    pousser(
      `<table class="m-champ" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${j.champ}" style="width:100%;background-color:${j.champ};border-radius:99px;border-collapse:separate;"><tr>${piste}</tr></table>` +
        `<div class="m-doux" style="${texte}padding-top:8px;font-size:13px;line-height:19px;color:${j.doux};text-align:center;">${T(legende)}</div>`,
    );
  }

  if (m.details?.length) {
    // Le trait entre deux colonnes : une bordure d'un pixel en ligne, que Gmail, Outlook pour Windows et Yahoo gardent
    // (ils ignorent box-shadow) ; ailleurs, ombresFines la remplace par une ombre intérieure de 0,5 px, un point d'écran.
    const cellule = ([l, v]: [string, string], large: boolean, trait: boolean, haut: number) =>
      `<td${trait ? ` class="m-trait" data-m="trait"` : ""} valign="top" align="center"${large ? ` colspan="2"` : ` width="50%"`} style="${large ? "" : "width:50%;"}padding:${4 + haut}px 8px 4px;text-align:center;${trait ? `border-left:1px solid ${j.trait};` : ""}">` +
      `<div class="m-faible" style="${texte}font-size:13px;line-height:18px;color:${j.faible};overflow-wrap:anywhere;">${T(l)}</div>` +
      `<div class="m-encre" style="padding-top:4px;font-family:${POPPINS};font-weight:500;font-size:17px;line-height:24px;color:${j.encre};overflow-wrap:anywhere;word-break:break-word;">${T(v).replace(/@/g, "@<wbr>")}</div></td>`;
    let lignes = "";
    for (let k = 0; k < m.details.length; k += 2) {
      const duo = m.details.slice(k, k + 2);
      const haut = k ? 10 : 0; // tr + tr td : 14 px au lieu de 4
      lignes += duo.length === 2 ? `<tr>${cellule(duo[0], false, false, haut)}${cellule(duo[1], false, true, haut)}</tr>` : `<tr>${cellule(duo[0], true, false, haut)}</tr>`;
    }
    pousser(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;table-layout:fixed;border-collapse:separate;border-spacing:0;">${lignes}</table>`, true);
  }

  for (const p of m.corps ?? []) {
    pousser(`<div class="m-doux" style="${texte}max-width:400px;margin:0 auto;font-size:15px;line-height:24px;color:${j.doux};text-align:center;text-wrap:balance;">${T(p)}</div>`);
  }

  if (m.code) {
    pousser(
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;"><tr><td class="m-champ m-encre" align="center" bgcolor="${j.champ}" style="background-color:${j.champ};border-radius:14px;padding:16px 0 16px 0.28em;font-family:${POPPINS};font-weight:500;font-size:30px;line-height:45px;letter-spacing:0.28em;font-variant-numeric:tabular-nums;color:${j.encre};text-align:center;">${echapper(m.code)}</td></tr></table>`,
    );
  }

  if (m.parrainCode) {
    const [l, v] = m.parrainCode;
    pousser(
      `<div class="m-faible" style="${texte}font-size:13px;line-height:19px;color:${j.faible};text-align:center;padding-bottom:8px;">${T(l)}</div>` +
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;"><tr><td class="m-champ m-encre" align="center" bgcolor="${j.champ}" style="background-color:${j.champ};border-radius:14px;padding:14px 0 14px 0.1em;font-family:${POPPINS};font-weight:500;font-size:24px;line-height:36px;letter-spacing:0.1em;color:${j.encre};text-align:center;">${T(v)}</td></tr></table>`,
    );
  }

  if (m.bulle) {
    pousser(
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;"><tr><td bgcolor="${m.bulle.couleur}" style="background-color:${m.bulle.couleur};border-radius:18px 18px 18px 6px;padding:12px 16px;${texte}font-size:15px;line-height:22px;color:#ffffff;">${T(m.bulle.texte)}</td></tr></table>`,
    );
  }

  if (m.demande) {
    // Les lignes de la maquette (.details td) : 14 px, interligne 1,5, 9 px dessus et dessous, un trait d'un point d'écran
    // (bordure d'un pixel pour Gmail, ombre de 0,5 px ailleurs, comme le récapitulatif).
    const trait = (i: number) => (i ? `border-top:1px solid ${j.traitChamp};` : "");
    const lignes = m.demande.lignes
      .map(
        ([a, v], i) =>
          `<tr><td${i ? ` class="m-trait-champ m-faible" data-m="trait-champ"` : ` class="m-faible"`} width="38%" style="width:38%;padding:9px 0;${trait(i)}${texte}font-size:14px;line-height:21px;color:${j.faible};">${T(a)}</td>` +
          `<td${i ? ` class="m-trait-champ m-encre" data-m="trait-champ"` : ` class="m-encre"`} align="right" style="padding:9px 0;${trait(i)}${texte}font-size:14px;line-height:21px;font-weight:500;color:${j.encre};text-align:right;">${T(v)}</td></tr>`,
      )
      .join("");
    pousser(
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;"><tr><td class="m-champ" bgcolor="${j.champ}" style="background-color:${j.champ};border-radius:14px;padding:14px 16px 6px;">` +
        `<div class="m-encre" style="${texte}font-size:14px;line-height:21px;font-weight:700;color:${j.encre};padding-bottom:4px;">${T(m.demande.titre)}</div>` +
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;border-spacing:0;">${lignes}</table></td></tr></table>`,
    );
  }

  if (m.note) {
    pousser(`<div class="m-faible" style="${texte}max-width:400px;margin:0 auto;font-size:13px;line-height:21px;color:${j.faible};text-align:center;text-wrap:balance;">${T(m.note)}</div>`);
  }

  if (m.bouton) {
    // Bouton à droite, lien discret à gauche (règle « boutons à droite »). Le bouton est un lien dans une cellule pleine :
    // il se voit et se clique même sans styles (Outlook garde la cellule, les autres le lien rembourré).
    // Le bouton reste une pilule d'une ligne (36 px) ; sur une carte étroite, c'est le lien qui passe sur deux lignes
    // (maquette v55 à 390 px). Sur ordinateur, la place suffit aux deux.
    const lien = m.lien ? `<a class="m-lien" href="${attr(m.lien.url)}" style="font-family:${POPPINS};font-weight:500;font-size:14px;line-height:21px;color:${j.lien};text-decoration:none;">${T(m.lien.texte)}</a>` : "";
    const bouton =
      `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;margin-left:auto;"><tr>` +
      `<td class="m-bleu" align="center" bgcolor="${j.bleu}" style="background-color:${j.bleu};border-radius:999px;mso-padding-alt:9px 14px;">` +
      `<a class="m-bouton" href="${attr(m.bouton.url)}" style="display:inline-block;padding:9px 14px;font-family:${POPPINS};font-weight:500;font-size:14px;line-height:18px;color:#ffffff;text-decoration:none;text-align:center;white-space:nowrap;border-radius:999px;">${T(m.bouton.texte)}</a>` +
      `</td></tr></table>`;
    pousser(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td class="m-lien-td" align="left" valign="middle" style="${lien ? "padding-right:12px;" : ""}">${lien}</td><td align="right" valign="middle" style="white-space:nowrap;">${bouton}</td></tr></table>`);
    blocs[blocs.length - 1].haut += 12;
  }

  const carte = blocs
    .map((b, i) => {
      const bas = i === blocs.length - 1 ? PAD_BAS : 0;
      const pad = b.brut ? `padding:0 0 ${bas}px;` : `padding:${b.haut}px ${PAD_X}px ${bas}px;`;
      return `<tr><td${classes(b.classe ?? "", b.brut ? "" : "m-pad")}${b.brut ? "" : ` align="center"`} style="${pad}">${b.html}</td></tr>`;
    })
    .join("\n");

  const aide = m.aide
    ? `<div class="m-doux" style="padding-bottom:14px;color:${j.doux};">${T("Besoin d'aide ?")} <a class="m-lien" href="mailto:${SUPPORT}" style="color:${j.lien};font-weight:500;text-decoration:none;">${SUPPORT}</a></div>`
    : "";
  const pied =
    `${aide}<div>${T(ADRESSE_POSTALE)}</div>` +
    `<div style="padding-top:4px;">© ${annee} MEGGA Inc.<span class="m-barre" style="color:${j.barre};padding:0 10px;">|</span>Tous droits réservés</div>`;

  const accroche = m.intro
    ? `<tr><td align="left" style="padding-top:14px;"><div class="m-doux" style="${texte}max-width:56%;font-size:16px;line-height:22px;color:${j.doux};text-align:left;">${T(m.intro)}</div></td></tr>`
    : "";

  // « clair only » et « dark only » : les messageries qui respectent color-scheme ne recolorent pas ; « systeme » annonce
  // les deux, et suit l'appareil. Trois blocs <style> : une messagerie qui en rejette un (Gmail jette un bloc entier quand
  // une règle lui déplaît) garde les autres ; la mise en page du téléphone ne dépend ni des polices ni du sombre.
  const schema = systeme ? "light dark" : `${palette === "sombre" ? "dark" : "light"} only`;
  const tel = c
    ? `@media only screen and (max-width:${ECRAN_TELEPHONE}px){` +
      `.m-coin-g{width:${c.largeurTel}px!important;}` +
      `.m-coin-img{width:${c.largeurTel}px!important;height:${c.hautTel}px!important;}` +
      `.m-coin-t{padding:${PAD_HAUT + c.pt}px 12px 0 ${c.gaucheTel}px!important;text-align:left!important;}` +
      `.m-coin-d{display:none!important;width:0!important;}` +
      `.m-t-ordi{display:none!important;}` +
      `.m-t-tel{display:block!important;max-height:none!important;overflow:visible!important;}` +
      `.m-apres{padding-top:${c.apresTel}px!important;}` +
      `}`
    : "";
  // Sous 360 px d'écran (iPhone SE de première génération, petits Android) : la carte ne doit jamais dépasser l'écran.
  // Marge intérieure de 20 px, lien et bouton rapprochés (8 px), bouton à 10 px de côté ; le titre à côté de la mascotte
  // prend sa troisième coupure, en 20 px.
  // Le titre étroit remplace celui du téléphone sous 360 px, ou sous 390 px quand un groupe insécable ne tiendrait pas.
  // Ce bloc vient avant celui des 360 px : sous 360 px, l'écart et la taille de ce dernier l'emportent.
  const etroit =
    (c
      ? `@media only screen and (max-width:${c.basculeEtroit}px){` +
        `.m-t-tel{display:none!important;}` +
        `.m-t-etroit{display:block!important;max-height:none!important;overflow:visible!important;}` +
        `.m-apres{padding-top:${(c.bande ?? { apres: c.apresEtroit }).apres}px!important;}` +
        `}`
      : "") +
    `@media only screen and (max-width:${ECRAN_ETROIT}px){` +
    `.m-pad{padding-left:${PAD_X_ETROIT}px!important;padding-right:${PAD_X_ETROIT}px!important;}` +
    `.m-lien-td{padding-right:8px!important;}` +
    `.m-bouton{padding-left:10px!important;padding-right:10px!important;}` +
    (c
      ? `.m-coin-t{padding-right:8px!important;}` +
        (c.bande ? `.m-t-etroit-l{font-size:${c.tailleEtroite}px!important;line-height:${c.ligneEtroite}px!important;}.m-apres{padding-top:${c.apresEtroit}px!important;}` : "")
      : "") +
    `}`;

  const preheader = echapper(uneLigneSeule(francais(m.apercu))) + "&#847;&zwnj;&nbsp;".repeat(60);

  return {
    coin: c,
    html: `<!DOCTYPE html>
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
body{margin:0!important;padding:0!important;width:100%!important;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;}
img{border:0;outline:none;text-decoration:none;-ms-interpolation-mode:bicubic;}
a{text-decoration:none;}
${tel}
${etroit}
</style>
<style>
@font-face{font-family:"Poppins";font-style:normal;font-weight:500;src:url(${attr(polices)}/poppins-500.woff2) format("woff2");}
@font-face{font-family:"Figtree";font-style:normal;font-weight:300 900;src:url(${attr(images)}/figtree-latin.woff2) format("woff2");unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD;}
@font-face{font-family:"Figtree";font-style:normal;font-weight:300 900;src:url(${attr(images)}/figtree-latin-ext.woff2) format("woff2");unicode-range:U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF;}
</style>
<style>
${ombresFines(j)}
</style>
${systeme ? `<style>\n${sombreSysteme()}\n</style>\n` : ""}</head>
<body class="m-fond m-encre" bgcolor="${j.fond}" style="margin:0;padding:0;background-color:${j.fond};color:${j.encre};">
<div class="m-fond-c" style="display:none;max-height:0;max-width:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${j.fond};opacity:0;">${preheader}</div>
<table class="m-fond" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${j.fond}" style="width:100%;background-color:${j.fond};">
<tr><td align="center" style="padding:48px 20px 40px;">
<!--[if mso]><table role="presentation" width="${COLONNE}" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:${COLONNE}px;margin:0 auto;">
<tr><td align="left" style="height:22px;font-size:0;line-height:0;" valign="top">${imageOpaque((t) => `${images}/logo-${t}.png`, "", 83, 18, "MEGGA")}</td></tr>
${accroche}
<tr><td style="padding-top:28px;">
<table class="m-carte" data-m="carte" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${j.carte}" style="width:100%;background-color:${j.carte};border:1px solid ${j.traitFond};border-radius:22px;border-collapse:separate;">
${carte}
</table>
</td></tr>
<tr><td class="m-faible" align="center" style="padding:26px 4px 0;${texte}font-size:12.5px;line-height:18px;color:${j.faible};text-align:center;">${pied}</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</body>
</html>`,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// La version texte.

function texteSeul(m: Modele, annee: number): string {
  const l: string[] = [];
  if (m.intro) l.push(m.intro, "");
  l.push(m.titre, "");
  if (m.jauge) l.push(m.jauge[1]);
  for (const [a, v] of m.details ?? []) l.push(`${a} : ${v}`);
  for (const p of m.corps ?? []) l.push(p);
  if (m.code) l.push(m.codeTexte ?? m.code);
  if (m.parrainCode) l.push(`${m.parrainCode[0]} : ${m.parrainCode[1]}`);
  if (m.bulle) l.push(m.bulle.texte);
  if (m.demande) l.push(m.demande.titre, ...m.demande.lignes.map(([a, v]) => `${a} : ${v}`));
  if (m.note) l.push(m.note);
  if (m.bouton || m.lien) l.push("");
  if (m.bouton) l.push(`${m.bouton.texte} : ${m.bouton.url.replace(/^mailto:/, "")}`);
  if (m.lien) l.push(`${m.lien.texte} : ${m.lien.url}`);
  l.push("");
  if (m.aide) l.push(`Besoin d'aide ? ${SUPPORT}`);
  l.push(ADRESSE_POSTALE, `© ${annee} MEGGA Inc. | Tous droits réservés`);
  return l.map(francais).join("\n");
}

// ---------------------------------------------------------------------------------------------------------------------

/** Rendre un e-mail : le sujet, le texte caché de la boîte de réception, le HTML et la version texte. */
export function rendreCourriel(d: DonneesCourriel, o: OptionsCourriel = {}): CourrielRendu {
  const images = (o.images ?? ADRESSE_IMAGES).replace(/\/+$/, "");
  const polices = (o.polices ?? ADRESSE_POLICES).replace(/\/+$/, "");
  const theme = o.theme ?? "clair";
  const annee = o.annee ?? new Date().getUTCFullYear();
  const m = modele(d, images);
  // La scène fixe de l'e-mail (Pause et Bienvenue la posent eux-mêmes, selon l'agent) ; jamais sur les e-mails interdits.
  if (!m.scene && !m.visage && SCENES[d.id] && d.id !== "a-pause" && d.id !== "n-bienvenue") m.scene = { ...SCENES[d.id]!, fichier: SCENES[d.id]!.image };
  if (SANS_MASCOTTE.test(d.id)) m.scene = undefined;
  return { sujet: uneLigneSeule(francais(m.sujet)), apercu: uneLigneSeule(francais(m.apercu)), html: html(m, theme, images, polices, annee).html, texte: texteSeul(m, annee) };
}

/** Les lignes du titre sur téléphone, pour un e-mail à mascotte en coin (sinon undefined). */
export function titreTelephone(d: DonneesCourriel): string[] | undefined {
  const m = modele(d, ADRESSE_IMAGES);
  const s = m.scene ?? (m.visage || SANS_MASCOTTE.test(d.id) ? undefined : SCENES[d.id]);
  if (!s) return undefined;
  return coin({ ...s, fichier: s.image }, m.titre, !!m.details?.length && !m.jauge).lignesTel;
}
