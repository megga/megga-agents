// L'arrivée d'un message (plan 26.E, « Un tour », point 1) : gardé d'abord, chiffré, avec sa personne et sa conversation. L'agent ne
// compose jamais ici : l'écriture pose l'échéance du regroupement, et l'alarme ouvre le tour (alarme.ts).
//
// Un message reçu pendant une coupure, ou quand l'agent n'a pas la main, est gardé et marqué : aucun tour ne partira sur lui. Un
// « stop » vaut pour les envois programmés (E7), quel que soit l'état de la conversation : il se garde ici, dans l'écriture du message.
//
// Une conversation à répondre, que personne n'a prise, garde une règle : un mot d'alerte fait partir le texte d'alerte de
// l'entreprise, une fois par passage de main. L'agent ne reprend pas la main pour autant. Le plan n'a pas cette règle ; Julien l'a
// décidée le 31.12.2026. Le texte s'écrit ici, avec le message qui l'appelle, et l'alarme l'envoie.

import { tirerSecret } from "../porte/routage";
import { type Magasin, Depasse, type Scelle, type Texte } from "./magasin";
import { donneesMain, echoir, passerARepondre } from "./main";
import { compter, FIL_SIGNES, signesFil } from "./plafonds";
import { alerte, estStop } from "./regles";

/**
 * Les canaux servis, et leur regroupement : l'attente après le dernier message, et son plafond depuis le premier. Une personne qui
 * écrit en plusieurs fois reçoit une réponse.
 */
export const CANAUX = { essai: { attente: 2_500, plafond: 10_000 } } as const;
export type Canal = keyof typeof CANAUX;

/** La plus longue question qu'une personne écrit en un message ; au-delà, la route refuse. */
export const MESSAGE_MAX = 4_000;

/**
 * Ce qu'une conversation peut avoir en attente d'un tour, en messages (en signes : FIL_SIGNES, comptés comme l'historique) ; au-delà,
 * un message se refuse avant d'être écrit.
 */
export const ATTENTE_MESSAGES = 20;

/** Les textes qui attendent un tour dans cette conversation. */
async function enAttente(m: Magasin, conversation: number): Promise<string[]> {
  const ids = m.sql<{ id: number }>("SELECT id FROM messages WHERE conversation = ? AND etat = 'recu' AND tour IS NULL AND marque IS NULL", conversation).map((l) => l.id);
  if (!ids.length) return [];
  const lignes = m.sql<{ id: number; texte_c: string | null }>("SELECT id, sens, auteur, genre, texte_c, etat, le FROM messages WHERE conversation = ? AND id > ? ORDER BY id LIMIT ?", conversation, Math.min(...ids) - 1, -1);
  return Promise.all(lignes.filter((l) => ids.includes(l.id)).map(async (l) => (l.texte_c === null ? "" : m.d(l.texte_c, `messages:${l.id}:texte`))));
}

/** Les états d'un message que la personne a reçu. */
export const RECUS = ["envoye", "remis", "lu"];

/**
 * Le texte d'alerte est-il à dire dans cette conversation à répondre ? Le mot se cherche comme à l'ouverture d'un tour, dans les
 * messages restés sans réponse depuis la dernière remise, le nouveau compris : une phrase se coupe en deux messages. Autant de
 * messages au plus qu'il peut en attendre un tour.
 *
 * Un message déjà jugé ne le fait pas dire à lui seul. Ceux reçus pendant une coupure ne l'ont pas été : ils comptent comme neufs.
 */
