// Les longs textes nettoyés par morceaux : enForme rend exactement ce que rend String.prototype.normalize, sans jamais lui
// donner plus de MORCEAU_FORME signes à la fois.
//
// Un morceau s'arrête devant un signe qui ne se lie à rien de ce qui le précède (coupeSure) : les deux côtés se nettoient alors
// chacun de leur côté, et leurs résultats se suivent. Un passage sans coupe sûre est rangé et composé signe à signe, comme le
// dit l'annexe 15 d'Unicode : décomposé, ses marques rangées par classe, puis composé. Aucune table à tenir à jour : les
// compositions et les classes viennent du moteur lui-même, donc de sa version d'Unicode.
//
// Un module sans import : la passerelle, le relais et l'instance s'en servent, et Node le charge tel quel (clone/outils).

/** Les quatre formes d'Unicode. */
export type Forme = "NFC" | "NFD" | "NFKC" | "NFKD";

/** La longueur d'un morceau, en unités de texte : la plus longue entrée donnée à `normalize`. */
export const MORCEAU_FORME = 256;

/**
 * Les signes qui peuvent se lier à ce qui les précède, dans l'une des quatre formes : les marques, celles du japonais en
 * demi-chasse (U+FF9E, U+FF9F), les voyelles du kirat rai.
 */
const LIES = /[\p{M}\uFF9E\uFF9F\u{16D63}-\u{16D6A}]/u;

/** Les jamos du coréen, de toutes les largeurs, hors des consonnes de tête : seuls une voyelle et une finale se lient. */
const JAMOS = /[\u1160-\u11FF\u3130-\u318F\uD7B0-\uD7FF\uFFA0-\uFFDC]/;
const TETE = /[\u1100-\u1112]$/;
const VOYELLE = /[\u1161-\u1175]$/;
const FINALE = /^[\u11A8-\u11C2]/;

/** Un jamo se lie-t-il au signe d'avant ? Une voyelle à une consonne de tête, une finale à une voyelle ou à sa syllabe. */
function jamoLie(avant: string, jamo: string): boolean {
  const [a, b] = [avant.normalize("NFKD"), jamo.normalize("NFKD")];
  return FINALE.test(b) ? VOYELLE.test(a) : VOYELLE.test(b) && TETE.test(a);
}

/** Le texte se coupe-t-il à `k` sans changer sa forme ? Jamais au milieu d'une paire, jamais devant un signe qui se lie. */
export function coupeSure(t: string, k: number): boolean {
  const c = t.charCodeAt(k);
  if (c < 0x300) return true;
  if (c >= 0xdc00 && c <= 0xdfff && (t.charCodeAt(k - 1) & 0xfc00) === 0xd800) return false;
  if (JAMOS.test(t[k])) return !jamoLie(t[k - 1], t[k]);
  return !LIES.test(String.fromCodePoint(t.codePointAt(k)!));
}

/** Le rang de chaque marque dans l'ordre des classes, lu une seule fois, au premier passage sans coupe sûre. */
let rangs: Map<string, number> | undefined;

/**
 * Le rang d'un signe déjà décomposé ; 0 pour un signe qui ne se range pas. Deux marques de classes différentes, posées à
 * l'envers, reviennent dans l'ordre : c'est ce que `avant` demande au moteur. U+0334 a la plus petite classe, U+0345 la plus
 * grande : une marque qui ne se range ni devant l'une ni derrière l'autre n'a pas de classe.
 */
function rang(signe: string): number {
  if (!rangs) {
    const avant = (a: string, b: string) => a !== b && (b + a).normalize("NFD") === a + b;
    const marques: string[] = [];
    for (let c = 0x300; c < 0x20000; c++) {
      const s = String.fromCodePoint(c);
      if (/\p{M}/u.test(s) && s.normalize("NFD") === s && (avant(s, "\u0345") || avant("\u0334", s))) marques.push(s);
    }
    marques.sort((a, b) => (avant(a, b) ? -1 : avant(b, a) ? 1 : 0));
    let r = 1;
    rangs = new Map(marques.map((s, i) => [s, i && avant(marques[i - 1], s) ? ++r : r]));
  }
  return rangs.get(signe) ?? 0;
}

/** Un passage sans coupe sûre, rangé et composé signe à signe. */
function signeASigne(passage: string, forme: Forme): string {
  const decomposee = forme === "NFC" || forme === "NFD" ? "NFD" : "NFKD";
  let ordre = "";
  let marques: string[] = [];
  for (const c of passage)
    for (const x of c.normalize(decomposee)) {
      const r = rang(x);
      if (r) marques[r] = (marques[r] ?? "") + x;
      else {
        ordre += marques.join("") + x;
        marques = [];
      }
    }
  ordre += marques.join("");
  if (forme === decomposee) return ordre;
  // Composer : un signe rejoint sa base si aucune marque laissée entre eux n'a un rang égal ou plus grand, et si le moteur
  // fait des deux un seul signe.
  let sortie = "";
  let base = "";
  let reste = "";
  let dernier = 0;
  for (const x of ordre) {
    const r = rang(x);
    if (base && (!reste || dernier < r)) {
      const y = (base + x).normalize("NFC");
      if (y === String.fromCodePoint(y.codePointAt(0)!)) {
        base = y;
        continue;
      }
    }
    if (r) {
      reste += x;
      dernier = r;
    } else {
      sortie += base + reste;
      base = x;
      reste = "";
    }
  }
  return sortie + base + reste;
}

/** Un signe hors de l'ASCII : un texte qui n'en a aucun est déjà dans les quatre formes. */
const HORS_ASCII = /[\u0080-\uFFFF]/;

/**
 * Le texte dans la forme demandée, au signe près celui de `t.normalize(forme)`. Seuls les morceaux que la forme change sont
 * remplacés : un texte déjà dans sa forme est rendu tel quel, sans copie.
 */
export function enForme(t: string, forme: Forme): string {
  if (t.length <= MORCEAU_FORME) return t.normalize(forme);
  if (!HORS_ASCII.test(t)) return t;
  const morceaux: string[] = [];
  let garde = 0;
  for (let i = 0; i < t.length; ) {
    let j = Math.min(i + MORCEAU_FORME, t.length);
    while (j > i && j < t.length && !coupeSure(t, j)) j--;
    const entier = j > i;
    if (!entier) for (j = i + MORCEAU_FORME; j < t.length && !coupeSure(t, j); ) j++;
    const lu = t.slice(i, j);
    const mis = entier ? lu.normalize(forme) : signeASigne(lu, forme);
    if (mis !== lu) {
      morceaux.push(t.slice(garde, i), mis);
      garde = j;
    }
    i = j;
  }
  if (!garde) return t;
  morceaux.push(t.slice(garde));
  return morceaux.join("");
}
