// Le journal central du moteur (06.12.2026) : les gestes sur la base de chaque cellule et les envois refusés par Meta, rangés
// dans l'annuaire (D1, table journal, migrations/0006_journal.sql). Chaque objet de client gardait son propre audit (50
// entrées, src/agent.js) : la console ne pouvait rien lire de tous les clients à la fois. L'atelier lit ce journal d'un coup
// (GET /admin/journal), sans réveiller aucun conteneur.
//
// Rien de privé ne passe : le détail est reconstruit champ par champ, des nombres et des textes courts sans numéro.

export const JOURS_GARDES_JOURNAL = 90;
export const GENRES_JOURNAL = ["base", "envois"];
export const RESULTATS_JOURNAL = ["ok", "refuse", "expire"];
export const LIMITE_JOURNAL_MAX = 5000;
export const BORNES_MAX = 120;
const JOUR_MS = 86400 * 1000;
// L'identifiant d'un membre de la console (son compte), ou un mot court : jamais une adresse ni un numéro.
const QUI = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
// Un client de l'annuaire, ou une cellule de MEGGA (« :atelier », « :console »).
const ID_CLIENT = /^(:[a-z]{2,20}|[a-z0-9][a-z0-9-]{1,62})$/;
const REF = /^[0-9a-f]{32}$/;
const CODE_META = /^\d{1,7}$/;
const CLE_DETAIL = /^[a-z][a-z0-9_]{0,29}$/;
const TEXTE_MAX = 160;

/** L'identifiant de qui a agi, s'il est bien formé ; sinon null (le moteur). */
export function quiValide(v) {
  return typeof v === "string" && QUI.test(v) ? v : null;
}

/** Un texte court, sans numéro (six chiffres de suite ou plus, avec ou sans « + », masqués). */
export function texteCourt(v, max = TEXTE_MAX) {
  if (typeof v !== "string") return null;
  const t = v.replace(/[+\d][\d\s.-]{5,}\d/g, (m) => (m.replace(/\D/g, "").length >= 6 ? "…" : m)).replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  return t ? t.slice(0, max) : null;
}

/**
 * Le détail d'un geste : un objet plat de nombres, de booléens et de textes courts sans numéro, sous des clés permises ; 20
 * champs au plus. Rend null s'il ne reste rien.
 */
export function nettoyerDetail(d) {
  if (!d || typeof d !== "object" || Array.isArray(d)) return null;
  const sortie = {};
  for (const [k, v] of Object.entries(d).slice(0, 20)) {
    if (!CLE_DETAIL.test(k)) continue;
    if (typeof v === "number" && Number.isFinite(v)) sortie[k] = v;
    else if (typeof v === "boolean" || v === null) sortie[k] = v;
    else if (typeof v === "string") {
      const t = texteCourt(v);
      if (t !== null) sortie[k] = t;
    }
  }
  return Object.keys(sortie).length ? sortie : null;
}

/**
 * Le résultat d'une entrée d'audit écrite en texte (« refusé : … », « …, échec : … ») : refuse et sa raison ; sinon ok.
 * L'audit de chaque objet garde son texte ; le journal central le range en deux champs.
 */
export function issueDe(texte) {
  const m = /(?:^|,\s*)(?:refusé|échec)\s*:\s*(.*)$/s.exec(String(texte ?? ""));
  return m ? { resultat: "refuse", raison: texteCourt(m[1]) } : { resultat: "ok", raison: null };
}

/**
 * Note un geste au journal central, et efface ce qui a passé JOURS_GARDES_JOURNAL. Ne lève jamais : le journal ne bloque
 * aucune action. Rend vrai si la ligne est écrite (faux sans annuaire, sur une erreur, ou pour un ref déjà noté).
 */