async function alerteADire(m: Magasin, conversation: number, texte: string, mots: readonly string[]): Promise<boolean> {
  const passages = m.sql<{ vers: string; le: number }>("SELECT de, vers, raison, par, le FROM passages WHERE conversation = ? ORDER BY id", conversation);
  const remise = passages.filter((p) => p.vers === "agent").at(-1)?.le ?? -1;
  const neufs: { id: number; texte_c: string }[] = [];
  const juges: typeof neufs = [];
  for (const l of m.sql<{ id: number; sens: string; regle: string | null; texte_c: string | null; etat: string; marque: string | null; le: number }>("SELECT id, sens, regle, texte_c, etat, marque, le FROM messages WHERE conversation = ? ORDER BY id DESC LIMIT ?", conversation, ATTENTE_MESSAGES - 1)) {
    if (l.le <= remise || RECUS.includes(l.etat) || l.regle === "alerte") break;
    if (l.sens === "sortant" || l.texte_c === null) continue;
    (juges.length || l.marque !== "coupure" ? juges : neufs).unshift({ id: l.id, texte_c: l.texte_c });
  }
  const lus = await Promise.all([...juges, ...neufs].map((l) => m.d(l.texte_c, `messages:${l.id}:texte`)));
  const [avant, apres] = [lus.slice(0, juges.length), [...lus.slice(juges.length), texte]];
  if (!alerte([...avant, ...apres], mots) || (alerte(avant, mots) && !alerte(apres, mots))) return false;
  // Dit une fois par passage de main. Un texte retenu n'est arrivé à personne : il ne compte pas.
  return !m.sql("SELECT id FROM messages WHERE conversation = ? AND regle = 'alerte' AND etat <> 'retenu' AND le >= ? LIMIT 1", conversation, passages.at(-1)?.le ?? 0).length;
}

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
 * exister, et sa conversation ne pas déborder ; sinon rien n'est écrit.
 */
