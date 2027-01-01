// La main d'une conversation (plan 26.E, section 5) : à l'agent, à répondre, à un humain. Chaque passage s'écrit sous condition, avec
// sa ligne du journal et ce qu'il entraîne, dans la transaction de celui qui l'appelle.
//
// Quand la main quitte l'agent, les messages qui attendaient un tour reçoivent leur marque : ni le retour de la main ni une relance
// ne font partir de tour sur eux, l'agent répond au message suivant de la personne. Un mot d'alerte y fait encore partir le texte de
// l'entreprise, que la conversation attende une réponse ou qu'un humain la tienne (arrivee.ts).
//
// L'équipe prend, répond et rend par ses routes (appels.ts). Sans elle, l'alarme rend une main prise que personne ne tient plus, et la
// nuit ferme une conversation muette ; jamais une conversation à répondre, ni une main prise avant l'heure de sa reprise.

import { CANAUX } from "./arrivee";
import { PLAFONDS_TUS } from "./config";
import type { Contexte } from "./envoi";
import { noter } from "./journal";
import { Depasse, type Magasin, type Scelle } from "./magasin";
import { admettreReponse, compter, depenser, rendreReserve, reserveDe } from "./plafonds";

/** Pourquoi une conversation attend une réponse. `question` : l'agent l'a passée (passer-la-main.ts) ; `equipe` : un humain l'a prise de lui-même. */
export const RAISONS = [
  "coupure", "alerte", "config_incomplete", "plafond_personne", "plafond_tours", "plafond_argent", "panne", "delai", "plafond_passerelle",
  "interrompu", "route_refusee", "controle", "gestes", "question", "equipe",
] as const;
export type Raison = (typeof RAISONS)[number];
type Etat = "agent" | "a_repondre" | "humain" | "close";
const HEURE = 3_600_000;

const journal = (m: Magasin, conversation: number, de: Etat, vers: Etat, raison: Raison | "remise" | "reprise" | "fermeture", par: string | null, le: number) =>
  m.sql("INSERT INTO passages (conversation, de, vers, raison, par, le) VALUES (?, ?, ?, ?, ?, ?)", conversation, de, vers, raison, par, le);

/** Une échéance de la conversation, posée ou reposée de neuf. */
export function echoir(m: Magasin, conversation: number, genre: "reprise" | "envoi", quand: number, depuis: number): void {
  m.sql("INSERT INTO echeances (conversation, genre, quand, depuis) VALUES (?, ?, ?, ?) ON CONFLICT (conversation, genre) DO UPDATE SET quand = excluded.quand, depuis = excluded.depuis, essais = 0", conversation, genre, quand, depuis);
}

/** Ce qui attendait un tour n'en aura pas : marqué, et son échéance retirée. */
export function marquerAttente(m: Magasin, conversation: number, marque: "coupure" | "main" | "bloquee"): void {
  m.sql("UPDATE messages SET marque = ? WHERE conversation = ? AND etat = 'recu' AND tour IS NULL AND marque IS NULL", marque, conversation);
  m.sql("DELETE FROM echeances WHERE conversation = ? AND genre = ?", conversation, "tour");
}

/** Ce que porte le signal d'une main à prendre : la personne telle que l'entreprise la connaît, jamais un texte. */
export const donneesMain = (canal: string, identifiant: string, raison: Raison): string => JSON.stringify({ canal, personne: identifiant, raison });

/**
 * Ce qui n'est pas parti quand la main quitte l'agent. À répondre, sa réponse est retenue et le texte fixe de l'entreprise part encore ;
 * une mention que plus rien ne suit ne part pas seule. Quand un humain prend la main, ou pour une personne bloquée, aucun des deux ne
 * part. `avant`, à l'envoi : l'heure de la prise, pour que le texte d'alerte écrit depuis parte. La réponse d'un humain n'est jamais
 * retenue. Une mention retenue n'a été lue par personne : elle redevient due.
 */
