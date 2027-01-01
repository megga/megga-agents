// Les lectures. Celle des réponses depuis un rang (plan 26.E, « La voie de retour du site ») sert le site (canaux/site.ts) et la route
// d'essai : présenter un rang dit que tout ce qui le précède a été lu, et l'accusé n'avance que vers l'avant. Celles de l'équipe (E4)
// n'accusent rien.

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

/** Une page lue d'un trait, encore chiffrée. */
export interface Page {
  nombre: number;
  en_cours: boolean;
  rendre(clair: (c: string, ou: string) => Promise<string | null>): Promise<Lecture>;
}

/** Ce qu'une personne peut lire après un rang, ou null si elle n'est plus là. Rien n'attend : à lire dans la transaction d'un accusé. */
export function lisibles(m: Magasin, personne: number, depuis: number): Page | null {
  if (!m.sql("SELECT lu_rang FROM personnes WHERE id = ?", personne).length) return null;
  const epoque = epoqueDe(m);
  const ouverte = m.sql<{ id: number }>("SELECT id, etat FROM conversations WHERE personne = ? AND compte = ? AND etat <> 'close'", personne, "")[0];
  const lignes = m.sql<{ id: number; auteur: string; genre: string; texte_c: string | null; le: number }>(
    "SELECT m.id, m.auteur, m.genre, m.texte_c, m.le FROM conversations c JOIN messages m ON m.conversation = c.id WHERE c.personne = ? AND m.id > ? AND m.sens = 'sortant' AND m.etat IN ('envoye', 'remis', 'lu') ORDER BY m.id LIMIT ?",
    personne, depuis, LECTURE_MAX,
  );
  // Les échéances d'une conversation sont ce qu'elle attend : un regroupement, un tour ouvert, un envoi.
  const en_cours = ouverte !== undefined && m.sql("SELECT genre FROM echeances WHERE conversation = ?", ouverte.id).length > 0;
  return {
    nombre: lignes.length,
    en_cours,
    rendre: async (clair) => ({
      messages: await Promise.all(
        lignes.map(async (x) => ({ rang: { epoque, numero: x.id }, auteur: x.auteur, genre: x.genre, texte: x.texte_c === null ? null : await clair(x.texte_c, `messages:${x.id}:texte`), le: x.le })),
      ),
      rang: { epoque, numero: lignes.at(-1)?.id ?? depuis },
      en_cours,
    }),
  };
}

/** Tout ce qui précède ce rang a été lu : l'accusé avance, et l'entreprise n'a plus à savoir qu'un de ces messages attend. */
function accuser(m: Magasin, personne: number, lu_rang: number, rang: number, maintenant: number): void {
  m.sql("UPDATE messages SET etat = 'remis', maj_le = ? WHERE conversation IN (SELECT id FROM conversations WHERE personne = ?) AND id > ? AND id <= ? AND sens = 'sortant' AND etat = 'envoye'", maintenant, personne, lu_rang, rang);
  m.sql("UPDATE personnes SET lu_rang = ? WHERE id = ?", rang, personne);
  m.sql("UPDATE signaux SET etat = 'lu', prochain_le = NULL, clos_le = ? WHERE personne = ? AND genre = 'message_a_lire' AND etat = 'a_remettre' AND message <= ?", maintenant, personne, rang);
}
const luRang = (m: Magasin, personne: number): number | undefined => m.sql<{ lu_rang: number }>("SELECT lu_rang FROM personnes WHERE id = ?", personne)[0]?.lu_rang;

/** La lecture de la route d'essai. */
export async function lire(m: Magasin, canal: Canal, l: { personne: string; rang: Rang | null }, maintenant: number): Promise<Lecture | { refus: "personne_inconnue" }> {
  const p = await personneDe(m, canal, l.personne);
  if (!p) return { refus: "personne_inconnue" };
  // Un rang d'une autre époque désigne d'autres lignes : on relit du début. Un rang d'avance n'accuse pas ce qui n'existe pas encore.
  const depuis = l.rang?.epoque === epoqueDe(m) ? Math.min(l.rang.numero, m.dernierRang("messages")) : 0;
  const page = m.ctx.storage.transactionSync(() => {
    const lu_rang = luRang(m, p.id);
    if (lu_rang !== undefined && depuis > lu_rang) accuser(m, p.id, lu_rang, depuis, maintenant);
    return lisibles(m, p.id, depuis);
  });
  return page ? page.rendre((c, ou) => m.d(c, ou)) : { refus: "personne_inconnue" };
}

/**
 * D'où lire, pour le rang que le site présente : le présenter accuse. Au-delà du dernier accusé, il est ramené au plus grand message que
 * cette personne pouvait lire : un rang trop grand n'accuse ni ne cache ce qui n'était pas encore parti. Sans rang de cette époque :
 * le début, ou le dernier accusé. Nul si la personne n'est plus là.
 */
export function debutDe(m: Magasin, personne: number, rang: Rang | null, sinon: "debut" | "accuse", maintenant: number): number | null {
  return m.ctx.storage.transactionSync(() => {
    const lu_rang = luRang(m, personne);
    if (lu_rang === undefined) return null;
    if (rang?.epoque !== epoqueDe(m)) return sinon === "debut" ? 0 : lu_rang;
    if (rang.numero <= lu_rang) return rang.numero;
    const [{ dernier }] = m.sql<{ dernier: number | null }>(
      "SELECT MAX(m.id) AS dernier FROM conversations c JOIN messages m ON m.conversation = c.id WHERE c.personne = ? AND m.id > ? AND m.id <= ? AND m.sens = 'sortant' AND m.etat IN ('envoye', 'remis', 'lu')",
      personne, lu_rang, rang.numero,
    );
    if (dernier === null) return lu_rang;
    accuser(m, personne, lu_rang, dernier, maintenant);
    return dernier;
  });
}

/** Déchiffrer pour une page, du site ou de l'équipe. Une valeur illisible s'y rend vide, sans arrêter la lecture ; `noterIllisibles` dit combien. */
export function dechiffreur(x: Contexte) {
  let illisibles = 0;
  return {
    clair: (c: string, ou: string): Promise<string | null> => x.m.d(c, ou).catch(() => (illisibles++, null)),
    noterIllisibles: async () => void (illisibles && (await noter(x, "lecture-illisible", { valeurs: illisibles }))),
  };
}

// ---------- L'équipe ----------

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
