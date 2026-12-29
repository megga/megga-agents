// Le relevé chiffré de chaque agent (20.11.2026). À l'alarme, au plus tous les quarts d'heure, l'objet d'un client lit
// le relevé de son conteneur (/interne/releve) et le range dans l'annuaire (D1), avec son état. La console de MEGGA
// lit ensuite tous les clients d'un coup (GET /admin/releves), sans réveiller aucun conteneur.
//
// Rien de privé ne passe : le relevé est reconstruit champ par champ (nettoyer). Ce qui n'est pas un nombre ou un nom
// de la liste permise (fournisseur, genre du journal, version de l'image) est écarté, quoi qu'envoie le conteneur ; un
// modèle au nom non permis garde ses jetons sous « inconnu », que les coûts signalent sans tarif.

import { nettoyerEnvois, rangerEnvois } from "./journal.js";

export const RELEVE_MS = 15 * 60 * 1000;
// Un an et un mois d'historique, puis les jours les plus anciens s'effacent.
const JOURS_GARDES = 400;
// La lecture : un trimestre au plus, par pages de 50 clients (au plus 4 600 rangs, quelques Mo).
export const JOURS_LUS_MAX = 92;
export const CLIENTS_PAR_PAGE = 50;
// Le rattrapage : après une absence, le relevé redemande les jours manqués, deux semaines au plus (noyau/suivi.py).
export const JOURS_RELEVE_MAX = 14;
const TAILLE_MAX = 256 * 1024;
const JOUR = /^\d{4}-\d{2}-\d{2}$/;
const NOM_MODELE = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,79}$/;
const NOM_COURT = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,39}$/;
const GENRE = /^[a-z][a-z0-9_]{0,29}$/;
const REVISION = /^[0-9a-f]{7,40}$/;
// Le nom d'un outil de l'agent (une fonction du code) ; un autre nom garde ses chiffres sous « autre ».
const NOM_OUTIL = /^[A-Za-z_][A-Za-z0-9_.-]{0,59}$/;

const nombre = (v) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0);
const ou = (v, motif) => (typeof v === "string" && motif.test(v) ? v : null);
const objet = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});

function nettoyerJour(j) {
  j = objet(j);
  const modeles = {};
  for (const [id, m] of Object.entries(objet(j.modeles)).slice(0, 20)) {
    const x = objet(m);
    const cle = NOM_MODELE.test(id) && id !== "inconnu" ? id : "inconnu";
    const e = (modeles[cle] ??= { fournisseur: null, tours: 0, entree: 0, sortie: 0, cache_lecture: 0, cache_ecriture: 0 });
    if (cle !== "inconnu") e.fournisseur = ou(x.fournisseur, NOM_COURT);
    for (const k of ["tours", "entree", "sortie", "cache_lecture", "cache_ecriture"]) e[k] += nombre(x[k]);
  }
  const journal = {};
  for (const [g, v] of Object.entries(objet(j.journal)).slice(0, 60)) {
    if (GENRE.test(g)) journal[g] = { nombre: nombre(objet(v).nombre), quantite: nombre(objet(v).quantite) };
  }
  const outils = {};
  for (const [nom, o] of Object.entries(objet(j.outils)).slice(0, 40)) {
    const x = objet(o);
    const e = (outils[NOM_OUTIL.test(nom) && nom !== "autre" ? nom : "autre"] ??= { appels: 0, echecs: 0, duree: 0, mesures: 0 });
    for (const k of ["appels", "echecs", "duree", "mesures"]) e[k] += nombre(x[k]);
  }
  const d = objet(j.delais);
  const ouNul = (v) => (v == null ? null : nombre(v));
  const delai = (x) => ({ nombre: nombre(objet(x).nombre), moyenne: ouNul(objet(x).moyenne), mediane: ouNul(objet(x).mediane), p95: ouNul(objet(x).p95) });
  return { tours: nombre(j.tours), tours_api: nombre(j.tours_api), tours_en_echec: nombre(j.tours_en_echec), secours: nombre(j.secours),
    personnes: nombre(j.personnes), modeles, journal, outils,
    delais: { lecture: delai(d.lecture), reponse: delai(d.reponse), lentes: nombre(d.lentes) } };
}

