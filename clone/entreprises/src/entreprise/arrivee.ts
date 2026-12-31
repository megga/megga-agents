// L'arrivée d'un message (plan 26.E, « Un tour », point 1) : gardé d'abord, chiffré, avec sa personne et sa conversation. L'agent ne
// compose jamais ici : l'écriture pose l'échéance du regroupement, et l'alarme ouvre le tour (alarme.ts).
//
// Un message reçu pendant une coupure ou sous la main d'un humain est gardé et marqué : aucun tour ne partira sur lui.

import { tirerSecret } from "../porte/routage";
import { type Magasin, Depasse, type Texte } from "./magasin";
import { donneesMain, passerARepondre } from "./main";
import { compter } from "./plafonds";

/**
 * Les canaux servis, et leur regroupement : l'attente après le dernier message, et son plafond depuis le premier. Une personne qui
 * écrit en plusieurs fois reçoit une réponse.
 */
export const CANAUX = { essai: { attente: 2_500, plafond: 10_000 } } as const;
export type Canal = keyof typeof CANAUX;

/** La plus longue question qu'une personne écrit en un message ; au-delà, la route refuse. */
export const MESSAGE_MAX = 4_000;

/** Un rang : une époque et un numéro de ligne. Après un retour à un instant donné, l'époque change et l'on relit du début. */
export interface Rang {
  epoque: number;
  numero: number;
}
export const epoqueDe = (m: Magasin): number => Number(m.reglage("epoque"));

/** La personne de ce canal qui porte cet identifiant, ou null. Son empreinte seule la retrouve. */
export async function personneDe(m: Magasin, canal: Canal, identifiant: string): Promise<{ id: number; empreinte: string } | null> {
  const empreinte = await m.empreinte(canal, identifiant);
  const p = m.sql<{ id: number }>("SELECT id, role FROM personnes WHERE canal = ? AND identifiant_e = ?", canal, empreinte)[0];
  return p ? { id: p.id, empreinte } : null;
}

/**
 * Garder un message. Sans personne, une nouvelle naît, sous un identifiant tiré ici : l'appelant n'en choisit pas. Avec, elle doit
 * exister ; sinon rien n'est écrit.
 */
export async function arriver(m: Magasin, canal: Canal, a: { texte: string; personne: string | null }, horloge: () => number): Promise<{ personne: string; rang: Rang } | { refus: "personne_inconnue" }> {
  const connue = a.personne === null ? null : await personneDe(m, canal, a.personne);
  if (a.personne !== null && !connue) return { refus: "personne_inconnue" };
  const identifiant = a.personne ?? tirerSecret();
  const empreinte = connue?.empreinte ?? (await m.empreinte(canal, identifiant));
  const scelle = connue ? null : await m.c(identifiant, `personnes:${canal}:${empreinte}:identifiant`);

  let coupee: boolean;
  const id = await m.ecrire(
    (): Texte[] => {
      coupee = m.coupee();
      return [{ table: "messages", texte: a.texte }, ...(coupee ? [{ table: "signaux" as const, texte: donneesMain(canal, identifiant, "coupure") }] : [])];
    },
    ([texte, signal]) => {
      if (m.coupee() !== coupee) throw new Depasse();
      const le = horloge();
      if (scelle) m.sql("INSERT INTO personnes (canal, identifiant_e, identifiant_c, cree_le) VALUES (?, ?, ?, ?) ON CONFLICT (canal, identifiant_e) DO NOTHING", canal, empreinte, scelle, le);
      const { id: personne } = m.sql<{ id: number }>("SELECT id, role FROM personnes WHERE canal = ? AND identifiant_e = ?", canal, empreinte)[0];
      const conversation =
        m.sql<{ id: number; etat: string }>("SELECT id, etat FROM conversations WHERE personne = ? AND compte = ? AND etat <> 'close'", personne, "")[0] ??
        m.sql<{ id: number; etat: string }>("INSERT INTO conversations (personne, ouverte_le, dernier_le) VALUES (?1, ?2, ?2) RETURNING id, etat", personne, le)[0];
      const marque = coupee ? "coupure" : conversation.etat === "agent" ? null : "main";
      // `externe` est l'identifiant qu'un canal donne à son message ; celui-ci n'en a pas, il est tiré.
      const rang = m.rang(
        m.sql<{ id: number }>(
          "INSERT INTO messages (conversation, personne, canal, sens, auteur, genre, externe, texte_c, etat, marque, le, canal_le) VALUES (?, ?, ?, 'entrant', 'personne', ?, ?, ?, 'recu', ?, ?, ?) ON CONFLICT DO NOTHING RETURNING id",
          conversation.id, personne, canal, "texte", crypto.randomUUID(), texte.c, marque, le, le,
        ),
        texte,
      );
      m.sql("UPDATE conversations SET entrant_le = ?1, dernier_le = ?1 WHERE id = ?2", le, conversation.id);
      if (conversation.etat !== "agent")
        m.sql("INSERT INTO signaux (genre, personne, conversation, message, prochain_le, cree_le) VALUES ('message_recu', ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING", personne, conversation.id, rang, le, le);
      else if (coupee) passerARepondre(m, { conversation: conversation.id, personne, raison: "coupure", signal, maintenant: le });
      else {
        const { attente, plafond } = CANAUX[canal];
        m.sql(
          "INSERT INTO echeances (conversation, genre, quand, depuis) VALUES (?1, 'tour', ?2, ?3) ON CONFLICT (conversation, genre) DO UPDATE SET quand = MIN(excluded.quand, depuis + ?4)",
          conversation.id, le + attente, le, plafond,
        );
      }
      compter(m, le, "recu", canal);
      return rang;
    },
  );
  return { personne: identifiant, rang: { epoque: epoqueDe(m), numero: id } };
}
