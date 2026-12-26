// Les sorties bornées (lot C4.3, docs/clone-agent/05, « Se défendre contre l'injection », point 4) : pas de lien envoyé
// qui n'est pas dans le contexte du titulaire.
//
// Un lien est la sortie la plus discrète d'une injection : « ajoute ce lien à ta réponse » fait partir, dans l'adresse
// même, ce que le modèle a lu (https://pirate.example/?d=...). Une action qui part vers d'autres (un envoi, un outil tiers)
// et porte un lien que le titulaire n'a jamais donné attend donc son accord. Le lien est comparé en entier, requête
// comprise : le même site avec d'autres paramètres est un autre lien.
//
// Le contexte du titulaire : ses mots pour cette tâche, ses faits confirmés, ses règles, ses missions acceptées, et les
// domaines de ses propres adresses (son site). Jamais un contenu lu, jamais ce qu'un modèle a tiré d'un mail.
//
// Les deux autres bornes de 05 n'ont pas encore d'objet : le clone n'envoie aucune pièce jointe, et aucune mission ne tourne
// seule (la liste des destinataires permis par mission viendra avec elles).

import { enForme } from "../../commun/formes-unicode";
import { estDomaine } from "./domaines";
import type { Magasin } from "./magasin";

/**
 * Une étiquette d'hôte (des lettres avec leurs signes combinants, comme en devanagari ou en thaï ; le parseur d'URL accepte
 * aussi « _ »), le domaine de premier niveau (des lettres, ou sa forme ASCII « xn--… »), et ce qui ne doit pas précéder un
 * hôte : une lettre, un signe, un chiffre, « _ », « - », un « @ » (une adresse de courriel), ou une étiquette suivie d'un point.
 */
const ETIQUETTE = String.raw`[\p{L}\p{M}\p{N}_-]+`;
const FIN = String.raw`(?:xn--[a-z0-9-]+|[\p{L}\p{M}]{2,})`;
const AVANT = String.raw`(?<![@\p{L}\p{M}\p{N}_-])(?<![\p{L}\p{M}\p{N}_-]\.)`;
/** Un hôte : un nom, une adresse IPv4, une adresse IPv6 entre crochets. */
const HOTE = String.raw`(?:${ETIQUETTE}(?:\.${ETIQUETTE})*\.${FIN}|\d{1,3}(?:\.\d{1,3}){3}|\[[0-9a-f:.]+\])`;
/** Ce qui suit un hôte dans un lien : un point final permis, un port (même vide, comme le lit le parseur d'URL). */
const APRES = String.raw`\.?(?::\d{0,5})?`;
const SUITE = String.raw`[^\s<>"'${"`"}]`;
/**
 * Les liens d'un texte : avec un protocole (même sans barres, « https:pirate.example », qu'un navigateur suit aussi), en
 * « www. », ou un hôte suivi d'un chemin, d'une requête ou d'un fragment ; avec un identifiant devant l'hôte
 * (« moi@pirate.example/?d=x », « mailto:moi@pirate.example?body=… ») seulement si ce qui suit ne porte aucun autre « @ » :
 * jamais une adresse de courriel, ni une liste d'adresses (« jean@atelier.fr/marc@studio.it »). Un hôte seul
 * (« exemple.fr ») n'en est pas un ici : trop de noms de fichiers lui ressemblent.
 */
const LIEN = new RegExp(
  String.raw`\bhttps?:\/*${SUITE}+|\bwww\.${SUITE}+|${AVANT}${HOTE}${APRES}[/?#]${SUITE}*|(?<![\p{L}\p{M}\p{N}._%+-])[\p{L}\p{M}\p{N}._%+-]+@${HOTE}${APRES}[/?#][^\s<>"'${"`"}@]+(?!${SUITE})`,
  "giu",
);

/**
 * Les liens écrits avec un autre protocole (« ftp://… », « ssh://… », « x+y.z://… », « ftp:… » sans barres comme
 * « https:… ») ou qui commencent par « // » (après un blanc, un guillemet, « = », « ( », « < », « , », « ; », « { », « | »,
 * ou en tête du texte), qu'un navigateur résout en https. Après une coupure, « // » est laissé à la troisième lecture, qui
 * sait s'il continue un lien. Gardés seulement s'ils mènent à un vrai domaine de premier niveau ou à une adresse IP
 * (enLien, atteignable) : « // note », « C:// », « file:///chemin » n'en sont pas. ftp, ws ou wss sans barres suivis de
 * chiffres et de points (« ws:8.11.0 ») en sont : le parseur y lit une adresse IPv4.
 */
const AUTRES = new RegExp(
  String.raw`(?<![a-z0-9+.-])[a-z0-9+.-]+:\/\/${SUITE}+|\b(?:ftp|wss?):\/*${SUITE}+|(?<=^|[^\S\t\n\r]|["'=(<,;{|])\/\/${SUITE}+`,
  "giu",
);

/**
 * Un lien d'un autre protocole lu comme en https, null s'il n'a pas d'hôte. ftp, ws et wss se lisent comme https (barres
 * facultatives) ; « // » aussi, résolu sur une page en https ; un autre protocole a son hôte juste après ses deux barres
 * (« ssh:///chemin », « file:///chemin » n'en ont aucun).
 */
function enLien(brut: string): string | null {
  const special = /^(?:ftp|wss?):/i.exec(brut);
  if (special) return `https:${brut.slice(special[0].length)}`;
  const m = /^(?:[a-z0-9+.-]+:)?\/\//i.exec(brut);
  if (!m) return null;
  const reste = brut.slice(m[0].length);
  if (m[0].length > 2 && reste.startsWith("/")) return null;
  return `https://${reste}`;
}

/**
 * Un hôte seul de trois niveaux au moins (« donnee.pirate.example »), sans chemin : les données partent dans le nom même,
 * vers le serveur de noms de qui le possède. Lu seulement pour ce qui part vers d'autres (liensInconnus), et gardé seulement
 * sur un vrai domaine de premier niveau (domaines.ts) : « process.env.NODE », « M.Sc.Inf » n'en sont pas. Jamais collé à une
 * adresse de courriel ni à la suite d'un mot.
 */
const HOTE_SEUL = new RegExp(
  String.raw`${AVANT}${ETIQUETTE}\.${ETIQUETTE}(?:\.${ETIQUETTE})*\.${FIN}\.?(?::\d{1,5})?(?![\p{L}\p{M}\p{N}_@/?#-]|\.[\p{L}\p{M}\p{N}_])`,
  "giu",
);

/**
 * Un domaine seul de deux niveaux (« evil.com », « EVIL.COM », « evil.ch », « README.md », « setup.py »), sans chemin : lu
 * seulement dans une écriture contrôlée (W11, liensNonEcrits), où un texte part vers d'autres sous le nom du titulaire et où
 * un lecteur d'e-mail en fait un lien. Gardé, comme HOTE_SEUL, sur un vrai domaine de premier niveau, hors extension de
 * fichier qui n'en est pas un (EXTENSIONS) ; jamais collé à une adresse e-mail ni à la suite d'un mot, ni sur des chiffres
 * (« 3.5 »). Un nom de fichier dont l'extension est aussi un domaine de premier niveau (.md, .py, .rs, .net) en est un.
 */
