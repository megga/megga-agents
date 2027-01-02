import { jourCivilEn, jourEnMots, type Zone } from "@/lib/clone-routines";

// Les intitulés de jour du fil de la conversation (la toile, Main : `.jour`). La planche en pose un en haut du fil et un
// entre deux journées, et son script les écrit avec `jourDe` : « Aujourd'hui », « Hier », sinon le jour de la semaine et
// la date, sans « 1er », et avec l'année quand ce n'est pas l'année en cours (décision de Julien du 13.12.2026). C'est ce que rend `jourEnMots`, qui porte déjà ce vocabulaire pour dire
// quand une routine passera. On l'appelle plutôt que d'en réécrire une seconde, et le fil gagne « Demain » avec lui (un
// message daté d'un peu plus tard que l'horloge du navigateur).
//
// Le découpage se fait sur le jour civil du titulaire, dans son fuseau : c'est la journée qu'il a vécue.

/** La date d'un échange, ou null si la porte n'en donne pas une lisible. Une date déjà lue passe telle quelle. */
export function dateDe(le: unknown): Date | null {
  if (le instanceof Date) return Number.isNaN(le.getTime()) ? null : le;
  if (typeof le !== "string" || !le) return null;
  const d = new Date(le);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Où poser un intitulé de jour dans une suite de messages : avant le premier daté, puis chaque fois que la journée
 * change. Rend, pour chaque message, l'intitulé à écrire avant lui, ou null. Un message sans date lisible n'ouvre pas de
 * journée : il reste sous l'intitulé en cours, plutôt que de couper le fil là où l'on ne sait rien.
 */
export function joursDuFil(messages: readonly { le?: unknown }[], zone: Zone, maintenant: number = Date.now()): (string | null)[] {
  let dernier: number | null = null;
  return messages.map((m) => {
    const d = dateDe(m.le);
    if (!d) return null;
    const civil = jourCivilEn(d.getTime(), zone);
    if (civil === dernier) return null;
    dernier = civil;
    return jourEnMots(d.getTime(), zone, maintenant);
  });
}

/**
 * Une suite rangée par journée (la toile, Journal : `.groupe-jour`), dans l'ordre où elle arrive : un groupe s'ouvre à
 * chaque intitulé que `joursDuFil` poserait. Ce qui précède le premier élément daté reste dans un groupe sans intitulé.
 */
export function parJour<T extends { le?: unknown }>(l: readonly T[], zone: Zone, maintenant: number = Date.now()): { jour: string | null; lignes: T[] }[] {
  const jours = joursDuFil(l, zone, maintenant);
  const groupes: { jour: string | null; lignes: T[] }[] = [];
  l.forEach((x, i) => {
    const jour = jours[i];
    if (jour !== null || !groupes.length) groupes.push({ jour, lignes: [] });
    groupes[groupes.length - 1].lignes.push(x);
  });
  return groupes;
}

type Bulle = { id: number | string; cle?: string; auteur: string; texte: string };

type Joint = { texte: string; pieces?: readonly unknown[]; photos?: readonly { id: string }[] };

/** Le message relu est-il celui envoyé : son texte, son nombre de pièces, et les mêmes photos dans le même ordre. */
export const estLeMessage = (x: Joint, e: { t: string; n: number; photos?: readonly string[] }): boolean =>
  x.texte === e.t && (x.pieces?.length ?? 0) === e.n && (x.photos ?? []).map((p) => p.id).join() === (e.photos ?? []).join();

/**
 * Les envois retrouvés à la porte : chacun reconnu à son texte, à son nombre de pièces et à ses photos, après ce qui était connu à son envoi.
 * Rend, pour la bulle locale de chacun, l'identifiant de sa demande.
 */
export function envoisRetrouves(attente: ReadonlyMap<string, { t: string; n: number; photos?: readonly string[]; connu: number }>, relues: readonly (Bulle & Joint)[]): Map<string, number> {
  const retrouves = new Map<string, number>();
  for (const [local, p] of attente) {
    const x = relues.find((x) => typeof x.id === "number" && x.id > p.connu && x.auteur === "titulaire" && estLeMessage(x, p));
    if (x) retrouves.set(local, x.id as number);
  }
  return retrouves;
}

/**
 * Les bulles à l'écran et celles relues à la porte, chacune une fois, dans l'ordre ; puis les bulles locales encore en
 * attente. `retrouves` : chaque envoi local reconnu à la porte et l'identifiant de sa demande ; ses bulles locales (la
 * demande, et `-r`, la réponse) s'en vont. Celles qui les remplacent gardent leur clé d'écran : le même échange n'est pas
 * remonté, une ligne ouverte le reste et garde le focus.
 */
export function fusionnerBulles<T extends Bulle>(vues: readonly T[], relues: readonly T[], retrouves: ReadonlyMap<string, number>): T[] {
  const parId = new Map<number, T>();
  for (const x of [...vues, ...relues]) {
    if (typeof x.id !== "number") continue;
    const cle = x.cle ?? parId.get(x.id)?.cle;
    parId.set(x.id, cle ? { ...x, cle } : x);
  }
  const l = [...parId.values()].sort((a, b) => (a.id as number) - (b.id as number));
  const prises = new Set(l.map((x) => x.cle));
  const nommer = (rang: number, cle: string) => {
    if (rang < 0 || l[rang].cle || prises.has(cle)) return;
    l[rang] = { ...l[rang], cle };
    prises.add(cle);
  };
  for (const [local, id] of retrouves) {
    const demande = l.findIndex((x) => x.id === id);
    if (demande < 0) continue;
    nommer(demande, local);
    const reponse = vues.find((x) => x.id === `${local}-r`);
    if (!reponse) continue;
    // La réponse : la même bulle du clone avant la demande suivante, sinon la première (un autre message a pu s'y glisser).
    const suivante = l.findIndex((x, i) => i > demande && x.auteur === "titulaire");
    const siennes = l.slice(demande + 1, suivante < 0 ? undefined : suivante);
    const pareille = siennes.findIndex((x) => x.texte === reponse.texte);
    if (siennes.length) nommer(demande + 1 + Math.max(0, pareille), reponse.id as string);
  }
  return [...l, ...vues.filter((x) => typeof x.id === "string" && !retrouves.has(x.id.replace(/-r$/, "")))];
}
