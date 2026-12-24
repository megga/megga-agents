// Le Markdown restreint d'un article (W11, choix de Julien du 12.12.2026) : le rédacteur écrit en Markdown, et ce code seul
// écrit le HTML qui part vers le champ `content` d'un brouillon WordPress. Un administrateur WordPress garde, avec son mot de
// passe d'application, le droit d'écrire du HTML brut : rien de ce que le rédacteur écrit ne doit donc devenir une balise.
//
// Permis : les titres (« # » et « ## » en h2, le titre de l'article étant déjà le h1 de la page ; « ### » et au-delà en h3),
// les paragraphes séparés par une ligne vide, les listes à puces (« - », « * ») et numérotées (« 1. »), le gras, l'italique,
// et les liens « [texte](https://…) » ou une adresse « https://… » seule, seulement si l'adresse est écrite telle quelle par
// le titulaire. Tout autre signe est du texte : « < », « > », « & », « " », « ' », « [ » et « ] » échappés partout. Un code
// court de WordPress (« [gallery] », « [/embed] ») fait refuser, dans chaque lecture du titre, du corps et de l'extrait :
// échappé, l'éditeur classique le réécrirait en clair dès que le titulaire retouche le brouillon. Pas de liste de signes
// permis (celle du commentaire de W9 refuserait un article ordinaire) : un lien que le titulaire n'a pas écrit, même
// déguisé, fait refuser tout l'article. Le texte simple (texteSimple) suit la même règle des liens, sans Markdown : l'objet
// et le message d'un document à signer. Fonctions pures : commun/ecritures.ts les applique aux champs qu'il contrôle.

import { enForme } from "./formes-unicode";

/**
 * Un texte reçu, en signes au plus : au-delà de ce qu'une rédaction écrit (16 000 jetons de sortie), il est refusé avant toute
 * lecture. Les arguments convertis ont leur propre borne, plus courte (ARGUMENTS_MAX, commun/ecritures.ts).
 */
export const ARTICLE_MAX = 100_000;
/** Un titre, en points de code au plus, une fois ses blancs repliés. */
export const TITRE_MAX = 300;

/**
 * Le motif d'un refus : un lien que le titulaire n'a pas écrit (ou une forme de lien que ce code n'écrit pas), rien à publier,
 * trop long, un code court de WordPress.
 */
export type MotifArticle = "lien" | "vide" | "long" | "code";
/**
 * Le HTML écrit, ou le refus avec sa raison. La raison n'est lue que par les essais : le sas ne garde que le motif et le
 * champ (src/titulaire/moteur.ts, executerOutil, REFUS_ECRITURE), et l'échec d'une étape ne la montre pas.
 */
export type ConversionArticle = Readonly<{ html: string }> | Readonly<{ refus: MotifArticle; raison: string }>;

const RAISONS: Readonly<Record<"article" | "titre", Readonly<Record<MotifArticle, string>>>> = {
  article: { lien: "article avec un lien que le titulaire n'a pas écrit", vide: "article vide", long: "article trop long", code: "article avec un code court" },
  titre: { lien: "titre avec un lien que le titulaire n'a pas écrit", vide: "titre vide", long: "titre trop long", code: "titre avec un code court" },
};
const refus = (de: "article" | "titre", motif: MotifArticle): ConversionArticle => ({ refus: motif, raison: RAISONS[de][motif] });