const ouNombre = (v) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);

/**
 * Les SLI de la base d'une cellule de l'option B (noyau/base_locale.py, Releve.carte ; plan de la base chez Cloudflare,
 * 5.12) : des nombres seulement, champ par champ. Rend null sans bloc « base ».
 */
export function nettoyerBase(b) {
  if (!b || typeof b !== "object" || Array.isArray(b)) return null;
  const sous = (o, champs) => Object.fromEntries(champs.map((k) => [k, ouNombre(objet(o)[k])]));
  return {
    jour: ou(b.jour, JOUR),
    octets: ouNombre(b.octets),
    disque_libre_octets: ouNombre(b.disque_libre_octets),
    restauration_s: ouNombre(b.restauration_s),
    ecart_recopie_s: sous(b.ecart_recopie_s, ["actuel", "p95", "max", "echantillons", "rates"]),
    verrou: sous(b.verrou, ["attentes", "max_ms", "lentes", "derniere_lente"]),
    boucle: sous(b.boucle, ["max_ms", "lentes", "derniere_lente"]),
    confirmations: sous(b.confirmations, ["n", "max_ms"]),
  };
}

/** Le relevé tel qu'il est rangé : seulement des nombres et des noms permis. Rend null s'il n'a pas la forme attendue. */
export function nettoyer(brut) {
  const r = objet(brut);
  if (r.forme !== 1) return null;
  const jours = {};
  for (const [jour, j] of Object.entries(objet(r.jours)).slice(0, JOURS_RELEVE_MAX)) if (JOUR.test(jour)) jours[jour] = nettoyerJour(j);
  if (!Object.keys(jours).length) return null;
  const image = objet(r.image);
  // La base de l'option B : ses chiffres du jour rejoignent ceux du jour (base_octets, restauration_s, ecart_recopie_s).
  const base = nettoyerBase(r.base);
  if (base?.jour && jours[base.jour]) {
    jours[base.jour].base = { base_octets: base.octets, restauration_s: base.restauration_s, ecart_recopie_s: base.ecart_recopie_s.p95,
      ecart_recopie_max_s: base.ecart_recopie_s.max, verrou_max_ms: base.verrou.max_ms, boucle_max_ms: base.boucle.max_ms };
  }
  // Les envois refusés par Meta (noyau/suivi.py) : rangés au journal central, jamais dans le relevé chiffré de l'annuaire.
  const envois = nettoyerEnvois(r.envois_refuses);
  return {
    image: { version: ou(image.version, NOM_COURT), revision: ou(image.revision, REVISION) },
    rappels_en_attente: nombre(r.rappels_en_attente),
    derniere_activite: r.derniere_activite == null ? null : nombre(r.derniere_activite),
    jours,
    ...(base ? { base } : {}),
    ...(envois.length ? { envois_refuses: envois } : {}),
  };
}

/**
 * Les pannes rangées avec l'état : celles en cours (genre et heure, sans message) et le compte des dernières 24 heures. Une
 * réponse du pont restée sans confirmation (« pont ») n'en est pas une : le conteneur va bien, et une vraie panne doit se voir.
 */
function pannesRangees(etat, maintenant) {
  const alertes = (Array.isArray(etat?.alertes) ? etat.alertes : []).filter((a) => a.quoi !== "pont");
  return {
    pannes_en_cours: alertes.filter((a) => !a.resolue).map((a) => ({ quoi: String(a.quoi).slice(0, 20), quand: nombre(a.quand) })),
    pannes_24h: alertes.filter((a) => nombre(a.quand) > maintenant - 24 * 3600 * 1000).length,
  };
}

