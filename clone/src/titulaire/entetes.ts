// Les en-têtes des mails lus dans une boîte branchée (mails.externe : l'expéditeur, les destinataires, l'objet), et le titre et
// les participants des événements venus de l'extérieur (evenements.externe). La ligne et ses identifiants restent toujours : ils
// évitent de relire le message. Ce qui se lit se vide (choix de Julien du 22.12.2026) :
// - quand le corps se vide, après l'extraction ou à l'arrêt d'une source, d'un message jamais cité : les trois en-têtes d'un reçu
//   que rien n'attend ; l'expéditeur et l'objet d'un envoyé, dont le destinataire reste (moteur.destinatairesInconnus : à qui le
//   titulaire a écrit) ;
// - la nuit (mesures.nuit), les mêmes, pour un message extrait avant ce code ou que plus rien n'attend ; et tout ce qui reste d'un
//   message, treize mois après sa date et après la dernière fois qu'il a été cité ; le titre et les participants d'un événement,
//   treize mois après sa fin et après son entrée dans la base, la plus tardive des deux.
// Cité (mails.cite_le) : une action ou une proposition le vise, un brouillon le montre. La validation, le Journal et le brouillon
// montrent alors ses en-têtes. Une recherche ou une lecture ne cite pas : rien ne l'utilise après elle, et une routine de chaque
// jour garderait les mêmes en-têtes sans fin.
// Une colonne vidée est la chaîne vide, que Magasin.d lit comme un texte vide ; un en-tête vide lu chez le fournisseur a son
// chiffré : la chaîne vide brute ne vient que d'ici. Un outil qui retrouve le message, ou une action qui le vise, les remplit de
// nouveau (mains.retenir, mains.lireMail, mains.viser).

import { EXPEDITEUR_MAX } from "../../commun/expediteur";
import type { Magasin } from "./magasin";
import { GARDE, LOT_PURGE } from "./purges";

const RIEN_N_ATTEND = "externe IS NOT NULL AND cite_le IS NULL AND (sens = 'envoye' OR attend = 0)";
/** Les colonnes d'un UPDATE de mails qui vide le corps : les en-têtes qui se vident avec lui. */
export const VIDER_ENTETES = `de_c = CASE WHEN ${RIEN_N_ATTEND} THEN '' ELSE de_c END, sujet_c = CASE WHEN ${RIEN_N_ATTEND} THEN '' ELSE sujet_c END,
  a_c = CASE WHEN ${RIEN_N_ATTEND} AND sens = 'recu' THEN '' ELSE a_c END`;

/** Un message cité : ses en-têtes restent treize mois à partir de là. Une date plus ancienne que la sienne ne la recule pas. */
export function citer(m: Magasin, id: number, le = Date.now()): void {
  m.sql("UPDATE mails SET cite_le = ?1 WHERE id = ?2 AND externe IS NOT NULL AND (cite_le IS NULL OR cite_le < ?1)", le, id);
}

/** Un message déjà rangé, retrouvé : ses en-têtes vidés se remplissent. */
export async function remplir(m: Magasin, id: number, x: { de: string; a?: string; sujet: string }): Promise<void> {
  const l = m.sql<{ de_c: string; a_c: string; sujet_c: string }>("SELECT de_c, a_c, sujet_c FROM mails WHERE id = ?", id)[0];
  if (l?.de_c === "") m.sql("UPDATE mails SET de_c = ? WHERE id = ? AND de_c = ''", await m.c(x.de.slice(0, EXPEDITEUR_MAX), "mails:de"), id);
  if (l?.a_c === "" && x.a !== undefined) m.sql("UPDATE mails SET a_c = ? WHERE id = ? AND a_c = ''", await m.c(x.a.slice(0, 300), "mails:a"), id);
  if (l?.sujet_c === "") m.sql("UPDATE mails SET sujet_c = ? WHERE id = ? AND sujet_c = ''", await m.c(x.sujet.slice(0, 300), "mails:sujet"), id);
}

/** Un numéro lu comme tel (un nombre, ou un texte de chiffres) ; null sinon : jamais une erreur, une entrée peut être mal formée. */
export const numero = (v: unknown): number | null => {
  const n = typeof v === "string" && /^\d{1,12}$/.test(v) ? Number(v) : v;
  return Number.isInteger(n) && (n as number) > 0 ? (n as number) : null;
};