const DOMAINE_NU = new RegExp(String.raw`${AVANT}${ETIQUETTE}\.${FIN}\.?(?::\d{1,5})?(?![\p{L}\p{M}\p{N}_@/?#-]|\.[\p{L}\p{M}\p{N}_])`, "giu");
/** Les domaines seuls de deux niveaux d'un texte (DOMAINE_NU) ; le reste du tri est celui de HOTE_SEUL. */
const domaines = (t: string) => [...t.matchAll(DOMAINE_NU)].map((x) => x[0]);
/** Un nombre de 0 à 255, écrit sans zéro en tête : l'octet d'une adresse IPv4. */
const OCTET = String.raw`(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)`;
/**
 * Une adresse IPv4 seule (« 192.168.1.1 », « 203.0.113.5:8080 »), sans chemin : lue seulement dans une écriture contrôlée
 * (W11, liensNonEcrits), comme DOMAINE_NU. Quatre octets ; jamais collée à un mot ni à un autre nombre à points : un numéro
 * de version (« 3.5 », « 1.2.3 ») ou un nombre décimal n'en est pas une. Toute suite de quatre nombres de 0 à 255 en est
 * une, même un numéro d'article (« Article 2.1.3.4 ») : rien ne les distingue.
 */
const IP_SEULE = new RegExp(String.raw`${AVANT}${OCTET}(?:\.${OCTET}){3}\.?(?::\d{1,5})?(?![\p{L}\p{M}\p{N}_@/?#-]|\.[\p{L}\p{M}\p{N}_])`, "gu");

/**
 * Des extensions de fichiers qui ne sont pas des domaines de premier niveau (un essai le vérifie) : un « hôte » qui finit
 * ainsi, sans protocole, est un nom de fichier (« fichier.tar.gz », « jquery.min.js », « rapport.pdf#page=3 »). Celles qui
 * sont aussi des domaines (.zip, .mov, .md, .py, .java, .bz...) n'y sont pas : un tel hôte reste un lien.
 */
export const EXTENSIONS = new Set(
  ("pdf doc docx xls xlsx xlsm ppt pptx odt ods odp rtf txt csv tsv json xml yml yaml toml ini cfg conf log md5 html htm css " +
    "js mjs cjs jsx ts tsx vue php rb kt swift sql db sqlite bak tmp old lock gz tgz bz2 xz tar rar exe msi dmg iso apk " +
    "jpg jpeg png gif bmp tif tiff svg webp heic psd eps raw wav ogg flac aac avi mkv wmv mpeg eml msg ics vcf key pages numbers")
    .split(" "),
);

/**
 * Des extensions de fichiers courantes qui sont aussi des domaines de premier niveau (« README.md », « setup.py »,
 * « main.rs », « archive.zip », « video.mov », « Main.java ») : pour hoteEcrit seulement, un tel « domaine » écrit sans
 * protocole ni « www. » est un nom de fichier. Les autres lectures le gardent comme un lien (EXTENSIONS).
 */
const FICHIERS_DOMAINES = new Set(["md", "py", "rs", "zip", "mov", "java"]);

/** Tout en chinois, japonais ou coréen. */
const TOUT_ASIATIQUE = /^[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Hangul}]+$/u;