/** L'état rangé avec le relevé : conteneur démarré, pannes en cours et récentes (genre et heures, sans message). */
export function etatRange(etat, releve, maintenant) {
  return {
    demarre: Boolean(etat?.demarre),
    ...pannesRangees(etat, maintenant),
    image: releve.image,
    rappels_en_attente: releve.rappels_en_attente,
    derniere_activite: releve.derniere_activite,
  };
}

/** Range le relevé d'un client : un rang par jour, son état, et l'effacement des jours trop anciens. */
export async function ranger(db, client, releve, etat, maintenant = Date.now()) {
  const limite = new Date(maintenant - JOURS_GARDES * 86400 * 1000).toISOString().slice(0, 10);
  // Le journal central d'abord, à part : il ne bloque jamais le relevé (rangerEnvois ne lève rien).
  if (releve.envois_refuses?.length) await rangerEnvois(db, client, releve.envois_refuses, maintenant);
  const ecritures = Object.entries(releve.jours).map(([jour, chiffres]) =>
    db.prepare(
      "INSERT INTO releves (client, jour, chiffres, maj_le) VALUES (?, ?, ?, ?) " +
        "ON CONFLICT(client, jour) DO UPDATE SET chiffres = excluded.chiffres, maj_le = excluded.maj_le",
    ).bind(client, jour, JSON.stringify(chiffres), maintenant),
  );
  ecritures.push(
    db.prepare("INSERT INTO etats (client, etat, maj_le) VALUES (?, ?, ?) ON CONFLICT(client) DO UPDATE SET etat = excluded.etat, maj_le = excluded.maj_le")
      .bind(client, JSON.stringify(etatRange(etat, releve, maintenant)), maintenant),
    db.prepare("DELETE FROM releves WHERE client = ? AND jour < ?").bind(client, limite),
  );
  await (db.batch ? db.batch(ecritures) : Promise.all(ecritures.map((e) => e.run())));
}

/** Les jours à relire : aujourd'hui et hier, plus ceux manqués depuis le dernier relevé rangé (deux semaines au plus). */
export function joursARelire(reussi, maintenant) {
  if (!reussi) return JOURS_RELEVE_MAX; // le premier relevé reprend l'historique
  const jour = (t) => Math.floor(t / 86400000);
  return Math.max(2, Math.min(jour(maintenant) - jour(reussi) + 1, JOURS_RELEVE_MAX));
}

/**
 * À l'alarme de l'objet d'un client : un relevé si le dernier essai date de plus d'un quart d'heure. Le conteneur tourne
 * déjà (l'alarme vient de le réveiller). Rien n'est levé : un échec est gardé à part (releve_echec, rendu par etat()),
 * jamais parmi les pannes du conteneur, pour ne pas les chasser ni les faire croire réparées. La console voit l'agent
 * silencieux à l'heure de son dernier relevé rangé (etats.maj_le). Rend vrai si un relevé a été rangé.
 */
export async function releverSiDu(objetClient, port, jeton, maintenant = Date.now()) {
  const stock = objetClient.ctx.storage;
  if (maintenant - ((await stock.get("releve_le")) ?? 0) < RELEVE_MS) return false;
  // R46 : le nom gardé par l'objet, jamais ctx.id.name seul (absent pour un objet joint par idFromString). Sans lui, rien
  // n'est marqué ni demandé au conteneur : le passage suivant réessaie.
  const client = await objetClient.nom().catch(() => undefined);
  if (!client) return false;
  // L'essai compte, réussi ou non : un conteneur qui ne rend pas son relevé n'est pas relancé à chaque alarme.
  await stock.put("releve_le", maintenant);
  try {
    const jours = joursARelire(await stock.get("releve_reussi"), maintenant);
    const r = await port.fetch(`http://container/interne/releve?jours=${jours}`, { headers: { "x-megga-interne": jeton }, signal: AbortSignal.timeout(20_000) });
    const texte = await r.text();
    if (!r.ok) throw new Error(`relevé ${r.status}`);
    if (texte.length > TAILLE_MAX) throw new Error("relevé trop gros");
    const releve = nettoyer(JSON.parse(texte));
    if (!releve) throw new Error("relevé mal formé");
    await ranger(objetClient.env.ANNUAIRE, client, releve, await objetClient.etat(), maintenant);
    await stock.put("releve_reussi", maintenant);
    // Les SLI de la base, pour les alertes de l'objet (src/alertes.js, alertesDeLaBase).
    if (releve.base) await stock.put("base_sli", { ...releve.base, quand: maintenant });
    await stock.delete("releve_echec");
    return true;
  } catch (e) {
    // L'échec d'un signal du sommeil (signalerSommeil) n'est pas celui d'un relevé : le compte repart de zéro.
    const garde = (await stock.get("releve_echec").catch(() => null)) ?? null;
    const avant = garde && !garde.sommeil ? garde : { depuis: maintenant, essais: 0 };
    await stock.put("releve_echec", { depuis: avant.depuis, essais: avant.essais + 1, quand: maintenant, message: String(e?.message ?? e).slice(0, 200) }).catch(() => {});
    return false;
  }
}

