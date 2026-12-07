// Les échéances de l'instance, menées par ses alarmes : le point du jour, l'ingestion par lots.

import * as boite from "./boite";
import { accesBoite, brancheDe, jetonsBoite } from "./comptes";
import { extraireLot, type MailBrut } from "./extraction";
import type { Magasin } from "./magasin";
import { vectoriser } from "./sens";
import { arrete } from "./abonnement";

const LOT_INGESTION = 20;

/** Le point du jour : composé dans l'instance, sans aucun modèle (rien ne sort). */
export async function pointDuJour(m: Magasin): Promise<void> {
  const depuis = Date.now() - 24 * 3600_000;
  const faits = m.compte("SELECT COUNT(*) AS n FROM episodes WHERE resultat IN ('fait','valide','valide_lot','retouche') AND le >= ?", depuis);
  const attente = m.compte("SELECT COUNT(*) AS n FROM a_valider WHERE etat = 'en_attente' AND expire_le > ?", Date.now());
  const nonLus = m.compte("SELECT COUNT(*) AS n FROM mails WHERE sens = 'recu' AND lu = 0 AND archive = 0 AND source IS NULL");
  let texte = `Bonjour ${await m.prenom()} ! Depuis hier, j'ai mené ${faits} action${faits > 1 ? "s" : ""}. ${attente} attend${attente > 1 ? "ent" : ""} votre accord, et vous avez ${nonLus} mail${nonLus > 1 ? "s" : ""} non lu${nonLus > 1 ? "s" : ""}.`;
  // Les questions de la consolidation, trois au plus, annoncées une fois (leur texte reste dans les questions, qui
  // s'effacent avec leur source).
  const questions = m.sql<{ id: number }>("SELECT id FROM questions WHERE etat = 'nouvelle' ORDER BY id LIMIT 3");
  if (questions.length) {
    texte += ` J'ai ${questions.length > 1 ? `${questions.length} questions` : "une question"} pour vous.`;
    for (const q of questions) m.sql("UPDATE questions SET etat = 'posee', cree_le = ? WHERE id = ?", Date.now(), q.id);
  }
  m.sql("INSERT INTO notifications (texte_c, le) VALUES (?, ?)", await m.c(texte, "notifications:texte"), Date.now());
  const c = m.config();
  await m.planifier("point_du_jour", prochainHoraire(c.clone.point_du_jour, c.fuseau, Date.now() + 60_000));
}

/** La dépense d'ingestion au plus, par titulaire, en millionièmes de dollar (choix de Julien du 22.11.2026 : 0,50 $). */
export const PLAFOND_INGESTION_MICRO = 500_000;

/**
 * Les sources qu'un titulaire peut choisir (docs/clone-agent/03, « L'ingestion de l'historique »), avec leur période par
 * défaut en mois et leur nombre de mails au plus (choix de Julien du 22.11.2026 : les volumes du cadrage).
 */
export const SOURCES = {
  // Les noms gardent « gmail » : ce sont aussi les envoyés et les reçus d'Outlook (lot C4.5), selon la boîte branchée.
  gmail_envoyes: { domaine: "mail", mois: 12, max: 2000 },
  gmail_recus: { domaine: "mail", mois: 3, max: 2000 },
  agenda: { domaine: "agenda", mois: 6, max: 5000 },
} as const;
export type GenreSource = keyof typeof SOURCES;

/**
 * Les corps des mails lus chez Gmail et pas encore extraits, effacés : la source s'arrête (plafond, arrêt, coupure) avant
 * leur extraction. Ils sont marqués lus ; rien n'en est tiré. Sans genre : toutes les sources de Gmail.
 */
export async function effacerEnAttente(m: Magasin, genre?: string): Promise<void> {
  const ou = genre ? "source = ?" : "source IN ('gmail_envoyes', 'gmail_recus')";
  const p = genre ? [genre] : [];
  const n = m.compte(`SELECT COUNT(*) AS n FROM mails WHERE ${ou} AND lu_par_ingestion = 0`, ...p);
  if (!n) return;
  m.sql(`UPDATE mails SET corps_c = ?, lu_par_ingestion = 1 WHERE ${ou} AND lu_par_ingestion = 0`, await m.c("", "mails:corps"), ...p);
  m.compter("ingestion_corps_effaces", n);
}

