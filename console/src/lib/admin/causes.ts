import type { Alerte } from "./atelier";
import { causeMeta, type CauseMeta } from "./meta-refus";
import { SOUCIS_DU_JOURNAL, type ClientReleve } from "./releves";
import { estEnCours, texteGenre } from "./suivi";
import { TA } from "./textes";

// La gravité des soucis et les alertes d'une entreprise (toile Console MEGGA, Entreprises.dc.html, E-Cause et E-Plusieurs) :
// le badge d'une carte et de l'en-tête dit le souci le plus grave, puis le plus récent ; un clic ouvre le Suivi sur ses
// alertes, triées par gravité puis de la plus récente à la plus ancienne, la plus grave ouverte sur sa cause. Un envoi refusé
// par Meta se range par code : une ligne « Code 131047, 3 fois ». Fonctions pures, pour les pages du serveur et les essais.

/** alerte : ce qui empêche l'agent de répondre ou d'envoyer ; avert : ce qui le gêne ; bon : un souci résolu. */
export type Niveau = "alerte" | "avert" | "bon";

const ALERTES: readonly string[] = [
  "envoi_refuse",
  "envoi_echec",
  "rappel_echec",
  "voix_echec",
  "agent_en_panne",
  "porte_injoignable",
  "conteneur_injoignable",
  "conteneur_demarrage",
  "conteneur_transmission",
  "conteneur_rappels",
  "conteneur_pont",
  "installation_silencieuse",
  "installation_revoquee",
  "installation_absente",
  "licence_expiree",
  "licence_hors_delai",
  "mise_a_jour_bloquee",
  "ordre_refuse",
  "ordre_echec",
];

/** La gravité d'un genre : une alerte s'il est dans la liste, sinon un avertissement (un genre inconnu aussi). */
export function graviteDe(genre: string): Exclude<Niveau, "bon"> {
  return ALERTES.includes(genre) ? "alerte" : "avert";
}

const RANG: Record<Niveau, number> = { alerte: 0, avert: 1, bon: 2 };

/**
 * Le souci que montre une carte : le plus grave, puis le plus récent (le dernier jour du relevé où il paraît), puis le plus
 * nombreux. Les tours en échec et les soucis du journal du noyau, comme soucisDe (releves.ts).
 */
export function souciPrincipal(c: ClientReleve): { genre: string; nombre: number } | null {
  const vus = new Map<string, { nombre: number; dernier: string }>();
  const voir = (genre: string, jour: string, n: number) => {
    if (!(n > 0)) return;
    const v = vus.get(genre);
    vus.set(genre, { nombre: (v?.nombre ?? 0) + n, dernier: v && v.dernier > jour ? v.dernier : jour });
  };
  for (const [jour, j] of Object.entries(c.jours)) {
    voir("tour_echec", jour, j.tours_en_echec);
    for (const g of SOUCIS_DU_JOURNAL) voir(g, jour, j.journal?.[g]?.nombre ?? 0);
  }
  if (!vus.has("tour_echec") && c.totaux.tours_en_echec > 0) vus.set("tour_echec", { nombre: c.totaux.tours_en_echec, dernier: "" });
  const l = [...vus.entries()].sort(
    ([g1, a], [g2, b]) => RANG[graviteDe(g1)] - RANG[graviteDe(g2)] || b.dernier.localeCompare(a.dernier) || b.nombre - a.nombre || g1.localeCompare(g2),
  );
  return l.length ? { genre: l[0][0], nombre: l[0][1].nombre } : null;
}

/** Une ligne des alertes du Suivi ; cause : un refus de Meta, qui s'ouvre sur son code. */
export type LigneAlerte = {
  cle: string;
  genre: string;
  nom: string;
  sous: string | null;
  quand: number | null;
  niveau: Niveau;
  cause: CauseMeta | null;
};

const plusRecent = (a: number | null, b: number | null) => (b ?? -Infinity) - (a ?? -Infinity);

/**
 * Les alertes d'une entreprise en lignes : les envois refusés par Meta rangés par code (le plus récent donne la date et le
 * message), les autres une par une ; un souci résolu est « Bon ». Puis les alertes d'abord, les avertissements ensuite,
 * chacun de la plus récente à la plus ancienne (un instant inconnu en dernier).
 */
export function lignesAlertes(alertes: readonly Alerte[]): LigneAlerte[] {
  const refus = new Map<string, { cause: CauseMeta; n: number; quand: number | null }>();
  const autres: LigneAlerte[] = [];
  alertes.forEach((a, i) => {
    if (a.genre === "envoi_refuse" && a.resolue == null) {
      const cause = causeMeta(a.detail);
      const cle = cause.code !== null ? `meta:${cause.code}` : `meta:?${cause.brut}`;
      const v = refus.get(cle);
      if (!v) refus.set(cle, { cause, n: 1, quand: a.quand });
      else {
        v.n += 1;
        if (plusRecent(v.quand, a.quand) > 0) {
          v.quand = a.quand;
          v.cause = cause;
        }
      }
      return;
    }
    const enCours = estEnCours(a);
    autres.push({
      cle: `${a.genre}:${a.quand ?? "?"}:${i}`,
      genre: a.genre,
      nom: texteGenre(a.genre),
      sous: enCours ? TA.enCours : a.resolue ? TA.resolueLe(TA.moment(a.resolue)) : null,
      quand: a.quand,
      niveau: a.resolue != null && !enCours ? "bon" : graviteDe(a.genre),
      cause: null,
    });
  });
  const causes: LigneAlerte[] = [...refus.entries()].map(([cle, v]) => ({
    cle,
    genre: "envoi_refuse",
    nom: texteGenre("envoi_refuse"),
    sous: v.cause.code !== null ? TA.codeFois(v.cause.code, v.n) : null,
    quand: v.quand,
    niveau: "alerte",
    cause: v.cause,
  }));
  return [...causes, ...autres].sort((a, b) => RANG[a.niveau] - RANG[b.niveau] || plusRecent(a.quand, b.quand));
}

/** Combien d'autres alertes que celle du badge (les avertissements ne comptent que sans aucune alerte). */
export function enPlus(l: readonly LigneAlerte[]): number {
  const nAl = l.filter((x) => x.niveau === "alerte").length;
  const nAv = l.filter((x) => x.niveau === "avert").length;
  return Math.max(0, (nAl || nAv) - 1);
}

/** La ligne ouverte à l'arrivée : « haut », la première qui a une cause ; sinon la clé demandée, si elle s'ouvre. */
export function ligneOuverte(l: readonly LigneAlerte[], demande: string | null | undefined): string | null {
  const ouvrables = l.filter((x) => x.cause);
  if (demande === "haut") return ouvrables[0]?.cle ?? null;
  return ouvrables.find((x) => x.cle === demande)?.cle ?? null;
}