// Le témoin d'un sommeil doux, dans le stockage de l'objet (agent.js) : posé par arreterEnDouceur quand l'arrêt du sommeil
// laisse le conteneur arrêté sans destroy(), retiré avant tout arrêt et avant tout démarrage (leverSommeil). Lui seul
// permet d'écrire « endormi ».
export const SOMMEIL_DOUX = "sommeil_doux";
// Le sommeil ne masque pas un relevé qui échoue : à partir de ce nombre d'essais ratés de suite, l'heure de la ligne
// (maj_le) n'avance plus pendant le sommeil, et la règle « Agent silencieux » se lève comme pour un client éveillé. Un
// seul essai raté (un délai dépassé au coucher) ne suffit pas : éveillé, il se rattrapait au quart d'heure suivant ;
// endormi, rien ne le rejoue avant le réveil, et le client serait dit silencieux à tort pendant tout son sommeil.
export const RELEVES_RATES = 2;

/**
 * Endormi (agent.js, endormir), l'objet d'un client ne demande rien au conteneur : au même rythme que les relevés, il
 * signale seulement où il en est, sur la ligne de son état (etats) : l'heure (maj_le, que la règle « Agent silencieux »
 * lit), demarre à faux, ses pannes du moment et endormi. Ses chiffres restent ceux du dernier relevé, pris avant le
 * sommeil ; le premier relevé après le réveil reprend les jours manqués (joursARelire).
 *
 * « Endormi » n'est écrit vrai que si c'est vrai (relectures du 09.12.2026) :
 *   - un conteneur allumé ou en train de démarrer (l'arrêt n'a pas abouti, l'export du jour ou une requête le rallume)
 *     n'est pas signalé du tout : rien n'est écrit, le relevé de la veille suivante dira son état ;
 *   - il faut le témoin d'un sommeil doux (SOMMEIL_DOUX). Après un destroy() de dernier recours, ou pour un conteneur
 *     trouvé arrêté autrement que par le sommeil (une panne, la plateforme, un refus de l'amorce), endormi est écrit
 *     faux ; ses pannes, s'il en a, sont rangées à chaque signal (pannes_en_cours) et le montrent en panne dans la
 *     console ; sans panne (un gel levé, la fin d'une restauration), la ligne dit seulement : arrêté, pas endormi ;
 *   - un démarrage survenu pendant les attentes de l'écriture la reprend (leverEndormi).
 * Un relevé qui échoue de suite n'est pas masqué non plus (RELEVES_RATES) ; seul un relevé réussi efface cet échec.
 * Un objet sans ligne d'état (jamais relevé) n'en crée pas : il reste silencieux, ce qui est vrai. Rien n'est levé ; l'échec
 * du signal lui-même est gardé comme celui d'un relevé, marqué « sommeil », sans jamais remplacer celui d'un relevé, et le
 * signal suivant qui réussit l'efface.
 */