export async function noterGeste(db, e, maintenant = Date.now()) {
  if (!db || !ID_CLIENT.test(String(e?.client ?? "")) || !GENRES_JOURNAL.includes(e.genre) || !RESULTATS_JOURNAL.includes(e.resultat ?? "ok")) return false;
  const detail = nettoyerDetail(e.detail);
  const ref = typeof e.ref === "string" && REF.test(e.ref) ? e.ref : null;
  const quand = Number.isFinite(e.quand) ? Math.round(e.quand) : maintenant;
  try {
    const ecritures = [
      db.prepare("INSERT OR IGNORE INTO journal (quand, client, genre, action, resultat, raison, qui, detail, ref) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(quand, e.client, e.genre, String(e.action).slice(0, 40), e.resultat ?? "ok", texteCourt(e.raison ?? null), quiValide(e.qui), detail && JSON.stringify(detail), ref),
      db.prepare("DELETE FROM journal WHERE quand < ?").bind(maintenant - JOURS_GARDES_JOURNAL * JOUR_MS),
    ];
    const r = db.batch ? await db.batch(ecritures) : [await ecritures[0].run(), await ecritures[1].run()];
    return Boolean(r?.[0]?.meta?.changes ?? r?.[0]?.changes ?? 1);
  } catch (err) {
    console.error(JSON.stringify({ evt: "journal_central", erreur: String(err?.message ?? err).slice(0, 200) }));
    return false;
  }
}

/**
 * Les envois refusés que porte un relevé du conteneur (noyau/suivi.py, envois_refuses) : la clé de l'entrée au journal du
 * conteneur, l'heure (secondes), le code de Meta et son titre. 100 au plus ; une entrée mal formée est écartée.
 */
export function nettoyerEnvois(liste, maintenant = Date.now()) {
  if (!Array.isArray(liste)) return [];
  const sortie = [];
  for (const x of liste.slice(0, 100)) {
    if (!x || typeof x !== "object") continue;
    const quand = typeof x.quand === "number" && Number.isFinite(x.quand) ? Math.round(x.quand * 1000) : NaN;
    // Deux semaines au plus (le rattrapage du relevé), jamais dans le futur au-delà d'une heure.
    if (!REF.test(String(x.ref ?? "")) || !(quand > maintenant - 15 * JOUR_MS && quand < maintenant + 3600 * 1000)) continue;
    sortie.push({ ref: x.ref, quand, code: typeof x.code === "string" && CODE_META.test(x.code) ? x.code : null, message: texteCourt(x.message, 120) });
  }
  return sortie;
}

/** Range les envois refusés d'un relevé au journal central (genre « envois ») ; un envoi déjà noté (même ref) est ignoré. */
export async function rangerEnvois(db, client, envois, maintenant = Date.now()) {
  let n = 0;
  for (const e of envois ?? []) {
    if (await noterGeste(db, { client, genre: "envois", action: "envoi_refuse", resultat: "refuse", raison: e.message, ref: e.ref, quand: e.quand,
      detail: { code: e.code, message: e.message } }, maintenant)) n++;
  }
  return n;
}

const liste = (v, motif, max) => {
  if (v === null || v === undefined) return null;
  const l = String(v).split(",").filter(Boolean);
  if (l.length > max || !l.every((x) => motif.test(x))) throw new RangeError("liste");
  return [...new Set(l)];
};
const entier = (v) => {
  if (v === null || v === undefined || v === "") return null;
  if (!/^\d{1,15}$/.test(v)) throw new RangeError("entier");
  return Number(v);
};
// Les identifiants de client sont inscrits dans la requête, jamais liés : D1 n'admet que 100 valeurs liées par requête, et un
// identifiant validé (ID_CLIENT) n'a ni guillemet ni espace.
const enSql = (l) => l.map((x) => `'${x}'`).join(", ");

/**
 * Les conditions d'une lecture du journal (params : URLSearchParams). Rend { sql, valeurs } ; lève RangeError sur un
 * paramètre mal formé. depuis et jusqua : des instants en ms (jusqua exclu) ; clients : la sélection ; perimetre et membre :
 * le périmètre d'un membre limité à une liste (ses clients, ou ses propres gestes), comme le journal de l'équipe.
 */
export function conditionsJournal(params) {
  const c = [];
  const valeurs = [];
  const depuis = entier(params.get("depuis"));
  const jusqua = entier(params.get("jusqua"));
  const clients = liste(params.get("clients"), ID_CLIENT, 500);
  const perimetre = params.has("perimetre") ? (liste(params.get("perimetre"), ID_CLIENT, 500) ?? []) : null;
  const membre = params.get("membre");
  if (membre !== null && !quiValide(membre)) throw new RangeError("membre");
  const genres = liste(params.get("genres"), /^[a-z]+$/, 5);
  const resultats = liste(params.get("resultats"), /^[a-z]+$/, 5);
  if (genres && !genres.every((g) => GENRES_JOURNAL.includes(g))) throw new RangeError("genres");
  if (resultats && !resultats.every((r) => RESULTATS_JOURNAL.includes(r))) throw new RangeError("resultats");
  if (depuis !== null) (c.push("quand >= ?"), valeurs.push(depuis));
  if (jusqua !== null) (c.push("quand < ?"), valeurs.push(jusqua));
  if (clients) c.push(clients.length ? `client IN (${enSql(clients)})` : "1 = 0");
  if (perimetre) {
    const ou = [];
    if (perimetre.length) ou.push(`client IN (${enSql(perimetre)})`);
    if (membre) (ou.push("qui = ?"), valeurs.push(membre));
    c.push(ou.length ? `(${ou.join(" OR ")})` : "1 = 0");
  }
  // Des mots de la liste permise (GENRES_JOURNAL, RESULTATS_JOURNAL), inscrits tels quels ; une liste vide, rien.
  if (genres) c.push(genres.length ? `genre IN (${genres.map((g) => `'${g}'`).join(", ")})` : "1 = 0");
  if (resultats) c.push(resultats.length ? `resultat IN (${resultats.map((r) => `'${r}'`).join(", ")})` : "1 = 0");
  return { sql: c.length ? `WHERE ${c.join(" AND ")}` : "", valeurs };
}

/**
 * GET /admin/journal : les `limite` gestes les plus récents de la sélection (5 000 au plus), leur nombre total, et le nombre
 * entre chaque paire de bornes successives (bornes : des instants en ms, croissants, 120 au plus), que l'atelier donne pour
 * les jours de Zurich de sa page.
 */
export async function lireJournal(db, params) {
  const { sql, valeurs } = conditionsJournal(params);
  const limite = entier(params.get("limite")) ?? 50;
  if (limite > LIMITE_JOURNAL_MAX) throw new RangeError("limite");
  const bornes = params.get("bornes") ? params.get("bornes").split(",").map((b) => entier(b)) : [];
  if (bornes.length > BORNES_MAX || bornes.some((b, i) => i && b <= bornes[i - 1])) throw new RangeError("bornes");
  const tranches = bornes.slice(1).map((b, i) => `SUM(CASE WHEN quand >= ${bornes[i]} AND quand < ${b} THEN 1 ELSE 0 END) AS t${i}`);
  const [compte, lignes] = await Promise.all([
    db.prepare(`SELECT COUNT(*) AS n${tranches.length ? ", " + tranches.join(", ") : ""} FROM journal ${sql}`).bind(...valeurs).first(),
    limite
      ? db.prepare(`SELECT id, quand, client, genre, action, resultat, raison, qui, detail FROM journal ${sql} ORDER BY quand DESC, id DESC LIMIT ?`)
        .bind(...valeurs, limite).all()
      : Promise.resolve({ results: [] }),
  ]);
  const lu = (t) => {
    try {
      return t === null ? null : JSON.parse(t);
    } catch {
      return null;
    }
  };
  return {
    total: Number(compte?.n ?? 0),
    tranches: tranches.map((_, i) => Number(compte?.[`t${i}`] ?? 0)),
    lignes: (lignes.results ?? []).map((l) => ({ ...l, detail: lu(l.detail) })),
  };
}
