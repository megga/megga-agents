// Le texte transmis d'un agent, déclaré à la porte (le contrat : clone/commun/transmis.ts). « Transmettre » pose la réponse
// d'un agent dans la saisie du clone ; le titulaire ajoute ses mots et envoie. La console dit à la porte ce qu'elle a posé
// (le champ « transmis » du message), pour que le moteur ne prenne jamais ces mots-là pour ceux du titulaire. Ce fichier
// tient ce que la saisie retient de ce qui y a été posé, ce qui s'en déclare à l'envoi, et la lecture du champ par la route.
// Des fonctions pures, sans React : la conversation, la route et les essais les partagent.

import { borner } from "./clone-menu";

/**
 * Les bornes du champ, celles de la porte (clone/commun/transmis.ts, BORNES_TRANSMIS) : le nombre de textes transmis d'un
 * message, et la longueur de chacun (celle du texte du message). Plus larges, elles laisseraient partir ce qu'elle refuse.
 */
export const BORNES_TRANSMIS = { nombre: 5, texte: 4000 } as const;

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
  if (valeurs.length > 1 || typeof valeurs[0] !== "string") return null;
  try {
    const v: unknown = JSON.parse(valeurs[0]);
    return Array.isArray(v) ? lireTransmis(v) : null;
  } catch {
    return null;
  }
}

/** Le corps JSON d'un message : la liste n'y est que si elle porte quelque chose (sans elle, le corps d'avant, tel quel). */
export function corpsDuMessage(texte: string, transmis: readonly string[]): { texte: string; transmis?: readonly string[] } {
  return transmis.length ? { texte, transmis } : { texte };
}

/**
 * La saisie et ce que « Transmettre » y a posé : les textes tels que posés, du plus récent au plus ancien. Un texte posé deux
 * fois y est deux fois : `aDeclarer` compte les copies.
 */
export type Brouillon = { texte: string; transmis: readonly string[] };

/** Un texte qui revient au champ, devant ce qui y est : rien ne se perd, rien ne s'écrase, rien ne double. */
export const rendu = (avant: string, t: string) => (avant.trim() && avant.trim() !== t ? `${t}\n\n${avant}` : t);

/**
 * Ce qu'il reste d'un texte transmis quand la saisie qui le portait en `debut` est coupée à `long` unités : lui-même s'il
 * tient avant la coupe, son début si elle le traverse, null si elle le précède. Un texte qui ne s'y trouvait déjà plus tel
 * quel (`debut` négatif : retouché) reste déclaré tel que posé.
 */
function coupe(x: string, debut: number, long: number): string | null {
  if (debut < 0 || debut + x.length <= long) return x;
  return x.slice(0, Math.max(0, long - debut)).trim() || null;
}

/**
 * Un brouillon posé devant un autre (un texte transmis qui arrive, un message refusé qui revient, un brouillon gardé qui en
 * suit un autre), coupé à `max`, la borne de la saisie : le texte que l'écran rend (`rendu`, `borner`), et les deux listes.
 * La borne peut couper un texte transmis plus tôt : ce qui en est déclaré est ce que la saisie en contient encore, sans quoi
 * la porte ne le retrouverait pas tel quel et plus aucun mot du message ne compterait comme ceux du titulaire.
 */
export function composer(devant: Brouillon, derriere: Brouillon, max = Infinity): Brouillon {
  const entier = rendu(derriere.texte, devant.texte);
  const texte = borner(entier, max);
  // Où commence ce qui était écrit, s'il suit (sinon, `rendu` n'a gardé que ce qui arrive).
  const suite = entier.length > devant.texte.length ? entier.length - derriere.texte.length : -1;
  const l: (string | null)[] = [
    ...devant.transmis.map((x) => coupe(x, devant.texte.indexOf(x), texte.length)),
    ...derriere.transmis.map((x) => {
      const i = derriere.texte.indexOf(x);
      return coupe(x, suite < 0 || i < 0 ? -1 : suite + i, texte.length);
    }),
  ];
  const gardes = l.filter((x): x is string => x !== null);
  // Le texte qui arrive était déjà toute la saisie : elle n'en a qu'une copie, la liste aussi.
  return { texte, transmis: suite < 0 ? sansDoublon(gardes) : gardes };
}

/**
 * Le brouillon gardé dans l'onglet (une session expirée, un rechargement), rendu à la saisie avec sa liste : tel quel dans
 * un champ vide ; rien si le titulaire a déjà tapé autre chose ; derrière un texte transmis arrivé avant lui (`recu`), dans la
 * borne de la saisie. Relu une seconde fois, il ne double rien.
 */