export async function signalerSommeil(objetClient, maintenant = Date.now()) {
  const stock = objetClient.ctx.storage;
  const allume = () => Boolean(objetClient.ctx.container?.running || objetClient.reveilEnCours);
  if (allume()) return false;
  if (maintenant - ((await stock.get("releve_le")) ?? 0) < RELEVE_MS) return false;
  const client = await objetClient.nom().catch(() => undefined);
  if (!client || !objetClient.env.ANNUAIRE) return false;
  await stock.put("releve_le", maintenant);
  const echec = (await stock.get("releve_echec").catch(() => null)) ?? null;
  const duReleve = Boolean(echec) && !echec.sommeil;
  const tu = duReleve && (echec.essais ?? 0) >= RELEVES_RATES;
  try {
    const pannes = pannesRangees(await objetClient.etat(), maintenant);
    const doux = (await stock.get(SOMMEIL_DOUX)) === true;
    await objetClient.env.ANNUAIRE.prepare(
      "UPDATE etats SET maj_le = COALESCE(?, maj_le), etat = json_set(etat, '$.demarre', json('false'), '$.endormi', json(?), " +
        "'$.pannes_en_cours', json(?), '$.pannes_24h', ?) WHERE client = ?",
    ).bind(tu ? null : maintenant, doux ? "true" : "false", JSON.stringify(pannes.pannes_en_cours), pannes.pannes_24h, client).run();
    // Un démarrage pendant ces attentes (une requête arrive, la plateforme la délivre) : la ligne ne reste pas « endormi ».
    if (doux && (allume() || (await stock.get(SOMMEIL_DOUX)) !== true)) await leverEndormi(objetClient);
    if (echec?.sommeil) await stock.delete("releve_echec");
    return true;
  } catch (e) {
    if (!duReleve) {
      const avant = echec ?? { depuis: maintenant, essais: 0 };
      await stock.put("releve_echec", { depuis: avant.depuis, essais: avant.essais + 1, quand: maintenant, message: String(e?.message ?? e).slice(0, 200), sommeil: true }).catch(() => {});
    }
    return false;
  }
}

/**
 * La ligne d'état ne dit plus « endormi » : avant un démarrage du conteneur (agent.js, leverSommeil), ou quand un
 * démarrage a croisé l'écriture du signal. Rien n'est levé ; rend vrai si l'écriture est faite.
 */
export async function leverEndormi(objetClient) {
  try {
    const client = await objetClient.nom().catch(() => undefined);
    if (!client || !objetClient.env.ANNUAIRE) return false;
    await objetClient.env.ANNUAIRE.prepare("UPDATE etats SET etat = json_set(etat, '$.endormi', json('false')) WHERE client = ?").bind(client).run();
    return true;
  } catch {
    return false;
  }
}

// Le relevé de l'atelier (03.12.2026) : sa seule image (version, révision), pour prouver qu'il a repris après un
// « remplacer » (scripts/verifier_remplacer.sh). Il n'est pas dans l'annuaire des clients : son état est rangé dans la
// table etats sous une clé qu'aucun identifiant de client ne peut prendre (annuaire.js, idValide), sans migration.
export const CLE_ATELIER = ":atelier";

/**
 * Au déclencheur (toutes les 5 minutes, après l'évaluation des alertes qui a réveillé son conteneur), au plus tous les
 * quarts d'heure : l'objet de l'atelier lit /sante (la carte de l'image, noyau/version.py) et range sa version et sa
 * révision. L'appelant ne le fait que pour un conteneur qui tourne déjà, en service normal : jamais il ne le réveille. Rien
 * n'est levé ; un échec est gardé à part (releve_echec), comme pour un client. Rend vrai si un relevé a été rangé.
 */