/** Les actions qui désignent un message ; leur nom ouvre la ligne du Journal (episodes.resume_c, « outil {entrée} »). */
const VISEURS = ["archiver_mail", "etiqueter_mail", "envoyer_mail"];

/**
 * Le message que désigne une action : celui qu'elle archive ou étiquette, celui auquel elle répond ; `fige`, son identifiant chez
 * le fournisseur, noté à la proposition (mains.figer), absent sans elle. Null si elle n'en désigne aucun.
 */
export function designe(outil: string, entree: unknown): { id: number; fige: unknown } | null {
  if (!VISEURS.includes(outil)) return null;
  const e = (entree ?? {}) as Record<string, unknown>;
  const [id, fige] = outil === "envoyer_mail" ? [numero(e.en_reponse_a), e.gmail_reponse] : [numero(e.id), e.gmail];
  return id ? { id, fige } : null;
}

/** Le message que désigne une action, cité à cette date ; jamais un autre, qui aurait repris son numéro depuis la proposition. */
export function citerDesigne(m: Magasin, outil: string, entree: unknown, le: number): void {
  const x = designe(outil, entree);
  if (x && (x.fige === undefined || x.fige === m.sql<{ externe: string | null }>("SELECT externe FROM mails WHERE id = ?", x.id)[0]?.externe)) citer(m, x.id, le);
}

/**
 * Effacer les messages d'une source sans rendre leurs numéros : mails.id n'a pas d'AUTOINCREMENT, SQLite redonnerait le plus
 * grand, et le Journal nommerait un autre message. Quand le plus grand s'efface, une ligne vide (source « efface ») tient le
 * numéro suivant : jamais attribué à un message, ni cité, ni montré. Une seule suffit, celle d'avant s'en va.
 */
export function effacerMails(m: Magasin, source: string): void {
  m.sql(
    `INSERT INTO mails (id, sens, de_c, a_c, sujet_c, corps_c, le, lu, lu_par_ingestion, source)
     SELECT id + 1, 'recu', '', '', '', '', 0, 1, 1, 'efface' FROM mails WHERE id = (SELECT MAX(id) FROM mails) AND source = ?`,
    source,
  );
  m.sql("DELETE FROM mails WHERE source = ? OR (source = 'efface' AND id < (SELECT MAX(id) FROM mails))", source);
}

/** Les messages que désigne une proposition qui attend, cités chaque nuit : la file « À valider » les montre. Illisible : lève. */
async function citerAttendus(m: Magasin, maintenant: number): Promise<void> {
  for (const v of m.sql<{ outil: string; entree_c: string }>("SELECT outil, entree_c FROM a_valider WHERE etat = 'en_attente' AND outil IN (SELECT value FROM json_each(?))", JSON.stringify(VISEURS)))
    citerDesigne(m, v.outil, JSON.parse(await m.d(v.entree_c, "a_valider:entree")), maintenant);
}

/** Le relevé du Journal : « fait », ou le nombre de nuits qu'un épisode illisible a arrêtées. */
const RELEVE = "entetes_releve";
const NUITS_ILLISIBLES = 7;

/**
 * Avant le premier vidage, une seule fois : les messages que visent les actions du Journal, cités à la date de l'action (rien
 * ne le notait avant la migration 36). Sans la clé, lève : la nuit ne compte pas. Un épisode illisible, lève aussi : rien ne se
 * vide, et le relevé recommence la nuit suivante. À la septième, il est laissé : la clé s'ouvre, c'est donc sa ligne qui est
 * abîmée, et le Journal ne la montre pas non plus (journal.ts, etapes).
 */
