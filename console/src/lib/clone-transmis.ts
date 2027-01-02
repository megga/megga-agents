// Le texte transmis d'un agent, déclaré à la porte (le contrat : clone/commun/transmis.ts). « Transmettre » pose la réponse
// d'un agent dans la saisie du clone ; le titulaire ajoute ses mots et envoie. La console dit à la porte ce qu'elle a posé
// (le champ « transmis » du message), pour que le moteur ne prenne jamais ces mots-là pour ceux du titulaire. Ce fichier
// tient ce que la saisie retient de ce qui y a été posé, ce qui s'en déclare à l'envoi, et la lecture du champ par la route.
// Des fonctions pures, sans React : la conversation, la route et les essais les partagent.

import { borner } from "./clone-menu";

/**
 * Les bornes du champ, celles de la porte (clone/commun/transmis.ts, BORNES_TRANSMIS) : le nombre de textes transmis d'un
 * message, et la longueur de chacun (celle du texte du message). Plus larges, elles laisseraient partir ce qu'elle refuse.
 * `json` : la liste d'un formulaire, écrite en JSON (six signes par unité au plus, les guillemets et les virgules).
 */
export const BORNES_TRANSMIS = { nombre: 5, texte: 4000, json: 5 * (6 * 4000 + 3) + 2 } as const;

/** Comme la porte compare : les fins de ligne d'un formulaire (CRLF) et les blancs autour ne font pas manquer un texte. */
const net = (t: string) => t.replace(/\r\n?/g, "\n").trim();

const sansDoublon = (l: readonly string[]) => [...new Set(l)];

/**
 * Le champ « transmis » relu comme la porte le relit (lireTransmis du contrat) : absent, aucune liste ; sinon au plus
 * BORNES_TRANSMIS.nombre textes, chacun non vide et d'au plus BORNES_TRANSMIS.texte unités, rendus rognés et sans doublon.
 * Null : mal formé ou hors bornes, la route refuse le message sans rien envoyer.
 */
export function lireTransmis(v: unknown): string[] | null {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > BORNES_TRANSMIS.nombre) return null;
  const l: string[] = [];
  for (const x of v) {
    if (typeof x !== "string" || x.length > BORNES_TRANSMIS.texte) return null;
    const t = x.trim();
    if (!t) return null;
    if (!l.includes(t)) l.push(t);
  }
  return l;
}

/**
 * Le même champ dans un formulaire : une fois au plus, et sa valeur est la liste en JSON. Les valeurs reçues sous ce nom ;
 * null pour un champ répété, un fichier, un JSON illisible ou autre chose qu'une liste (« null » compris).
 */
export function lireTransmisDuFormulaire(valeurs: readonly unknown[]): string[] | null {
  if (!valeurs.length) return [];
  if (valeurs.length > 1 || typeof valeurs[0] !== "string" || valeurs[0].length > BORNES_TRANSMIS.json) return null;
  try {
    const v: unknown = JSON.parse(valeurs[0]);
    return Array.isArray(v) ? lireTransmis(v) : null;
  } catch {
    return null;
  }
}

/** Le corps JSON d'un message : une liste (les textes transmis, les identifiants des photos) n'y est que si elle porte quelque chose. */
export function corpsDuMessage(texte: string, transmis: readonly string[], photos: readonly string[] = []): { texte: string; transmis?: readonly string[]; photos?: readonly string[] } {
  return { texte, ...(transmis.length ? { transmis } : {}), ...(photos.length ? { photos } : {}) };
}

/**
 * La saisie et ce que « Transmettre » y a posé : les textes tels que posés, du plus récent au plus ancien. Un texte posé deux
 * fois y est deux fois.
 *
 * La règle : un texte posé y reste tant que le champ n'a pas été vidé. Intact à l'envoi, les mots autour comptent comme ceux
 * du titulaire ; retouché, coupé ou effacé, rien du message ne compte (`aDeclarer`). La console ne cherche pas à dire ce qui,
 * dans un reste, vient encore de l'agent.
 */
export type Brouillon = { texte: string; transmis: readonly string[] };

/**
 * Le brouillon à l'écran. `vides` : les textes posés dans une saisie vidée depuis, au cas où une annulation les ramène. Ils
 * s'oublient quand le code écrit lui-même le champ (un envoi, un texte transmis) : l'annulation ne remonte pas au-delà.
 */
export type Saisie = Brouillon & { vides: readonly string[] };

/**
 * Le geste d'une frappe, quand il compte : une annulation (ou son rétablissement), ou un texte tapé ou collé à la place de
 * tout ce que le champ portait.
 */
export type Geste = "annuler" | "remplacer";

