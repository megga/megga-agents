// L'arrivée d'un message (plan 26.E, « Un tour », point 1) : gardé d'abord, chiffré, avec sa personne et sa conversation. L'agent ne
// compose jamais ici : l'écriture pose l'échéance du regroupement, et l'alarme ouvre le tour (alarme.ts).
//
// Un message reçu pendant une coupure, ou quand l'agent n'a pas la main, est gardé et marqué : aucun tour ne partira sur lui. Un
// « stop » vaut pour les envois programmés (E7), quel que soit l'état de la conversation : il se garde ici, dans l'écriture du message.
//
// Quand l'agent n'a pas la main, une règle reste : un mot d'alerte fait partir le texte d'alerte de l'entreprise, une fois par passage
// de main, que la conversation attende une réponse ou qu'un humain la tienne. La main ne bouge pas pour autant. Julien l'a décidé les
// 31.12.2026 et 01.01.2027. Le texte s'écrit ici, avec le message qui l'appelle, et l'alarme l'envoie.
//
// Un message qui fait partir ce texte passe aussi le plafond du jour et la borne des messages sans réponse (Julien, 01.01.2027). Celui
// d'après, dans le même passage de main, n'en ferait partir aucun : il est refusé. Le débit d'une minute vaut pour tous. Au-delà du
// plafond du jour, ces messages ont le leur, 500 sans autre réglage (`alertes_site_jour`).

import type { RefusDebit } from "../canaux/site";
import { tirerSecret } from "../porte/routage";
import { type Magasin, Depasse, type Scelle, type Texte } from "./magasin";
import { donneesMain, echoir, passerARepondre } from "./main";
import { compter, FIL_SIGNES, signesFil } from "./plafonds";
import { alerte, estStop } from "./regles";

/**
 * Les canaux servis, leur regroupement et la borne d'un message qui en part, en signes. Le regroupement : l'attente après le dernier
 * message, et son plafond depuis le premier. Une personne qui écrit en plusieurs fois reçoit une réponse. Le site ne regroupe pas : il
 * attend la réponse dans la même requête.
 */
export const CANAUX = { essai: { attente: 2_500, plafond: 10_000, texte: 4_000 }, site: { attente: 0, plafond: 0, texte: 4_000 } } as const;
export type Canal = keyof typeof CANAUX;

/** La plus longue question qu'une personne écrit en un message ; au-delà, la route refuse. */
export const MESSAGE_MAX = 4_000;

/**
 * Ce qu'une conversation peut avoir en attente d'un tour, en messages (en signes : FIL_SIGNES, comptés comme l'historique) ; au-delà,
 * un message se refuse avant d'être écrit, mot d'alerte ou non : le tour qui vient lit ceux qui attendent.
 */
export const ATTENTE_MESSAGES = 20;
/** Les messages d'une conversation que l'agent ne tient pas, depuis le dernier que la personne a reçu ; au-delà, de même. */
export const SANS_REPONSE = 100;

/** Les textes qui attendent un tour dans cette conversation. */
async function enAttente(m: Magasin, conversation: number): Promise<string[]> {
  const ids = m.sql<{ id: number }>("SELECT id FROM messages WHERE conversation = ? AND etat = 'recu' AND tour IS NULL AND marque IS NULL", conversation).map((l) => l.id);
  if (!ids.length) return [];
  const lignes = m.sql<{ id: number; texte_c: string | null }>("SELECT id, sens, auteur, genre, texte_c, etat, le FROM messages WHERE conversation = ? AND id > ? ORDER BY id LIMIT ?", conversation, Math.min(...ids) - 1, -1);
  return Promise.all(lignes.filter((l) => ids.includes(l.id)).map(async (l) => (l.texte_c === null ? "" : m.d(l.texte_c, `messages:${l.id}:texte`))));
}

/** Les états d'un message que la personne a reçu. */
export const RECUS = ["envoye", "remis", "lu"];

/** Au-delà de tout rang. */
export const SANS_BORNE = Number.MAX_SAFE_INTEGER;
/** Les messages relus à la recherche d'un mot d'alerte : l'attente à sa borne, et celles des tours jetés avant elle. */
const SANS_REPONSE_MAX = 3 * ATTENTE_MESSAGES;

