// L'envoi rejouable (lot 2 de solidité du multi-agents) : un message du titulaire (POST /messages, POST /agents/:id/messages)
// ou la création d'un agent (POST /agents) porte un identifiant tiré par l'appelant (`?envoi=`). La console coupe après 2
// minutes ; la tâche, elle, va au bout et s'écrit dans la conversation. Renvoyer le même texte relançait une seconde tâche, un
// second crédit ; le même identifiant renvoyé ne relance plus rien : il rend ce qui est déjà écrit, « en cours » si la tâche
// tourne, ou « inconnu » quand l'instance s'est arrêtée depuis (instance.ts, rejeu).
//
// Une ligne par identifiant, sans aucun texte : son genre, l'agent de la conversation, la tâche qu'il a lancée (posée par
// orphelines.noterDemande), son état (« recu », « fini », « panne ») et ce qu'il faut pour rendre l'issue sans la recopier :
// l'attente du clone, l'agent créé. La réponse se relit dans la conversation, qui fait foi (la livraison prouvée par l'écho).
// Gardée ENVOIS.ttl, ENVOIS.max lignes closes au plus ; posée ici sans migration, comme les tables du lot 1.

import type { Attente } from "./abonnement";
import type { Magasin } from "./magasin";
import type { Carte } from "./outils";

/** La forme d'un identifiant d'envoi : celle d'un UUID, ou tout jeton de 8 à 64 signes sûrs. */
export const FORME_ENVOI = /^[\w-]{8,64}$/;
/** Combien de temps un identifiant est reconnu, et combien de lignes closes restent au plus. */
export const ENVOIS = { ttl: 24 * 3600 * 1000, max: 200 };

export type GenreEnvoi = "message" | "creation";
export type LigneEnvoi = {
  id: string;
  genre: GenreEnvoi;
  agent: number | null;
  tache: string | null;
  etat: "recu" | "fini" | "panne";
  attente: string | null;
  cree: number | null;
  le: number;
};

/**
 * Ce qu'un envoi déjà reçu rend, à la place d'une seconde tâche (instance.ts, rejeu) : la forme d'une réponse, sans action ni
 * crédit pour cet appel-ci (la tâche, s'il y en a une, a été comptée une fois).
 */
export type Rejeu = { reponse: string; actions: []; credits: 0; cartes?: Carte[]; attente?: Attente; rejoue: "fini" | "en_cours" | "inconnu" };

export const lire = (m: Magasin, id: string): LigneEnvoi | null => m.sql<LigneEnvoi>("SELECT * FROM envois WHERE id = ?", id)[0] ?? null;

/** Un envoi reçu, avant la file : les lignes échues partent d'abord, puis les closes au-delà de la borne (jamais une en cours). */
export function noter(m: Magasin, id: string, genre: GenreEnvoi, agent: number | null): void {
  const maintenant = Date.now();
  m.sql("DELETE FROM envois WHERE le < ?", maintenant - ENVOIS.ttl);
  m.sql("DELETE FROM envois WHERE etat <> 'recu' AND id NOT IN (SELECT id FROM envois WHERE etat <> 'recu' ORDER BY le DESC LIMIT ?)", ENVOIS.max - 1);
  m.sql("INSERT OR REPLACE INTO envois (id, genre, agent, tache, etat, attente, cree, le) VALUES (?, ?, ?, NULL, 'recu', NULL, NULL, ?)", id, genre, agent, maintenant);
}

/** La tâche que l'envoi en cours a lancée (orphelines.noterDemande, avant qu'elle ne parte). */
export function lier(m: Magasin, id: string, tache: string): void {
  m.sql("UPDATE envois SET tache = ? WHERE id = ? AND etat = 'recu'", tache, id);
}

export function finir(m: Magasin, id: string, x: { attente?: string; cree?: number }): void {
  m.sql("UPDATE envois SET etat = 'fini', attente = ?, cree = ? WHERE id = ?", x.attente ?? null, x.cree ?? null, id);
}

/**
 * Une panne : après une tâche partie, l'envoi reste « panne » (des actions ont pu partir, il ne se rejoue jamais) ; sans
 * tâche, rien n'a commencé, la ligne s'en va et le même identifiant pourra repartir.
 */
export function panne(m: Magasin, id: string): void {
  if (!m.sql("UPDATE envois SET etat = 'panne' WHERE id = ? AND tache IS NOT NULL RETURNING id", id).length) oublier(m, id);
}

/** Un envoi refusé sans rien lancer (un agent introuvable, un champ refusé) : oublié, il pourra repartir. */
export function oublier(m: Magasin, id: string): void {
  m.sql("DELETE FROM envois WHERE id = ?", id);
}