export async function arriver(m: Magasin, canal: Canal, a: { texte: string; personne: string | null }, horloge: () => number): Promise<{ personne: string; rang: Rang } | { refus: "personne_inconnue" | "trop_de_messages" }> {
  const connue = a.personne === null ? null : await personneDe(m, canal, a.personne);
  if (a.personne !== null && !connue) return { refus: "personne_inconnue" };
  const identifiant = a.personne ?? tirerSecret();
  const empreinte = connue?.empreinte ?? (await m.empreinte(canal, identifiant));
  const scelle = connue ? null : await m.c(identifiant, `personnes:${canal}:${empreinte}:identifiant`);

  const demandeStop = estStop(a.texte);
  // Posé une fois : celui d'après ne dit rien de plus.
  const stopNeuf = () => demandeStop && !m.sql("SELECT id FROM stops WHERE canal = ? AND identifiant_e = ? AND leve_le IS NULL", canal, empreinte).length;
  let coupee: boolean;
  let stop: boolean;
  let trop = false;
  /** L'état de la conversation, relu à l'écriture : une prise de main a pu passer. */
  let etat: string | undefined;
  /** Les textes de l'entreprise qui partent, sous leur règle : la mention si elle est due, puis l'alerte ; ou aucun. */
  let regles: ("mention" | "alerte")[];
  const ouverteDe = (personne: number) => m.sql<{ id: number; etat: string }>("SELECT id, etat FROM conversations WHERE personne = ? AND compte = ? AND etat <> 'close'", personne, "")[0];
  const id = await m.ecrire(
    async (): Promise<Texte[]> => {
      // Les arrivées s'écrivent l'une après l'autre : rien ne s'ajoute à l'attente d'ici à l'écriture.
      const ouverte = connue ? ouverteDe(connue.id) : undefined;
      const attente = ouverte ? await enAttente(m, ouverte.id) : [];
      trop = attente.length >= ATTENTE_MESSAGES || attente.reduce((n, t) => n + signesFil(t), signesFil(a.texte)) > FIL_SIGNES;
      if (trop) return [];
      coupee = m.coupee();
      stop = stopNeuf();
      etat = ouverte?.etat;
      regles = [];
      let fixes: Texte[] = [];
      if (ouverte && etat === "a_repondre" && !coupee) {
        const { textes, mots } = await m.config();
        if (textes.alerte && textes.mention && (await alerteADire(m, ouverte.id, a.texte, mots.alerte))) {
          const { mention_due } = m.sql<{ mention_due: number }>("SELECT personne, etat, mention_due FROM conversations WHERE id = ?", ouverte.id)[0];
          regles = mention_due ? ["mention", "alerte"] : ["alerte"];
          fixes = regles.map((r) => ({ table: "messages", texte: textes[r]! }));
        }
      }
      return [
        { table: "messages", texte: a.texte },
        ...fixes,
        ...(stop ? [{ table: "signaux" as const, texte: JSON.stringify({ canal, personne: identifiant }) }] : []),
        ...(coupee ? [{ table: "signaux" as const, texte: donneesMain(canal, identifiant, "coupure") }] : []),
      ];
    },
    ([texte, ...suite]) => {
      if (trop) return null;
      if (m.coupee() !== coupee || stopNeuf() !== stop || (connue && ouverteDe(connue.id)?.etat !== etat)) throw new Depasse();
      const dits = suite.splice(0, regles.length);
      const le = horloge();
      if (scelle) m.sql("INSERT INTO personnes (canal, identifiant_e, identifiant_c, cree_le) VALUES (?, ?, ?, ?) ON CONFLICT (canal, identifiant_e) DO NOTHING", canal, empreinte, scelle, le);
      const { id: personne } = m.sql<{ id: number }>("SELECT id, role FROM personnes WHERE canal = ? AND identifiant_e = ?", canal, empreinte)[0];
      const conversation =
        ouverteDe(personne) ??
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
      // Avant tout autre signal : ils prennent leur rang dans l'ordre où leurs textes ont été chiffrés.
      if (stop) poserStop(m, { canal, empreinte, personne }, suite.shift()!, le);
      if (conversation.etat !== "agent")
        m.sql("INSERT INTO signaux (genre, personne, conversation, message, prochain_le, cree_le) VALUES ('message_recu', ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING", personne, conversation.id, rang, le, le);
      else if (coupee) passerARepondre(m, { conversation: conversation.id, personne, raison: "coupure", signal: suite[0], maintenant: le });
      else {
        const { attente, plafond } = CANAUX[canal];
        m.sql(
          "INSERT INTO echeances (conversation, genre, quand, depuis) VALUES (?1, 'tour', ?2, ?3) ON CONFLICT (conversation, genre) DO UPDATE SET quand = MIN(excluded.quand, depuis + ?4)",
          conversation.id, le + attente, le, plafond,
        );
      }
      dits.forEach((s, n) =>
        m.rang(
          m.sql<{ id: number }>(
            "INSERT INTO messages (conversation, personne, canal, sens, auteur, regle, texte_c, etat, motif, tour, le) VALUES (?, ?, ?, 'sortant', ?, ?, ?, ?, ?, ?, ?) RETURNING id",
            conversation.id, personne, canal, "regle", regles[n], s.c, "a_envoyer", null, null, le,
          ),
          s,
        ),
      );
      if (dits.length) {
        m.sql("UPDATE conversations SET mention_due = 0, dernier_le = ? WHERE id = ?", le, conversation.id);
        echoir(m, conversation.id, "envoi", le, le);
      }
      compter(m, le, "recu", canal);
      return rang;
    },
  );
  return id === null ? { refus: "trop_de_messages" } : { personne: identifiant, rang: { epoque: epoqueDe(m), numero: id } };
}

/** Le « stop » d'une personne, et son signal pour l'entreprise. */
function poserStop(m: Magasin, p: { canal: Canal; empreinte: string; personne: number }, signal: Scelle, maintenant: number): void {
  m.sql("INSERT INTO stops (canal, identifiant_e, source, le) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING", p.canal, p.empreinte, "personne", maintenant);
  m.rang(m.sql<{ id: number }>("INSERT INTO signaux (genre, personne, donnees_c, prochain_le, cree_le) VALUES ('stop_pose', ?1, ?2, ?3, ?3) RETURNING id", p.personne, signal.c, maintenant), signal);
}
