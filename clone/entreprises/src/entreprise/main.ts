// La main d'une conversation (plan 26.E, section 5) : à l'agent, à répondre, à un humain. Chaque passage s'écrit sous condition, avec
// sa ligne du journal et ce qu'il entraîne, dans la transaction de celui qui l'appelle.
//
// Quand la main quitte l'agent, les messages qui attendaient un tour reçoivent leur marque : ni le retour de la main ni une relance
// ne font partir de tour sur eux, l'agent répond au message suivant de la personne. Tant que personne ne prend une conversation à
// répondre, un mot d'alerte y fait encore partir le texte de l'entreprise (arrivee.ts).
//
// En E2, la prise et la remise n'ont pas de route : l'équipe les joue en E4, avec la reprise par l'alarme et la fermeture.

import type { Magasin, Scelle } from "./magasin";
import { compter, depenser, rendreReserve, reserveDe } from "./plafonds";

/** Pourquoi une conversation attend une réponse. `equipe` : un humain a pris la main de lui-même. */
export const RAISONS = [
  "coupure", "alerte", "config_incomplete", "plafond_personne", "plafond_tours", "plafond_argent", "panne", "delai", "plafond_passerelle",
  "interrompu", "route_refusee", "controle", "gestes", "equipe",
] as const;
export type Raison = (typeof RAISONS)[number];
type Etat = "agent" | "a_repondre" | "humain" | "close";

const journal = (m: Magasin, conversation: number, de: Etat, vers: Etat, raison: Raison | "remise", par: string | null, le: number) =>
  m.sql("INSERT INTO passages (conversation, de, vers, raison, par, le) VALUES (?, ?, ?, ?, ?, ?)", conversation, de, vers, raison, par, le);

/** Une échéance de la conversation, posée ou reposée de neuf. */
export function echoir(m: Magasin, conversation: number, genre: "reprise" | "envoi", quand: number, depuis: number): void {
  m.sql("INSERT INTO echeances (conversation, genre, quand, depuis) VALUES (?, ?, ?, ?) ON CONFLICT (conversation, genre) DO UPDATE SET quand = excluded.quand, depuis = excluded.depuis, essais = 0", conversation, genre, quand, depuis);
}

/** Ce qui attendait un tour n'en aura pas : marqué, et son échéance retirée. */
export function marquerAttente(m: Magasin, conversation: number, marque: "coupure" | "main"): void {
  m.sql("UPDATE messages SET marque = ? WHERE conversation = ? AND etat = 'recu' AND tour IS NULL AND marque IS NULL", marque, conversation);
  m.sql("DELETE FROM echeances WHERE conversation = ? AND genre = ?", conversation, "tour");
}

/** Ce que porte le signal d'une main à prendre : la personne telle que l'entreprise la connaît, jamais un texte. */
export const donneesMain = (canal: string, identifiant: string, raison: Raison): string => JSON.stringify({ canal, personne: identifiant, raison });

/**
 * Ce qui n'est pas parti quand la main quitte l'agent. Sa réponse est retenue ; le texte fixe qui a clos un tour part toujours. Sous la
 * main d'un humain, le texte d'alerte écrit pendant que la conversation attendait ne part plus non plus : de tous les textes fixes, il
 * est le seul sans tour. Une mention que plus rien ne suit ne part pas seule : la personne ne l'a pas lue, elle redevient due.
 */
export function retenir(m: Magasin, conversation: number, par: "a_repondre" | "humain", maintenant: number): void {
  m.sql("UPDATE messages SET etat = 'retenu', motif = 'main_prise', maj_le = ? WHERE conversation = ? AND auteur = 'agent' AND etat = 'a_envoyer'", maintenant, conversation);
  if (par === "humain") m.sql("UPDATE messages SET etat = 'retenu', motif = 'main_prise', maj_le = ? WHERE conversation = ? AND regle = 'alerte' AND tour IS NULL AND etat = 'a_envoyer'", maintenant, conversation);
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
export function fermer(m: Magasin, conversation: number, issue: "main_prise" | "depasse", canal: string, maintenant: number): void {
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

/**
 * Un humain prend la main. Ce que l'agent avait à envoyer est retenu, comme le texte d'alerte écrit sans lui. Son tour en cours est
 * clos tout de suite : la main rendue aussitôt, la réponse qu'il compose ne partirait pas pour autant.
 */
export function prendre(m: Magasin, p: { conversation: number; par: string; reprise_le: number | null; maintenant: number }): boolean {
  return m.ctx.storage.transactionSync(() => {
    const avant = m.sql<{ personne: number; etat: Etat }>("SELECT personne, etat, mention_due FROM conversations WHERE id = ?", p.conversation)[0];
    const prise = m.ecrites(
      "UPDATE conversations SET etat = 'humain', main_raison = ?, main_par = ?, main_le = ?, reprise_le = ? WHERE id = ? AND etat IN ('agent', 'a_repondre')",
      "equipe", p.par, p.maintenant, p.reprise_le, p.conversation,
    );
    if (!prise) return false;
    journal(m, p.conversation, avant.etat, "humain", "equipe", p.par, p.maintenant);
    marquerAttente(m, p.conversation, "main");
    retenir(m, p.conversation, "humain", p.maintenant);
    const { canal } = m.sql<{ canal: string }>("SELECT canal, identifiant_e, identifiant_c, nom_c, langue FROM personnes WHERE id = ?", avant.personne)[0];
    fermer(m, p.conversation, "main_prise", canal, p.maintenant);
    return true;
  });
}

/** La main revient à l'agent : la mention est due de nouveau, devant son prochain message. */
export function rendre(m: Magasin, p: { conversation: number; par: string; maintenant: number }): boolean {
  return m.ctx.storage.transactionSync(() => {
    const avant = m.sql<{ etat: Etat }>("SELECT personne, etat, mention_due FROM conversations WHERE id = ?", p.conversation)[0];
    const rendue = m.ecrites(
      "UPDATE conversations SET etat = 'agent', main_raison = NULL, main_par = NULL, main_le = NULL, reprise_le = NULL, mention_due = 1 WHERE id = ? AND etat IN ('a_repondre', 'humain')",
      p.conversation,
    );
    if (!rendue) return false;
    journal(m, p.conversation, avant.etat, "agent", "remise", p.par, p.maintenant);
    return true;
  });
}