export function reprendre(courant: Brouillon, garde: Brouillon, recu: boolean, max: number): Brouillon {
  if (!courant.texte) return garde;
  if (!recu) return courant;
  if (courant.texte.includes(garde.texte)) return { texte: courant.texte, transmis: sansDoublon([...courant.transmis, ...garde.transmis]) };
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

/** Un morceau d'un texte transmis encore dans la saisie, au moins : autant d'unités qui se suivent. */
const MORCEAU = 16;

/**
 * Les hôtes d'un texte (« exemple.ch », et celui de toute adresse et de tout lien), ou une adresse IPv4 : ce qu'un message
 * nomme en peu de signes, et que le moteur lit comme les mots du titulaire.
 */
const HOTE = /[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}|\d{1,3}(?:\.\d{1,3}){3}/gu;
const hotes = (t: string) => t.match(HOTE) ?? [];

/** Un morceau de x, d'au moins MORCEAU unités qui se suivent, est-il dans la saisie ? */
function morceauDe(x: string, saisie: string): boolean {
  if (x.length < MORCEAU || saisie.length < MORCEAU) return false;
  const vus = new Set<string>();
  for (let i = 0; i + MORCEAU <= saisie.length; i++) vus.add(saisie.slice(i, i + MORCEAU));
  for (let i = 0; i + MORCEAU <= x.length; i++) if (vus.has(x.slice(i, i + MORCEAU))) return true;
  return false;
}

/**
 * Reste-t-il quelque chose de ce texte transmis dans la saisie : un morceau de MORCEAU unités qui se suivent, ou une adresse
 * ou un lien qu'il portait. Des mots courants communs aux deux (« bonjour », « pour le ») ne suffisent pas. L'hôte se cherche
 * dans les deux sens et sans la casse : collé à d'autres signes d'un côté (« mailto: », la phrase qui suit), il se lit de l'autre.
 */
function resteDe(x: string, saisie: string): boolean {
  if (morceauDe(x, saisie)) return true;
  const [a, b] = [x.toLowerCase(), saisie.toLowerCase()];
  return hotes(a).some((h) => b.includes(h)) || hotes(b).some((h) => a.includes(h));
}

/**
 * Les textes transmis encore dans le message qui part. Celui que le titulaire a entièrement retiré de la saisie sort de la
 * liste : déclaré, il ne se retrouverait pas, et un message écrit en entier par le titulaire perdrait ses mots. Celui qui y
 * est encore en partie (retouché) reste déclaré tel que posé : la porte ne l'y retrouve plus, et rien du message ne compte
 * alors comme les mots du titulaire (le cas prudent du contrat). Ce tri ne se fait qu'à l'envoi : un texte coupé puis recollé
 * pendant la frappe n'a jamais quitté la liste.
 */
export function restants(transmis: readonly string[], texte: string): string[] {
  const t = net(texte);
  return transmis.filter((x) => {
    const n = net(x);
    return !!n && (t.includes(n) || resteDe(n, t));
  });
}

/**
 * Une copie d'un texte posé plusieurs fois ne se retrouve plus entière (coupée par la borne, ou retouchée), et il en reste
 * quelque chose hors des textes que la porte ôtera : ce reste passerait pour les mots du titulaire.
 */
function copieEntamee(transmis: readonly string[], texte: string): boolean {
  const poses = transmis.map(net);
  const t = net(texte);
  const reste = sansDoublon(poses).sort((a, b) => b.length - a.length).reduce((r, x) => r.split(x).join("\n"), t);
  return sansDoublon(poses).some((x) => {
    // Aucune copie entière : déclaré, le texte ne se retrouve pas, et la porte ne compte déjà aucun mot.
    const entieres = t.split(x).length - 1;
    return entieres > 0 && poses.filter((y) => y === x).length > entieres && resteDe(x, reste);
  });
}

/**
 * Ce que le message déclare à la porte, dans ses bornes. Une copie entamée d'un texte posé plusieurs fois, plus de textes
 * qu'elle n'en admet, ou un texte hors borne : tout le message est déclaré comme transmis (rien n'y compte alors comme les
 * mots du titulaire), plutôt que d'en taire un ou de faire refuser le message.
 */
export function aDeclarer(transmis: readonly string[], texte: string): string[] {
  const t = texte.trim();
  const l = t ? restants(transmis, t) : [];
  if (copieEntamee(l, t)) return [t];
  return lireTransmis(sansDoublon(l)) ?? [t];
}
