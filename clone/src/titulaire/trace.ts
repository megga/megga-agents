// La trace d'une demande (lot C du multi-agents) : un identifiant par tâche de départ (la tâche du clone), repris par les
// tâches qu'elle confie (taches.trace) ; la passerelle s'y rattache par l'identifiant de tâche qu'elle journalise déjà.
//
// Repris du lot 1 du noyau : la structure seule. Une étape dit son genre (tour, outil, reprise, fin), le nom d'un outil ou
// d'un palier, la décision et ses heures ; jamais un texte, un argument, un résultat ni un message d'erreur. Gardée 30 jours,
// dans l'export du titulaire (son droit d'accès, choix de Julien du 03.12.2026), effacée avec l'agent et avec le compte.

import type { Magasin } from "./magasin";

export const TRACES_JOURS = 30;
/** Les étapes d'une trace au plus : au-delà, rien n'est écrit (une boucle sans fin ne remplit pas l'instance). */
export const ETAPES_MAX = 200;

/**
 * Le nom de l'étape, décidée « lu », d'un contenu reçu sans outil de lecture : un texte transmis ou une pièce jointe au message,
 * la raison d'un workflow rédigée d'après un contenu lu. La demande suivante la compte comme une lecture (moteur.ts, filALu).
 */
export const CONTENU_RECU = "recu:lire";

/** « question » : le modèle a posé une question à choix (lot G) ; une demande arrêtée finit par « fin », décision « arret ». */
export type GenreEtape = "tour" | "outil" | "reprise" | "fin" | "question";

export interface Etape {
  trace: string;
  tache: string;
  /** L'agent qui travaille : 1, le clone ; un autre, celui à qui il a confié. */
  agent: number;
  genre: GenreEtape;
  /** Le nom d'un outil de MEGGA (un outil tiers : « service:genre » ; CONTENU_RECU), d'un palier ou d'un déclencheur : des identifiants seulement. */
  nom?: string;
  decision?: string;
  debut?: number;
}

/** Une étape telle qu'elle est écrite et journalisée : la même ligne que la table. */
export type EtapeSignalee = { trace: string; tache: string; agent: number; genre: GenreEtape; nom: string | null; decision: string | null; duree: number };

/** Un identifiant de MEGGA : lettres, chiffres, « _ », « - », « : », « . », 80 signes au plus ; sinon rien. */
const ident = (v: string | undefined) => (v && /^[\w:.-]{1,80}$/.test(v) ? v : null);

/** Écrire une étape et la journaliser. Ne fait jamais échouer la tâche. */
export function etape(m: Magasin, e: Etape): void {
  const maintenant = Date.now();
  const debut = e.debut ?? maintenant;
  const ligne: EtapeSignalee = { trace: e.trace, tache: e.tache, agent: e.agent, genre: e.genre, nom: ident(e.nom), decision: ident(e.decision), duree: maintenant - debut };
  try {
    if (m.compte("SELECT COUNT(*) AS n FROM etapes WHERE trace = ?", e.trace) < ETAPES_MAX)
      m.sql(
        "INSERT INTO etapes (trace, tache, agent, genre, nom, decision, debut, duree) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        ligne.trace, ligne.tache, ligne.agent, ligne.genre, ligne.nom, ligne.decision, debut, ligne.duree,
      );
    console.log(JSON.stringify({ instance: "etape", ...ligne }));
  } catch {
    // Une trace n'arrête jamais le travail.
  }
}

/** Les étapes de la trace d'une tâche (la sienne, ou celle de la tâche de départ), dans l'ordre. */
export function lire(m: Magasin, tache: string) {
  const t = m.sql<{ trace: string | null }>("SELECT trace FROM taches WHERE id = ?", tache)[0];
  if (!t) return null;
  return m
    .sql<{ tache: string; agent: number | null; genre: string; nom: string | null; decision: string | null; debut: number; duree: number | null }>(
      "SELECT tache, agent, genre, nom, decision, debut, duree FROM etapes WHERE trace = ? ORDER BY id",
      t.trace ?? tache,
    )
    .map((x) => ({ tache: x.tache, agent: x.agent, genre: x.genre, nom: x.nom, decision: x.decision, le: new Date(x.debut).toISOString(), duree: x.duree }));
}

/** Pour l'export du titulaire : toutes ses étapes, telles que GET /trace les rend, avec leur trace. */
export function exporter(m: Magasin) {
  return m
    .sql<{ trace: string; tache: string; agent: number | null; genre: string; nom: string | null; decision: string | null; debut: number; duree: number | null }>(
      "SELECT trace, tache, agent, genre, nom, decision, debut, duree FROM etapes ORDER BY id",
    )
    .map((x) => ({ trace: x.trace, tache: x.tache, agent: x.agent, genre: x.genre, nom: x.nom, decision: x.decision, le: new Date(x.debut).toISOString(), duree: x.duree }));
}

/** Les étapes de plus de TRACES_JOURS jours : effacées (la nuit des mesures, mesures.ts). */
export function purger(m: Magasin, maintenant = Date.now()): number {
  const avant = maintenant - TRACES_JOURS * 86_400_000;
  const n = m.compte("SELECT COUNT(*) AS n FROM etapes WHERE debut < ?", avant);
  if (n) m.sql("DELETE FROM etapes WHERE debut < ?", avant);
  return n;
}