export async function releverAtelierSiDu(objetAtelier, port, maintenant = Date.now()) {
  const stock = objetAtelier.ctx.storage;
  if (maintenant - ((await stock.get("releve_le")) ?? 0) < RELEVE_MS) return false;
  await stock.put("releve_le", maintenant);
  try {
    const r = await port.fetch(new URL(objetAtelier.constructor.cheminSante, "http://container").href, { signal: AbortSignal.timeout(5_000) });
    const texte = await r.text();
    if (!r.ok) throw new Error(`santé ${r.status}`);
    if (texte.length > TAILLE_MAX) throw new Error("santé trop grosse");
    const sante = objet(JSON.parse(texte));
    if (sante.service !== "atelier") throw new Error("santé mal formée");
    const etat = { image: { version: ou(sante.version, NOM_COURT), revision: ou(sante.revision, REVISION) } };
    await objetAtelier.env.ANNUAIRE.prepare(
      "INSERT INTO etats (client, etat, maj_le) VALUES (?, ?, ?) ON CONFLICT(client) DO UPDATE SET etat = excluded.etat, maj_le = excluded.maj_le",
    ).bind(CLE_ATELIER, JSON.stringify(etat), maintenant).run();
    await stock.delete("releve_echec");
    return true;
  } catch (e) {
    const avant = (await stock.get("releve_echec").catch(() => null)) ?? { depuis: maintenant, essais: 0 };
    await stock.put("releve_echec", { depuis: avant.depuis, essais: avant.essais + 1, quand: maintenant, message: String(e?.message ?? e).slice(0, 200) }).catch(() => {});
    return false;
  }
}

/**
 * Les relevés des clients de l'annuaire sur les `jours` derniers jours (1 à 92), une page de 50 clients après `apres`
 * (dans l'ordre des identifiants) ; `suivant` donne la page suivante, null à la dernière. `atelier` : l'état du dernier
 * relevé de l'atelier et son heure ({etat, releve_le}), null sans relevé, le même à chaque page.
 */
export async function lireReleves(db, jours, apres = "", maintenant = Date.now()) {
  if (!Number.isInteger(jours) || jours < 1 || jours > JOURS_LUS_MAX) throw new RangeError(`jours : de 1 à ${JOURS_LUS_MAX}`);
  const depuis = new Date(maintenant - (jours - 1) * 86400 * 1000).toISOString().slice(0, 10);
  const { results: page = [] } = await db
    .prepare("SELECT id, zone, actif, version FROM clients WHERE id > ? ORDER BY id LIMIT ?")
    .bind(apres, CLIENTS_PAR_PAGE + 1)
    .all();
  const clients = page.slice(0, CLIENTS_PAR_PAGE);
  const suivant = page.length > CLIENTS_PAR_PAGE ? clients.at(-1).id : null;
  const ligneAtelier = () => db.prepare("SELECT etat, maj_le FROM etats WHERE client = ?").bind(CLE_ATELIER).first();
  const deAtelier = (a) => (a ? { etat: JSON.parse(a.etat), releve_le: a.maj_le } : null);
  if (!clients.length) return { depuis, jours, clients: [], suivant, atelier: deAtelier(await ligneAtelier()) };
  const ids = clients.map((c) => c.id);
  const places = ids.map(() => "?").join(", ");
  const [etats, lignes, a] = await Promise.all([
    db.prepare(`SELECT client, etat, maj_le FROM etats WHERE client IN (${places})`).bind(...ids).all(),
    db.prepare(`SELECT client, jour, chiffres FROM releves WHERE client IN (${places}) AND jour >= ? ORDER BY jour`).bind(...ids, depuis).all(),
    ligneAtelier(),
  ]);
  const atelier = deAtelier(a);
  const parClient = new Map(clients.map((c) => [c.id, { ...c, actif: Boolean(c.actif), etat: null, releve_le: null, jours: {} }]));
  for (const e of etats.results ?? []) {
    const c = parClient.get(e.client);
    if (c) Object.assign(c, { etat: JSON.parse(e.etat), releve_le: e.maj_le });
  }
  for (const l of lignes.results ?? []) {
    const c = parClient.get(l.client);
    if (c) c.jours[l.jour] = JSON.parse(l.chiffres);
  }
  return { depuis, jours, clients: [...parClient.values()], suivant, atelier };
}
