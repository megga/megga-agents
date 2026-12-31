// La lecture des réponses depuis un rang (plan 26.E, « La voie de retour du site ») : en E2, pour la route d'essai seule. Présenter
// un rang dit que tout ce qui le précède a été lu ; l'accusé n'avance que vers l'avant.

import { type Canal, epoqueDe, personneDe, type Rang } from "./arrivee";
import type { Magasin } from "./magasin";

export const LECTURE_MAX = 50;

export interface Lu {
  rang: Rang;
  auteur: string;
  genre: string;
  texte: string | null;
  le: number;
}
export interface Lecture {
  messages: Lu[];
  /** À présenter à la lecture suivante. */
  rang: Rang;
  /** Un tour ou un envoi est attendu : relire bientôt. */
  en_cours: boolean;
}

export async function lire(m: Magasin, canal: Canal, l: { personne: string; rang: Rang | null }, maintenant: number): Promise<Lecture | { refus: "personne_inconnue" }> {
  const p = await personneDe(m, canal, l.personne);
  if (!p) return { refus: "personne_inconnue" };
  const epoque = epoqueDe(m);
  // Un rang d'une autre époque désigne d'autres lignes : on relit du début. Un rang d'avance n'accuse pas ce qui n'existe pas encore.
  const depuis = l.rang?.epoque === epoque ? Math.min(l.rang.numero, m.dernierRang("messages")) : 0;
  const { lignes, en_cours } = m.ctx.storage.transactionSync(() => {
    const { lu_rang } = m.sql<{ lu_rang: number }>("SELECT lu_rang FROM personnes WHERE id = ?", p.id)[0];
    if (depuis > lu_rang) {
      m.sql("UPDATE messages SET etat = 'remis', maj_le = ? WHERE conversation IN (SELECT id FROM conversations WHERE personne = ?) AND id > ? AND id <= ? AND sens = 'sortant' AND etat = 'envoye'", maintenant, p.id, lu_rang, depuis);
      m.sql("UPDATE personnes SET lu_rang = ? WHERE id = ?", depuis, p.id);
    }
    const ouverte = m.sql<{ id: number }>("SELECT id, etat FROM conversations WHERE personne = ? AND compte = ? AND etat <> 'close'", p.id, "")[0];
    return {
      lignes: m.sql<{ id: number; auteur: string; genre: string; texte_c: string | null; le: number }>(
        "SELECT m.id, m.auteur, m.genre, m.texte_c, m.le FROM conversations c JOIN messages m ON m.conversation = c.id WHERE c.personne = ? AND m.id > ? AND m.sens = 'sortant' AND m.etat IN ('envoye', 'remis', 'lu') ORDER BY m.id LIMIT ?",
        p.id, depuis, LECTURE_MAX,
      ),
      // Les échéances d'une conversation sont ce qu'elle attend : un regroupement, un tour ouvert, un envoi.
      en_cours: ouverte !== undefined && m.sql("SELECT genre FROM echeances WHERE conversation = ?", ouverte.id).length > 0,
    };
  });
  const messages = await Promise.all(
    lignes.map(async (x) => ({ rang: { epoque, numero: x.id }, auteur: x.auteur, genre: x.genre, texte: x.texte_c === null ? null : await m.d(x.texte_c, `messages:${x.id}:texte`), le: x.le })),
  );
  return { messages, rang: { epoque, numero: messages.at(-1)?.rang.numero ?? depuis }, en_cours };
}
