import type { Base, Valeur } from "@/lib/donnees/base";
import type { Acces } from "./acces";

// Le journal de l'admin : chaque écriture, réussie ou refusée, et chaque conversation ouverte.
// Jamais un secret : le détail passe toujours par nettoyer, ici même, avant d'être écrit.

export const LIGNES_PAR_PAGE = 50;

/** cible : "client:<id>", "compte:<id>", "role:<id>", "membre:<id>", "invitation:<id>". */
export type LigneJournal = {
  id: number;
  quand: string;
  qui: string | null;
  courriel: string | null;
  action: string;
  cible: string | null;
  resultat: string;
  detail: unknown;
  /** La photo de qui a agi (lue dans la table user) ; null pour le serveur ou un compte sans photo. */
  image: string | null;
};

export type FiltresJournal = {
  membre?: string;
  action?: string;
  client?: string;
  /** Plusieurs cibles entières (« client:<id> », « compte:<utilisateur> » d'un clone) : le filtre Client de l'écran. */
  cibles?: string[];
  /** Réussi (ok), Refusé (refuse …) : le filtre Résultat de l'écran ; les deux, ou aucun, laissent tout passer. */
  resultats?: ("ok" | "refuse")[];
  depuis?: string;
  jusqua?: string;
  page: number;
};

/**
 * La recherche du journal en Dossiers (lot D4) : un texte cherché dans le courriel de qui a agi et dans la cible ; actions
 * et clients : les actions dont le libellé contient ce texte, les clients dont le nom le contient (lus par l'appelant).
 */
export type RechercheJournal = { texte: string; actions: string[]; clients: string[] };

const MASQUE = "[masqué]";
const CLE_SECRETE = /jeton|cle|token|secret|passe|password|authorization/i;
/** Le numéro d'une personne : sous la clé personne, avec ou sans « + » ; ailleurs, seulement la forme internationale. */
const NUMERO = /^\+?\d{6,20}$/;
const INTERNATIONAL = /^\+\d{6,20}$/;
/** Au-delà, le détail sérialisé est coupé : le journal ne se remplit pas d'un corps démesuré. */
const DETAIL_MAX = 2048;

/**
 * Le détail sans secret, à toute profondeur. Un numéro de personne est réduit à ses quatre derniers chiffres : sous la clé
 * personne, ou partout sous sa forme internationale (+ et 6 à 20 chiffres). Un identifiant de client tout en chiffres
 * (« 1234567 », dans client ou perimetre) reste entier. cle : la clé sous laquelle se trouve la valeur.
 */
export function nettoyer(detail: unknown, cle: string | null = null): unknown {
  if (typeof detail === "string") return (cle === "personne" ? NUMERO : INTERNATIONAL).test(detail) ? "…" + detail.slice(-4) : detail;
  if (Array.isArray(detail)) return detail.map((v) => nettoyer(v, cle));
  if (detail && typeof detail === "object") {
    return Object.fromEntries(Object.entries(detail).map(([k, v]) => [k, CLE_SECRETE.test(k) ? MASQUE : nettoyer(v, k)]));
  }
  return detail;
}

/**
 * Une cible « genre:valeur » : la valeur d'un genre secret masquée ; le numéro d'une personne réduit à ses quatre derniers
 * chiffres ; toute autre valeur entière (un identifiant de client peut être tout en chiffres).
 */
function nettoyerCible(cible: string | null): string | null {
  if (cible === null) return null;
  const i = cible.indexOf(":");
  if (i < 0) return nettoyer(cible) as string;
  const genre = cible.slice(0, i);
  const valeur = cible.slice(i + 1);
  if (CLE_SECRETE.test(genre)) return `${genre}:${MASQUE}`;
  return `${genre}:${genre === "personne" ? (nettoyer(valeur, "personne") as string) : valeur}`;
}

/** Nettoie lui-même la cible et le détail ; le détail sérialisé est coupé à DETAIL_MAX caractères. */
export async function noter(b: Base, e: Omit<LigneJournal, "id" | "quand" | "image">, maintenant = new Date()): Promise<void> {
  const detail = nettoyer(e.detail);
  const texte = detail === undefined || detail === null ? null : (JSON.stringify(detail)?.slice(0, DETAIL_MAX) ?? null);
  await b.ecrire("INSERT INTO admin_journal (quand, qui, courriel, action, cible, resultat, detail) VALUES (?, ?, ?, ?, ?, ?, ?)",
    maintenant.toISOString(), e.qui, e.courriel, e.action, nettoyerCible(e.cible), e.resultat, texte);
}

type Ligne = Omit<LigneJournal, "detail" | "image"> & { detail: string | null; image: string | null };