async function releverJournal(m: Magasin, avant: number): Promise<void> {
  if (m.brut(RELEVE) === "fait") return;
  await m.c("", "episodes:resume");
  let illisibles = 0;
  for (let apres = 0; ; ) {
    const l = m.sql<{ id: number; resume_c: string; le: number }>("SELECT id, resume_c, le FROM episodes WHERE id > ? AND domaine = 'mails' AND le >= ? ORDER BY id LIMIT ?", apres, avant, LOT_PURGE);
    for (const x of l) {
      const resume = await m.d(x.resume_c, "episodes:resume").catch(() => null);
      if (resume === null) illisibles++;
      else citerDesigne(m, ...actionDe(resume), x.le);
    }
    if (l.length < LOT_PURGE) break;
    apres = l[l.length - 1].id;
  }
  const nuits = Number(m.brut(RELEVE) ?? 0) + 1;
  if (illisibles) m.compter("entetes_releve_illisibles", illisibles);
  m.poser(RELEVE, illisibles && nuits < NUITS_ILLISIBLES ? nuits : "fait");
  if (illisibles && nuits < NUITS_ILLISIBLES) throw new Error("épisode illisible");
}

/** L'outil et l'entrée d'une action, lus dans le résumé de son épisode ; une entrée qui ne se lit pas vaut null. */
function actionDe(resume: string): [outil: string, entree: unknown] {
  const [outil] = resume.split(" ", 1);
  try {
    return [outil, JSON.parse(resume.slice(outil.length + 1))];
  } catch {
    return [outil, null];
  }
}

/**
 * La nuit, dans cet ordre : le relevé du Journal, les messages des propositions qui attendent, puis ce qui se vide. Jamais un
 * message que l'extraction attend encore, ni celui d'un brouillon à voir ou gardé par le titulaire (la liste des brouillons
 * montre ses en-têtes). Une proposition illisible : rien ne se vide cette nuit. Les messages par l'index partiel mails_entetes,
 * les événements par leur borne. Rend les lignes vidées.
 */
export async function purgerEntetes(m: Magasin, maintenant = Date.now()): Promise<{ mails: number; evenements: number }> {
  const avant = maintenant - GARDE.entetes;
  const n = { mails: 0, evenements: 0 };
  await releverJournal(m, avant);
  await citerAttendus(m, maintenant);
  const vider = (colonnes: string, ou: string, ...p: number[]) => {
    for (;;) {
      const k = m.sql(
        `UPDATE mails SET ${colonnes} WHERE id IN (
           SELECT id FROM mails WHERE externe IS NOT NULL AND (de_c <> '' OR a_c <> '' OR sujet_c <> '') AND ${ou}
           AND id NOT IN (SELECT mail FROM brouillons WHERE etat <> 'ecarte') ORDER BY le LIMIT ?) RETURNING id`,
        ...p, LOT_PURGE,
      ).length;
      n.mails += k;
      if (k < LOT_PURGE) break;
    }
  };
  vider("de_c = '', a_c = '', sujet_c = '', attend = 0", "le < ? AND (cite_le IS NULL OR cite_le < ?) AND (source = 'outil' OR lu_par_ingestion = 1)", avant, avant);
  // Extrait et jamais cité : comme à l'extraction, l'adresse d'un envoyé reste.
  vider(VIDER_ENTETES, `lu_par_ingestion = 1 AND ${RIEN_N_ATTEND} AND (de_c <> '' OR sujet_c <> '' OR sens = 'recu')`);
  // La fin d'un événement est un texte (une date, ou une heure avec son décalage) : elle se lit ici. Illisible, seule l'entrée
  // dans la base compte.
  const fin = m.sql<{ id: number }>("SELECT id FROM evenements WHERE cree_le >= ? ORDER BY id LIMIT 1", avant)[0]?.id ?? Number.MAX_SAFE_INTEGER;
  const finis = m
    .sql<{ id: number; debut: string; fin: string }>("SELECT id, debut, fin FROM evenements WHERE id < ? AND externe IS NOT NULL AND titre_c <> '' AND cree_le < ?", fin, avant)
    .filter((v) => {
      const t = [Date.parse(v.fin), Date.parse(v.debut)].find(Number.isFinite);
      return t === undefined || t < avant;
    });
  if (finis.length) m.sql("UPDATE evenements SET titre_c = '', avec_c = NULL WHERE id IN (SELECT value FROM json_each(?))", JSON.stringify(finis.map((v) => v.id)));
  n.evenements = finis.length;
  if (n.mails) m.compter("purges_entetes_mails", n.mails);
  if (n.evenements) m.compter("purges_entetes_evenements", n.evenements);
  return n;
}