export interface Entrant {
  id: number;
  texte_c: string;
}
/**
 * Les messages de la personne restés sans réponse, du plus ancien au plus récent : ceux qui attendent, et ceux d'un tour jeté. Ni ceux
 * d'avant la dernière réponse reçue, ni ceux d'avant la dernière remise de la main : un humain les avait.
 */
export function sansReponse(m: Magasin, conversation: number, attente: number[]): Entrant[] {
  const remise = m.sql<{ le: number }>("SELECT le FROM passages WHERE conversation = ? ORDER BY id DESC LIMIT 1", conversation)[0]?.le ?? -1;
  let repondu = false;
  const lus: Entrant[] = [];
  for (const l of m.sql<{ id: number; sens: string; texte_c: string | null; etat: string; le: number }>("SELECT id, sens, auteur, genre, texte_c, etat, le FROM messages WHERE conversation = ? AND id < ? ORDER BY id DESC LIMIT ?", conversation, SANS_BORNE, SANS_REPONSE_MAX)) {
    if (l.sens === "sortant") repondu ||= RECUS.includes(l.etat);
    else if (l.texte_c !== null && (attente.includes(l.id) || (!repondu && l.le > remise))) lus.unshift({ id: l.id, texte_c: l.texte_c });
  }
  return lus;
}
export const clair = (m: Magasin, l: Entrant[]): Promise<string[]> => Promise.all(l.map((e) => m.d(e.texte_c, `messages:${e.id}:texte`)));

/** La conversation a tout ce qu'elle peut garder sans réponse. Une réponse écrite mais pas partie y compte comme un message. */
function pleine(m: Magasin, conversation: number): boolean {
  const derniers = m.sql<{ etat: string }>("SELECT etat FROM messages WHERE conversation = ? ORDER BY id DESC LIMIT ?", conversation, SANS_REPONSE);
  return derniers.length === SANS_REPONSE && !derniers.some((l) => RECUS.includes(l.etat));
}

/**
 * Le texte d'alerte est-il à dire dans cette conversation dont l'agent n'a pas la main ? Le mot se cherche comme à l'ouverture d'un
 * tour, dans les messages restés sans réponse depuis la dernière remise, le nouveau compris : une phrase se coupe en deux messages.
 * Autant de messages au plus qu'il peut en attendre un tour.
 *
 * Un message déjà jugé ne le fait pas dire à lui seul. Ceux reçus pendant une coupure ne l'ont pas été : ils comptent comme neufs.
 */
async function alerteADire(m: Magasin, conversation: number, texte: string, mots: readonly string[]): Promise<boolean> {
  // Dit une fois par passage de main. Un texte retenu n'est arrivé à personne : il ne compte pas. Lu d'abord : rien ne se déchiffre pour rien.
  const passage = m.sql<{ le: number }>("SELECT le FROM passages WHERE conversation = ? ORDER BY id DESC LIMIT 1", conversation)[0]?.le ?? 0;
  if (m.sql("SELECT id FROM messages WHERE conversation = ? AND regle = 'alerte' AND etat <> 'retenu' AND le >= ? LIMIT 1", conversation, passage).length) return false;
  const remise = m.sql<{ le: number }>("SELECT le FROM passages WHERE conversation = ? AND vers = 'agent' ORDER BY id DESC LIMIT 1", conversation)[0]?.le ?? -1;
  const neufs: { id: number; texte_c: string }[] = [];
  const juges: typeof neufs = [];
  for (const l of m.sql<{ id: number; sens: string; regle: string | null; texte_c: string | null; etat: string; marque: string | null; le: number }>("SELECT id, sens, regle, texte_c, etat, marque, le FROM messages WHERE conversation = ? ORDER BY id DESC LIMIT ?", conversation, ATTENTE_MESSAGES - 1)) {
    if (l.le <= remise || RECUS.includes(l.etat) || l.regle === "alerte") break;
    if (l.sens === "sortant" || l.texte_c === null) continue;
    (juges.length || l.marque !== "coupure" ? juges : neufs).unshift({ id: l.id, texte_c: l.texte_c });
  }
  const lus = await Promise.all([...juges, ...neufs].map((l) => m.d(l.texte_c, `messages:${l.id}:texte`)));
  const [avant, apres] = [lus.slice(0, juges.length), [...lus.slice(juges.length), texte]];
  return alerte([...avant, ...apres], mots) && (!alerte(avant, mots) || alerte(apres, mots));
}