export function retenir(m: Magasin, conversation: number, par: "a_repondre" | "humain" | "bloquee", maintenant: number, avant = Number.MAX_SAFE_INTEGER): void {
  if (par !== "a_repondre") {
    m.sql("UPDATE conversations SET mention_due = 1 WHERE id = ?1 AND EXISTS (SELECT 1 FROM messages WHERE conversation = ?1 AND etat = 'a_envoyer' AND regle = 'mention' AND le < ?2)", conversation, avant);
    m.sql(
      "UPDATE messages SET etat = 'retenu', motif = ?, maj_le = ? WHERE conversation = ? AND etat = 'a_envoyer' AND (auteur = 'agent' OR (auteur = 'regle' AND le < ?))",
      par === "humain" ? "main_prise" : "bloquee", maintenant, conversation, avant,
    );
    return;
  }
  m.sql("UPDATE messages SET etat = 'retenu', motif = 'main_prise', maj_le = ? WHERE conversation = ? AND auteur = 'agent' AND etat = 'a_envoyer'", maintenant, conversation);
  const seule = m.ecrites(
    "UPDATE messages SET etat = 'retenu', motif = 'main_prise', maj_le = ?1 WHERE conversation = ?2 AND regle = 'mention' AND etat = 'a_envoyer' AND NOT EXISTS (SELECT 1 FROM messages s WHERE s.conversation = ?2 AND s.etat = 'a_envoyer' AND s.id > messages.id)",
    maintenant, conversation,
  );
  if (seule) m.sql("UPDATE conversations SET mention_due = 1 WHERE id = ?", conversation);
}

/**
 * Clore le tour ouvert d'une conversation avant que sa réponse n'arrive : elle ne s'écrira pas. L'appel en route compte sa réserve ;
 * une reprise a déjà compté l'essai perdu avant elle.
 */
export function fermer(m: Magasin, conversation: number, issue: "main_prise" | "depasse" | "bloquee" | "effacee", canal: string, maintenant: number): void {
  const tour = m.sql<{ id: number; reprises: number }>("SELECT id, ouvert_le, reprises FROM tours WHERE conversation = ? AND clos_le IS NULL", conversation)[0];
  if (!tour) return;
  const reserve = reserveDe(m, tour.id);
  rendreReserve(m, tour.id);
  m.sql("UPDATE tours SET clos_le = ?, issue = ?, route = ?, cout = ? WHERE id = ? AND clos_le IS NULL", maintenant, issue, null, reserve * (tour.reprises + 1), tour.id);
  m.sql("DELETE FROM echeances WHERE conversation = ? AND genre = ?", conversation, "reprise");
  depenser(m, maintenant, reserve);
  compter(m, maintenant, issue, canal);
}

/** L'agent rend la main : à répondre par l'entreprise, avec son signal. Faux si l'agent ne la tenait plus : rien n'est écrit. */
export function passerARepondre(m: Magasin, p: { conversation: number; personne: number; raison: Raison; signal: Scelle; maintenant: number }): boolean {
  const passe =
    p.raison === "coupure"
      ? m.ecrites("UPDATE conversations SET etat = 'a_repondre', main_raison = 'coupure', main_le = ? WHERE id = ? AND etat = 'agent'", p.maintenant, p.conversation)
      : m.ecrites("UPDATE conversations SET etat = 'a_repondre', main_raison = ?, main_le = ? WHERE id = ? AND etat = 'agent'", p.raison, p.maintenant, p.conversation);
  if (!passe) return false;
  journal(m, p.conversation, "agent", "a_repondre", p.raison, null, p.maintenant);
  marquerAttente(m, p.conversation, p.raison === "coupure" ? "coupure" : "main");
  retenir(m, p.conversation, "a_repondre", p.maintenant);
  // Le rang du dernier message, celui que la réponse de l'agent vient d'écrire compris.
  const dernier = m.sql<{ id: number }>("SELECT id FROM messages WHERE conversation = ? ORDER BY id DESC LIMIT 1", p.conversation)[0]?.id ?? null;
  m.rang(
    m.sql<{ id: number }>(
      "INSERT INTO signaux (genre, personne, conversation, message, donnees_c, prochain_le, cree_le) VALUES ('main_a_prendre', ?1, ?2, ?3, ?4, ?5, ?5) RETURNING id",
      p.personne, p.conversation, dernier, p.signal.c, p.maintenant,
    ),
    p.signal,
  );
  return true;
}