/** Les copies entières de chaque texte dans la saisie, chacune à sa place : les plus longs d'abord, comme `intacts`. */
function presents(textes: readonly string[], texte: string): string[] {
  const l: string[] = [];
  let reste = texte;
  for (const x of sansDoublon(textes).sort((a, b) => b.length - a.length)) {
    const morceaux = reste.split(x);
    for (let n = morceaux.length - 1; n > 0; n--) l.push(x);
    reste = morceaux.join("\0");
  }
  return l;
}

/**
 * Le titulaire écrit dans le champ. Vidé (des blancs seuls aussi), ou remplacé d'un coup, la liste repart de rien. Un texte
 * posé qui y est ou y revient entier garde sa place dans la liste, une fois par copie. Une annulation qui ramène autre chose
 * que ce qu'elle défait remet dans la liste tout ce qui a été vidé, retouché ou non.
 */
export function saisir(s: Saisie, texte: string, geste?: Geste): Saisie {
  const vides = sansDoublon([...s.transmis, ...s.vides]);
  if (!texte.trim()) return { texte, transmis: [], vides };
  const la = presents(vides, texte);
  if (geste === "remplacer" && !la.length) return { texte, transmis: [], vides };
  const ramene = geste === "annuler" && !s.texte.includes(texte);
  return { ...s, texte, transmis: reunir(ramene ? reunir(s.transmis, s.vides) : s.transmis, la) };
}

/** Deux listes pour une même saisie : chaque texte y garde le plus grand nombre de copies des deux. */
function reunir(a: readonly string[], b: readonly string[]): string[] {
  const l = [...a];
  for (const x of sansDoublon(b)) {
    const n = (m: readonly string[]) => m.filter((y) => y === x).length;
    for (let manque = n(b) - n(a); manque > 0; manque--) l.push(x);
  }
  return l;
}

/** Un texte qui revient au champ, devant ce qui y est : rien ne se perd, rien ne s'écrase, rien ne double. */
export const rendu = (avant: string, t: string) => (avant.trim() && avant.trim() !== t ? `${t}\n\n${avant}` : t);

/**
 * Un brouillon posé devant un autre (un texte transmis qui arrive, un message refusé qui revient, un brouillon gardé qui en
 * suit un autre), coupé à `max`, la borne de la saisie : le texte que l'écran rend (`rendu`, `borner`), et les deux listes.
 * Un texte transmis que la borne coupe reste déclaré tel que posé, comme un texte retouché.
 */
export function composer(devant: Brouillon, derriere: Brouillon, max = Infinity): Brouillon {
  const entier = rendu(derriere.texte, devant.texte);
  // Rien ne suit (`rendu`) : le champ était vide, ou n'avait que ce texte. Les deux listes parlent alors des mêmes copies.
  const seul = entier === devant.texte;
  return { texte: borner(entier, max), transmis: seul ? reunir(devant.transmis, derriere.transmis) : [...devant.transmis, ...derriere.transmis] };
}

/**
 * Le brouillon gardé dans l'onglet (une session expirée, un rechargement), rendu à la saisie avec sa liste : tel quel dans
 * un champ vide ; rien si le titulaire a déjà tapé autre chose ; derrière un texte transmis arrivé avant lui (`recu`), dans la
 * borne de la saisie. Relu une seconde fois, il ne double rien.
 */
export function reprendre(courant: Brouillon, garde: Brouillon, recu: boolean, max: number): Brouillon {
  if (!courant.texte) return garde;
  if (!recu) return courant;
  if (courant.texte.includes(garde.texte)) return { texte: courant.texte, transmis: reunir(courant.transmis, garde.transmis) };
  return composer(courant, garde, max);
}

/** La liste gardée dans l'onglet à côté du brouillon, relue : des textes non vides, sinon rien. */
export function lireGardes(brut: string | null): string[] {
  try {
    const v: unknown = JSON.parse(brut ?? "null");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x.trim()) : [];
  } catch {
    return [];
  }
}

/**
 * Chaque texte posé se retrouve-t-il entier dans le message, à sa propre place ? Les plus longs d'abord : un texte contenu
 * dans un autre ne passe pas pour retrouvé là où l'autre l'est.
 */
function intacts(transmis: readonly string[], texte: string): boolean {
  let reste = net(texte);
  for (const x of transmis.map(net).sort((a, b) => b.length - a.length)) {
    const i = reste.indexOf(x);
    if (i < 0) return false;
    reste = `${reste.slice(0, i)}\0${reste.slice(i + x.length)}`;
  }
  return true;
}

/**
 * Ce que le message déclare à la porte, dans ses bornes : les textes posés s'ils sont tous intacts. Sinon, ou s'il y en a plus
 * que la porte n'en admet, tout le message est déclaré comme transmis : rien n'y compte alors comme les mots du titulaire.
 */
export function aDeclarer(transmis: readonly string[], texte: string): string[] {
  const t = texte.trim();
  const l = t ? transmis.filter((x) => x.trim()) : [];
  if (!l.length) return [];
  return (intacts(l, t) && lireTransmis(sansDoublon(l))) || [t];
}