/**
 * L'agent a la main : son prochain tour dira-t-il le texte d'alerte à cause de ce message ? Jugé sur ce que ce tour lira (tour.ts). Un
 * mot d'alerte qui l'attend déjà suffit.
 */
async function alerteAuTour(m: Magasin, conversation: number | undefined, texte: string, mots: readonly string[]): Promise<boolean> {
  const ids = conversation === undefined ? [] : m.sql<{ id: number }>("SELECT id FROM messages WHERE conversation = ? AND etat = 'recu' AND tour IS NULL AND marque IS NULL", conversation).map((l) => l.id);
  const avant = conversation === undefined ? [] : await clair(m, sansReponse(m, conversation, ids));
  return alerte([...avant, texte], mots) && !alerte(avant, mots);
}

/** Un rang : une époque et un numéro de ligne. Après un retour à un instant donné, l'époque change et l'on relit du début. */
export interface Rang {
  epoque: number;
  numero: number;
}
export const epoqueDe = (m: Magasin): number => Number(m.reglage("epoque"));

/** La personne de ce canal qui porte cet identifiant, ou null. Son empreinte seule la retrouve. */
export async function personneDe(m: Magasin, canal: string, identifiant: string): Promise<{ id: number; empreinte: string } | null> {
  const empreinte = await m.empreinte(canal, identifiant);
  const p = m.sql<{ id: number }>("SELECT id, role FROM personnes WHERE canal = ? AND identifiant_e = ?", canal, empreinte)[0];
  return p ? { id: p.id, empreinte } : null;
}

/**
 * Ce qui fait refuser un message avant de le garder ; `effacee` : l'événement date d'avant l'effacement de sa personne ; `rejeu_different` :
 * son identifiant est celui d'un autre message de la même personne.
 */
export type RefusArrivee = "personne_inconnue" | "personne_bloquee" | "effacee" | "trop_de_messages" | "rejeu_different" | RefusDebit;

export interface Message {
  texte: string;
  personne: string | null;
  canal_le?: number;
  /** L'identifiant que le canal donne à son message ; sans lui, il est tiré. */
  externe?: string;
  /** Le débit du canal : jugé avant d'écrire, compté avec le message. `neuve` : la personne naît avec lui. `alertePasse` : un mot d'alerte a encore sa place au-delà du plafond du jour. */
  debit?: { refuse(neuve: boolean): RefusDebit | null; alertePasse(): boolean; ecrit(neuve: boolean): void };
}

/**
 * Garder un message. Sans personne, une nouvelle naît, sous un identifiant tiré ici : l'appelant n'en choisit pas. Un événement daté par
 * son canal (`canal_le`) nomme la sienne, qui peut naître aussi. Autrement elle doit exister. Sa conversation ne doit pas déborder.
 * Refusé, rien n'est écrit ; d'une personne bloquée, le message se compte. Un message que son canal présente de nouveau rend son rang,
 * sans rien écrire : il se reconnaît avant le débit et avant la borne de ce qui attend.
 */