/** L'équipe a pris ou rendu la conversation : elle sait que la main était à prendre. */
const signalLu = (m: Magasin, personne: number, conversation: number, maintenant: number): void =>
  void m.sql("UPDATE signaux SET etat = 'lu', prochain_le = NULL, clos_le = ? WHERE personne = ? AND conversation = ? AND genre = 'main_a_prendre' AND etat = 'a_remettre'", maintenant, personne, conversation);

interface Prise {
  conversation: number;
  par: string;
  reprise_le: number | null;
  maintenant: number;
}
/**
 * Un humain prend la main. Ce que l'agent et l'entreprise avaient à envoyer est retenu, et le signal de la main à prendre est lu :
 * l'équipe le sait. Le tour en cours est clos tout de suite : la main rendue aussitôt, la réponse qu'il compose ne partirait pas pour
 * autant.
 */
export const prendre = (m: Magasin, p: Prise): boolean => m.ctx.storage.transactionSync(() => passerAHumain(m, p));

function passerAHumain(m: Magasin, p: Prise): boolean {
  const avant = m.sql<{ personne: number; etat: Etat }>("SELECT personne, etat, mention_due FROM conversations WHERE id = ?", p.conversation)[0];
  const prise = m.ecrites(
    "UPDATE conversations SET etat = 'humain', main_raison = ?, main_par = ?, main_le = ?, reprise_le = ? WHERE id = ? AND etat IN ('agent', 'a_repondre')",
    "equipe", p.par, p.maintenant, p.reprise_le, p.conversation,
  );
  if (!prise) return false;
  journal(m, p.conversation, avant.etat, "humain", "equipe", p.par, p.maintenant);
  marquerAttente(m, p.conversation, "main");
  retenir(m, p.conversation, "humain", p.maintenant);
  signalLu(m, avant.personne, p.conversation, p.maintenant);
  const { canal } = m.sql<{ canal: string }>("SELECT canal, identifiant_e, identifiant_c, nom_c, langue FROM personnes WHERE id = ?", avant.personne)[0];
  fermer(m, p.conversation, "main_prise", canal, p.maintenant);
  return true;
}

/** L'heure où une main prise revient à l'agent si personne ne répond. */
export const repriseDe = async (m: Magasin, maintenant: number): Promise<number> => maintenant + (await m.config()).durees.reprise_heures * HEURE;

export type RefusReponse = "coupee" | "conversation_inconnue" | "close" | "personne_bloquee" | "jamais_ecrit" | "canal" | "texte" | "rejeu_different" | "non_partie" | "plafond_reponses";

/**
 * Un humain répond : la main passe à lui dans la même écriture, et l'alarme envoie. Déjà tenue, la main garde celui qui l'a prise. Ce qui
 * empêche de répondre se relit à l'écriture.
 *
 * Une réponse se reconnaît à sa clé (`rejeu`) dans sa conversation : rejouée, elle rend le même message et la reprise d'aujourd'hui, sans
 * rien écrire ni reprendre la main, quoi qu'il soit arrivé depuis. Retenue, elle ne partira pas : son rejeu est refusé, et l'équipe la
 * renvoie sous une clé neuve. Un rejeu ne compte pas dans le plafond de l'heure.
 */
