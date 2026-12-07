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

/**
 * Les liens d'un texte : avec un protocole, en « www. », ou un hôte (un nom, une adresse IP, en toutes lettres) suivi d'un
 * port, d'un chemin ou d'une requête ; jamais une adresse de courriel. Un hôte seul (« exemple.fr ») n'en est pas un : trop de
 * noms de fichiers lui ressemblent.
 */
const LIEN =
  /(?:\bhttps?:\/\/[^\s<>"'`]+|\bwww\.[^\s<>"'`]+|(?<![@\p{L}\p{N}_-])(?<![\p{L}\p{N}_-]\.)(?:[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}|\d{1,3}(?:\.\d{1,3}){3})(?::\d{2,5})?[/?][^\s<>"'`]*)/giu;

/**
 * La forme comparée d'un lien : sans protocole, sans « www. », en minuscules, le port, le chemin, la requête et le fragment
 * gardés, sans ponctuation finale ni barre finale. null si ce n'est pas un lien lisible.
 */
export function formeLien(brut: string): string | null {
  const t = brut.replace(/[.,;:!?)\]}»>]+$/u, "");
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`);
  } catch {
    return null;
  }
  // Un hôte sans point n'est pas un lien (« devis/2024 »), sauf une adresse IPv6, toujours entre crochets.
  if (!u.hostname.includes(".") && !u.hostname.startsWith("[")) return null;
  const hote = u.host.toLowerCase().replace(/^www\./, "");
  const chemin = `${u.pathname}${u.search}${u.hash}`.replace(/\/+$/, "");
  return `${hote}${chemin}`.toLowerCase();
}

/**
 * Les caractères qui ne s'affichent pas : de format (largeur nulle, trait d'union conditionnel, sens d'écriture, marque
 * d'ordre des octets), de contrôle sauf les blancs et les fins de ligne, les sélecteurs de variante et le graphème de liaison.
 */
const INVISIBLES = /(?![\t\n\v\f\r\u0085])[\p{Cf}\p{Cc}\p{Variation_Selector}\u034F]/gu;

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
 * Le texte tel qu'un lecteur le voit : sans caractère invisible, les points d'autres écritures ramenés à « . » (en première lecture, hors d'une
 * phrase en chinois, japonais ou coréen), puis en NFKC (lettres, barres et points pleine largeur ramenés aux leurs).
 */
function lisible(texte: string, tousLesPoints = false): string {
  const t = texte.replace(INVISIBLES, "");
  if (tousLesPoints) return t.replace(POINTS, ".").replace(/\uFF1F/gu, " ").normalize("NFKC");
  return t.replace(POINTS, (_p, i: number, u: string) => (ASIATIQUE.test(suivant(u, i)) ? "\u3002" : ".")).normalize("NFKC");
}

/**
 * Les liens d'un texte, sous leur forme comparée, sans doublon, des deux lectures réunies. Le texte d'une action et le
 * contexte du titulaire passent ici tous les deux : la comparaison reste juste.
 */
export function liens(texte: string): string[] {
  const vus = [lisible(texte), lisible(texte, true)].flatMap((t) => [...t.matchAll(LIEN)].map((x) => formeLien(x[0])));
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
  return { liens: new Set(textes.flatMap(liens)), domaines };
}

/**
 * Les liens d'une action que le titulaire n'a jamais donnés : ni dans sa demande, ni dans son portrait, ni sur un domaine
 * qui est le sien. Un lien donné vaut aussi pour ce qu'il contient plus loin (« exemple.fr/devis » couvre
 * « exemple.fr/devis/12 »), jamais pour d'autres paramètres.
 */
export async function liensInconnus(m: Magasin, texte: string, demande: string): Promise<string[]> {
  const l = liens(texte);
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
