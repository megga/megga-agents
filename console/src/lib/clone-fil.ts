import { TC } from "@/lib/textes-clone";

// Les jours du fil de la conversation (la toile, Main : `.jour`). La planche pose un intitulé en haut du fil et un entre
// deux journées ; son script écrit ces intitulés avec une seule fonction, `jourDe` : « Aujourd'hui », « Hier », sinon le
// jour de la semaine suivi de la date. C'est le vocabulaire que `TC.routine` porte déjà, puisque la toile s'en sert aussi
// pour dire quand une routine passera : on le reprend plutôt que d'écrire les mois une seconde fois.
//
// Le découpage se fait sur le jour local du titulaire, celui que son navigateur connaît : c'est la journée qu'il a vécue,
// pas celle du serveur.

const R = TC.routine;

/** Le jour civil d'une date, dans le fuseau local : deux dates du même jour donnent le même nombre. */
const jourCivil = (d: Date) => Math.floor((d.getTime() - d.getTimezoneOffset() * 60_000) / 86_400_000);

/** La date d'un échange, ou null si la porte n'en donne pas une lisible. Une date déjà lue passe telle quelle. */
export function dateDe(le: unknown): Date | null {
  if (le instanceof Date) return Number.isNaN(le.getTime()) ? null : le;
  if (typeof le !== "string" || !le) return null;
  const d = new Date(le);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * L'intitulé du jour d'un message, comme la toile l'écrit : « Aujourd'hui », « Hier », sinon « Jeudi 3 déc. ».
 * `maintenant` est donné pour que l'essai ne dépende pas de l'heure qu'il est.
 */
export function jourDuFil(le: unknown, maintenant: Date = new Date()): string | null {
  const d = dateDe(le);
  if (!d) return null;
  const ecart = jourCivil(d) - jourCivil(maintenant);
  if (ecart === 0) return R.aujourdhui;
  if (ecart === -1) return R.hier;
  const jour = R.jours[d.getDay()].replace(/^./, (c) => c.toUpperCase());
  return R.date(jour, d.getDate(), R.mois[d.getMonth()]);
}

/**
 * Où poser un intitulé de jour dans une suite de messages : avant le premier, puis chaque fois que le jour change.
 * Rend, pour chaque message, l'intitulé à écrire avant lui, ou null. Un message sans date lisible n'en ouvre pas un
 * nouveau : il reste sous le dernier intitulé posé, plutôt que de couper le fil là où on ne sait rien.
 */
export function joursDuFil(messages: readonly { le?: unknown }[], maintenant: Date = new Date()): (string | null)[] {
  let dernier: number | null = null;
  let premierPose = false;
  return messages.map((m) => {
    const d = dateDe(m.le);
    if (!d) return null;
    const civil = jourCivil(d);
    if (premierPose && civil === dernier) return null;
    dernier = civil;
    premierPose = true;
    return jourDuFil(d, maintenant);
  });
}