export async function arriver(m: Magasin, canal: Canal, a: Message, horloge: () => number): Promise<{ personne: string; rang: Rang } | { refus: RefusArrivee }> {
  const identifiant = a.personne ?? tirerSecret();
  const empreinte = await m.empreinte(canal, identifiant);
  const lirePersonne = () => m.sql<{ id: number; role: string }>("SELECT id, role FROM personnes WHERE canal = ? AND identifiant_e = ?", canal, empreinte)[0];
  let connue: ReturnType<typeof lirePersonne> | undefined;
  /** Jugé avant d'écrire, et relu dans l'écriture : un blocage ou un effacement a pu passer. */
  const juger = (): RefusArrivee | null => {
    const p = lirePersonne();
    if (a.canal_le !== undefined && m.sql("SELECT le FROM effacements WHERE canal = ? AND identifiant_e = ? AND le >= ?", canal, empreinte, a.canal_le).length) return "effacee";
    if (!p) return a.personne !== null && a.canal_le === undefined ? "personne_inconnue" : null;
    return p.role === "bloque" ? "personne_bloquee" : null;
  };
  let refus: RefusArrivee | null = null;
  let scelle: string | null = null;

  const demandeStop = estStop(a.texte);
  // Posé une fois : celui d'après ne dit rien de plus.
  const stopNeuf = () => demandeStop && !m.sql("SELECT id FROM stops WHERE canal = ? AND identifiant_e = ? AND leve_le IS NULL", canal, empreinte).length;
  let coupee: boolean;
  let stop: boolean;
  /** Ce qui arrête l'écriture, lu après le refus : un message déjà gardé, le débit, ou trop de messages en attente. */
  let arret: { rang: number } | { refus: RefusArrivee } | null;
  const gardeSous = () => (a.externe === undefined || !connue ? undefined : m.sql<{ id: number; texte_c: string | null }>("SELECT id, texte_c FROM messages WHERE canal = ? AND externe = ? AND personne = ?", canal, a.externe, connue.id)[0]);
  /** L'état de la conversation, relu à l'écriture : une prise de main a pu passer. */
  let etat: string | undefined;
  /** Les textes de l'entreprise qui partent, sous leur règle : la mention si elle est due, puis l'alerte ; ou aucun. */
  let regles: ("mention" | "alerte")[];
  const ouverteDe = (personne: number) => m.sql<{ id: number; etat: string }>("SELECT id, etat FROM conversations WHERE personne = ? AND compte = ? AND etat <> 'close'", personne, "")[0];
  const ecrit = await m.ecrire(
    async (): Promise<Texte[]> => {
      arret = null;
      if ((refus = juger())) return [];
      connue = lirePersonne();
      const garde = gardeSous();
      if (garde) {
        // Illisible, il compte pour le même : un second exemplaire ne s'écrit jamais.
        const lu = garde.texte_c === null ? null : await m.d(garde.texte_c, `messages:${garde.id}:texte`).catch(() => null);
        arret = lu === null || lu === a.texte ? { rang: garde.id } : { refus: "rejeu_different" };
        return [];
      }
      const debit = a.debit?.refuse(!connue) ?? null;
      if (debit && (debit !== "plafond_messages" || !a.debit!.alertePasse())) {
        arret = { refus: debit };
        return [];
      }
      // Les arrivées s'écrivent l'une après l'autre : rien ne s'ajoute à l'attente d'ici à l'écriture.
      const ouverte = connue ? ouverteDe(connue.id) : undefined;
      const attente = ouverte ? await enAttente(m, ouverte.id) : [];
      const tenue = ouverte && ouverte.etat !== "agent" ? ouverte.id : null;
      if (attente.length >= ATTENTE_MESSAGES || attente.reduce((n, t) => n + signesFil(t), signesFil(a.texte)) > FIL_SIGNES) {
        arret = { refus: debit ?? "trop_de_messages" };
        return [];
      }
      coupee = m.coupee();
      const borne = debit ?? (tenue !== null && pleine(m, tenue) ? "trop_de_messages" : null);
      const config = !coupee && (borne || tenue !== null) ? await m.config() : null;
      let dire = false;
      if (config?.textes.alerte && config.textes.mention) {
        const mots = config.mots.alerte;
        dire = tenue !== null ? await alerteADire(m, tenue, a.texte, mots) : await alerteAuTour(m, ouverte?.id, a.texte, mots);
      }
      if (borne && !dire) {
        arret = { refus: borne };
        return [];
      }
      scelle = connue ? null : await m.c(identifiant, `personnes:${canal}:${empreinte}:identifiant`);
      stop = stopNeuf();
      etat = ouverte?.etat;
      regles = [];
      let fixes: Texte[] = [];
      if (config && tenue !== null && dire) {
        const relue = m.sql<{ mention_due: number }>("SELECT personne, etat, mention_due FROM conversations WHERE id = ?", tenue)[0];
        if (!relue) throw new Depasse();
        regles = relue.mention_due ? ["mention", "alerte"] : ["alerte"];
        fixes = regles.map((r) => ({ table: "messages", texte: config.textes[r]! }));
      }
      return [
        { table: "messages", texte: a.texte },
        ...fixes,
        ...(stop ? [{ table: "signaux" as const, texte: JSON.stringify({ canal, personne: identifiant }) }] : []),
        ...(coupee ? [{ table: "signaux" as const, texte: donneesMain(canal, identifiant, "coupure") }] : []),
      ];
    },
    ([texte, ...suite]) => {
      if (juger() !== refus || (!refus && lirePersonne()?.id !== connue?.id)) throw new Depasse();
      if (refus) {
        if (refus === "personne_bloquee") compter(m, horloge(), "bloque", canal);
        return { refus };
      }
      if (arret && "rang" in arret && gardeSous()?.id !== arret.rang) throw new Depasse();
      if (arret) return arret;
      if (m.coupee() !== coupee || stopNeuf() !== stop || (connue && ouverteDe(connue.id)?.etat !== etat)) throw new Depasse();
      const dits = suite.splice(0, regles.length);
      const le = horloge();
      if (scelle) m.sql("INSERT INTO personnes (canal, identifiant_e, identifiant_c, cree_le) VALUES (?, ?, ?, ?) ON CONFLICT (canal, identifiant_e) DO NOTHING", canal, empreinte, scelle, le);
      const { id: personne } = m.sql<{ id: number }>("SELECT id, role FROM personnes WHERE canal = ? AND identifiant_e = ?", canal, empreinte)[0];
      const conversation =
        ouverteDe(personne) ??
        m.sql<{ id: number; etat: string }>("INSERT INTO conversations (personne, ouverte_le, dernier_le) VALUES (?1, ?2, ?2) RETURNING id, etat", personne, le)[0];
      const marque = coupee ? "coupure" : conversation.etat === "agent" ? null : "main";
      const rang = m.rang(
        m.sql<{ id: number }>(
          "INSERT INTO messages (conversation, personne, canal, sens, auteur, genre, externe, texte_c, etat, marque, le, canal_le) VALUES (?, ?, ?, 'entrant', 'personne', ?, ?, ?, 'recu', ?, ?, ?) ON CONFLICT DO NOTHING RETURNING id",
          conversation.id, personne, canal, "texte", a.externe ?? crypto.randomUUID(), texte.c, marque, le, a.canal_le ?? le,
        ),
        texte,
      );
      m.sql("UPDATE conversations SET entrant_le = ?1, dernier_le = ?1 WHERE id = ?2", le, conversation.id);
      // Avant tout autre signal : ils prennent leur rang dans l'ordre où leurs textes ont été chiffrés.
      if (stop) poserStop(m, { canal, empreinte, personne }, suite.shift()!, le);
      if (conversation.etat !== "agent") signalerMessage(m, { conversation: conversation.id, personne, message: rang }, le);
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
      // En dernier : plus rien ne fait recommencer cette écriture, et ce compte ne se défait pas avec elle.
      a.debit?.ecrit(!connue);
      return { rang };
    },
  );
  return "refus" in ecrit ? ecrit : { personne: identifiant, rang: { epoque: epoqueDe(m), numero: ecrit.rang } };
}

