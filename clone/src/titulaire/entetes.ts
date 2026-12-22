// Les en-têtes des mails lus dans une boîte branchée (mails.externe : l'expéditeur, les destinataires, l'objet), et le titre et
// les participants des événements venus de l'extérieur (evenements.externe). La ligne et ses identifiants restent toujours : ils
// évitent de relire le message. Ce qui se lit se vide (choix de Julien du 22.12.2026) :
// - quand le corps se vide, après l'extraction ou à l'arrêt d'une source : les trois en-têtes d'un reçu que rien n'attend ;
//   l'expéditeur et l'objet d'un envoyé, dont le destinataire reste (moteur.destinatairesInconnus : à qui le titulaire a écrit) ;
// - la nuit (mesures.nuit), à 400 jours : tout ce qui reste d'un message ; le titre et les participants d'un événement, 400 jours
//   après sa fin et après son entrée dans la base, la plus tardive des deux.
// Une colonne vidée est la chaîne vide, que Magasin.d lit comme un texte vide ; un en-tête vide lu chez le fournisseur a son
// chiffré : la chaîne vide brute ne vient que d'ici. Un outil qui retrouve le message les remplit de nouveau (mains.retenir).

import type { Magasin } from "./magasin";
import { GARDE, LOT_PURGE } from "./purges";

/**
 * La marque (mails.classe, que l'extraction remplace) d'un message qu'un outil ou un brouillon a cité avant son extraction : la
 * validation, le Journal et le brouillon montrent ses en-têtes, l'extraction ne les vide pas.
 */
export const CITE = "outil";

const RIEN_N_ATTEND = `externe IS NOT NULL AND classe IS NOT '${CITE}' AND (sens = 'envoye' OR attend = 0)`;
/** Les colonnes d'un UPDATE de mails qui vide le corps : les en-têtes qui se vident avec lui. Relit la classe d'avant l'UPDATE. */
export const VIDER_ENTETES = `de_c = CASE WHEN ${RIEN_N_ATTEND} THEN '' ELSE de_c END, sujet_c = CASE WHEN ${RIEN_N_ATTEND} THEN '' ELSE sujet_c END,
  a_c = CASE WHEN ${RIEN_N_ATTEND} AND sens = 'recu' THEN '' ELSE a_c END`;

/** Un message déjà rangé, retrouvé : ses en-têtes vidés se remplissent, et l'extraction qui l'attend les gardera. */
export async function remplir(m: Magasin, id: number, x: { de: string; a?: string; sujet: string }): Promise<void> {
  m.sql("UPDATE mails SET classe = ? WHERE id = ? AND source IS NOT NULL AND lu_par_ingestion = 0 AND classe IS NOT ?", CITE, id, CITE);
  const l = m.sql<{ de_c: string; a_c: string; sujet_c: string }>("SELECT de_c, a_c, sujet_c FROM mails WHERE id = ?", id)[0];
  if (l?.de_c === "") m.sql("UPDATE mails SET de_c = ? WHERE id = ? AND de_c = ''", await m.c(x.de.slice(0, 300), "mails:de"), id);
  if (l?.a_c === "" && x.a !== undefined) m.sql("UPDATE mails SET a_c = ? WHERE id = ? AND a_c = ''", await m.c(x.a.slice(0, 300), "mails:a"), id);
  if (l?.sujet_c === "") m.sql("UPDATE mails SET sujet_c = ? WHERE id = ? AND sujet_c = ''", await m.c(x.sujet.slice(0, 300), "mails:sujet"), id);
}

/** Les messages que désigne une proposition qui attend (archiver, étiqueter, répondre) : la file « À valider » les montre. */
async function attendus(m: Magasin): Promise<number[]> {
  const l: number[] = [];
  for (const v of m.sql<{ entree_c: string }>("SELECT entree_c FROM a_valider WHERE etat = 'en_attente' AND outil IN ('archiver_mail', 'etiqueter_mail', 'envoyer_mail')")) {
    const e = JSON.parse(await m.d(v.entree_c, "a_valider:entree")) as { id?: unknown; en_reponse_a?: unknown };
    for (const x of [e.id, e.en_reponse_a]) if (Number.isInteger(Number(x))) l.push(Number(x));
  }
  return l;
}

/**
 * La nuit : ce qui reste des messages et des événements de plus de 400 jours. Jamais un message que l'extraction attend encore,
 * qu'une proposition ouverte désigne, ni celui d'un brouillon à voir ou gardé par le titulaire (la liste des brouillons
 * montre ses en-têtes). Une proposition illisible : rien ne se vide cette nuit. Les messages par l'index partiel
 * mails_entetes, les événements par leur borne. Rend les lignes vidées.
 */
export async function purgerEntetes(m: Magasin, maintenant = Date.now()): Promise<{ mails: number; evenements: number }> {
  const avant = maintenant - GARDE.entetes;
  const n = { mails: 0, evenements: 0 };
  const tenus = JSON.stringify(await attendus(m));
  for (;;) {
    const k = m.sql(
      `UPDATE mails SET de_c = '', a_c = '', sujet_c = '', attend = 0 WHERE id IN (
         SELECT id FROM mails WHERE externe IS NOT NULL AND (de_c <> '' OR a_c <> '' OR sujet_c <> '') AND le < ?
         AND (source = 'outil' OR lu_par_ingestion = 1) AND id NOT IN (SELECT value FROM json_each(?))
         AND id NOT IN (SELECT mail FROM brouillons WHERE etat <> 'ecarte') ORDER BY le LIMIT ?) RETURNING id`,
      avant, tenus, LOT_PURGE,
    ).length;
    n.mails += k;
    if (k < LOT_PURGE) break;
  }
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
