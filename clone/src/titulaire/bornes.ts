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

/** Tout en chinois, japonais ou coréen. */
const TOUT_ASIATIQUE = /^[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Hangul}]+$/u;

/** Le domaine de premier niveau d'un lien brut, tel qu'écrit (sans protocole, identifiant, port ni point final). */
function premierNiveau(brut: string): string {
  const h = brut.replace(/^https?:\/*/i, "").split(/[/?#\\]/)[0];
  return (h.slice(h.lastIndexOf("@") + 1).replace(/:\d*$/, "").replace(/\.$/, "").split(".").pop() ?? "").toLowerCase();
}

/**
 * La forme comparée d'un lien : sans protocole, sans « www. », l'hôte en minuscules et sans point final, le port, le
 * chemin, la requête et le fragment gardés tels quels, sans ponctuation finale ni barre finale. null si ce n'est pas un lien
 * lisible.
 */
export function formeLien(brut: string): string | null {
  const t = brut.replace(/[.,;:!?)\]}»>]+$/u, "");
  let u: URL;
  try {
    u = new URL(/^https?:/i.test(t) ? t : `https://${t}`);
  } catch {
    return null;
  }
  // Un protocole sans barres suivi d'un nombre (« http:80 ») n'est pas un lien : le parseur en ferait 0.0.0.80.
  if (/^https?:(?![/])[\d:]*(?:[/?#]|$)/i.test(t)) return null;
  // Un hôte sans point, « www. » ôté, n'est pas un lien (« devis/2024 », « www.pirate »), sauf une adresse IPv6, entre crochets.
  const nom = u.hostname.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
  if (!nom.includes(".") && !nom.startsWith("[")) return null;
  const hote = `${nom}${u.port ? `:${u.port}` : ""}`;
  const chemin = `${u.pathname}${u.search}${u.hash}`.replace(/\/+$/, "");
  return `${hote}${chemin}`;
}

/**
 * Les caractères qui ne s'affichent pas : de format (largeur nulle, trait d'union conditionnel, sens d'écriture, marque
 * d'ordre des octets), de contrôle sauf les blancs et les fins de ligne, les sélecteurs de variante et le graphème de liaison.
 */
const INVISIBLES = /(?![\t\n\v\f\r\u0085])[\p{Cf}\p{Cc}\p{Variation_Selector}\u034F]/gu;

/**
 * Les entités HTML qu'un lecteur de mail affiche comme leur caractère : numériques (décimales, hexadécimales, le point-virgule
 * final facultatif, comme le lit un navigateur) et les nommées qui écrivent un lien (« https&colon;//pirate&period;example »).
 */
const ENTITES = /&#(?:[xX]([0-9a-fA-F]{1,6})|(\d{1,7}));?|&(amp|colon|period|sol|bsol|quest|equals|num|lowbar|percnt|commat|plus|comma|semi|hyphen|dash|nbsp);?/g;
const NOMMEES: Record<string, string> = {
  amp: "&", colon: ":", period: ".", sol: "/", bsol: "\\", quest: "?", equals: "=", num: "#", lowbar: "_", percnt: "%",
  commat: "@", plus: "+", comma: ",", semi: ";", hyphen: "-", dash: "-", nbsp: " ",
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
 * hôte.
 */
const LECTEUR = new RegExp(String.raw`(?<!${SUITE})[a-z]:\\${SUITE}*`, "giu");

function lisible(texte: string, tousLesPoints = false): string {
  const t = sansEntites(texte.replace(INVISIBLES, "")).replace(INVISIBLES, "");
  const p = tousLesPoints
    ? t.replace(POINTS, ".").replace(/\uFF1F/gu, " ")
    : t.replace(POINTS, (_p, i: number, u: string) => (ASIATIQUE.test(suivant(u, i)) ? "\u3002" : "."));
  return p.normalize("NFKC").replace(LECTEUR, (x) => x.replaceAll("\\", "|")).replaceAll("\\", "/").replace(/%2e/gi, ".");
}

/**
 * Les tabulations, retours à la ligne et retours chariot, qu'efface le parseur d'URL : « https://pirate\t.example/ » mène à
 * pirate.example. La troisième lecture suit chaque lien écrit avec un protocole ou en « www. » et les retire comme lui, mais
 * seulement dans l'hôte et ce qui le précède (identifiant, port), là où ils changent le serveur atteint : tant que l'hôte n'est
 * pas complet (« https://exem\nple.fr »), et, l'hôte complet, devant « @ », « : », « . », « / », « ? », « # » ou une suite
 * d'étiquette (« https://exemple.fr\nsuite » mène à exemple.frsuite). La lecture sans recollage reste comptée à côté, et la
 * recollée ne garde qu'un lien sur un vrai domaine de premier niveau : un lien qui finit une ligne ne devient pas un lien de
 * plus (« https://exemple.fr\nMerci » : « frmerci » n'est pas un domaine). Après un point final (« https://exemple.fr.\nMerci »)
 * ou après l'hôte (« https://cal.com/camille.\nMerci »), rien ne se recolle : le serveur atteint ne change pas.
 *
 * Linéaire : chaque lien n'est suivi qu'une fois, et un début de lien déjà parcouru n'est pas repris.
 */
const DEBUT = /(?<![\p{L}\p{M}\p{N}_-])(?:https?:\/*|www\.)/giu;
const BLANC = /[\s<>"'`]/u;
const HOTE_COMPLET = /[^.]\.[^.]/u;
const ETIQUETTE_SEULE = /^[\p{L}\p{M}\p{N}_-]$/u;

function recolles(t: string): string[] {
  const vus: string[] = [];
  DEBUT.lastIndex = 0;
  for (let m = DEBUT.exec(t); m; m = DEBUT.exec(t)) {
    let i = m.index + m[0].length;
    let lien = m[0];
    let hote = m[0].toLowerCase().startsWith("www.") ? "www." : "";
    let avant = true;
    let recolle = false;
    while (i < t.length) {
      const c = t[i];
      if (c === "\t" || c === "\n" || c === "\r") {
        let j = i;
        while (j < t.length && (t[j] === "\t" || t[j] === "\n" || t[j] === "\r")) j++;
        const s = t[j] ?? "";
        if (!avant || !s || BLANC.test(s)) break;
        if (HOTE_COMPLET.test(hote) && !"@:./?#".includes(s) && (hote.endsWith(".") || !ETIQUETTE_SEULE.test(s))) break;
        recolle = true;
        i = j;
        continue;
      }
      if (BLANC.test(c)) break;
      lien += c;
      if (avant) {
        if ("/?#".includes(c)) avant = false;
        else hote = c === "@" ? "" : hote + c;
      }
      i++;
    }
    if (recolle) vus.push(lien);
    DEBUT.lastIndex = Math.max(i, m.index + 1);
  }
  return vus;
}

/** Un lien trouvé sans protocole ni « www. » : son domaine de premier niveau n'est pas une extension de fichier. */
const pasUnFichier = (brut: string) => /^(?:https?:|www\.)/i.test(brut) || !EXTENSIONS.has(premierNiveau(brut));

/**
 * Les liens d'un texte, sous leur forme comparée, sans doublon, des trois lectures réunies. Avec hotesSeuls, aussi les hôtes
 * seuls de trois niveaux ou plus sur un vrai domaine (pour ce qui part vers d'autres). Le texte d'une action et le contexte
 * du titulaire passent ici tous les deux, avec la même option : la comparaison reste juste (un hôte seul donné couvre ce même
 * hôte).
 */
export function liens(texte: string, hotesSeuls = false): string[] {
  const lire = (t: string, seconde: boolean) => [
    ...[...t.matchAll(LIEN)].map((x) => x[0]),
    ...(hotesSeuls ? [...t.matchAll(HOTE_SEUL)].map((x) => x[0]) : [])
      .filter((x) => estDomaine(premierNiveau(x)))
      // En seconde lecture, un hôte seul tout en chinois, japonais ou coréen est une suite de phrases
      // (« 我们去北京。你好。我爱你 », 我爱你 est un domaine) : il faut un chemin pour en faire un lien.
      .filter((x) => !seconde || !x.replace(/\.$/, "").split(".").every((e) => TOUT_ASIATIQUE.test(e))),
  ].filter(pasUnFichier);
  const premiere = lisible(texte);
  // La seconde lecture ne garde un hôte qui finit en chinois, japonais ou coréen que sur un vrai domaine en ces écritures :
  // sans quoi « 資料は明日。詳細/日程 » deviendrait un lien.
  const seconde = lire(lisible(texte, true), true).filter((x) => {
    const n = premierNiveau(x);
    return !TOUT_ASIATIQUE.test(n) || estDomaine(n);
  });
  // La troisième lecture ne garde qu'un lien sur un vrai domaine de premier niveau.
  const troisieme = recolles(premiere).flatMap((t) => [...t.matchAll(LIEN)].map((x) => x[0])).filter((x) => estDomaine(premierNiveau(x)));
  const vus = [...lire(premiere, false), ...seconde, ...troisieme].map(formeLien);
  return [...new Set(vus.filter((x): x is string => !!x))];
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
  return { liens: new Set(textes.flatMap((t) => liens(t, true))), domaines };
}

/**
 * Les liens d'une action que le titulaire n'a jamais donnés : ni dans sa demande, ni dans son portrait, ni sur un domaine
 * qui est le sien. Un lien donné vaut aussi pour ce qu'il contient plus loin (« exemple.fr/devis » couvre
 * « exemple.fr/devis/12 »), jamais pour d'autres paramètres.
 */
export async function liensInconnus(m: Magasin, texte: string, demande: string): Promise<string[]> {
  const l = liens(texte, true);
  if (!l.length) return [];
  const c = await contexte(m, demande);
  const connu = (x: string) => {
    const h = hoteDe(x);
    if ([...c.domaines].some((d) => h === d || h.endsWith(`.${d}`))) return true;
    if (c.liens.has(x)) return true;
    // Ce que contient plus loin un lien donné avec un chemin (« cal.com/camille » couvre « cal.com/camille/30min ») ; jamais
    // tout un site donné sans chemin, jamais d'autres paramètres ni un autre fragment.
    if (/[?#]/.test(x)) return false;
    return [...c.liens].some((y) => y.includes("/") && !/[?#]/.test(y) && x.startsWith(`${y}/`));
  };
  return l.filter((x) => !connu(x));
}