/**
 * Un message que l'agent ne traite pas : un seul signal attend par conversation. Le neuf remplace celui qui attendait, sous un rang neuf,
 * car l'ancien est peut-être déjà en route ou lu. Il désigne toujours le premier message en attente, et garde son âge, ses essais et
 * l'heure de sa remise.
 */
function signalerMessage(m: Magasin, s: { conversation: number; personne: number; message: number }, maintenant: number): void {
  const attend = m.sql<{ message: number; essais: number; prochain_le: number; cree_le: number }>("DELETE FROM signaux WHERE conversation = ? AND genre = 'message_recu' AND etat = 'a_remettre' RETURNING message, essais, prochain_le, cree_le", s.conversation)[0];
  const { message, essais, prochain_le, cree_le } = attend ?? { message: s.message, essais: 0, prochain_le: maintenant, cree_le: maintenant };
  m.sql("INSERT INTO signaux (genre, personne, conversation, message, essais, prochain_le, cree_le) VALUES ('message_recu', ?, ?, ?, ?, ?, ?)", s.personne, s.conversation, message, essais, prochain_le, cree_le);
}

/** Le « stop » d'une personne, et son signal pour l'entreprise. */
function poserStop(m: Magasin, p: { canal: Canal; empreinte: string; personne: number }, signal: Scelle, maintenant: number): void {
  m.sql("INSERT INTO stops (canal, identifiant_e, source, le) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING", p.canal, p.empreinte, "personne", maintenant);
  m.rang(m.sql<{ id: number }>("INSERT INTO signaux (genre, personne, donnees_c, prochain_le, cree_le) VALUES ('stop_pose', ?1, ?2, ?3, ?3) RETURNING id", p.personne, signal.c, maintenant), signal);
}