const ZURICH = new Intl.DateTimeFormat("en-US", {
  timeZone: "Europe/Zurich",
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

/** L'avance de Zurich sur UTC, en millisecondes, à un instant donné (une heure en hiver, deux en été). */
function avanceZurich(t: number): number {
  const p = Object.fromEntries(ZURICH.formatToParts(new Date(t)).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(t / 1000) * 1000;
}

/** Le premier instant (ISO UTC) d'un jour AAAA-MM-JJ de Zurich, le fuseau où l'écran montre le journal (TA.instant). */
function debutJour(jour: string): string {
  const minuitUtc = Date.parse(`${jour}T00:00:00Z`);
  return new Date(minuitUtc - avanceZurich(minuitUtc - avanceZurich(minuitUtc))).toISOString();
}

const lendemain = (jour: string) => new Date(Date.parse(`${jour}T00:00:00Z`) + 24 * 3600 * 1000).toISOString().slice(0, 10);

/** Ce que le membre voit, puis ses filtres. Limité à une liste : ses propres gestes et ceux qui touchent ses clients. */
function conditions(a: Acces, f: FiltresJournal, r?: RechercheJournal): { sql: string; valeurs: Valeur[] } {
  const c: string[] = [];
  const valeurs: Valeur[] = [];
  const et = (sql: string, ...v: Valeur[]) => {
    c.push(sql);
    valeurs.push(...v);
  };
  if (a.perimetre !== "tous") {
    const cibles = a.perimetre.map((client) => `client:${client}`);
    if (cibles.length) et(`(qui = ? OR cible IN (${cibles.map(() => "?").join(", ")}))`, a.utilisateur, ...cibles);
    else et("qui = ?", a.utilisateur);
  }
  if (f.membre) et("qui = ?", f.membre);
  if (f.action) et("action = ?", f.action);
  if (f.client) et("cible = ?", `client:${f.client}`);
  if (f.cibles) {
    // Une liste vide ne laisse rien passer : aucun des clients choisis n'est plus de ceux que le membre voit.
    if (f.cibles.length) et(`cible IN (${f.cibles.map(() => "?").join(", ")})`, ...f.cibles);
    else et("1 = 0");
  }
  if (f.resultats?.length === 1) et(f.resultats[0] === "ok" ? "resultat = 'ok'" : "resultat LIKE 'refuse %'");
  // depuis et jusqua sont des jours de Zurich, inclus : un geste montré « 05.01 00:30 » est du 5 janvier.
  if (f.depuis) et("quand >= ?", debutJour(f.depuis));
  if (f.jusqua) et("quand < ?", debutJour(lendemain(f.jusqua)));
  if (r && r.texte) {
    // Le texte cherché tel quel (ni % ni _ ne font joker) ; actions et clients, par leurs noms lus ailleurs.
    const motif = `%${r.texte.toLowerCase().replace(/[\\%_]/g, (c) => "\\" + c)}%`;
    const ou = ["lower(courriel) LIKE ? ESCAPE '\\'", "lower(cible) LIKE ? ESCAPE '\\'"];
    const v: Valeur[] = [motif, motif];
    if (r.actions.length) {
      ou.push(`action IN (${r.actions.map(() => "?").join(", ")})`);
      v.push(...r.actions);
    }
    if (r.clients.length) {
      ou.push(`cible IN (${r.clients.map(() => "?").join(", ")})`);
      v.push(...r.clients.map((c) => `client:${c}`));
    }
    et(`(${ou.join(" OR ")})`, ...v);
  }
  return { sql: c.length ? `WHERE ${c.join(" AND ")}` : "", valeurs };
}

/** Le détail relu ; un détail coupé (JSON incomplet) est rendu tel quel, en texte. */
function detailLu(json: string | null): unknown {
  if (json === null) return null;
  try {
    return JSON.parse(json);
  } catch {
    return json;
  }
}

/** Le plus récent d'abord, par pages de LIGNES_PAR_PAGE ; une page demandée trop loin est ramenée à la dernière (page). */
export async function lireJournal(b: Base, a: Acces, f: FiltresJournal, r?: RechercheJournal): Promise<{ lignes: LigneJournal[]; pages: number; page: number; total: number }> {
  const { sql, valeurs } = conditions(a, f, r);
  const total = Number((await b.un<{ n: number }>(`SELECT COUNT(*) AS n FROM admin_journal ${sql}`, ...valeurs))!.n);
  const pages = Math.max(1, Math.ceil(total / LIGNES_PAR_PAGE));
  const page = Math.min(f.page, pages);
  // Les conditions nomment des colonnes que la table user n'a pas (quand, qui, action, cible) : seul id se qualifie.
  const lignes = await b.tous<Ligne>(
    `SELECT j.*, u.image FROM admin_journal j LEFT JOIN "user" u ON u.id = j.qui ${sql} ORDER BY j.quand DESC, j.id DESC LIMIT ? OFFSET ?`,
    ...valeurs, LIGNES_PAR_PAGE, (page - 1) * LIGNES_PAR_PAGE);
  return { lignes: lignes.map((l) => ({ ...l, detail: detailLu(l.detail), image: l.image ?? null })), pages, page, total };
}

/**
 * Le nombre de gestes de chaque jour de Zurich (AAAA-MM-JJ) demandé, sur toute la sélection et pas seulement la page : celui
 * que l'écran montre à droite du titre de chaque jour. Une seule lecture, quel que soit le nombre de jours.
 */
export async function nombresParJour(b: Base, a: Acces, f: FiltresJournal, r: RechercheJournal | undefined, jours: readonly string[]): Promise<Map<string, number>> {
  const n = new Map<string, number>();
  if (!jours.length) return n;
  const bornes = jours.map((j) => [debutJour(j), debutJour(lendemain(j))]);
  const { sql, valeurs } = conditions(a, f, r);
  const sommes = bornes.map((_, i) => `SUM(CASE WHEN quand >= ? AND quand < ? THEN 1 ELSE 0 END) AS j${i}`).join(", ");
  const l = await b.un<Record<string, number | null>>(`SELECT ${sommes} FROM admin_journal ${sql}`, ...bornes.flat(), ...valeurs);
  jours.forEach((j, i) => n.set(j, Number(l?.[`j${i}`] ?? 0)));
  return n;
}

/** Le jour de Zurich (AAAA-MM-JJ) d'un instant. */
export function jourDeZurich(t: Date | string): string {
  const p = Object.fromEntries(ZURICH.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

/** Le premier jour (AAAA-MM-JJ, à Zurich) d'une période qui finit aujourd'hui : 1, aujourd'hui seul ; 7, aujourd'hui et les six d'avant. */
export function debutPeriode(jours: number, maintenant = new Date()): string {
  return new Date(Date.parse(`${jourDeZurich(maintenant)}T12:00:00Z`) - (jours - 1) * 24 * 3600 * 1000).toISOString().slice(0, 10);
}

/**
 * Les clones que touchent les gestes que le membre voit (une cible « compte:<utilisateur> » d'un compte de clone) : leur
 * titulaire opaque (t_…) et la cible, pour le filtre Client de l'écran. Jamais un nom ni un e-mail.
 */
export async function clonesDuJournal(b: Base, a: Acces): Promise<{ titulaire: string; cible: string }[]> {
  const { sql, valeurs } = conditions(a, { page: 1 });
  // Les conditions nomment les colonnes du journal, que clone_compte n'a pas : elles se lisent sans préfixe.
  const l = await b.tous<{ titulaire: string; utilisateur: string }>(
    `SELECT DISTINCT c.titulaire, c.utilisateur FROM admin_journal JOIN clone_compte c ON cible = 'compte:' || c.utilisateur ${sql} ORDER BY c.titulaire`,
    ...valeurs);
  return l.map((x) => ({ titulaire: x.titulaire, cible: `compte:${x.utilisateur}` }));
}

/**
 * Les gestes de la liste du journal en Dossiers : le plus récent d'abord, les combien premiers (50 de plus à chaque « Plus
 * anciens ») ; encore : il en reste de plus anciens.
 */
export async function lireGestes(b: Base, a: Acces, f: { membre?: string; recherche?: RechercheJournal; combien: number }): Promise<{ lignes: LigneJournal[]; encore: boolean }> {
  const { sql, valeurs } = conditions(a, { membre: f.membre, page: 1 }, f.recherche);
  const lignes = await b.tous<Ligne>(
    `SELECT j.*, u.image FROM admin_journal j LEFT JOIN "user" u ON u.id = j.qui ${sql} ORDER BY j.quand DESC, j.id DESC LIMIT ?`,
    ...valeurs, f.combien + 1);
  return { lignes: lignes.slice(0, f.combien).map((l) => ({ ...l, detail: detailLu(l.detail), image: l.image ?? null })), encore: lignes.length > f.combien };
}

/** Un geste, s'il est de ceux que le membre voit (conditions) ; sinon rien. */
export async function lireGeste(b: Base, a: Acces, id: number): Promise<LigneJournal | undefined> {
  if (!Number.isSafeInteger(id) || id < 1) return undefined;
  const { sql, valeurs } = conditions(a, { page: 1 });
  const l = await b.un<Ligne>(
    `SELECT j.*, u.image FROM admin_journal j LEFT JOIN "user" u ON u.id = j.qui ${sql ? sql + " AND" : "WHERE"} j.id = ?`, ...valeurs, id);
  return l && { ...l, detail: detailLu(l.detail), image: l.image ?? null };
}

/**
 * Qui a agi dans ce que le membre voit du journal, pour la pilule de la liste : l'identifiant, le nom du compte (sinon son
 * courriel), le plus récent d'abord. Le serveur (qui vide) n'y est pas.
 */
export async function auteursDuJournal(b: Base, a: Acces): Promise<{ id: string; nom: string }[]> {
  const { sql, valeurs } = conditions(a, { page: 1 });
  const lignes = await b.tous<{ qui: string; courriel: string | null; nom: string | null; dernier: string }>(
    `SELECT j.qui, MAX(j.courriel) AS courriel, MAX(u.name) AS nom, MAX(j.quand) AS dernier FROM admin_journal j
     LEFT JOIN "user" u ON u.id = j.qui ${sql ? sql + " AND" : "WHERE"} j.qui IS NOT NULL GROUP BY j.qui ORDER BY dernier DESC`, ...valeurs);
  return lignes.map((l) => ({ id: l.qui, nom: l.nom?.trim() || l.courriel || l.qui }));
}