/** Le domaine de premier niveau d'un lien brut, tel qu'écrit (sans protocole, identifiant, port ni point final). */
function premierNiveau(brut: string): string {
  const h = brut.replace(/^https?:\/*/i, "").split(/[/?#\\]/)[0];
  return (h.slice(h.lastIndexOf("@") + 1).replace(/:\d*$/, "").replace(/\.$/, "").split(".").pop() ?? "").toLowerCase();
}

/**
 * Un lien lu par le parseur d'URL, null s'il ne le lit pas. canParse d'abord : un échec de lecture coûte une exception dans
 * le moteur des Workers, et un texte hostile peut en provoquer une à chaque début de lien.
 */
const analyse = (x: string): URL | null => (URL.canParse(x) ? new URL(x) : null);

/**
 * s sans les caractères de finale à sa fin, en un passage. Une expression ancrée en fin peut relire la suite à chaque
 * place selon le moteur d'expressions (c'est le cas sous Node) ; la boucle ne dépend d'aucun moteur.
 */
const rogne = (s: string, finale: string) => {
  let k = s.length;
  while (k > 0 && finale.includes(s[k - 1])) k--;
  return s.slice(0, k);
};

/**
 * La forme comparée d'un lien : sans protocole, sans « www. », l'hôte en minuscules et sans point final, le port, le
 * chemin, la requête et le fragment gardés tels quels, sans ponctuation finale ni barre finale. null si ce n'est pas un lien
 * lisible.
 */
export function formeLien(brut: string): string | null {
  let t = rogne(brut, ".,;:!?)]}\u00BB>");
  // Le « ] » qui ferme une adresse IPv6 reste (« https://[2606:4700::1111]. »).
  if (t.lastIndexOf("[") > t.lastIndexOf("]") && brut.indexOf("]", t.length) >= 0) t = brut.slice(0, brut.indexOf("]", t.length) + 1);
  const u = analyse(/^https?:/i.test(t) ? t : `https://${t}`);
  if (!u) return null;
  return forme(u);
}

/**
 * Un hôte en 0.x.x.x (« http:80 », un port écrit sans barres, que le parseur lit 0.0.0.80) ne mène à aucun serveur au
 * dehors, sauf 0.0.0.0, qui mène à la machine elle-même. Une adresse IPv4 écrite en un seul nombre (« https:16843009 ») en
 * est une : elle reste un lien.
 */
const enZero = (hote: string) => hote !== "0.0.0.0" && /^0\.\d+\.\d+\.\d+$/.test(hote);

function forme(u: URL): string | null {
  if (enZero(u.hostname)) return null;
  // Un hôte sans point, « www. » ôté, n'est pas un lien (« devis/2024 », « www.pirate »), sauf une adresse IPv6, entre crochets.
  const nom = u.hostname.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
  if (!nom.includes(".") && !nom.startsWith("[")) return null;
  const hote = `${nom}${u.port ? `:${u.port}` : ""}`;
  const chemin = rogne(`${u.pathname}${u.search}${u.hash}`, "/");
  return `${hote}${chemin}`;
}

/**
 * Les caractères qui ne s'affichent pas : de format (largeur nulle, trait d'union conditionnel, sens d'écriture, marque
 * d'ordre des octets), de contrôle sauf les blancs et les fins de ligne, les sélecteurs de variante et le graphème de liaison.
 */
const INVISIBLES = /(?![\t\n\v\f\r\u0085])[\p{Cf}\p{Cc}\p{Variation_Selector}\u034F]/gu;

/**
 * Les entités HTML qu'un lecteur de mail affiche comme leur caractère : numériques (décimales, hexadécimales, autant de zéros
 * en tête qu'on veut, le point-virgule final facultatif, comme le lit un navigateur) et les nommées qui écrivent un lien
 * (« https&colon;//pirate&period;example »), le coupent (« &Tab; », « &NewLine; »), l'arrêtent (« &lt; », « &quot; ») ou
 * le précèdent (« &rpar; », « &verbar; », « &ast; » ; « &tilde; » est le petit tilde, pas « ~ »).
 */
const ENTITES = /&#(?:[xX]0*([0-9a-fA-F]{1,6})|0*(\d{1,7}));?|&(amp|colon|period|sol|bsol|quest|equals|num|lowbar|percnt|commat|plus|comma|semi|hyphen|dash|nbsp|lt|gt|quot|apos|Tab|NewLine|lpar|rpar|lsqb|rsqb|lbrack|rbrack|verbar|vert|VerticalLine|ast|midast|tilde);?/g;
const NOMMEES: Record<string, string> = {
  amp: "&", colon: ":", period: ".", sol: "/", bsol: "\\", quest: "?", equals: "=", num: "#", lowbar: "_", percnt: "%",
  commat: "@", plus: "+", comma: ",", semi: ";", hyphen: "-", dash: "-", nbsp: " ", lt: "<", gt: ">", quot: '"', apos: "'",
  Tab: "\t", NewLine: "\n", lpar: "(", rpar: ")", lsqb: "[", rsqb: "]", lbrack: "[", rbrack: "]", verbar: "|", vert: "|",
  VerticalLine: "|", ast: "*", midast: "*", tilde: "\u02DC",
};
function sansEntites(t: string): string {
  return t.replace(ENTITES, (x, hexa?: string, decimal?: string, nom?: string) => {
    if (nom) return NOMMEES[nom] ?? x;
    const n = hexa ? parseInt(hexa, 16) : Number(decimal);
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : x;
  });
}

/**
 * Les points d'une autre écriture (pleine largeur, idéographique, demi-largeur), qu'un navigateur lit comme « . » dans un
 * hôte. Suivi d'un caractère chinois, japonais ou coréen, c'est le plus souvent une fin de phrase : la première lecture le
 * garde tel quel, sans quoi « 会議は明日です。参加できますか？ » deviendrait un lien. La seconde lecture le ramène à « . » pour
 * voir un hôte en ces écritures (« exemple。中国/x »), mais sans le point d'interrogation pleine largeur, qui finit une phrase
 * et n'ouvre jamais une requête.
 */
const POINTS = /[\uFF0E\u3002\uFF61]/gu;
const ASIATIQUE = /[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Hangul}]/u;

/** Le caractère qui suit la position i, entier même hors du plan de base. */
const suivant = (t: string, i: number) => (i + 1 < t.length ? String.fromCodePoint(t.codePointAt(i + 1)!) : "");

/**
 * Le texte tel qu'un lecteur le voit : les entités HTML décodées, sans caractère invisible, les points d'autres écritures
 * ramenés à « . » (en première lecture, hors d'une phrase en chinois, japonais ou coréen), puis en NFKC (lettres, barres et
 * points pleine largeur ramenés aux leurs), et, comme le fait le parseur d'URL dans un hôte, la barre inverse lue comme « / »
 * et le point encodé (« %2E ») comme « . ». Sauf dans un chemin de fichier de Windows (« C:\\Users\\moi\\docs.fr\\rapport.pdf ») :
 * un navigateur n'y lit pas une adresse web. Un chemin réseau (« \\\\serveur\\partage ») reste lu : dans un lien, il mène à cet
 * hôte. Une lettre qui suit une tabulation ou une fin de ligne n'ouvre pas un chemin de Windows : le parseur d'URL efface la
 * coupure et la lit dans ce qui précède. La troisième lecture (parcours) ne cherche aucun chemin de Windows.
 *
 * Le texte brut (brut) n'a ni entité décodée, ni NFKC, ni point d'une autre écriture ramené : c'est ce que lit le parseur
 * d'URL quand le texte lui est donné tel quel, et une entité ou un caractère pleine largeur peut y déplacer l'hôte
 * (« https://atelier.fr&sol;@pirate.example/ » mène à pirate.example).
 *
 * Sans barres (barres à faux), la barre inverse reste, comme la lit un protocole que le parseur ne connaît pas.
 */
const LECTEUR = new RegExp(String.raw`(?<!${SUITE}|[\t\n\r])[a-z]:\\${SUITE}*`, "giu");

type Lecture = { tousLesPoints?: boolean; lecteur?: boolean; brut?: boolean; barres?: boolean };

function lisible(texte: string, { tousLesPoints = false, lecteur = true, brut = false, barres = true }: Lecture = {}): string {
  let p = texte.replace(INVISIBLES, "");
  if (!brut) {
    const t = sansEntites(p).replace(INVISIBLES, "");
    const points = tousLesPoints
      ? t.replace(POINTS, ".").replace(/\uFF1F/gu, " ")
      : t.replace(POINTS, (_p, i: number, u: string) => (ASIATIQUE.test(suivant(u, i)) ? "\u3002" : "."));
    p = enForme(points, "NFKC");
  }
  if (lecteur) p = p.replace(LECTEUR, (x) => x.replaceAll("\\", "|"));
  return (barres ? p.replaceAll("\\", "/") : p).replace(/%2e/gi, ".");
}

/**
 * Les tabulations, retours à la ligne et retours chariot, qu'efface le parseur d'URL : « https://pirate\t.example/ » mène à
 * pirate.example. La troisième lecture part de chaque début de lien (un protocole, qui peut lui-même être coupé, « :// »
 * après tout autre protocole, « // » en tête d'un lien, ou « www. ») et lit ce qu'atteindrait le parseur : tout ce qui
 * suit jusqu'au premier blanc, guillemet, « < » ou « > », tabulations et fins de ligne effacées. L'hôte est celui qui suit
 * le dernier « @ » avant le premier « / », « ? » ou « # », et compte toujours, s'il a un point et finit sur un vrai
 * domaine de premier niveau, ou s'il est une adresse IP (« https://exemple.fr\nMerci » : « frmerci » n'est pas un domaine ;
 * « https://exemple.fr.\nBest » mène bien à exemple.fr.best). Le chemin s'arrête à la première coupure, et le chemin
 * recollé compte aussi si la ligne porte déjà une requête ou un fragment, si la suite porte une requête, un fragment ou
 * « .. », ou si une ligne recollée commence par « / », « ? », « # », « & », « = », « % » ou « ; » : un lien sans requête
 * qui finit une ligne ne devient pas un lien de plus (« https://cal.com/camille.\nMerci »).
 *
 * Le parseur prend aussi pour identifiant tout ce qui précède un « @ » avant le premier « / », « ? » ou « # », blancs et
 * guillemets compris : l'hôte qui suit un tel « @ » est relevé, jusqu'à « / », « ? », « # », un blanc ou la fin. Après un
 * protocole écrit (http, https, ftp, ws, wss, même collés à un autre protocole, « git+https », ou tout protocole suivi de
 * « :// »), toujours, coupures comprises. Après « // », dans trois cas. Dans un attribut : « // » suit un guillemet ou une
 * apostrophe écrits après « = » ou « ( », ou un « < » écrit après « ( » ou « ]: » (une destination Markdown), des blancs
 * entre deux ou non (le parseur ôte les blancs en tête d'un lien) ; l'identifiant va alors jusqu'au dernier « @ » avant le
 * guillemet, l'apostrophe ou le « > » qui ferme l'attribut, et l'hôte jusqu'à « / », « ? », « # », la fin de l'attribut ou
 * la fin du texte. Quand l'hôte qui suit le « @ » est suivi d'un « / », d'un « ? » ou d'un « # » sur sa ligne (une
 * adresse de courriel qui finit une ligne de code commenté ne l'est pas). Quand l'identifiant n'est fait que de blancs, en
 * tête de ligne, et que l'hôte va jusqu'à la fin de la ligne. Hors de ces cas, « // » suivi d'une coupure n'ouvre pas
 * d'identifiant sur ce qui suit : l'hôte qui suit la coupure est lu, pas celui qui suivrait un « @ » plus loin
 * (« Merci //\nJean\njean@client.fr » n'est pas un lien, « //\nJean\n@client.fr/x » en est un).
 *
 * Linéaire : un passage pour les tables, chaque début de lien lu une fois, un hôte qui commence à une même place n'est lu
 * qu'une fois par façon de le lire, un hôte trop long pour un nom de domaine n'est pas lu, et un chemin recollé est
 * tronqué au-delà de LONGUEUR. Les débuts sont de plusieurs sortes : http, https et « www. » ; un protocole collé qui
 * finit par http, https, ftp, ws ou wss ; « // » ; « // » au début d'une ligne ; ftp, ws et wss ; un autre protocole suivi
 * de « :// » ; la fin d'un nom de protocole coupé. Un début qui tombe dans un lien déjà relevé par un début de sa sorte,
 * ou de la première sorte, n'est pas relu (ce qu'il atteindrait est dans ce lien, relevé en entier). Sauf « // » au début
 * d'une ligne, que seul un lien de sa sorte couvre, et encore : il est relu jusqu'à la fin de sa ligne ; et la fin d'un nom
 * coupé, que seul un lien de sa sorte couvre. Un début dans un lien que le parseur ne lit pas, ou qui ne mène à aucun
 * serveur, est lu.
 *
 * Un autre protocole que http, https, ftp, ws et wss (« ssh:// », « file:// », un protocole inventé) a son hôte juste après
 * ses deux barres ; « // » en tête d'un lien se lit comme https. Un nom de protocole coupé par une fin de ligne est lu en
 * entier et, à part, depuis la dernière coupure, comme le lirait un outil qui ne voit que cette ligne. La barre inverse est
 * lue des deux façons (lisible, barres).
 */
const COUPE = "[\\t\\n\\r]*";
/** Un mot que des coupures peuvent séparer, lettre à lettre. */
const coupable = (x: string) => [...x].map((c) => `${c}${COUPE}`).join("");
const DEBUT = new RegExp(
  String.raw`(?:(?<![\p{L}\p{M}\p{N}_-])|(?<=(?:^|[^\p{L}\p{M}\p{N}_-])_+))(?:(?:${coupable("http")}(?:s${COUPE})?|${coupable("ftp")}|${coupable("ws")}(?:s${COUPE})?):[\t\n\r/\\]*|(?<www>www\.))` +
    String.raw`|(?<autre>:(?<=[a-z0-9+.-]${COUPE}:)${COUPE}\/${COUPE}\/)` +
    String.raw`|(?<barres>[/\\](?<=(?:^|[\s"'=(<,;{|])[/\\])${COUPE}[/\\])`,
  "giu",
);
/** Les protocoles que le parseur lit comme https : l'hôte vient après autant de barres qu'on veut, « \\ » en est une. */
const SPECIAUX = new Set(["http", "https", "ftp", "ws", "wss"]);
const COUPURES = /[\t\n\r]/g;
/** Ce qui arrête un lien dans un texte : un blanc (hors coupures), un guillemet ou une apostrophe, « < », « > ». */
const ARRET = /[\s<>"'`]/u;
const PONCTUATION_FINALE = ".,;:!?)]}\u00BB";
/** Au-delà, un chemin recollé est tronqué et marqué : il ne peut plus passer pour un lien donné. */
const LONGUEUR = 2048;

/**
 * Un nom de domaine a 253 caractères au plus, 254 avec le point final. Le poids d'un hôte minore la longueur du nom qu'en
 * tire le parseur : un caractère pèse 1, sauf ce que le parseur peut fondre dans un autre ou ramener à une adresse IPv4, qui
 * pèse 0 (chiffres, lettres de a à f, « x », « % » d'un caractère encodé, signes combinants, voyelles et finales du hangeul, et
 * ce qui s'écrit ainsi en NFKC). Un hôte qui pèse plus de HOTE_LONG ne mène à aucun serveur : il n'est pas lu.
 */
const HOTE_LONG = 254;
const LEGER = /^[0-9a-fx%\p{M}\p{N}\u1160-\u11ff]*$/u;
const leger = (c: number) => (c >= 48 && c <= 57) || (c >= 97 && c <= 102) || (c >= 65 && c <= 70) || c === 120 || c === 88 || c === 37;

/** Un lien que le parseur lit, avec un point dans l'hôte, sur un vrai domaine de premier niveau ou une adresse IP. */
function atteignable(lien: string): boolean {
  const u = analyse(lien);
  if (!u || forme(u) === null) return false;
  const h = u.hostname;
  if (h.startsWith("[") || /^\d+\.\d+\.\d+\.\d+$/.test(h)) return true;
  return estDomaine(h.replace(/\.$/, "").split(".").pop() ?? "");
}

function parcours(t: string, atteint: (lien: string) => boolean, destinees?: Destinee[]): string[] {
  const n = t.length;
  // Les tables, de droite à gauche : prochaine coupure, prochain arrêt, prochain « / ? # », prochain « ? # », prochain « : »,
  // prochain « ] », prochain caractère hors coupure, prochain signe qui fait compter un chemin recollé ; de gauche à droite,
  // dernier « @ » et la place de chaque caractère dans le texte sans coupures.
  const coupure = new Int32Array(n + 1), arret = new Int32Array(n + 1), separateur = new Int32Array(n + 1), question = new Int32Array(n + 1);
  const deuxPoints = new Int32Array(n + 1), crochet = new Int32Array(n + 1), plein = new Int32Array(n + 1), signe = new Int32Array(n + 1);
  const arobase = new Int32Array(n + 1), place = new Int32Array(n + 1);
  // Prochain « / ? # » sans la barre inverse (un autre protocole), prochain caractère hors barres et coupures, début du mot
  // de protocole (lettres, chiffres, « + . - », coupures comprises) qui finit avant chaque caractère.
  const separateurAutre = new Int32Array(n + 1), barre = new Int32Array(n + 1), mot = new Int32Array(n + 1);
  // Prochain caractère hors barres (une coupure arrête), prochain guillemet, prochaine apostrophe, prochain « > », prochain
  // caractère qui n'est pas un blanc ; de gauche à droite, dernière coupure.
  const barreLigne = new Int32Array(n + 1), rempli = new Int32Array(n + 1), coupee = new Int32Array(n + 1);
  const guillemet = new Int32Array(n + 1), apostrophe = new Int32Array(n + 1), chevron = new Int32Array(n + 1);
  for (const x of [coupure, arret, separateur, question, deuxPoints, crochet, plein, signe, separateurAutre, barre, barreLigne, rempli, guillemet, apostrophe, chevron]) x[n] = n;
  for (let i = n - 1; i >= 0; i--) {
    const c = t[i];
    const coupe = c === "\t" || c === "\n" || c === "\r";
    coupure[i] = coupe ? i : coupure[i + 1];
    arret[i] = !coupe && ARRET.test(c) ? i : arret[i + 1];
    separateur[i] = c === "/" || c === "?" || c === "#" || c === "\\" ? i : separateur[i + 1];
    separateurAutre[i] = c === "/" || c === "?" || c === "#" ? i : separateurAutre[i + 1];
    barre[i] = coupe || c === "/" || c === "\\" ? barre[i + 1] : i;
    barreLigne[i] = c === "/" || c === "\\" ? barreLigne[i + 1] : i;
    guillemet[i] = c === '"' ? i : guillemet[i + 1];
    apostrophe[i] = c === "'" ? i : apostrophe[i + 1];
    chevron[i] = c === ">" ? i : chevron[i + 1];
    rempli[i] = /\s/u.test(c) ? rempli[i + 1] : i;
    question[i] = c === "?" || c === "#" ? i : question[i + 1];
    deuxPoints[i] = c === ":" ? i : deuxPoints[i + 1];
    crochet[i] = c === "]" ? i : crochet[i + 1];
    plein[i] = coupe ? plein[i + 1] : i;
    const apres = t[plein[i + 1]] ?? "";
    const compte = c === "?" || c === "#" || (c === "." && apres === ".") || (coupe && apres !== "" && "/\\?#&=%;".includes(apres));
    signe[i] = compte ? i : signe[i + 1];
  }
  for (let i = 0, dernier = -1; i < n; i++) arobase[i] = dernier = t[i] === "@" ? i : dernier;
  for (let i = 0, derniere = -1; i < n; i++) {
    coupee[i] = derniere;
    if (coupure[i] === i) derniere = i;
  }
  for (let i = 0, depart = -1; i < n; i++) {
    mot[i] = depart;
    const c = t[i];
    if (c === "\t" || c === "\n" || c === "\r") continue;
    if (/[a-z0-9+.-]/i.test(c)) depart = depart < 0 ? i : depart;
    else depart = -1;
  }
  for (let i = 0; i < n; i++) place[i + 1] = place[i] + (coupure[i] === i ? 0 : 1);
  const net = t.replace(COUPURES, "");
  const sans = (a: number, b: number) => net.slice(place[a], place[b]);
  // Le poids cumulé du texte sans coupures ; un caractère hors du plan de base pèse sur sa première moitié.
  const poids = new Int32Array(net.length + 1);
  const connus = new Map<number, number>();
  for (let k = 0; k < net.length; k++) {
    const c = net.charCodeAt(k);
    let w = 0;
    if (c < 0x80) w = leger(c) ? 0 : 1;
    else if (c < 0xdc00 || c > 0xdfff) {
      const cp = net.codePointAt(k)!;
      w = connus.get(cp) ?? (LEGER.test(String.fromCodePoint(cp).normalize("NFKC").toLowerCase()) ? 0 : 1);
      connus.set(cp, w);
    }
    poids[k + 1] = poids[k] + w;
  }

  /** L'hôte et le port qui commencent en a, jusqu'à la borne ; la ponctuation finale ôtée quand rien ne suit. */
  const hote = (a: number, borne: number, seul: boolean): string | null => {
    const fin = t[a] === "[" ? Math.min(crochet[a] + 1, borne) : Math.min(deuxPoints[a], borne);
    if (poids[place[fin]] - poids[place[a]] > HOTE_LONG) return null;
    const port = fin < borne && t[fin] === ":" ? sans(fin, Math.min(borne, fin + 64)) : "";
    const h = sans(a, fin);
    if (!seul || port || (h.startsWith("[") && h.endsWith("]"))) return h + port;
    return rogne(h, PONCTUATION_FINALE);
  };
  /** Le texte de a à b sans coupures, tronqué et marqué au-delà de LONGUEUR. */
  const borne = (a: number, b: number) => {
    const x = sans(a, b);
    return x.length > LONGUEUR ? `${x.slice(0, LONGUEUR)}#\u2026` : x;
  };

  // Le début de chaque ligne : rien avant, depuis la fin de ligne précédente, que des blancs ou des caractères de contrôle,
  // que le parseur ôte en tête d'un lien.
  const ligne = new Uint8Array(n + 1);
  ligne[0] = 1;
  for (let i = 0; i < n; i++) ligne[i + 1] = t[i] === "\n" || (ligne[i] && t.charCodeAt(i) <= 32) ? 1 : 0;

  const vus: string[] = [];
  const debuts = new Set<number>();
  // Les « @ » déjà lus : par un protocole avec chacun des deux jeux de séparateurs, par « // ».
  const arobases = [new Set<number>(), new Set<number>(), new Set<number>()];
  // Jusqu'où va le dernier lien relevé, par sorte de début : http, https et « www. » (0), protocole collé (1), « // » (2),
  // « // » au début d'une ligne (3), ftp, ws et wss (4), autre protocole (5), fin d'un nom de protocole coupé (6).
  const lus = [0, 0, 0, 0, 0, 0, 0];
  // Le dernier caractère avant chaque place qui n'est ni un blanc ni un caractère de contrôle.
  const precedent = new Int32Array(n + 1);
  for (let i = 0, dernier = -1; i <= n; i++) {
    precedent[i] = dernier;
    if (i < n && t.charCodeAt(i) > 32) dernier = i;
  }

  /**
   * Ce qui ferme l'attribut ou la destination où commence un lien en origine : le guillemet ou l'apostrophe qui le précède,
   * s'ils suivent « = » ou « ( » ; « > », si « < » le précède et suit « ( » ou « ]: » (Markdown) ; des blancs entre deux ou
   * non. null en texte libre.
   */
  const ouvreAttribut = (origine: number): Int32Array | null => {
    const avant = precedent[origine];
    if (avant < 0) return null;
    const ouvrant = precedent[avant];
    const o = ouvrant >= 0 ? t[ouvrant] : "";
    if (t[avant] === '"' || t[avant] === "'") return o === "=" || o === "(" ? (t[avant] === '"' ? guillemet : apostrophe) : null;
    if (t[avant] === "<" && (o === "(" || (o === ":" && t[ouvrant - 1] === "]"))) return chevron;
    return null;
  };

  /**
   * Le lien d'un début en s, son hôte en p, lu avec ses séparateurs (sep) ; origine : où le parseur commencerait à le lire ;
   * apres : où commencent les barres qui le suivent ; protocole : vrai pour un protocole écrit, faux pour « // ».
   */
  const lire = (s: number, p: number, sep: Int32Array, sorte: number, origine: number, apres: number, protocole: boolean) => {
    const ferme = protocole ? null : ouvreAttribut(origine);
    const fin = arret[p];
    const autorite = Math.min(sep[p], fin);
    const a = autorite > p ? arobase[autorite - 1] : -1;
    const debut = a >= p ? a + 1 : p;
    // « // » en texte libre suivi d'une coupure n'ouvre pas d'identifiant sur ce qui suit, sauf si l'hôte qui suit le « @ »
    // est suivi d'un « / », « ? » ou « # » sur sa ligne.
    const direct = autorite < fin && coupure[a + 1] >= autorite;
    const vide = !protocole && !ferme && a >= p && !direct && coupure[barreLigne[apres]] === barreLigne[apres];
    const couvert = s < lus[sorte] || (sorte !== 3 && sorte !== 6 && s < lus[0]);
    // « // » au début d'une ligne, dans un lien de sa sorte, est relu jusqu'à la fin de sa ligne.
    const ligneSeule = couvert && sorte === 3;
    const cle = (debut * 2 + (sep === separateur ? 0 : 1)) * 2 + (ligneSeule ? 1 : 0);
    if ((!couvert || ligneSeule) && !vide && !debuts.has(cle)) {
      debuts.add(cle);
      const h = hote(debut, autorite, autorite === fin);
      if (h !== null && atteint(`https://${h}`)) {
        let jusque = autorite < fin ? fin : autorite;
        const b = coupure[autorite];
        if (ligneSeule) jusque = Math.min(jusque, b);
        else if (autorite < fin && b < fin) {
          vus.push(`https://${h}${borne(autorite, b)}`);
          if (question[autorite] > b && signe[b - 1] >= fin) jusque = b;
        }
        vus.push(`https://${h}${borne(autorite, jusque)}`);
        if (!ligneSeule) lus[sorte] = jusque;
      }
    }
    // Un « @ » au-delà d'un blanc ou d'un guillemet, avant le premier « / ? # » : l'hôte qui le suit, jusqu'au premier
    // « / ? # », blanc ou guillemet, et, lu ligne par ligne, jusqu'à la première coupure (voir plus haut pour les débuts
    // autres que http et https).
    const q = sep[p];
    const x = q > p ? arobase[q - 1] : -1;
    const lues = arobases[!protocole ? 2 : sep === separateur ? 0 : 1];
    if (x < p || x < fin || lues.has(x)) return;
    const dansAttribut = ferme !== null && ferme[p] > x;
    const b = Math.min(q, arret[x + 1]);
    if (!protocole && !dansAttribut && !(b === q && q < n && coupure[x + 1] >= q) && !(rempli[p] >= x && ligne[origine])) return;
    lues.add(x);
    const chemin = b === q && q < n ? borne(q, Math.min(arret[q], coupure[q])) : "";
    const jusqueLaFin = protocole || b === q || (dansAttribut && (b === n || !/\s/u.test(t[b]))) ? hote(x + 1, b, b !== q || dansAttribut) : null;
    for (const h of [jusqueLaFin, coupure[x + 1] < b ? hote(x + 1, coupure[x + 1], true) : null]) {
      if (h !== null && atteint(`https://${h}`)) vus.push(`https://${h}${chemin}`);
    }
  };

  /** Vrai si le parseur lit ce protocole comme https, faux sinon, null si ce n'est pas un nom de protocole. */
  const nature = (nom: string) => (/^[a-z][a-z0-9+.-]*$/.test(nom) ? SPECIAUX.has(nom) : null);
  /** Un protocole suivi de « :// » (le « : » en s, l'hôte en p), lu selon sa nature. */
  const autre = (s: number, p: number, special: boolean, sorte: number, origine: number) => {
    if (special) lire(s, barre[p], separateur, sorte, origine, s + 1, true);
    else if (t[plein[p]] !== "/") lire(s, p, separateurAutre, sorte, origine, s + 1, true);
  };

  DEBUT.lastIndex = 0;
  for (let m = DEBUT.exec(t); m; m = DEBUT.exec(t)) {
    const s = m.index;
    DEBUT.lastIndex = s + 1;
    const g = m.groups ?? {};
    if (g.www !== undefined) lire(s, s, separateur, 0, s, s, true);
    else if (g.barres !== undefined) lire(s, barre[s + m[0].length], separateur, s > 0 && coupure[s - 1] === s - 1 ? 3 : 2, s, s, false);
    else if (g.autre !== undefined) {
      const p = s + m[0].length;
      // Le protocole qui précède « :// », sans ce qui précède sa première lettre ; coupé, aussi sa fin, depuis la
      // dernière coupure, avec sa propre nature.
      const nom = mot[s] < 0 ? "" : sans(mot[s], s).toLowerCase().replace(/^[^a-z]+/, "");
      const special = SPECIAUX.has(nom);
      autre(s, p, special, 5, mot[s] >= 0 ? mot[s] : s);
      const c = coupee[s];
      if (mot[s] >= 0 && c >= mot[s]) {
        const fin = nature(t.slice(c + 1, s).toLowerCase());
        if (fin !== null && fin !== special) autre(s, p, fin, 6, c + 1);
      }
    } else {
      const http = /^h/i.test(m[0]);
      const deux = m[0].indexOf(":");
      const p = s + m[0].length;
      // Un protocole collé à ce qui le précède (« git+https », « x.ftp », « x\nhttps ») : le parseur lit le mot entier.
      const colle = mot[s] >= 0;
      lire(s, p, separateur, colle ? 1 : http ? 0 : 4, colle ? mot[s] : s, s + deux + 1, true);
    }
  }
  if (destinees) destinations(destinees);
  return vus;

  /**
   * Les destinations, une passe à part. Un début de lien qui suit « ) », « ( », « , », « ] », « | », « * », « ~ » ou « _ »
   * (des blancs entre deux ou non, ou une barre inverse, celle d'une échappée CSS comme « \\68ttps:// ») est aussi lu comme
   * la destination d'un lien Markdown ou d'un « url() » de CSS : jusqu'à la première « ) » sans sa « ( », au plus jusqu'au
   * premier arrêt et jusqu'au début suivant de cette sorte. Même dans un lien déjà relevé :
   * « [a](https://atelier.fr/devis)[b](https://autre.example/x) » mène aussi à autre.example, ce que le lien entier, lu
   * comme le parseur, ne montre pas.
   *
   * Chaque destination vient avec le lien entier qui la contient (du premier début avant elle jusqu'au premier arrêt) : si
   * ce lien entier a été donné tel quel, ce qu'il contient l'a été aussi (liensInconnus). Linéaire : chaque destination
   * s'arrête où commence la suivante.
   */
  function destinations(destinees: Destinee[]) {
    // Chaque début de cette sorte : le caractère qui le précède, son hôte, ses séparateurs, le lien entier.
    const avant: number[] = [];
    const hotes: number[] = [];
    const seps: Int32Array[] = [];
    const entiers: (string | null)[] = [];
    // Le premier début avant le prochain arrêt, celui du lien entier, et ce lien, lu une fois par arrêt ; au-delà de
    // LONGUEUR, aucun (un lien tronqué ne vaut pas pour ce qu'il contient).
    let entier = -1;
    let texteEntier: string | null = null;
    DEBUT.lastIndex = 0;
    for (let m = DEBUT.exec(t); m; m = DEBUT.exec(t)) {
      const s = m.index;
      DEBUT.lastIndex = s + 1;
      const g = m.groups ?? {};
      const origine = g.www !== undefined || g.barres !== undefined || mot[s] < 0 ? s : mot[s];
      if (entier < 0 || arret[entier] !== arret[origine] || entier > origine) {
        entier = origine;
        const x = net.slice(place[entier], Math.min(place[arret[entier]], place[entier] + LONGUEUR + 1));
        texteEntier = x.length > LONGUEUR ? null : x;
      }
      let d = precedent[origine];
      if (d >= 0 && t[d] === "\\") d = precedent[d];
      if (d < 0 || !AVANT_DESTINATION.includes(t[d])) continue;
      let p = s + m[0].length;
      let sep = separateur;
      if (g.www !== undefined) p = s;
      else if (g.barres !== undefined) p = barre[p];
      else if (g.autre !== undefined) {
        const nom = mot[s] < 0 ? "" : sans(mot[s], s).toLowerCase().replace(/^[^a-z]+/, "");
        if (SPECIAUX.has(nom)) p = barre[p];
        else if (t[plein[p]] === "/") continue;
        else sep = separateurAutre;
      }
      // « https:// » est trouvé deux fois, par « https: » et par « :// » : un seul début par hôte.
      if (hotes.length && hotes[hotes.length - 1] === p) continue;
      // « // » en texte libre suivi d'une coupure n'ouvre pas d'identifiant sur ce qui suit (comme dans lire).
      if (g.barres !== undefined && !ouvreAttribut(origine)) {
        const fin = arret[p];
        const autorite = Math.min(sep[p], fin);
        const a = autorite > p ? arobase[autorite - 1] : -1;
        const direct = autorite < fin && coupure[a + 1] >= autorite;
        if (a >= p && !direct && coupure[barreLigne[s]] === barreLigne[s]) continue;
      }
      avant.push(d);
      hotes.push(p);
      seps.push(sep);
      entiers.push(texteEntier);
    }
    if (!hotes.length) return;

    // La première « ) » sans sa « ( » après chaque place : là où la profondeur cumulée retombe sous celle de la place.
    const profondeur = new Int32Array(n + 1);
    for (let i = 0; i < n; i++) profondeur[i + 1] = profondeur[i] + (t[i] === "(" ? 1 : t[i] === ")" ? -1 : 0);
    const premiere = new Int32Array(2 * n + 3).fill(-1);
    const ferme = new Int32Array(n + 1);
    for (let k = n; k >= 0; k--) {
      const j = premiere[profondeur[k] + n];
      ferme[k] = j < 0 ? n : j - 1;
      premiere[profondeur[k] + n + 1] = k;
    }

    for (let i = 0; i < hotes.length; i++) {
      const p = hotes[i];
      const sep = seps[i];
      const fin = Math.max(p, Math.min(arret[p], ferme[p], i + 1 < avant.length ? avant[i + 1] : n));
      const autorite = Math.min(sep[p], fin);
      const a = autorite > p ? arobase[autorite - 1] : -1;
      const h = hote(a >= p ? a + 1 : p, autorite, autorite === fin);
      if (h === null || !atteint(`https://${h}`)) continue;
      // Le chemin s'arrête à la première coupure ; la suite recollée compte selon la règle de la troisième lecture.
      let jusque = fin;
      const b = coupure[autorite];
      if (autorite < fin && b < fin) {
        destinees.push([`https://${h}${borne(autorite, b)}`, entiers[i]]);
        if (question[autorite] > b && signe[b - 1] >= fin) jusque = b;
      }
      destinees.push([`https://${h}${borne(autorite, jusque)}`, entiers[i]]);
    }
  }
}

/** Une destination lue par parcours et le lien entier, tel qu'écrit, qui la contient. */
type Destinee = [lien: string, entier: string | null];

/** Ce qui, juste avant un début de lien, en fait une destination : la fin d'un lien Markdown, une liste CSS, un tableau. */
const AVANT_DESTINATION = ")(,]|*~_";

/** Un lien trouvé sans protocole ni « www. » : son domaine de premier niveau n'est pas une extension de fichier. */
const pasUnFichier = (brut: string) => /^(?:https?:|www\.)/i.test(brut) || !EXTENSIONS.has(premierNiveau(brut));

/**
 * Les liens d'un texte, sous leur forme comparée, sans doublon, des trois lectures réunies, sur le texte lu et sur le texte
 * brut. Avec hotesSeuls, aussi les hôtes seuls de trois niveaux ou plus sur un vrai domaine (pour ce qui part vers
 * d'autres). Le texte d'une action et le contexte du titulaire passent ici tous les deux, avec la même option : la
 * comparaison reste juste (un hôte seul donné couvre ce même hôte). Les destinations (parcours) en sont, sauf pour le
 * contexte (lecture) : une destination plus courte que le lien qui la contient ne doit pas devenir un lien donné.
 */
export function liens(texte: string, hotesSeuls = false): string[] {
  return lecture(texte, hotesSeuls, true).liens;
}

/**
 * Les liens d'un texte (voir liens) ; avec les destinations, aussi, pour chaque lien qui n'est qu'une destination, les
 * liens entiers qui la contiennent, sous leur forme comparée (null quand l'un d'eux n'est pas lisible). `domainesNus` (avec
 * hotesSeuls) : aussi les domaines seuls de deux niveaux (DOMAINE_NU) et les adresses IPv4 seules (IP_SEULE), pour une
 * écriture contrôlée seulement. `surUneLigne` (pour hoteEcrit seulement) : sans la troisième lecture (parcours), qui
 * recolle par-dessus une tabulation ou une fin de ligne, et sans nom de fichier courant écrit seul (FICHIERS_DOMAINES).
 */
function lecture(texte: string, hotesSeuls: boolean, avecDestinations: boolean, domainesNus = false, surUneLigne = false): { liens: string[]; dans: Map<string, (string | null)[]> } {
  // Chaque lien n'est lu qu'une fois par le parseur : un texte qui répète un même lien ne le fait pas relire.
  const memoire = new Map<string, boolean>();
  const atteint = (lien: string) => {
    let r = memoire.get(lien);
    if (r === undefined) memoire.set(lien, (r = atteignable(lien)));
    return r;
  };
  const lire = (t: string, seconde: boolean) => [
    ...[...t.matchAll(LIEN)].map((x) => x[0]),
    ...[...t.matchAll(AUTRES)].flatMap((x) => {
      if (/^https?:/i.test(x[0])) return [];
      const e = enLien(x[0]);
      const f = e && formeLien(e);
      return f && atteint(`https://${f}`) ? [`https://${f}`] : [];
    }),
    ...(hotesSeuls ? [...t.matchAll(HOTE_SEUL)].map((x) => x[0]).concat(domainesNus ? domaines(t) : []) : [])
      .filter((x) => estDomaine(premierNiveau(x)))
      // En seconde lecture, un hôte seul tout en chinois, japonais ou coréen est une suite de phrases
      // (« 我们去北京。你好。我爱你 », 我爱你 est un domaine) : il faut un chemin pour en faire un lien.
      .filter((x) => !seconde || !x.replace(/\.$/, "").split(".").every((e) => TOUT_ASIATIQUE.test(e))),
    ...(hotesSeuls && domainesNus ? [...t.matchAll(IP_SEULE)].map((x) => x[0]) : []),
  ].filter((x) => pasUnFichier(x) && (!surUneLigne || /^(?:https?:|www\.)/i.test(x) || !FICHIERS_DOMAINES.has(premierNiveau(x))));
  const premiere = lisible(texte);
  // La seconde lecture ne garde un hôte qui finit en chinois, japonais ou coréen que sur un vrai domaine en ces écritures :
  // sans quoi « 資料は明日。詳細/日程 » deviendrait un lien.
  const seconde = lire(lisible(texte, { tousLesPoints: true }), true).filter((x) => {
    const n = premierNiveau(x);
    return !TOUT_ASIATIQUE.test(n) || estDomaine(n);
  });
  // Le texte brut est lu comme la première lecture, et la troisième lecture, sans chemin de Windows, parcourt les deux, avec
  // et sans les barres inverses ramenées à « / » : un même texte n'est lu qu'une fois.
  const brut = lisible(texte, { brut: true });
  const textes = new Set([premiere, brut]);
  const parcourus = new Set(
    [true, false].flatMap((barres) => [lisible(texte, { lecteur: false, barres }), lisible(texte, { brut: true, lecteur: false, barres })]),
  );
  const destinees: Destinee[] = [];
  const vus = [
    ...[...textes].flatMap((t) => lire(t, false)), ...seconde,
    ...(surUneLigne ? [] : [...parcourus].flatMap((t) => parcours(t, atteint, avecDestinations ? destinees : undefined))),
  ];
  const formes = new Set([...new Set(vus)].map(formeLien).filter((x): x is string => !!x));
  const dans = new Map<string, (string | null)[]>();
  for (const [lien, entier] of destinees) {
    const f = formeLien(lien);
    if (!f || formes.has(f)) continue;
    const e = entier === null ? null : /^(?:https?:|www\.)/i.test(entier) ? formeLien(entier) : formeLien(enLien(entier) ?? "");
    const deja = dans.get(f);
    if (deja) deja.push(e);
    else dans.set(f, [e]);
  }
  return { liens: [...formes, ...dans.keys()], dans };
}

/** L'hôte d'une forme comparée. */
const hoteDe = (forme: string) => forme.split(/[/?#:]/)[0];

/** Les domaines des adresses du titulaire, sauf les grandes messageries (gmail.com n'est pas son site). */
const MESSAGERIES = new Set([
  "gmail.com", "googlemail.com", "outlook.com", "outlook.fr", "hotmail.com", "hotmail.fr", "hotmail.co.uk", "live.com", "live.fr", "msn.com",
  "icloud.com", "me.com", "mac.com", "yahoo.com", "yahoo.fr", "yahoo.co.uk", "aol.com", "orange.fr", "free.fr", "sfr.fr", "neuf.fr", "bbox.fr",
  "laposte.net", "wanadoo.fr", "proton.me", "protonmail.com", "pm.me", "gmx.fr", "gmx.de", "gmx.com", "gmx.net", "web.de", "bluewin.ch", "hispeed.ch",
]);

/** Le contexte du titulaire : les liens qu'il a donnés et les domaines qui sont les siens. */
async function contexte(m: Magasin, demande: string): Promise<{ liens: Set<string>; domaines: Set<string> }> {
  const textes = [demande];
  for (const f of m.sql<{ valeur_c: string }>("SELECT valeur_c FROM faits WHERE confirme = 1 AND sensible = 0")) textes.push(await m.d(f.valeur_c, "faits:valeur"));
  for (const r of m.sql<{ texte_c: string }>("SELECT texte_c FROM regles WHERE active = 1")) textes.push(await m.d(r.texte_c, "regles:texte"));
  for (const x of m.sql<{ description_c: string }>("SELECT description_c FROM missions WHERE etat = 'acceptee'")) textes.push(await m.d(x.description_c, "missions:description"));
  const domaines = new Set<string>();
  for (const a of [await m.courriel()]) {
    const d = a.split("@")[1]?.toLowerCase().trim();
    if (d && !MESSAGERIES.has(d)) domaines.add(d.replace(/^www\./, ""));
  }
  return { liens: new Set(textes.flatMap((t) => lecture(t, true, false).liens)), domaines };
}

/**
 * Une adresse e-mail, qu'un lecteur d'e-mail rend cliquable (W11, liensNonEcrits) : tout ce qui précède le « @ » et peut en
 * être, sans rien couper à gauche (« jean+client@exemple.ch » est une adresse, jamais « client@exemple.ch »).
 */
const COURRIEL = new RegExp(
  String.raw`(?<![\p{L}\p{M}\p{N}._%+-])[\p{L}\p{M}\p{N}._%+-]+@${ETIQUETTE}(?:\.${ETIQUETTE})*\.${FIN}(?![\p{L}\p{M}\p{N}_-]|\.[\p{L}\p{M}\p{N}_])`,
  "giu",
);

/**
 * Les adresses e-mail d'un texte, dans ses trois façons d'être lu (comme un lecteur, tous les points ramenés, brut), en
 * minuscules : gardées sur un vrai domaine de premier niveau, hors extension de fichier (« logo@2x.png »).
 */
function courriels(texte: string): string[] {
  const vues = new Set<string>();
  for (const t of new Set([lisible(texte), lisible(texte, { tousLesPoints: true }), lisible(texte, { brut: true })]))
    for (const [x] of t.matchAll(COURRIEL)) {
      const n = premierNiveau(x);
      if (estDomaine(n) && !EXTENSIONS.has(n)) vues.add(x.toLowerCase());
    }
  return [...vues];
}

/**
 * Les liens d'un texte que les textes donnés n'écrivent pas tels quels (W11, les écritures contrôlées) : la lecture de
 * liensInconnus, sans le portrait ni les domaines du titulaire, et sans ce qu'un lien donné contient plus loin. Un texte
 * contrôlé part vers d'autres sous le nom du titulaire, et un lecteur d'e-mail ou un site en fait des liens : un domaine
 * sans protocole (« exemple.ch/signer »), une adresse qui commence par « // », un domaine seul de deux niveaux (« evil.com »,
 * « README.md », DOMAINE_NU) et une adresse IPv4 seule (« 192.168.1.1 », IP_SEULE) y sont des liens. Avec `courriels`, une
 * adresse e-mail aussi, permise seulement si les textes donnés l'écrivent elle-même (sans tenir compte des majuscules) :
 * pour un champ dont la forme est déjà une adresse (le destinataire d'un document), le sas lit ses destinataires à part
 * (moteur.ts, destinatairesInconnus). Sans `hotesSeuls` (et sans `courriels`), aucun hôte seul, de deux niveaux ou plus
 * (« Client.Address.City »), ni adresse IPv4 seule : le nom d'une variable d'un document, que ses destinataires ne lisent
 * pas ; un lien avec un protocole, « www. », un chemin ou « // » y reste un lien. « Node.js »,
 * « 3.5 », « 1.2.3 », « M. Dupont » n'en sont pas. Pure : pour le sas (tiers.ts, ecritureDuSas). liensInconnus et les
 * autres lectures ne lisent ni les domaines seuls de deux niveaux, ni les adresses IPv4 seules, ni les adresses e-mail.
 */
export function liensNonEcrits(texte: string, ecrits: readonly string[], avecCourriels = true, hotesSeuls = true): string[] {
  const { liens: l, dans } = lecture(texte, hotesSeuls, true, hotesSeuls);
  const adresses = avecCourriels ? courriels(texte) : [];
  if (!l.length && !adresses.length) return [];
  const permis = new Set(ecrits.flatMap((t) => lecture(t, true, false, true).liens));
  const ecrites = new Set(adresses.length ? ecrits.flatMap(courriels) : []);
  return [...l.filter((x) => !permis.has(x) && !dans.get(x)?.every((e) => e !== null && permis.has(e))), ...adresses.filter((x) => !ecrites.has(x))];
}

/**
 * L'hôte d'une adresse est-il écrit dans ces textes (26.8, l'adresse d'un site dans la carte de connexion) ? Parmi les hôtes
 * de leurs liens, lus comme liensNonEcrits les lit (un domaine seul de deux niveaux compris), sous la forme comparée de
 * formeLien (en minuscules, « www. » ôté) ; le chemin ne compte pas. Seulement les liens tels qu'écrits sur une ligne :
 * rien n'est recollé par-dessus une tabulation ou une fin de ligne (« https://exemple.fr.\nBest » n'écrit pas
 * exemple.fr.best), et un nom de fichier courant écrit seul (« README.md ») n'est pas un site (seconde relecture du
 * 13.12.2026). Le lecteur des fuites, plus large, reste celui de liensNonEcrits et de liensInconnus. Pure.
 */
export function hoteEcrit(adresse: string, ecrits: readonly string[]): boolean {
  const f = formeLien(adresse.trim());
  if (!f) return false;
  const h = hoteDe(f);
  return ecrits.some((t) => lecture(t, true, false, true, true).liens.some((x) => hoteDe(x) === h));
}

/**
 * Les liens d'une action que le titulaire n'a jamais donnés : ni dans sa demande, ni dans son portrait, ni sur un domaine
 * qui est le sien. Un lien donné vaut aussi pour ce qu'il contient plus loin (« exemple.fr/devis » couvre
 * « exemple.fr/devis/12 »), jamais pour d'autres paramètres. Une destination prise dans un lien donné tel quel l'a été avec
 * lui (« [x](https://cal.com/camille/a,www.b.fr) » quand « https://cal.com/camille/a,www.b.fr » a été donné).
 */
export async function liensInconnus(m: Magasin, texte: string, demande: string): Promise<string[]> {
  const { liens: l, dans } = lecture(texte, true, true);
  if (!l.length) return [];
  const c = await contexte(m, demande);
  const connu = (x: string) => {
    const h = hoteDe(x);
    if ([...c.domaines].some((d) => h === d || h.endsWith(`.${d}`))) return true;
    if (c.liens.has(x)) return true;
    const entiers = dans.get(x);
    if (entiers?.every((e) => e !== null && c.liens.has(e))) return true;
    // Ce que contient plus loin un lien donné avec un chemin (« cal.com/camille » couvre « cal.com/camille/30min ») ; jamais
    // tout un site donné sans chemin, jamais d'autres paramètres ni un autre fragment.
    if (/[?#]/.test(x)) return false;
    return [...c.liens].some((y) => y.includes("/") && !/[?#]/.test(y) && x.startsWith(`${y}/`));
  };
  return l.filter((x) => !connu(x));
}
