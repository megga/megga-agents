import type { Destination, EtatAlerte, RegleAlerte } from "./atelier";
import { TA } from "./textes";

// Les Réglages et le dossier d'un client tels que l'écran Dossiers les dit (toile Console MEGGA, lot D5) : des fonctions pures,
// sans rien du serveur. Le temps écoulé (« Il y a 2 h »), une règle d'alerte en mots et son état, les règles qui envoient à
// une destination, un identifiant libre, la double authentification d'un compte, la date de son mot de passe.

const MINUTE = 60_000;
const HEURE = 60 * MINUTE;
const JOUR = 24 * HEURE;

/** Le jour d'un instant, à Zurich : « 02.09.2026 ». */
const jourDe = (ms: number) => TA.instant(new Date(ms).toISOString()).slice(0, 10);

/**
 * Le temps écoulé depuis un instant (ISO, ou secondes depuis 1970 comme l'atelier les donne) : « À l'instant », « Il y a 5 min »,
 * « Il y a 2 h », « Il y a 3 jours » ; au-delà d'un mois, son jour. Un instant illisible : le tiret de l'inconnu.
 */
export function ilYa(quand: string | number | Date, maintenant: Date): string {
  // Une colonne de date lue sous Postgres arrive en Date, sous SQLite en texte ISO.
  const t = typeof quand === "number" ? quand * 1000 : quand instanceof Date ? quand.getTime() : Date.parse(quand);
  if (!Number.isFinite(t)) return TA.inconnu;
  const ecart = Math.max(0, maintenant.getTime() - t);
  if (ecart < MINUTE) return TA.aLInstant;
  if (ecart < HEURE) return TA.ilYaMinutes(Math.floor(ecart / MINUTE));
  if (ecart < JOUR) return TA.ilYaHeures(Math.floor(ecart / HEURE));
  if (ecart < 31 * JOUR) return TA.ilYaJours(Math.floor(ecart / JOUR));
  return TA.leJour(jourDe(t));
}

/** La date du mot de passe : changé après l'inscription, ou choisi à l'inscription (la ligne du compte n'a pas bougé). */
export function dateMotDePasse(creeLe: string, majLe: string): string {
  const cree = Date.parse(creeLe);
  const maj = Date.parse(majLe);
  if (!Number.isFinite(cree) || !Number.isFinite(maj)) return "";
  return maj - cree > MINUTE ? TA.motDePasseChangeLe(jourDe(maj)) : TA.motDePasseChoisiLe(jourDe(cree));
}

/** Les mesures d'une règle (atelier/alertes.py, MESURES) : son libellé et son unité. */
export type Mesures = Record<string, { libelle: string; unite: string }>;

/** Un seuil avec son unité : « 10 % », « 8 s », « 200 CHF » ; un nombre seul. */
function seuil(v: number, unite: string | undefined, devise: string | null): string {
  const n = TA.nombre(v);
  if (unite === "%" || unite === "s") return `${n} ${unite}`;
  if (unite === "devise" && devise) return `${n} ${devise}`;
  return n;
}

/** Une règle dite en mots : la mesure et son seuil, l'avertissement, la fenêtre de plus d'un jour, le rappel. */
export function descriptionRegle(r: RegleAlerte, mesures: Mesures, devise: string | null): string {
  const m = mesures[r.mesure];
  const libelle = m?.libelle ?? r.mesure;
  const ouiNon = m?.unite === "oui ou non";
  const parties = [ouiNon ? libelle : `${libelle} ${TA.comparaisons[r.comparaison] ?? r.comparaison} ${seuil(r.alerte, m?.unite, devise)}`];
  if (!ouiNon && r.avertissement != null) parties.push(TA.avertissementA(seuil(r.avertissement, m?.unite, devise)));
  if (r.fenetre_jours > 1) parties.push(TA.surJours(r.fenetre_jours));
  if (r.rappel_heures > 0) parties.push(TA.rappelToutes(r.rappel_heures));
  return parties.join(", ");
}

/** L'état d'une ligne, en un mot de couleur (jamais un point) : sa classe de texte, et le ton de son badge plein. */
export type EtatVu = { texte: string; classe: string; ton: "bon" | "souci" | "panne" | "silence" };

const RANG: Record<EtatAlerte["etat"], number> = { ok: 0, sans_donnees: 1, avertissement: 2, alerte: 3 };
const CLASSE: Record<EtatAlerte["etat"], string> = { ok: "text-ok", sans_donnees: "text-faint", avertissement: "text-warn", alerte: "text-rouge" };
const TON: Record<EtatAlerte["etat"], EtatVu["ton"]> = { ok: "bon", sans_donnees: "silence", avertissement: "souci", alerte: "panne" };

/** L'état d'une règle : en pause, ou le pire de ses états client par client (Alerte, Avertissement, Sans données, Bon). */
export function etatRegle(r: RegleAlerte, etats: readonly EtatAlerte[]): EtatVu {
  if (r.en_pause) return { texte: TA.enPause, classe: "text-faint", ton: "silence" };
  const pire = etats.filter((e) => e.regle === r.id).reduce<EtatAlerte["etat"]>((p, e) => (RANG[e.etat] > RANG[p] ? e.etat : p), "ok");
  return { texte: TA.etatsAlerte[pire] ?? pire, classe: CLASSE[pire], ton: TON[pire] };
}

/** Les règles qui envoient à une destination : toutes, leurs noms, ou aucune. */
export function reglesVers(id: string, regles: readonly RegleAlerte[]): string {
  const vers = regles.filter((r) => r.destinations.includes(id));
  if (!vers.length) return TA.aucuneRegle;
  if (vers.length === regles.length) return TA.toutesLesRegles;
  return vers.map((r) => r.nom).join(", ");
}

/** Le genre d'une destination, en mots (E-mail, Slack, Adresse web). */
export const genreDestination = (d: Destination) => TA.genresDestination[d.genre] ?? d.genre;

/** Ce qu'une destination montre d'elle : son genre et son adresse (déjà masquée par l'atelier pour Slack et le web). */
export const nomDestination = (d: Destination) => TA.genreEtAdresse(genreDestination(d), d.adresse);

/** Les genres des destinations, chacun une fois, dans l'ordre : « E-mail, Slack, adresse web ». */
export function genresDe(destinations: readonly Destination[]): string {
  const genres = [...new Set(destinations.map((d) => d.genre))].map((g) => TA.genresDestinationListe[g] ?? g).join(", ");
  return genres ? genres.charAt(0).toUpperCase() + genres.slice(1) : TA.sansDestination;
}

/** Un identifiant libre, tiré d'une base (une mesure, un genre) : courriel, courriel-2… (atelier/alertes.py, ID). */
export function idLibre(base: string, pris: readonly string[]): string {
  const racine = base.replaceAll("_", "-").slice(0, 30) || "regle";
  let id = racine;
  for (let i = 2; pris.includes(id); i++) id = `${racine}-${i}`;
  return id;
}

/**
 * La double authentification d'un compte, en mots : par application, ou aucune ; une clé d'accès se dit à part. Elle est un
 * facteur fort, pas une double authentification : sans le code de l'application, le mot de passe seul ouvre encore le compte
 * (lib/auth.ts ne demande le second facteur qu'avec twoFactorEnabled).
 */
export function doubleDe(f: { cle: boolean; code: boolean }): string {
  const double = f.code ? TA.doubleParApplication : TA.sansDoubleAuthentification;
  return f.cle ? TA.avecCleAcces(double) : double;
}