/** Un lot d'ingestion de la boîte d'exemple (connecteur demo) : 20 mails envoyés. */
export async function lotIngestion(m: Magasin, fournisseur: string): Promise<void> {
  const lot = m.sql<MailBrut>(
    "SELECT id, de_c, a_c, sujet_c, corps_c, source, le FROM mails WHERE sens = 'envoye' AND lu_par_ingestion = 0 AND source IS NULL ORDER BY le LIMIT ?",
    LOT_INGESTION,
  );
  if (!lot.length) {
    m.sql("UPDATE comptes SET ingestion = ? WHERE fournisseur = ?", JSON.stringify({ fini: true }), fournisseur);
    return;
  }
  // Le plafond du jour atteint : l'ingestion reprend plus tard (six heures), au même point.
  if (m.depenseDuJour().atteint) {
    await m.planifier("ingestion", Date.now() + 6 * 3600_000, { fournisseur });
    return;
  }
  // Coupé par MEGGA (pendant l'attente de ce lot, par exemple) : le lot est remis de côté, marqué, et reprendra à la relance.
  if (m.reglage("coupe_megga") === "1") return m.planifier("ingestion", Date.now() + 365 * 86_400_000, { fournisseur, coupee: 1 });
  if ((await extraireLot(m, lot, false)) === "reporte") {
    await m.planifier("ingestion", Date.now() + 6 * 3600_000, { fournisseur });
    return;
  }
  await m.planifier("ingestion", Date.now() + 1000, { fournisseur });
}


/**
 * Les mails du clone partis peut-être sans que le fournisseur l'ait confirmé (incertain, ou après un essai sans réponse :
 * rejoué, annulé, en échec) : leur identifiant chez le fournisseur est cherché par leur identifiant de message, pour que
 * l'ingestion des envoyés ne les extraie jamais. Pendant sept jours, une fois par minute au plus chacun.
 */
const SORTIES_ATTENDUES = "genre = 'mail' AND externe IS NULL AND message_id IS NOT NULL AND (etat = 'incertain' OR essais > 0)";
const SORTIES_JOURS_MS = 7 * 86_400_000;
const SORTIES_DELAI_MS = 60_000;

async function retrouverSorties(m: Magasin, acces: boite.Acces): Promise<void> {
  // Au-delà de sept jours : plus cherchées.
  m.sql(`UPDATE sorties SET message_id = NULL WHERE ${SORTIES_ATTENDUES} AND cree_le < ?`, Date.now() - SORTIES_JOURS_MS);
  for (const o of m.sql<{ id: number; message_id: string }>(
    `SELECT id, message_id FROM sorties WHERE ${SORTIES_ATTENDUES} AND COALESCE(cherche_le, 0) < ? ORDER BY id LIMIT 50`,
    Date.now() - SORTIES_DELAI_MS,
  )) {
    const x = (await boite.lot(m, acces, { dossier: "envoyes", messageId: o.message_id }, { nombre: 1, corps: false })).mails[0];
    if (x) m.sql("UPDATE sorties SET externe = ?, fil = ?, message_id = NULL, cherche_le = ? WHERE id = ?", x.id, x.fil, Date.now(), o.id);
    else m.sql("UPDATE sorties SET cherche_le = ? WHERE id = ?", Date.now(), o.id);
  }
}

/**
 * Un lot d'une source choisie par le titulaire (lot C3.1), mené par les alarmes : lire chez Google par le relais, garder
 * chiffré, extraire, effacer les corps. Reprend au même point après une panne (la page suivante et la période sont gardées),
 * s'arrête au plafond d'ingestion, à la fin de la période ou au nombre de mails au plus, et quand l'autorisation n'existe plus.
 */
