// Les lectures. Celle des réponses depuis un rang (plan 26.E, « La voie de retour du site ») sert la route d'essai seule : présenter un
// rang dit que tout ce qui le précède a été lu, et l'accusé n'avance que vers l'avant. Celles de l'équipe (E4) n'accusent rien.

import { type Canal, epoqueDe, personneDe, type Rang } from "./arrivee";
import type { Contexte } from "./envoi";
import { noter } from "./journal";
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
    const ligne = m.sql<{ lu_rang: number }>("SELECT lu_rang FROM personnes WHERE id = ?", p.id)[0];
    // Effacée depuis.
    if (!ligne) return { lignes: null, en_cours: false };
    const { lu_rang } = ligne;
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
  if (!lignes) return { refus: "personne_inconnue" };
  const messages = await Promise.all(
    lignes.map(async (x) => ({ rang: { epoque, numero: x.id }, auteur: x.auteur, genre: x.genre, texte: x.texte_c === null ? null : await m.d(x.texte_c, `messages:${x.id}:texte`), le: x.le })),
  );
  return { messages, rang: { epoque, numero: messages.at(-1)?.rang.numero ?? depuis }, en_cours };
}

// ---------- L'équipe ----------

/** Déchiffrer pour une page. Une valeur illisible s'y rend vide, sans arrêter la lecture ; `noterIllisibles` dit combien. */
function dechiffreur(x: Contexte) {
  let illisibles = 0;
  return {
    clair: (c: string, ou: string): Promise<string | null> => x.m.d(c, ou).catch(() => (illisibles++, null)),
    noterIllisibles: async () => void (illisibles && (await noter(x, "lecture-illisible", { valeurs: illisibles }))),
  };
}

/** Où reprendre la file : sous cette conversation, à l'heure qu'elle avait. */
export interface Suite extends Rang {
  le: number;
}
export interface EnFile {
  conversation: Rang;
  canal: string;
  /** Nulle si son identifiant ne se déchiffre pas. */
  personne: string | null;
  bloquee: boolean;
  raison: string;
  par: string | null;
  /** Depuis quand la conversation est dans cet état. */
  depuis: number;
  dernier_le: number;
}

/** Les conversations à répondre, ou celles qu'un humain tient, la plus récente d'abord. `suite` mène à la page d'après, ou est nulle. */
export async function lireFile(x: Contexte, etat: "a_repondre" | "humain", depuis: Suite | null): Promise<{ conversations: EnFile[]; suite: Suite | null }> {
  const { m } = x;
  const { clair, noterIllisibles } = dechiffreur(x);
  const epoque = epoqueDe(m);
  const ici = depuis?.epoque === epoque ? depuis : { le: Number.MAX_SAFE_INTEGER, numero: Number.MAX_SAFE_INTEGER };
  const lues = m.sql<{ id: number; personne: number; main_raison: string; main_par: string | null; main_le: number; dernier_le: number }>(
    "SELECT id, personne, main_raison, main_par, main_le, dernier_le FROM conversations WHERE etat = ? AND (dernier_le, id) < (?, ?) ORDER BY dernier_le DESC, id DESC LIMIT ?",
    etat, ici.le, ici.numero, LECTURE_MAX + 1,
  );
  const lignes = lues.slice(0, LECTURE_MAX).map((c) => ({ c, p: m.sql<{ canal: string; identifiant_e: string; identifiant_c: string; role: string }>("SELECT canal, identifiant_e, identifiant_c, role FROM personnes WHERE id = ?", c.personne)[0] }));
  const conversations = await Promise.all(
    lignes.map(async ({ c, p }) => ({
      conversation: { epoque, numero: c.id }, canal: p.canal, personne: await clair(p.identifiant_c, `personnes:${p.canal}:${p.identifiant_e}:identifiant`), bloquee: p.role === "bloque",
      raison: c.main_raison, par: c.main_par, depuis: c.main_le, dernier_le: c.dernier_le,
    })),
  );
  await noterIllisibles();
  const derniere = lignes.at(-1)?.c;
  return { conversations, suite: lues.length > LECTURE_MAX && derniere ? { epoque, numero: derniere.id, le: derniere.dernier_le } : null };
}

export interface Fiche {
  role: string;
  bloquee: boolean;
  /** Elle a demandé l'arrêt des envois programmés. */
  stop: boolean;
  conversations: { conversation: Rang; etat: string; raison: string | null; par: string | null; ouverte_le: number; dernier_le: number; close_le: number | null }[];
}

/** Ce que l'équipe sait d'une personne, ses conversations de la plus récente à la plus ancienne. */
export function lireFiche(m: Magasin, p: { id: number; canal: string; empreinte: string; role: string }): Fiche {
  const epoque = epoqueDe(m);
  const bloquee = p.role === "bloque";
  return {
    role: bloquee ? "visiteur" : p.role,
    bloquee,
    stop: m.sql("SELECT id FROM stops WHERE canal = ? AND identifiant_e = ? AND leve_le IS NULL", p.canal, p.empreinte).length > 0,
    conversations: m
      .sql<{ id: number; etat: string; main_raison: string | null; main_par: string | null; ouverte_le: number; dernier_le: number; close_le: number | null }>("SELECT id, etat, main_raison, main_par, ouverte_le, dernier_le, close_le FROM conversations WHERE personne = ? ORDER BY id DESC", p.id)
      .map(({ id, main_raison, main_par, ...c }) => ({ conversation: { epoque, numero: id }, etat: c.etat, raison: main_raison, par: main_par, ouverte_le: c.ouverte_le, dernier_le: c.dernier_le, close_le: c.close_le })),
  };
}

export interface MessageLu {
  rang: Rang;
  sens: string;
  auteur: string;
  /** Qui, dans l'équipe, a répondu. */
  par: string | null;
  regle: string | null;
  genre: string;
  /** Nul s'il n'y en a pas, ou s'il ne se déchiffre pas. */
  texte: string | null;
  etat: string;
  motif: string | null;
  le: number;
}

/** Les messages d'une conversation depuis un rang, ceux qui ne sont pas partis compris. */
export async function lireMessages(x: Contexte, conversation: number, depuis: Rang | null): Promise<{ messages: MessageLu[]; rang: Rang }> {
  const { m } = x;
  const { clair, noterIllisibles } = dechiffreur(x);
  const epoque = epoqueDe(m);
  const numero = depuis?.epoque === epoque ? Math.min(depuis.numero, m.dernierRang("messages")) : 0;
  const lignes = m.sql<{ id: number; sens: string; auteur: string; auteur_ref: string | null; regle: string | null; genre: string; texte_c: string | null; etat: string; motif: string | null; le: number }>(
    "SELECT id, sens, auteur, auteur_ref, regle, genre, texte_c, etat, motif, le FROM messages WHERE conversation = ? AND id > ? ORDER BY id LIMIT ?",
    conversation, numero, LECTURE_MAX,
  );
  const messages = await Promise.all(
    lignes.map(async (l) => ({
      rang: { epoque, numero: l.id }, sens: l.sens, auteur: l.auteur, par: l.auteur_ref, regle: l.regle, genre: l.genre,
      texte: l.texte_c === null ? null : await clair(l.texte_c, `messages:${l.id}:texte`), etat: l.etat, motif: l.motif, le: l.le,
    })),
  );
  await noterIllisibles();
  return { messages, rang: { epoque, numero: lignes.at(-1)?.id ?? numero } };
}