export async function repondre(
  x: Contexte,
  r: { conversation: number; par: string; texte: string; rejeu: string; cle: number },
): Promise<{ message: number; reprise_le: number | null } | { refus: RefusReponse }> {
  const { m, horloge } = x;
  const attente = await repriseDe(m, 0);
  const { reponses_heure = PLAFONDS_TUS.reponses_heure } = (await m.config()).plafonds;
  const lire = () =>
    m.sql<{ personne: number; etat: Etat; entrant_le: number | null; reprise_le: number | null; canal: string; role: string }>(
      "SELECT c.personne, c.etat, c.entrant_le, c.reprise_le, p.canal, p.role FROM conversations c JOIN personnes p ON p.id = c.personne WHERE c.id = ?",
      r.conversation,
    )[0];
  const juger = (): RefusReponse | null => {
    if (m.coupee()) return "coupee";
    const c = lire();
    if (!c) return "conversation_inconnue";
    if (c.etat === "close") return "close";
    if (c.role === "bloque") return "personne_bloquee";
    if (c.entrant_le === null) return "jamais_ecrit";
    if (!Object.hasOwn(CANAUX, c.canal)) return "canal";
    return r.texte.length > CANAUX[c.canal as keyof typeof CANAUX].texte ? "texte" : null;
  };
  const gardee = () => m.sql<{ id: number; auteur_ref: string; texte_c: string; etat: string }>("SELECT id, auteur_ref, texte_c, etat FROM messages WHERE conversation = ? AND rejeu = ?", r.conversation, r.rejeu)[0];
  let deja: ReturnType<typeof gardee> | undefined;
  /** Une réponse gardée se rejoue si c'est bien la même, et si rien ne l'a retenue. */
  const jugerRejeu = (g: NonNullable<typeof deja>, lu: string): RefusReponse | null => (lu !== r.texte || g.auteur_ref !== r.par ? "rejeu_different" : g.etat === "retenu" ? "non_partie" : null);
  let lu = "";
  let refus: RefusReponse | null = null;
  let aDire = false;
  const ecrite = await m.ecrire(
    async () => {
      deja = gardee();
      // Illisible, le texte gardé compte pour le même : une seconde réponse ne part jamais.
      if (deja) lu = await m.d(deja.texte_c, `messages:${deja.id}:texte`).catch(() => r.texte);
      refus = m.coupee() ? "coupee" : deja ? jugerRejeu(deja, lu) : juger();
      return refus || deja ? [] : [{ table: "messages", texte: r.texte }];
    },
    ([scelle]) => {
      const garde = gardee();
      if (garde?.id !== deja?.id || (m.coupee() ? "coupee" : garde ? jugerRejeu(garde, lu) : juger()) !== refus) throw new Depasse();
      if (refus) return null;
      const c = lire();
      if (deja) return { message: deja.id, reprise_le: c.reprise_le };
      const maintenant = horloge();
      const admission = admettreReponse(m, reponses_heure, maintenant);
      if (admission !== "admise") {
        aDire = admission === "premier_refus";
        refus = "plafond_reponses";
        return null;
      }
      const reprise_le = maintenant + attente;
      if (c.etat !== "humain") passerAHumain(m, { conversation: r.conversation, par: r.par, reprise_le, maintenant });
      const message = m.rang(
        m.sql<{ id: number }>(
          "INSERT INTO messages (conversation, personne, canal, sens, auteur, auteur_ref, texte_c, etat, le, rejeu) VALUES (?, ?, ?, 'sortant', 'humain', ?, ?, 'a_envoyer', ?, ?) RETURNING id",
          r.conversation, c.personne, c.canal, r.par, scelle.c, maintenant, r.rejeu,
        ),
        scelle,
      );
      m.sql("UPDATE conversations SET reprise_le = ?, dernier_le = ? WHERE id = ? AND etat = 'humain'", reprise_le, maintenant, r.conversation);
      echoir(m, r.conversation, "envoi", maintenant, maintenant);
      compter(m, maintenant, "reponse_equipe", c.canal);
      return { message, reprise_le };
    },
  );
  if (aDire) await noter(x, "plafond-reponses", { alerte: 1, cle: r.cle });
  return ecrite ?? { refus: refus! };
}

