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
