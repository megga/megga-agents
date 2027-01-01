// L'envoi des réponses d'une conversation (plan 26.E, « Un tour », point 6). Le canal d'essai n'a personne au bout : un message
// envoyé y est un message que la lecture depuis un rang rend (lectures.ts). La coupure se relit dans l'écriture même.

import { type Attentes, type Debits, signalerALire } from "../canaux/site";
import type { Env } from "../env";
import { CANAUX, type Canal } from "./arrivee";
import { Depasse, type Magasin } from "./magasin";
import { donneesMain, passerARepondre, retenir } from "./main";

/** Ce que partagent les étapes d'un tour. */
export interface Contexte {
  m: Magasin;
  env: Env;
  horloge: () => number;
  /** Ce qu'un appel à la passerelle peut durer. */
  delai: number;
  /** Les visiteurs du site qui attendent une réponse, ce qu'ils attendent au plus, et leur débit (canaux/site.ts). */
  attentes: Attentes;
  attente: number;
  debits: Debits;
  /** Ce qui vient d'échoir part tout de suite, sans attendre la fin de l'appel. */
  lancer: () => Promise<void>;
}

export interface Personne {
  canal: Canal;
  identifiant: string;
  empreinte: string;
  langue: string | null;
  role: string;
  /** Son nom de profil, chiffré : seul le sas des gestes le lit, pour ne pas le laisser partir. */
  nom_c: string | null;
}
interface Conversation extends Record<string, SqlStorageValue> {
  personne: number;
  etat: string;
  mention_due: number;
}

/** Un effacement a pu passer : ce qui restait à faire pour cette conversation n'a plus lieu d'être. */
export const existe = (m: Magasin, conversation: number): boolean => m.sql("SELECT personne, etat, mention_due FROM conversations WHERE id = ?", conversation).length > 0;

export function conversationDe(m: Magasin, id: number): Conversation {
  const c = m.sql<Conversation>("SELECT personne, etat, mention_due FROM conversations WHERE id = ?", id)[0];
  if (!c) throw new Error("conversation absente");
  return c;
}

export async function personneDuTour(m: Magasin, id: number): Promise<Personne> {
  const p = m.sql<{ canal: string; identifiant_e: string; identifiant_c: string; nom_c: string | null; langue: string | null }>("SELECT canal, identifiant_e, identifiant_c, nom_c, langue FROM personnes WHERE id = ?", id)[0];
  if (!p) throw new Error("personne absente");
  return {
    canal: p.canal as Canal,
    identifiant: await m.d(p.identifiant_c, `personnes:${p.canal}:${p.identifiant_e}:identifiant`),
    empreinte: p.identifiant_e,
    langue: p.langue,
    role: roleDe(m, p.canal, p.identifiant_e),
    nom_c: p.nom_c,
  };
}

/** Le rôle de la personne, maintenant : il a pu changer depuis que le tour s'est ouvert. */
export const roleDe = (m: Magasin, canal: string, empreinte: string): string => {
  const p = m.sql<{ role: string }>("SELECT id, role FROM personnes WHERE canal = ? AND identifiant_e = ?", canal, empreinte)[0];
  if (!p) throw new Error("personne absente");
  return p.role;
};

/** Un canal sans fenêtre de réponse : le dernier entrant peut avoir tout âge. */
const SANS_FENETRE = 0;

export async function envoyer(x: Contexte, conversation: number): Promise<void> {
  const { m } = x;
  const c = conversationDe(m, conversation);
  const p = await personneDuTour(m, c.personne);
  if (!Object.hasOwn(CANAUX, p.canal)) throw new Error("canal sans envoi");
  let coupee: boolean;
  let etat: string;
  const relire = () => ({ coupee: m.coupee(), etat: conversationDe(m, conversation).etat });
  await m.ecrire(
    () => {
      ({ coupee, etat } = relire());
      return coupee && etat === "agent" ? [{ table: "signaux", texte: donneesMain(p.canal, p.identifiant, "coupure") }] : [];
    },
    ([signal]) => {
      const vu = relire();
      if (vu.coupee !== coupee || vu.etat !== etat) throw new Depasse();
      const maintenant = x.horloge();
      // La main a quitté l'agent depuis qu'il a répondu : sa réponse est retenue, et sous un humain le texte fixe d'avant la prise aussi.
      // Le texte d'alerte écrit depuis la prise part.
      if (!coupee && etat !== "agent")
        retenir(m, conversation, etat === "humain" ? "humain" : "a_repondre", maintenant, m.sql<{ main_le: number }>("SELECT main_le FROM conversations WHERE id = ?", conversation)[0].main_le);
      const dus = m.sql<{ id: number }>("SELECT id FROM messages WHERE conversation = ? AND etat = 'a_envoyer' ORDER BY id", conversation);
      if (coupee && dus.length) {
        // La personne n'a pas lu la mention : elle reste due.
        m.sql("UPDATE conversations SET mention_due = 1 WHERE id = ?1 AND EXISTS (SELECT 1 FROM messages WHERE conversation = ?1 AND etat = 'a_envoyer' AND regle = 'mention')", conversation);
        m.sql("UPDATE messages SET etat = 'retenu', motif = 'coupure', maj_le = ? WHERE conversation = ? AND etat = 'a_envoyer'", maintenant, conversation);
        if (etat === "agent") passerARepondre(m, { conversation, personne: c.personne, raison: "coupure", signal, maintenant });
      } else {
        for (const { id } of dus) {
          const partie = m.ecrites(
            "UPDATE messages SET etat = 'en_cours', maj_le = ?1 WHERE id = ?2 AND etat = 'a_envoyer' AND (auteur <> 'agent' OR (SELECT etat FROM conversations WHERE id = messages.conversation) = 'agent') AND (SELECT entrant_le FROM conversations WHERE id = messages.conversation) >= ?3 AND NOT EXISTS (SELECT 1 FROM messages e WHERE e.conversation = messages.conversation AND e.etat = 'en_cours')",
            maintenant, id, SANS_FENETRE,
          );
          // Rien n'est parti : l'échéance reste, et l'alarme y revient.
          if (!partie) throw new Error("envoi refusé");
          m.sql("UPDATE messages SET etat = 'envoye', maj_le = ? WHERE id = ? AND etat = 'en_cours'", maintenant, id);
        }
        const dernier = dus.at(-1);
        if (dernier && p.canal === "site") signalerALire(m, { conversation, personne: c.personne, message: dernier.id }, maintenant);
      }
      m.sql("DELETE FROM echeances WHERE conversation = ? AND genre = ?", conversation, "envoi");
    },
  );
}
