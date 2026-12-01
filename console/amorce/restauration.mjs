// Le service « restauration » de la console (phase 6, lot 3 ; le plan d'ensemble, 5.11) : le point d'accroche de l'amorce
// (amorce.mjs, ACCROCHES), lancé à la place de la console, sous le gel, avec un bail sur une lignée neuve.
//
//   node amorce/restauration.mjs <base>      l'état de la réserve en JSON sur l'entrée standard
//
// Dans l'ordre, comme noyau/amorce.py (service_restauration) :
// 1. l'état local effacé (la base, son WAL, l'état de Litestream, les restes d'un export) ;
// 2. la base rendue : à un instant donné, par Litestream depuis la lignée source (le TXID jamais au-dessus de son
//    témoin) ; ou depuis un export, lu par l'entrée des exports et déchiffré avec la clé de données que la réserve remet une
//    seule fois, avec le secret (console/sauvegarde, lot 5) : jamais en argument, jamais dans l'environnement ;
// 3. le registre d'effacements rejoué (le point d'accroche du lot 4), avant Litestream ; puis toutes les sessions, les
//    jetons et les codes en cours fermés (effacements.mjs, fermerLesSessionsDeLaBase ; décision de Julien du 01.12.2026) ;
// 4. la base recopiée dans la lignée neuve, puis Litestream arrêté en douceur ;
// 5. le compte rendu à l'objet (/_restauration) : le TXID recopié. Sans lui, l'objet ne bascule jamais.
// Un refus est rendu à l'objet avec sa raison ; le code de sortie est celui du conteneur.

import { Arret, Refus, effacerLocal, journal, lireEffacements, rejouerEffacements, restaurer } from "./amorce.mjs";
import { fermerLesSessionsDeLaBase } from "./effacements.mjs";
import { TABLES_DE_GARDE, arretSurSignal, lanceDirectement, lireEtat, mener, raisonDe, recopierEtFinir, sortir } from "./service.mjs";

const arrondi = (x) => Math.round(x * 100) / 100;

/** La base rendue depuis un export (lot 5) : lue par l'entrée des exports, déchiffrée au fil, vérifiée, à sa place. */
export async function importerExport(base, r) {
  const { restaurer: depuisExport } = await import("../sauvegarde/index.mjs");
  try {
    const x = await depuisExport({ cle: r.export, cleDonnees: r.cle_donnees, destination: base, tablesAttendues: TABLES_DE_GARDE });
    return { lignes: x.lignes, octets: x.octets, duree_s: x.duree_s };
  } catch (e) {
    throw new Refus(`export non restauré : ${raisonDe(e)}`);
  }
}

/** Le service de bout en bout ; rend son compte rendu (mener l'envoie). */
export async function servirRestauration(base, etat, arret) {
  const r = etat.restauration;
  const debut = performance.now();
  effacerLocal(base);
  const resume = r.quand ? await restaurer(base, etat.source, etat.temoin_source, etat.secret, arret, r.quand) : await importerExport(base, r);
  if (arret.pose) throw new Arret();
  journal("restauration_service", { genre: r.quand ? "instant" : "export", ...Object.fromEntries(Object.entries(resume).filter(([k]) => ["txid", "lignes", "octets", "duree_s"].includes(k))) });
  const rejeu = await rejouerEffacements(base, await lireEffacements(etat.secret));
  // Une session fermée après l'instant restauré reviendrait : toutes sont fermées, tout le monde se reconnecte. Sans cela,
  // pas de lignée neuve (un refus, que l'objet reçoit avec sa raison).
  let fermees;
  try {
    fermees = await fermerLesSessionsDeLaBase(base);
  } catch (e) {
    // Le message de SQLite (« database is locked », « disk I/O error ») dit la panne sans rien citer de la base.
    throw new Refus(`sessions non fermées : ${typeof e?.errstr === "string" ? e.errstr : raisonDe(e)}`);
  }
  journal("restauration_sessions", fermees);
  const txid = await recopierEtFinir(base, etat, arret);
  return { ok: true, txid, duree_s: arrondi((performance.now() - debut) / 1000), effacees: rejeu.effacees, sessions: fermees.sessions, jetons: fermees.jetons, codes: fermees.codes, txid_source: resume.txid ?? null, lignes: resume.lignes ?? null };
}

const base = process.argv[2];
if (lanceDirectement(import.meta.url)) {
  const arret = arretSurSignal();
  let etat;
  try {
    etat = await lireEtat();
  } catch {
    journal("refus", { raison: "service « restauration » : état de la réserve illisible" });
    sortir(3);
  }
  if (etat) sortir(await mener("restauration", etat, () => servirRestauration(base, etat, arret)));
}