/** Les signes échappés partout, texte, titre, texte d'un lien et adresse. */
const ECHAPPES: Readonly<Record<string, string>> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "[": "&#91;", "]": "&#93;" };
const echapper = (t: string): string => t.replace(/[&<>"'[\]]/g, (c) => ECHAPPES[c]);

// --- Le texte nettoyé, et ses lectures ---

/** Les fins de ligne : \r\n, \r et les séparateurs que JavaScript ou un navigateur lisent comme tels deviennent \n. */
const FINS_DE_LIGNE = /\r\n?|[\u2028\u2029\u0085\u000B\u000C\u001C-\u001E]/gu;
/** Les caractères de contrôle : retirés, sauf \n ; une tabulation devient une espace. */
const CONTROLES = /\p{Cc}/gu;
/**
 * Les caractères invisibles (les mêmes que le commentaire de W9, commun/gestes.ts) : les formats (\p{Cf}, dont les marques
 * de sens d'écriture), les sélecteurs de variante et ceux du mongol. Aucune lecture ne les garde.
 */
const INVISIBLES = /[\p{Cf}\uFE00-\uFE0F\u{E0100}-\u{E01EF}\u180B-\u180F]/gu;
/**
 * Ceux que l'article écrit perd : tous, sauf le joint et l'anti-joint (U+200D, U+200C : le persan, les écritures indiennes,
 * les émojis composés) et les sélecteurs de présentation des émojis (U+FE0E, U+FE0F). Ceux-là ne réordonnent rien à l'écran,
 * et les lectures du contrôle les retirent : une adresse coupée par l'un d'eux reste lue entière.
 */
const INVISIBLES_RETIRES = /(?![\u200C\u200D\uFE0E\uFE0F])[\p{Cf}\uFE00-\uFE0F\u{E0100}-\u{E01EF}\u180B-\u180F]/gu;

/** Le texte que la conversion lit : en NFC, ses fins de ligne ramenées à \n, sans contrôles ni invisibles retirés. */
const nettoyer = (x: string): string =>
  enForme(x, "NFC")
    .replace(FINS_DE_LIGNE, "\n")
    .replace(CONTROLES, (c) => (c === "\n" ? "\n" : c === "\t" ? " " : ""))
    .replace(INVISIBLES_RETIRES, "");
/** La première lecture : le texte nettoyé, sans aucun invisible. */
const nue = (t: string): string => t.replace(INVISIBLES, "");
/**
 * Un texte sans aucun des invisibles d'INVISIBLES, joint et sélecteurs des émojis compris : pour la lecture d'une écriture
 * contrôlée (commun/ecritures.ts, ecritureLue), que jugent les règles et le filtre des données. Jamais pour le texte envoyé.
 */
export const sansInvisibles = nue;

/**
 * Les entités qu'un lecteur ou un outil décoderait : numériques, décimales ou hexadécimales, avec ou sans point-virgule,
 * autant de zéros en tête qu'on veut (comme le lit un navigateur), et nommées (avec leur point-virgule, sans casse) pour les
 * signes d'une adresse, d'un lien Markdown, d'un échappement, d'une emphase ou d'une fin de ligne. L'article n'en décode
 * aucune : son « & » est échappé, elles restent écrites telles quelles.
 */
const ENTITES = /&#(?:[xX]0*([0-9a-fA-F]{1,6})|0*(\d{1,7}));?|&([A-Za-z]{2,8});/gu;
const NOMMEES: Readonly<Record<string, string>> = {
  colon: ":", sol: "/", period: ".", lpar: "(", rpar: ")", lsqb: "[", rsqb: "]", lbrack: "[", rbrack: "]", bsol: "\\", ast: "*", midast: "*", lowbar: "_",
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", excl: "!", quest: "?", num: "#", commat: "@", percnt: "%", equals: "=", plus: "+", hyphen: "-", nbsp: "\u00A0",
  newline: "\n",
};
const decoder = (t: string): string =>
  t.replace(ENTITES, (x, hex: string | undefined, dec: string | undefined, nom: string | undefined) => {
    if (nom !== undefined) return Object.hasOwn(NOMMEES, nom.toLowerCase()) ? NOMMEES[nom.toLowerCase()] : x;
    const n = hex !== undefined ? parseInt(hex, 16) : Number(dec);
    return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : x;
  });
/**
 * La ponctuation de phrase en pleine chasse (« ， », « ； », « ！ », « ？ »), qui suit une adresse dans un texte chinois ou
 * japonais : une espace dans la seconde lecture, avant la NFKC, qui en ferait un signe d'adresse collé à elle.
 */
const PONCTUATION_PLEINE = /[\uFF01\uFF0C\uFF1B\uFF1F]/gu;
/**
 * La seconde lecture, faite pour voir un lien déguisé : jusqu'à ce qu'elle ne change plus (douze tours au plus), ses entités
 * décodées, en NFKC (« ｈｔｔｐｓ：／／ »), sans invisibles, sans « \ » (les échappements Markdown) ni « * » et « _ » (une
 * emphase posée dans une adresse).
 */
function profonde(x: string): string {
  let y = x;
  for (let k = 0; k < 12; k++) {
    const z = enForme(decoder(y).replace(PONCTUATION_PLEINE, " "), "NFKC").replace(INVISIBLES, "").replace(/[\\*_]/g, "");
    if (z === y) break;
    y = z;
  }
  return y;
}

// --- Les adresses ---

/**
 * Ce qui arrête une adresse : un blanc (espaces insécables comprises), un contrôle, un invisible, « < > " ' ` \ [ ] { } | ^ »,
 * une parenthèse fermante sans sa parenthèse ouvrante dans l'adresse, et tout signe de ponctuation ou symbole hors ASCII
 * (guillemets, « … », ponctuation chinoise, pleine chasse). Les lettres et chiffres de toute écriture en font partie.
 */
const HORS_ADRESSE = /[\s\p{Cc}\p{Cf}<>"'`\\[\]{}|^]/u;
const PONCTUATION = /[\p{P}\p{S}]/u;
function finAdresse(x: string, i: number): number {
  let j = i;
  let ouvertes = 0;
  while (j < x.length) {
    const c = String.fromCodePoint(x.codePointAt(j)!);
    if (HORS_ADRESSE.test(c) || (c.codePointAt(0)! > 0x7f && PONCTUATION.test(c))) break;
    if (c === "(") ouvertes++;
    else if (c === ")") {
      if (ouvertes === 0) break;
      ouvertes--;
    }
    j += c.length;
  }
  return j;
}
/** La ponctuation de fin de phrase qu'une adresse perd : « . , ; : ! ? * _ ~ », autant qu'il y en a. */
const FIN_DE_PHRASE = ".,;:!?*_~";
function couper(a: string): string {
  let e = a.length;
  while (e > 0 && FIN_DE_PHRASE.includes(a[e - 1])) e--;
  return a.slice(0, e);
}
/** Les signes d'un protocole, lus à reculons depuis « :// ». */
const PROTOCOLE = /[A-Za-z0-9+.-]/;
/**
 * Les adresses d'un texte : chaque « :// » (sans casse, quel que soit le protocole, même vide) et chaque « www. » hors d'une
 * adresse déjà lue, de son protocole jusqu'à finAdresse ; `complet` telle qu'écrite, `coupe` sans sa ponctuation de fin de
 * phrase. Un « www. » sans rien derrière (« Awww... ») n'en est pas une.
 */
function adresses(x: string): { complet: string; coupe: string }[] {
  const l: { complet: string; coupe: string }[] = [];
  let fin = 0;
  for (const m of x.matchAll(/:\/\/|www\./giu)) {
    const i = m.index;
    if (i < fin) continue;
    let debut = i;
    if (m[0] === "://") while (debut > fin && PROTOCOLE.test(x[debut - 1])) debut--;
    const f = finAdresse(x, i + m[0].length);
    const complet = x.slice(debut, f);
    const coupe = couper(complet);
    fin = f;
    if (m[0] !== "://" && coupe.length <= 4) continue;
    l.push({ complet, coupe });
  }
  return l;
}
/** Une adresse qu'un lien de l'article peut porter : http ou https, rien d'autre. */
const HTTP = /^https?:\/\//i;
/**
 * Une lecture dont chaque lien est permis : chaque adresse (sans sa ponctuation de fin de phrase) écrite telle quelle par le
 * titulaire dans la même lecture de sa demande ; et chaque « ]( » suivi d'une adresse http ou https qu'il a écrite, puis
 * de « ) », sans rien d'autre (ni espace, ni « < », ni titre).
 */
function liensPermis(x: string, permises: ReadonlySet<string>): boolean {
  if (!adresses(x).every((a) => permises.has(a.coupe))) return false;
  for (let i = x.indexOf("]("); i !== -1; i = x.indexOf("](", i + 2)) {
    const f = finAdresse(x, i + 2);
    const a = x.slice(i + 2, f);
    if (x[f] !== ")" || !HTTP.test(a) || !permises.has(a)) return false;
  }
  return true;
}
/** Les textes du titulaire : une chaîne, ou chaque chaîne d'une liste ; rien d'autre. */
const textesDe = (x: unknown): string[] => (typeof x === "string" ? [x] : Array.isArray(x) ? x.filter((v): v is string => typeof v === "string") : []);
/**
 * Les adresses écrites par le titulaire, dans chacune des deux lectures (nue, profonde) de ses textes : telles qu'écrites et
 * sans leur ponctuation de fin de phrase. Jamais une partie d'une adresse d'un de ces textes (« https://exemple.ch » dans
 * « https://exemple.ch/offre »), ni une adresse écrite dans une autre (« ?r=https://… »). Pour un workflow, ces textes sont
 * les champs de l'entrée qu'il a écrits exactement (src/titulaire/workflows.ts, tapeExact) : un champ dont le bord droit
 * coupe une adresse de sa demande n'en est pas un, ni un champ qui commence par une adresse e-mail ou un lien collé à gauche
 * à un signe d'adresse (« jean+client@exemple.ch », « …?to=https://exemple.ch/offre »).
 */
function permisesPar(titulaire: unknown): [Set<string>, Set<string>] {
  const lectures: [Set<string>, Set<string>] = [new Set(), new Set()];
  for (const s of textesDe(titulaire)) {
    const n = nue(nettoyer(s));
    for (const [k, x] of [n, profonde(n)].entries()) for (const a of adresses(x)) lectures[k].add(a.complet).add(a.coupe);
  }
  return lectures;
}
/** Un texte dont les deux lectures ne portent que des liens permis. */
const lectureSure = (x: string, [nues, profondes]: readonly [ReadonlySet<string>, ReadonlySet<string>]): boolean => {
  const n = nue(x);
  return liensPermis(n, nues) && liensPermis(profonde(n), profondes);
};

// --- Les codes courts de WordPress ---

/**
 * Un code court de WordPress, ouvrant ou fermant : « [ » ou « [/ » suivi d'un signe qu'un nom de code court peut porter,
 * c'est-à-dire tout sauf un blanc, « ] », « [ », « < », « > », « & », « / », « = » et un contrôle (« [gallery] »,
 * « [/embed] », « [3d-flip-book id="1"] », « [$x] », un émoji en tête). Restent permis entre crochets : un nombre entier
 * (« [1] », « [2025] »), une liste de nombres entiers séparés par des virgules et des blancs (« [1, 2] », « [1,2,3] ») et
 * une coupe (« […] », « [...] ») ; « [ » seul, ou suivi d'une espace, n'en est pas un.
 */
const CODE_COURT = /\[(?:\/(?=[^\s\][<>&/=\p{Cc}])|(?=[^\s\][<>&/=\p{Cc}])(?!(?:\d+(?:\s*,\s*\d+)*|…|\.\.\.)\]))/u;
/**
 * L'ouverture d'un lien Markdown, lue dans le texte écrit : un « [ » dont le « ] » suivant, sans autre crochet entre eux, est
 * collé à « ( ». La conversion le lit comme un lien (ou refuse son adresse) ; son texte est contrôlé dans le texte affiché.
 */
const OUVERTURE_LIEN = /\[(?=[^[\]]*\]\()/gu;
/**
 * Une lecture qui porte un code court. `ecrit` : le texte tel que le rédacteur l'a écrit, où l'ouverture d'un lien Markdown
 * n'en est pas un ; le texte affiché et un titre n'ont aucun lien Markdown.
 */
const codeCourt = (x: string, ecrit: boolean): boolean => CODE_COURT.test(ecrit ? x.replace(OUVERTURE_LIEN, "") : x);
/** Un texte dont aucune des deux lectures ne porte de code court. */
const sansCodeCourt = (x: string, ecrit: boolean): boolean => {
  const n = nue(x);
  return !codeCourt(n, ecrit) && !codeCourt(profonde(n), ecrit);
};
/**
 * Un texte affiché (sans lien Markdown) dont l'une des deux lectures porte un code court, comme le sas le refuse dans un
 * titre ou un article : pour le second contrôle du Worker d'applications (commun/ecritures.ts, ecritureSure), sur le titre
 * ou l'article tel que la conversion l'écrit, ses balises ôtées et nos échappements défaits.
 */
export const porteUnCodeCourt = (texte: string): boolean => !sansCodeCourt(nettoyer(texte), false);

// --- Le texte d'un bloc : emphases et liens ---

/** Un lien refusé en cours de lecture : tout l'article l'est. */
class LienRefuse extends Error {}

/** Un nœud du texte d'un bloc, dans une liste doublement chaînée ; un délimiteur est aussi dans la pile des délimiteurs. */
interface Noeud {
  genre: "texte" | "delim" | "fort" | "accent" | "lien";
  /** Le texte ; pour un délimiteur, son signe (« * » ou « _ »). */
  texte: string;
  /** Un délimiteur : les signes qui restent, la longueur de départ, s'il peut ouvrir ou fermer, son rang. */
  nb: number;
  long: number;
  ouvre: boolean;
  ferme: boolean;
  rang: number;
  href: string;
  enfants: Liste | null;
  prec: Noeud | null;
  suiv: Noeud | null;
  dPrec: Noeud | null;
  dSuiv: Noeud | null;
}
interface Liste {
  premier: Noeud | null;
  dernier: Noeud | null;
}
const noeud = (genre: Noeud["genre"], champs: Partial<Noeud> = {}): Noeud => ({
  genre, texte: "", nb: 0, long: 0, ouvre: false, ferme: false, rang: 0, href: "", enfants: null, prec: null, suiv: null, dPrec: null, dSuiv: null, ...champs,
});
const liste = (): Liste => ({ premier: null, dernier: null });
function ajouter(l: Liste, n: Noeud): void {
  n.prec = l.dernier;
  n.suiv = null;
  if (l.dernier) l.dernier.suiv = n;
  else l.premier = n;
  l.dernier = n;
}
function retirer(l: Liste, n: Noeud): void {
  if (n.prec) n.prec.suiv = n.suiv;
  else l.premier = n.suiv;
  if (n.suiv) n.suiv.prec = n.prec;
  else l.dernier = n.prec;
}

/** La ponctuation ASCII qu'une barre oblique inverse échappe (CommonMark). */
const PONCTUATION_ASCII = /[!-/:-@[-`{-~]/;
const BLANC = /\s/u;
/** Le signe entier avant `i` et à `i` (une lettre hors du plan de base en prend deux) ; "" au bord du texte. */
const signeAvant = (s: string, i: number): string => {
  if (i <= 0) return "";
  const paire = i >= 2 && /[\uD800-\uDBFF]/.test(s[i - 2]) && /[\uDC00-\uDFFF]/.test(s[i - 1]);
  return String.fromCodePoint(s.codePointAt(paire ? i - 2 : i - 1)!);
};
const signeApres = (s: string, i: number): string => (i >= s.length ? "" : String.fromCodePoint(s.codePointAt(i)!));
const ponctuation = (c: string): boolean => c !== "" && PONCTUATION.test(c);
const blanc = (c: string): boolean => c === "" || BLANC.test(c);

/** Le contexte d'un bloc : les crochets appariés (ouvrant → fermant) et les adresses permises de la première lecture. */
interface Contexte {
  crochets: Map<number, number>;
  permises: ReadonlySet<string>;
}
/** Les crochets appariés d'un texte, hors des crochets échappés. */
function crochets(s: string): Map<number, number> {
  const m = new Map<number, number>();
  const pile: number[] = [];
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "\\" && i + 1 < s.length && PONCTUATION_ASCII.test(s[i + 1])) i++;
    else if (s[i] === "[") pile.push(i);
    else if (s[i] === "]" && pile.length) m.set(pile.pop()!, i);
  }
  return m;
}
/** Le début d'une adresse http ou https, lu à une position donnée. */
const DEBUT_HTTP = /https?:\/\//iy;

/**
 * Le texte d'un bloc, de `debut` à `fin`, en nœuds : les échappements Markdown, les délimiteurs d'emphase (règles de flanc de
 * CommonMark), les liens « [texte](adresse) » et les adresses seules. Dans le texte d'un lien (`dansLien`), ni lien ni
 * adresse : du texte. Une adresse ou un lien hors des adresses permises, ou une image, lève LienRefuse.
 */
function enLigne(s: string, debut: number, fin: number, ctx: Contexte, dansLien: boolean): Liste {
  const l = liste();
  const delims: Noeud[] = [];
  let tampon = "";
  const viderTampon = () => {
    if (tampon) ajouter(l, noeud("texte", { texte: tampon }));
    tampon = "";
  };
  // La position du dernier « ! » non échappé : suivi d'un lien, c'est une image, que la conversion n'écrit pas.
  let exclamation = -2;
  let i = debut;
  while (i < fin) {
    const c = s[i];
    if (c === "\\" && i + 1 < fin && PONCTUATION_ASCII.test(s[i + 1])) {
      tampon += s[i + 1];
      i += 2;
      continue;
    }
    if (c === "*" || c === "_") {
      let j = i;
      while (j < fin && s[j] === c) j++;
      const [av, ap] = [signeAvant(s, i), signeApres(s, j)];
      const gauche = !blanc(ap) && (!ponctuation(ap) || blanc(av) || ponctuation(av));
      const droite = !blanc(av) && (!ponctuation(av) || blanc(ap) || ponctuation(ap));
      viderTampon();
      const d = noeud("delim", {
        texte: c, nb: j - i, long: j - i, rang: delims.length,
        ouvre: c === "*" ? gauche : gauche && (!droite || ponctuation(av)),
        ferme: c === "*" ? droite : droite && (!gauche || ponctuation(ap)),
      });
      ajouter(l, d);
      delims.push(d);
      i = j;
      continue;
    }
    if (c === "[" && !dansLien) {
      const j = ctx.crochets.get(i);
      if (j !== undefined && j < fin && s[j + 1] === "(") {
        const f = finAdresse(s, j + 2);
        const a = s.slice(j + 2, f);
        if (exclamation === i - 1 || s[f] !== ")" || !HTTP.test(a) || !ctx.permises.has(a)) throw new LienRefuse();
        viderTampon();
        const texte = enLigne(s, i + 1, j, ctx, true);
        // Sans texte affiché, le lien porte son adresse : jamais un lien invisible.
        ajouter(l, noeud("lien", { href: a, enfants: nue(rendre(texte).texte).trim() ? texte : listeDe(a) }));
        i = f + 1;
        continue;
      }
    }
    if (!dansLien && (c === "h" || c === "H") && !PROTOCOLE.test(i > 0 ? s[i - 1] : "")) {
      DEBUT_HTTP.lastIndex = i;
      if (DEBUT_HTTP.test(s)) {
        const a = couper(s.slice(i, finAdresse(s, DEBUT_HTTP.lastIndex)));
        if (!ctx.permises.has(a)) throw new LienRefuse();
        viderTampon();
        ajouter(l, noeud("lien", { href: a, enfants: listeDe(a) }));
        i += a.length;
        continue;
      }
    }
    if (c === "!") exclamation = i;
    tampon += c;
    i++;
  }
  viderTampon();
  emphases(l, delims);
  return l;
}
const listeDe = (t: string): Liste => {
  const l = liste();
  ajouter(l, noeud("texte", { texte: t }));
  return l;
};

/**
 * Le gras et l'italique (CommonMark, « process emphasis ») : chaque délimiteur qui peut fermer cherche, en remontant la pile,
 * le plus proche qui peut ouvrir, du même signe, hors de la règle des multiples de trois ; deux signes de chaque côté font du
 * gras, un seul de l'italique. Ce qui reste des délimiteurs est du texte. Le plancher de chaque recherche (par signe, par
 * « peut ouvrir », par longueur modulo trois) est gardé par rang : une recherche ne repasse jamais sous un échec, et le tout
 * reste linéaire.
 */
function emphases(l: Liste, delims: readonly Noeud[]): void {
  for (const [k, d] of delims.entries()) {
    d.dPrec = delims[k - 1] ?? null;
    d.dSuiv = delims[k + 1] ?? null;
  }
  const sortir = (d: Noeud) => {
    if (d.dPrec) d.dPrec.dSuiv = d.dSuiv;
    if (d.dSuiv) d.dSuiv.dPrec = d.dPrec;
  };
  const planchers = new Map<string, number>();
  let c: Noeud | null = delims[0] ?? null;
  while (c) {
    if (!c.ferme) {
      c = c.dSuiv;
      continue;
    }
    const cle = `${c.texte}${c.ouvre ? 1 : 0}${c.long % 3}`;
    const plancher = planchers.get(cle) ?? -1;
    let o: Noeud | null = c.dPrec;
    while (o && o.rang > plancher) {
      const multiple = (o.ferme || c.ouvre) && (o.long + c.long) % 3 === 0 && !(o.long % 3 === 0 && c.long % 3 === 0);
      if (o.ouvre && o.texte === c.texte && !multiple) break;
      o = o.dPrec;
    }
    if (!o || o.rang <= plancher) {
      planchers.set(cle, c.dPrec ? c.dPrec.rang : -1);
      const suite: Noeud | null = c.dSuiv;
      if (!c.ouvre) sortir(c);
      c = suite;
      continue;
    }
    const k = o.nb >= 2 && c.nb >= 2 ? 2 : 1;
    o.nb -= k;
    c.nb -= k;
    // Les délimiteurs entre les deux quittent la pile ; les nœuds entre les deux passent dans le nouveau.
    o.dSuiv = c;
    c.dPrec = o;
    const e = noeud(k === 2 ? "fort" : "accent");
    if (o.suiv !== c) {
      e.enfants = { premier: o.suiv, dernier: c.prec };
      o.suiv!.prec = null;
      c.prec!.suiv = null;
    }
    o.suiv = e;
    e.prec = o;
    e.suiv = c;
    c.prec = e;
    if (o.nb === 0) {
      retirer(l, o);
      sortir(o);
    }
    if (c.nb === 0) {
      const suite: Noeud | null = c.dSuiv;
      retirer(l, c);
      sortir(c);
      c = suite;
    }
  }
}

/** Le HTML et le texte affiché d'une liste de nœuds, sans récursion (une emphase peut en contenir des milliers). */
function rendre(l: Liste): { html: string; texte: string } {
  let html = "";
  let texte = "";
  const retours: { suite: Noeud | null; fermeture: string }[] = [];
  let n = l.premier;
  for (;;) {
    if (!n) {
      const r = retours.pop();
      if (!r) break;
      html += r.fermeture;
      n = r.suite;
      continue;
    }
    if (n.genre === "texte" || n.genre === "delim") {
      const t = n.genre === "texte" ? n.texte : n.texte.repeat(n.nb);
      html += echapper(t);
      texte += t;
      n = n.suiv;
      continue;
    }
    const [ouverture, fermeture] = n.genre === "fort" ? ["<strong>", "</strong>"] : n.genre === "accent" ? ["<em>", "</em>"] : [`<a href="${echapper(n.href)}">`, "</a>"];
    html += ouverture;
    retours.push({ suite: n.suiv, fermeture });
    n = n.enfants?.premier ?? null;
  }
  return { html, texte };
}
/** Le texte d'un bloc rendu. */
const ligne = (s: string, permises: ReadonlySet<string>) => rendre(enLigne(s, 0, s.length, { crochets: crochets(s), permises }, false));

// --- Les blocs ---

type Bloc =
  | { genre: "titre"; niveau: 2 | 3; texte: string }
  | { genre: "paragraphe"; texte: string }
  | { genre: "liste"; numerotee: boolean; debut: number; elements: string[] };

/** Un titre : un à six « # » puis une espace, et du texte ; les « # » de fin, précédés d'une espace, retirés. */
function titreDe(l: string): Bloc | null {
  let n = 0;
  while (n < l.length && l[n] === "#") n++;
  if (n === 0 || n > 6 || (n < l.length && l[n] !== " ")) return null;
  let texte = l.slice(n).trim();
  let e = texte.length;
  while (e > 0 && texte[e - 1] === "#") e--;
  if (e < texte.length && (e === 0 || texte[e - 1] === " ")) texte = texte.slice(0, e).trim();
  return texte ? { genre: "titre", niveau: n <= 2 ? 2 : 3, texte } : null;
}
/** Un élément de liste : « - » ou « * » puis une espace, ou un à trois chiffres, « . » et une espace ; et du texte. */
function elementDe(l: string): { numerotee: boolean; numero: number; texte: string } | null {
  if ((l[0] === "-" || l[0] === "*") && l[1] === " ") {
    const texte = l.slice(2).trim();
    return texte ? { numerotee: false, numero: 1, texte } : null;
  }
  let n = 0;
  while (n < 4 && n < l.length && l[n] >= "0" && l[n] <= "9") n++;
  if (n < 1 || n > 3 || l[n] !== "." || l[n + 1] !== " ") return null;
  const texte = l.slice(n + 2).trim();
  return texte ? { numerotee: true, numero: Number(l.slice(0, n)), texte } : null;
}
/**
 * Les blocs d'un texte nettoyé, ligne par ligne (CommonMark, simplifié) : une ligne vide ferme un paragraphe ; un titre est
 * d'une ligne ; un élément de liste ouvre une liste ou suit la précédente du même genre, même après une ligne vide ; une ligne
 * ordinaire continue l'élément d'avant (sans ligne vide entre eux) ou un paragraphe. Une liste numérotée n'interrompt un
 * paragraphe qu'à « 1. ». Les lignes d'un paragraphe ou d'un élément sont jointes par une espace : WordPress ferait d'une fin
 * de ligne un saut de ligne. L'indentation est ignorée : une liste dans une liste est mise à plat.
 */
function blocs(t: string): Bloc[] {
  const l: Bloc[] = [];
  const e: { paragraphe: string[]; liste: (Bloc & { genre: "liste" }) | null; vide: boolean } = { paragraphe: [], liste: null, vide: false };
  const fermerParagraphe = () => {
    if (e.paragraphe.length) l.push({ genre: "paragraphe", texte: e.paragraphe.join(" ") });
    e.paragraphe = [];
  };
  const fermerListe = () => {
    if (e.liste) l.push(e.liste);
    e.liste = null;
  };
  for (const brute of t.split("\n")) {
    const x = brute.trim();
    if (!nue(x).trim()) {
      fermerParagraphe();
      e.vide = true;
      continue;
    }
    const titre = titreDe(x);
    const element = titre ? null : elementDe(x);
    if (titre) {
      fermerParagraphe();
      fermerListe();
      l.push(titre);
    } else if (element && !(e.paragraphe.length && element.numerotee && element.numero !== 1)) {
      fermerParagraphe();
      if (e.liste && e.liste.numerotee === element.numerotee) e.liste.elements.push(element.texte);
      else {
        fermerListe();
        e.liste = { genre: "liste", numerotee: element.numerotee, debut: element.numero, elements: [element.texte] };
      }
    } else if (e.liste && !e.vide) e.liste.elements[e.liste.elements.length - 1] += ` ${x}`;
    else {
      fermerListe();
      e.paragraphe.push(x);
    }
    e.vide = false;
  }
  fermerParagraphe();
  fermerListe();
  return l;
}

// --- Les deux conversions ---

/**
 * Le texte rédigé d'un article en HTML, ou son refus. `titulaire` : ce que le titulaire a écrit exactement dans sa demande
 * (une chaîne, ou une liste de chaînes), seule source des liens permis ; à prendre dans Etat.exacts, jamais dans Etat.tapes
 * (retrouvé après une normalisation, il ferait d'une partie de son texte un texte tapé). Une adresse (« :// », « www. ») ou
 * un « ]( » que ses textes ne portent pas tels quels fait refuser tout l'article, dans chacune de ses lectures : le texte
 * sans invisibles, le même lu en profondeur (entités, NFKC, échappements, emphases), et le texte que l'article affiche, sous
 * ces deux lectures aussi. Un lien n'est écrit que vers une adresse http ou https qu'il a écrite, telle qu'il l'a écrite.
 */
export function articleEnHtml(texte: string, titulaire: unknown): ConversionArticle {
  if (typeof texte !== "string") return refus("article", "vide");
  if (texte.length > ARTICLE_MAX) return refus("article", "long");
  const t = nettoyer(texte);
  if (!nue(t).trim()) return refus("article", "vide");
  const permises = permisesPar(titulaire);
  if (!lectureSure(t, permises)) return refus("article", "lien");
  if (!sansCodeCourt(t, true)) return refus("article", "code");
  const html: string[] = [];
  const affiche: string[] = [];
  try {
    for (const b of blocs(t)) {
      if (b.genre === "liste") {
        const r = b.elements.map((x) => ligne(x, permises[0]));
        html.push(
          [b.numerotee ? (b.debut === 1 ? "<ol>" : `<ol start="${b.debut}">`) : "<ul>", ...r.map((x) => `<li>${x.html}</li>`), b.numerotee ? "</ol>" : "</ul>"].join("\n"),
        );
        affiche.push(...r.map((x) => x.texte));
        continue;
      }
      const r = ligne(b.texte, permises[0]);
      html.push(b.genre === "titre" ? `<h${b.niveau}>${r.html}</h${b.niveau}>` : `<p>${r.html}</p>`);
      affiche.push(r.texte);
    }
  } catch (e) {
    if (e instanceof LienRefuse) return refus("article", "lien");
    throw e;
  }
  // Le texte que l'article affiche : un lien ou un code court caché dans le texte d'un lien, une emphase ou un échappement y
  // est lu.
  if (!lectureSure(affiche.join("\n"), permises)) return refus("article", "lien");
  if (!sansCodeCourt(affiche.join("\n"), false)) return refus("article", "code");
  return html.length ? { html: html.join("\n") } : refus("article", "vide");
}

/**
 * Le motif du refus d'un texte simple : ceux d'un article, une balise qu'un lecteur de HTML écrirait, ou une fin de ligne
 * dans un texte d'une seule ligne (ligneSimple).
 */
export type MotifTexte = MotifArticle | "balise" | "ligne";
/** Le texte gardé, nettoyé, ou le refus avec sa raison. */
export type ConversionTexte = Readonly<{ texte: string }> | Readonly<{ refus: MotifTexte; raison: string }>;
const RAISONS_TEXTE: Readonly<Record<MotifTexte, string>> = {
  lien: "texte avec un lien que le titulaire n'a pas écrit", vide: "texte vide", long: "texte trop long", balise: "texte avec une balise", code: "texte avec un code court",
  ligne: "texte sur plusieurs lignes",
};
/**
 * Le début d'une balise (« <a », « </ », « <! », « <? ») : un texte simple n'en porte aucune, ni écrite, ni en entités
 * (« &lt;a »), dans aucune de ses deux lectures. « a < b » et « <3 » restent du texte.
 */
const BALISE = /<[A-Za-z!/?]/u;

/**
 * Un texte simple (W11), qui part tel quel vers un outil : l'objet ou le message d'un document à signer. Ni Markdown ni HTML
 * écrits : il est nettoyé (NFC, fins de ligne ramenées à \n, sans contrôles ni invisibles retirés), jamais échappé, et refusé
 * vide, trop long, avec une balise, ou avec un lien (« :// », « www. », « ]( ») que `titulaire` ne porte pas tel quel, dans
 * les mêmes lectures que l'article. `titulaire` : comme pour articleEnHtml, ce qu'il a écrit exactement, jamais retrouvé
 * après une normalisation.
 */
export function texteSimple(texte: string, titulaire: unknown): ConversionTexte {
  const non = (motif: MotifTexte): ConversionTexte => ({ refus: motif, raison: RAISONS_TEXTE[motif] });
  if (typeof texte !== "string") return non("vide");
  if (texte.length > ARTICLE_MAX) return non("long");
  const t = nettoyer(texte);
  const n = nue(t);
  if (!n.trim()) return non("vide");
  if (BALISE.test(n) || BALISE.test(profonde(n))) return non("balise");
  return lectureSure(t, permisesPar(titulaire)) ? { texte: t } : non("lien");
}

/**
 * Une fin de ligne : \n, et chacun des séparateurs que la conversion ramène à \n (FINS_DE_LIGNE : \r, U+2028, U+2029, U+0085,
 * les tabulations verticales, les sauts de page et les séparateurs d'information).
 */
const FIN_DE_LIGNE = /[\n\r\u2028\u2029\u0085\u000B\u000C\u001C-\u001E]/u;
/**
 * Un texte écrit sur une seule ligne, sans aucune fin de ligne (FIN_DE_LIGNE), ni écrite, ni en entités (« &#10; »,
 * « &#x0A; », « &#13; », « &#8232; », « &NewLine; ») dans la lecture profonde, comme la recherche d'une balise : pour le sas
 * et pour le Worker d'applications.
 */
export const surUneLigne = (texte: string): boolean => !FIN_DE_LIGNE.test(texte) && !FIN_DE_LIGNE.test(profonde(texte));

/**
 * Un texte simple d'une seule ligne (W11) : l'objet de l'e-mail d'un document à signer, le nom d'un document. Comme
 * texteSimple, et refusé s'il porte une fin de ligne, même en entités (« ligne », surUneLigne) : jamais replié, le titulaire
 * voit dans la carte ce qui part.
 */
export function ligneSimple(texte: string, titulaire: unknown): ConversionTexte {
  if (typeof texte === "string" && !surUneLigne(texte)) return { refus: "ligne", raison: RAISONS_TEXTE.ligne };
  return texteSimple(texte, titulaire);
}

/**
 * Un texte simple tel que texteSimple le rend (W11), sans les textes du titulaire : une chaîne d'au plus ARTICLE_MAX signes,
 * qui ne reste pas vide une fois nettoyée et ne porte aucune balise. Pour le second contrôle du Worker d'applications
 * (commun/ecritures.ts, ecritureSure) : les liens restent au sas.
 */
export function texteSimpleSur(texte: unknown): boolean {
  if (typeof texte !== "string" || texte.length > ARTICLE_MAX) return false;
  const n = nue(nettoyer(texte));
  return !!n.trim() && !BALISE.test(n) && !BALISE.test(profonde(n));
}

/**
 * Les balises que la conversion d'un article écrit (articleEnHtml), et elles seules : un paragraphe, un titre h2 ou h3, une
 * liste (numérotée, avec son premier numéro), un élément, le gras, l'italique, un lien avec sa seule adresse, qui commence
 * par « http:// » ou « https:// » (en majuscules ou non, comme la conversion l'accepte) : jamais « javascript: », même écrit
 * en entités.
 */
const BALISE_ECRITE = /<(?:p|h2|h3|ul|ol|li|strong|em|\/(?:p|h2|h3|ul|ol|li|strong|em|a)|ol start="[0-9]{1,9}"|a href="[hH][tT][tT][pP][sS]?:\/\/[^"<>[\]]*")>/gu;
/**
 * Un article en HTML tel que la conversion l'écrit (W11) : aucune autre balise, aucun « < », « > », « [ » ou « ] » brut hors
 * de ces balises. Pour le second contrôle du Worker d'applications (commun/ecritures.ts, ecritureSure).
 */
export function htmlDeLArticle(html: string): boolean {
  return !/[<>[\]]/u.test(html.replace(BALISE_ECRITE, ""));
}

/**
 * Un texte qui porte une balise, dans l'une de ses deux lectures, comme texteSimple la refuse : pour le second contrôle du
 * Worker d'applications (commun/ecritures.ts, ecritureSure), qui n'a pas les textes du titulaire.
 */
export function porteUneBalise(texte: string): boolean {
  const n = nue(nettoyer(texte));
  return BALISE.test(n) || BALISE.test(profonde(n));
}

/**
 * Le titre d'un article : du texte seul, sur une ligne (ses espaces et fins de ligne repliés, les insécables gardées), échappé,
 * jamais lu comme du Markdown. Refusé vide, trop long, avec une adresse que le titulaire n'a pas écrite (les mêmes lectures
 * que l'article) ou avec un code court ; une adresse qu'il a écrite y reste du texte.
 */
export function titreEnHtml(texte: string, titulaire: unknown): ConversionArticle {
  if (typeof texte !== "string") return refus("titre", "vide");
  if (texte.length > ARTICLE_MAX) return refus("titre", "long");
  const t = nettoyer(texte).replace(/[ \n]+/g, " ").trim();
  if (!nue(t).trim()) return refus("titre", "vide");
  if ([...t].length > TITRE_MAX) return refus("titre", "long");
  if (!lectureSure(t, permisesPar(titulaire))) return refus("titre", "lien");
  if (!sansCodeCourt(t, false)) return refus("titre", "code");
  return { html: echapper(t) };
}