export async function lotSource(m: Magasin, genre: GenreSource): Promise<void> {
  const s = m.sql<{ etat: string; page: string | null; lus: number; depuis: number; jusqua: number; maj_le: number }>(
    "SELECT etat, page, lus, depuis, jusqua, maj_le FROM sources WHERE genre = ?",
    genre,
  )[0];
  if (!s || s.etat !== "en_cours") return;
  const plus_tard = (ms: number, coupee = false) => m.planifier("source", Date.now() + ms, { genre, ...(coupee ? { coupee: 1 } : {}) });
  const etat = (e: string) => m.sql("UPDATE sources SET etat = ?, maj_le = ? WHERE genre = ?", e, Date.now(), genre);
  // Coupé par MEGGA : mis de côté, marqué, repris à la relance ; rien d'attendu ne garde son corps entre-temps.
  if (m.reglage("coupe_megga") === "1") {
    await effacerEnAttente(m);
    return plus_tard(365 * 86_400_000, true);
  }
  // Le clone qui attend (lot 3 de l'audit) : rien d'attendu ne garde son corps ; la source reprend avec l'abonnement.
  if (arrete(m)) {
    await effacerEnAttente(m);
    return m.planifier("source", Date.now() + 86_400_000, { genre, attente: 1 });
  }
  // L'extraction des mails coûte (envoyés et reçus) : l'agenda ne passe par aucun modèle.
  const payante = genre !== "agenda";
  const recus = genre === "gmail_recus";
  if (payante && m.compte("SELECT COALESCE(SUM(valeur), 0) AS n FROM compteurs WHERE nom = 'ingestion_cout_micro'") >= PLAFOND_INGESTION_MICRO) {
    await effacerEnAttente(m, genre);
    etat("plafond");
    return;
  }
  if (payante && m.depenseDuJour().atteint) return plus_tard(6 * 3600_000);
  // Les envoyés d'abord : ce sont eux qui font la ressemblance, et le plafond d'ingestion est commun.
  if (recus && m.sql("SELECT 1 FROM sources WHERE genre = 'gmail_envoyes' AND etat = 'en_cours'").length) return plus_tard(15 * 60_000);

  // Les envoyés : un mail du clone ne s'extrait jamais. Ses sorties encore sans identifiant chez le fournisseur sont
  // cherchées avant toute extraction et toute lecture, chacune après la dernière page lue (sinon on attend son tour) ; les
  // mails du clone déjà lus sont rendus aux outils, sans corps.
  if (genre === "gmail_envoyes") {
    if (m.compte(`SELECT COUNT(*) AS n FROM sorties WHERE ${SORTIES_ATTENDUES} AND cree_le >= ?`, Date.now() - SORTIES_JOURS_MS)) {
      try {
        const jeton = await accesBoite(m);
        const j = await jetonsBoite(m);
        if (!jeton || !j) return plus_tard(3600_000);
        await retrouverSorties(m, { fournisseur: j.fournisseur, acces: jeton, courriel: j.courriel });
      } catch {
        m.compter("google_en_panne");
        return plus_tard(3600_000);
      }
      const avant = m.sql<{ t: number | null }>(
        `SELECT MIN(COALESCE(cherche_le, 0)) AS t FROM sorties WHERE ${SORTIES_ATTENDUES} AND cree_le >= ? AND COALESCE(cherche_le, 0) < ?`,
        Date.now() - SORTIES_JOURS_MS,
        s.maj_le,
      )[0]?.t;
      if (avant !== null && avant !== undefined) return plus_tard(Math.max(1000, avant + SORTIES_DELAI_MS - Date.now()));
    }
    m.sql(
      "UPDATE mails SET source = 'outil', corps_c = ? WHERE source = ? AND lu_par_ingestion = 0 AND externe IN (SELECT externe FROM sorties WHERE genre = 'mail' AND externe IS NOT NULL)",
      await m.c("", "mails:corps"),
      genre,
    );
  }
  // D'abord les mails déjà lus et pas encore extraits (une extraction reportée) : jamais deux lectures pour un lot.
  if (payante) {
    const enAttente = m.sql<MailBrut>(
      "SELECT id, de_c, a_c, sujet_c, corps_c, source, le FROM mails WHERE source = ? AND lu_par_ingestion = 0 ORDER BY le DESC LIMIT ?",
      genre,
      LOT_INGESTION,
    );
    if (enAttente.length) {
      if ((await extraireLot(m, enAttente, recus)) === "reporte") return plus_tard(6 * 3600_000);
      // Les exemples et décisions du lot, vectorisés tout de suite pour le dossier du tour (lot C3.3).
      await vectoriser(m, 50);
      return plus_tard(1000);
    }
  }
  // La lecture finie (page vide) et plus rien à extraire : la source est finie.
  if (s.page === "") {
    etat("finie");
    return;
  }

  // Le service n'est plus couvert (un accès décoché chez le fournisseur, le compte à rebrancher) : rien ne se lit plus.
  const couvert = async () => brancheDe(await jetonsBoite(m), SOURCES[genre].domaine);
  if (!(await couvert())) {
    etat("a_rebrancher");
    return;
  }
  let jeton: string | null;
  try {
    jeton = await accesBoite(m);
  } catch {
    m.compter("google_en_panne");
    return plus_tard(3600_000);
  }
  const j = await jetonsBoite(m);
  if (!jeton || !j || !(await couvert())) {
    etat("a_rebrancher");
    return;
  }
  const acces: boite.Acces = { fournisseur: j.fournisseur, acces: jeton, courriel: j.courriel };
  const max = SOURCES[genre].max;
  try {
    if (genre === "agenda") {
      const r = await boite.agenda(m, acces, { depuis: new Date(s.depuis).toISOString(), jusqua: new Date(s.jusqua).toISOString(), ...(s.page ? { page: s.page } : {}) });
      for (const e of r.evenements) {
        // Un événement vu d'abord par les outils (lot C4.2c) : la source le reprend.
        if (m.sql("SELECT 1 FROM evenements WHERE externe = ? AND source = 'outil'", e.id).length) {
          m.sql("UPDATE evenements SET source = ? WHERE externe = ?", genre, e.id);
          continue;
        }
        if (m.sql("SELECT 1 FROM evenements WHERE externe = ?", e.id).length) continue;
        m.sql(
          "INSERT INTO evenements (titre_c, debut, fin, avec_c, cree_le, externe, source) VALUES (?, ?, ?, ?, ?, ?, ?)",
          await m.c(e.titre, "evenements:titre"),
          e.debut,
          e.fin,
          e.avec.length ? await m.c(JSON.stringify(e.avec), "evenements:avec") : null,
          Date.now(),
          e.id,
          genre,
        );
      }
      const lus = s.lus + r.evenements.length;
      const fin = !r.suivante || lus >= max;
      m.sql("UPDATE sources SET page = ?, lus = ?, estimation = ?, maj_le = ? WHERE genre = ?", fin ? "" : r.suivante, lus, lus, Date.now(), genre);
      await plus_tard(1000);
      return;
    }
    // Les reçus : tout ce qui n'est pas envoyé (archivés compris), sans les discussions ni les brouillons.
    // Depuis le début du jour de la période (comme avant le lot C4.5).
    const depuis = Date.parse(new Date(s.depuis).toISOString().slice(0, 10));
    const r = await boite.lot(m, acces, { dossier: recus ? "recus" : "envoyes", depuis }, { nombre: Math.min(LOT_INGESTION, max - s.lus), ...(s.page ? { page: s.page } : {}) });
    for (const x of r.mails) {
      // Un mail envoyé par le clone (ses sorties) : jamais extrait comme si le titulaire l'avait écrit.
      if (m.sql("SELECT 1 FROM sorties WHERE genre = 'mail' AND externe = ?", x.id).length) continue;
      const deja = m.sql<{ id: number; source: string | null }>("SELECT id, source FROM mails WHERE externe = ?", x.id)[0];
      // Un mail vu par le premier service (sans rien en tirer) : la source le reprend, et il s'extrait comme les autres.
      // Et un mail vu par les outils du clone (lot C4.2, ses en-têtes seulement) : de même.
      if (deja?.source === "premier_service" || deja?.source === "outil") {
        m.sql("UPDATE mails SET source = ?, corps_c = ?, lu_par_ingestion = 0 WHERE id = ?", genre, await m.c(x.corps, "mails:corps"), deja.id);
        continue;
      }
      if (deja) continue;
      // Un mail garde son corps jusqu'à son extraction, au tour suivant. Il n'entre pas dans la boîte du clone (source non nulle).
      m.sql(
        "INSERT INTO mails (sens, de_c, a_c, sujet_c, corps_c, le, lu, lu_par_ingestion, externe, fil, source) VALUES (?, ?, ?, ?, ?, ?, 1, 0, ?, ?, ?)",
        recus ? "recu" : "envoye",
        await m.c(x.de, "mails:de"),
        await m.c(x.a, "mails:a"),
        await m.c(x.sujet, "mails:sujet"),
        await m.c(x.corps, "mails:corps"),
        x.date,
        x.id,
        x.fil,
        genre,
      );
    }
    const lus = s.lus + r.mails.length;
    // La lecture finie : la page vide le dit (null : pas encore commencée). Les mails de ce lot s'extraient au tour
    // suivant, au début de cette fonction, qui marque ensuite la source finie.
    const fin = !r.suivante || lus >= max;
    m.sql("UPDATE sources SET page = ?, lus = ?, estimation = ?, maj_le = ? WHERE genre = ?", fin ? "" : r.suivante, lus, fin ? lus : Math.min(max, Math.max(lus, r.estimation)), Date.now(), genre);
    await plus_tard(1000);
  } catch (x) {
    // Google en panne, ou l'accès refusé : la page n'a pas bougé, on reprend plus tard.
    m.compter("google_en_panne");
    console.log(JSON.stringify({ instance: "source-en-panne", genre, erreur: x instanceof Error ? x.name : "inconnue" }));
    await plus_tard(3600_000);
  }
}

/** Le prochain instant (UTC, en ms) où il sera `heure` (« 07:30 ») dans le fuseau donné, après `apres`. */
export function prochainHoraire(heure: string, fuseau: string, apres: number): number {
  const [h, mn] = heure.split(":").map(Number);
  const parties = (t: number) =>
    Object.fromEntries(
      new Intl.DateTimeFormat("en-GB", { timeZone: fuseau, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })
        .formatToParts(new Date(t))
        .map((p) => [p.type, p.value]),
    );
  for (let jour = 0; jour < 3; jour++) {
    const p = parties(apres + jour * 86_400_000);
    const naif = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), h, mn);
    // Le décalage du fuseau à cet instant : l'heure locale lue moins l'heure UTC.
    const q = parties(naif);
    const decalage = Date.UTC(Number(q.year), Number(q.month) - 1, Number(q.day), Number(q.hour) % 24, Number(q.minute)) - naif;
    const t = naif - decalage;
    if (t > apres) return t;
  }
  return apres + 86_400_000;
}
