// La recherche du logiciel (toile « Logiciel du clone », planche Recherche) : ce qui se calcule sans écran, recopié du script de
// la planche. Sans accents ni majuscules, chaque mot cherché doit commencer un mot du texte (« marc » trouve Marc Rossi, pas
// « démarchage ») ; les mots trouvés sont mis en gras ; les cinq dernières recherches restent sur l'appareil
// (« clone-recherches », comme la planche).

/** Le texte sans accents ni majuscules, lettre pour lettre (les positions restent celles du texte d'origine). */
export function plat(x: unknown): string {
  const t = String(x ?? "");
  let o = "";
  for (const c0 of t) {
    const c = c0 === "’" || c0 === "‘" || c0 === "ʼ" ? "'" : c0;
    const d = c.normalize("NFD").replace(/[̀-ͯ]/g, "");
    // Une lettre pour une lettre : une ligature qui s'écrirait en deux garde sa place.
    o += (d || c).toLowerCase()[0] ?? c;
  }
  return o;
}

/** Les mots de la recherche, sans la ponctuation. */
export const motsDe = (q: string): string[] => plat(q).split(/[\s,;:.!?«»"()/]+/).filter(Boolean);

/** Moins de deux lettres en tout : seul le début des titres compte. */
export const estCourte = (mots: string[]): boolean => mots.join("").length < 2;

/** Le mot m commence-t-il un mot de t (t et m déjà à plat) ? */
export function debutMot(t: string, m: string): boolean {
  let i = t.indexOf(m);
  while (i >= 0) {
    if (i === 0 || !/[a-z0-9]/.test(t[i - 1]!)) return true;
    i = t.indexOf(m, i + 1);
  }
  return false;
}

/**
 * La note d'un résultat (la planche) : 3 quand le titre commence par la recherche, 2 quand chaque mot commence un mot du titre,
 * 0 quand ils se trouvent dans le reste, -1 quand il manque un mot.
 */
export function noter(mots: string[], titre: string, reste: string): number {
  if (!mots.length) return -1;
  const t = plat(titre);
  if (estCourte(mots)) return debutMot(t, mots[0]!) ? (t.startsWith(mots[0]!) ? 3 : 2) : -1;
  const r = `${t} ${plat(reste)}`;
  if (!mots.every((m) => debutMot(r, m))) return -1;
  if (t.startsWith(mots[0]!)) return 3;
  if (mots.every((m) => debutMot(t, m))) return 2;
  return 0;
}

export type Morceau = { t: string; m: boolean };

/**
 * Le texte découpé, les mots trouvés marqués (m) ; un long texte commence un peu avant le premier mot trouvé quand `avant` est
 * donné (la planche : 54 signes sur ordinateur, 26 sur téléphone).
 */
export function morceaux(mots: string[], texte: string, avant = 0): Morceau[] {
  const t = String(texte ?? "").replace(/\s+/g, " ").trim();
  const p = plat(t);
  const zones: [number, number][] = [];
  for (const m of mots) {
    let i = p.indexOf(m);
    while (i >= 0) {
      if (i === 0 || !/[a-z0-9]/.test(p[i - 1]!)) zones.push([i, i + m.length]);
      i = p.indexOf(m, i + 1);
    }
  }
  zones.sort((a, b) => a[0] - b[0]);
  const z: [number, number][] = [];
  for (const x of zones) {
    const d = z[z.length - 1];
    if (d && x[0] <= d[1]) d[1] = Math.max(d[1], x[1]);
    else z.push([x[0], x[1]]);
  }
  // `plat` rend une lettre par lettre de code : les positions se comptent en lettres, pas en unités UTF-16.
  const L = [...t];
  const out: Morceau[] = [];
  let deb = 0;
  if (avant && z.length && z[0]![0] > avant) {
    const k = L.lastIndexOf(" ", z[0]![0] - Math.round(avant / 2));
    deb = k > 0 ? k + 1 : z[0]![0];
    out.push({ t: "… ", m: false });
  }
  let i = deb;
  for (const [a0, b] of z) {
    if (b <= deb) continue;
    const a = Math.max(a0, deb);
    if (a > i) out.push({ t: L.slice(i, a).join(""), m: false });
    out.push({ t: L.slice(a, b).join(""), m: true });
    i = b;
  }
  if (i < L.length) out.push({ t: L.slice(i).join(""), m: false });
  return out.length ? out : [{ t, m: false }];
}

export type Trouve<T> = T & { note: number };

/** Les résultats d'une section : ceux qui ont une note, les mieux notés d'abord, l'ordre d'origine ensuite. */
export function ranger<T extends { note: number }>(items: T[]): T[] {
  return items
    .map((x, rang) => ({ x, rang }))
    .filter(({ x }) => x.note >= 0)
    .sort((a, b) => b.x.note - a.x.note || a.rang - b.rang)
    .map(({ x }) => x);
}

/** Ce que montre une section : `max` lignes, toutes (jusqu'au plafond) une fois « Voir les … » choisi. */
export function vueSection(n: number, max: number, plafond: number, ouverte: boolean): { vus: number; voir: number | "plus" | null } {
  const vus = Math.min(n, ouverte ? plafond : max);
  if (ouverte || vus >= n) return { vus, voir: null };
  return { vus, voir: n <= plafond ? n : "plus" };
}

// ---------- les recherches récentes, sur l'appareil ----------

export const CLE_RECENTES = "clone-recherches";
const MAX_RECENTES = 5;
/** Une recherche gardée ne dépasse pas cette longueur (rien de la planche ; le champ n'a pas de limite). */
const LONGUEUR_RECENTE = 200;

type Stockage = Pick<Storage, "getItem" | "setItem">;

export function lireRecentes(s: Stockage | null): string[] {
  try {
    const l: unknown = JSON.parse(s?.getItem(CLE_RECENTES) ?? "[]");
    return Array.isArray(l) ? l.filter((x): x is string => typeof x === "string" && x.trim() !== "").slice(0, MAX_RECENTES) : [];
  } catch {
    return [];
  }
}

/** Garder une recherche en tête : la même, sans accents ni majuscules, ne se répète pas. */
export function garderRecente(s: Stockage | null, q: string): void {
  const t = q.trim().slice(0, LONGUEUR_RECENTE);
  if (!t || !s) return;
  const l = [t, ...lireRecentes(s).filter((x) => plat(x) !== plat(t))].slice(0, MAX_RECENTES);
  try {
    s.setItem(CLE_RECENTES, JSON.stringify(l));
  } catch {
    // le stockage refusé : rien n'est gardé
  }
}

export function retirerRecente(s: Stockage | null, r: string): void {
  if (!s) return;
  try {
    s.setItem(CLE_RECENTES, JSON.stringify(lireRecentes(s).filter((x) => x !== r)));
  } catch {
    // le stockage refusé
  }
}
