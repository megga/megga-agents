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

import type { Magasin } from "./magasin";

/** Une étiquette d'hôte, et ce qui ne doit pas la précéder : une lettre, un chiffre, un « @ » (une adresse de courriel). */
const ETIQUETTE = String.raw`[\p{L}\p{N}-]+`;
const AVANT = String.raw`(?<![@\p{L}\p{N}_-])(?<![\p{L}\p{N}_-]\.)`;

/**
 * Les liens d'un texte : avec un protocole (même sans barres, « https:pirate.example », qu'un navigateur suit aussi), en
 * « www. », ou un hôte (un nom, une adresse IP, en toutes lettres, un point final permis) suivi d'un port, d'un chemin, d'une
 * requête ou d'un fragment ; jamais une adresse de courriel. Un hôte seul (« exemple.fr ») n'en est pas un ici : trop de noms
 * de fichiers lui ressemblent.
 */
const LIEN = new RegExp(
  String.raw`\bhttps?:\/*[^\s<>"'${"`"}]+|\bwww\.[^\s<>"'${"`"}]+|${AVANT}(?:${ETIQUETTE}(?:\.${ETIQUETTE})*\.\p{L}{2,}|\d{1,3}(?:\.\d{1,3}){3})\.?(?::\d{2,5})?[/?#][^\s<>"'${"`"}]*`,
  "giu",
);

/**
 * Un hôte seul de trois niveaux au moins (« donnee.pirate.example »), sans chemin : les données partent dans le nom même,
 * vers le serveur de noms de qui le possède. Lu seulement pour ce qui part vers d'autres (liensInconnus) ; jamais collé à une
 * adresse de courriel ni à la suite d'un mot.
 */
const HOTE_SEUL = new RegExp(
  String.raw`${AVANT}${ETIQUETTE}\.${ETIQUETTE}(?:\.${ETIQUETTE})*\.\p{L}{2,}\.?(?::\d{2,5})?(?![\p{L}\p{N}_@/?#-]|\.[\p{L}\p{N}])`,
  "giu",
);

/**
 * Des extensions de fichiers qui ne sont pas des domaines de premier niveau : un « hôte » qui finit ainsi, sans protocole,
 * est un nom de fichier (« fichier.tar.gz », « jquery.min.js », « rapport.pdf#page=3 »). Celles qui sont aussi des domaines
 * (.zip, .mov, .md, .py, .sh, .ai...) n'y sont pas : un tel hôte resterait un lien.
 */
const EXTENSIONS = new Set(
  ("pdf doc docx xls xlsx xlsm ppt pptx odt ods odp rtf txt csv tsv json xml yml yaml toml ini cfg conf log md5 html htm css " +
    "js mjs cjs jsx ts tsx vue php rb java kt swift sql db sqlite bak tmp old lock gz tgz bz bz2 xz tar rar exe msi dmg iso apk " +
    "jpg jpeg png gif bmp tif tiff svg webp heic psd eps raw wav ogg flac aac avi mkv wmv mpeg eml msg ics vcf key pages numbers")
    .split(" "),
);

/**
 * Les domaines de premier niveau en chinois, japonais ou coréen. La seconde lecture (tous les points d'autres écritures
 * ramenés à « . ») ne garde un hôte qui finit en ces écritures que s'il finit par l'un d'eux : sans quoi
 * « 資料は明日。詳細/日程 » deviendrait un lien. Un domaine absent d'ici laisserait passer « pirate。xxx/… » : dans le doute,
 * on l'ajoute (un faux lien coûte une proposition de plus, rien d'autre).
 */
const DOMAINES_ASIATIQUES = new Set([
  // Pays et régions.
  "中国", "中國", "香港", "台湾", "台灣", "新加坡", "澳門", "澳门", "한국",
  // Génériques chinois.
  "公司", "网络", "网址", "在线", "移动", "中文网", "商城", "商店", "集团", "网店", "信息", "机构", "游戏", "企业", "手机", "世界",
  "我爱你", "购物", "时尚", "健康", "招聘", "娱乐", "广东", "佛山", "慈善", "政务", "八卦", "点看", "微博", "天主教", "组织机构",
  // Génériques japonais et coréens.
  "コム", "みんな", "ストア", "セール", "クラウド", "ポイント", "ファッション", "グーグル", "通販", "書籍", "닷컴", "닷넷", "삼성",
]);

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
  // Un hôte sans point n'est pas un lien (« devis/2024 »), sauf une adresse IPv6, toujours entre crochets.
  const nom = u.hostname.toLowerCase().replace(/\.$/, "");
  if (!nom.includes(".") && !nom.startsWith("[")) return null;
  const hote = `${nom.replace(/^www\./, "")}${u.port ? `:${u.port}` : ""}`;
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
 * points pleine largeur ramenés aux leurs), et la barre inverse lue comme « / », comme le fait un navigateur dans une adresse.
 */
function lisible(texte: string, tousLesPoints = false): string {
  const t = sansEntites(texte.replace(INVISIBLES, "")).replace(INVISIBLES, "");
  const p = tousLesPoints
    ? t.replace(POINTS, ".").replace(/\uFF1F/gu, " ")
    : t.replace(POINTS, (_p, i: number, u: string) => (ASIATIQUE.test(suivant(u, i)) ? "\u3002" : "."));
  return p.normalize("NFKC").replaceAll("\\", "/");
}

/** Un lien trouvé sans protocole ni « www. » : son domaine de premier niveau n'est pas une extension de fichier. */
const pasUnFichier = (brut: string) => /^(?:https?:|www\.)/i.test(brut) || !EXTENSIONS.has(premierNiveau(brut));

/**
 * Un hôte seul qui n'est pas une abréviation (« M.Sc.Inf », « Dr.med.dent » non, mais « i.A.Mustermann » oui) : une
 * étiquette de trois signes au moins avant le domaine de premier niveau.
 */
const pasUneAbreviation = (brut: string) => brut.replace(/\.$/, "").split(".").slice(0, -1).some((x) => [...x].length > 2);

/**
 * Les liens d'un texte, sous leur forme comparée, sans doublon, des deux lectures réunies. Avec hotesSeuls, aussi les hôtes
 * seuls de trois niveaux ou plus (pour ce qui part vers d'autres). Le texte d'une action et le contexte du titulaire passent
 * ici tous les deux, avec la même option : la comparaison reste juste (un hôte seul donné couvre ce même hôte).
 */
export function liens(texte: string, hotesSeuls = false): string[] {
  const lire = (t: string, seconde: boolean) => [
    ...[...t.matchAll(LIEN)].map((x) => x[0]),
    ...(hotesSeuls ? [...t.matchAll(HOTE_SEUL)].map((x) => x[0]) : [])
      .filter(pasUneAbreviation)
      // En seconde lecture, un hôte seul tout en chinois, japonais ou coréen est une suite de phrases
      // (« 我们去北京。你好。我爱你 ») : il faut un chemin pour en faire un lien.
      .filter((x) => !seconde || !x.replace(/\.$/, "").split(".").every((e) => TOUT_ASIATIQUE.test(e))),
  ].filter(pasUnFichier);
  // La seconde lecture ne garde un hôte qui finit en chinois, japonais ou coréen que sur un vrai domaine en ces écritures.
  const seconde = lire(lisible(texte, true), true).filter((x) => {
    const n = premierNiveau(x);
    return !TOUT_ASIATIQUE.test(n) || DOMAINES_ASIATIQUES.has(n);
  });
  const vus = [...lire(lisible(texte), false), ...seconde].map(formeLien);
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