/** La main revient à l'agent : la mention est due de nouveau, devant son prochain message. */
export function rendre(m: Magasin, p: { conversation: number; par: string; maintenant: number }): boolean {
  return m.ctx.storage.transactionSync(() => {
    const avant = m.sql<{ personne: number; etat: Etat }>("SELECT personne, etat, mention_due FROM conversations WHERE id = ?", p.conversation)[0];
    const rendue = m.ecrites(
      "UPDATE conversations SET etat = 'agent', main_raison = NULL, main_par = NULL, main_le = NULL, reprise_le = NULL, mention_due = 1 WHERE id = ? AND etat IN ('a_repondre', 'humain')",
      p.conversation,
    );
    if (!rendue) return false;
    journal(m, p.conversation, avant.etat, "agent", "remise", p.par, p.maintenant);
    signalLu(m, avant.personne, p.conversation, p.maintenant);
    return true;
  });
}

/**
 * Les mains prises dont l'heure de reprise est passée reviennent à l'agent, la mention due. Les messages reçus entre-temps gardent leur
 * marque : aucun tour ne part sur eux. Rend les conversations restées en panne.
 */
export function reprendreMains(m: Magasin, maintenant: number): number {
  let pannes = 0;
  for (const { id } of m.sql<{ id: number }>("SELECT id FROM conversations WHERE reprise_le <= ? ORDER BY reprise_le LIMIT ?", maintenant, -1))
    try {
      m.ctx.storage.transactionSync(() => {
        const reprise = m.ecrites(
          "UPDATE conversations SET etat = 'agent', main_raison = NULL, main_par = NULL, main_le = NULL, reprise_le = NULL, mention_due = 1 WHERE id = ? AND etat = 'humain' AND reprise_le <= ?",
          id, maintenant,
        );
        if (reprise) journal(m, id, "humain", "agent", "reprise", null, maintenant);
      });
    } catch {
      pannes++;
    }
  return pannes;
}

/** Ce qu'un passage ferme d'un bloc. */
const LOT_FERMETURE = 500;

/**
 * Fermer les conversations muettes depuis `avant`, par lots : ni celle qui attend une réponse, ni celle qu'un humain tient jusqu'à une
 * heure à venir, ni celle à qui l'on doit encore un tour ou un envoi. Un message de plus de la personne en ouvre une neuve.
 */
export function fermerMuettes(m: Magasin, avant: number, maintenant: number): void {
  let lot: { id: number; etat: Etat }[];
  let parties: number;
  do {
    parties = 0;
    m.ctx.storage.transactionSync(() => {
      lot = m.sql<{ id: number; etat: Etat }>(
        "SELECT id, etat FROM conversations WHERE etat IN ('agent', 'humain') AND dernier_le < ? AND (reprise_le IS NULL OR reprise_le <= ?) AND NOT EXISTS (SELECT 1 FROM tours WHERE conversation = conversations.id AND clos_le IS NULL) AND NOT EXISTS (SELECT 1 FROM messages WHERE conversation = conversations.id AND etat = 'a_envoyer') AND NOT EXISTS (SELECT 1 FROM messages WHERE conversation = conversations.id AND etat = 'en_cours') AND NOT EXISTS (SELECT 1 FROM echeances WHERE conversation = conversations.id) LIMIT 500",
        avant, maintenant,
      );
      for (const { id, etat } of lot) {
        if (!m.ecrites("UPDATE conversations SET etat = 'close', close_le = ?, main_raison = NULL, main_par = NULL, main_le = NULL, reprise_le = NULL, detectes_c = NULL WHERE id = ? AND etat = ? AND dernier_le < ? AND (reprise_le IS NULL OR reprise_le <= ?)", maintenant, id, etat, avant, maintenant)) continue;
        journal(m, id, etat, "close", "fermeture", null, maintenant);
        parties++;
      }
    });
  } while (lot!.length === LOT_FERMETURE && parties);
}
