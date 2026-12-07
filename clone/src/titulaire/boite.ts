// La boîte du titulaire, chez Google ou chez Microsoft (lot C4.5) : chaque lecture et chaque action, par le relais, chez le
// fournisseur de la boîte branchée. Le reste de l'instance ne parle qu'ici, jamais au relais d'un fournisseur en direct.

import type { EvenementCree, EvenementLu, Fournisseur, MailLu, MailParti, PieceJointe, RechercheMail } from "../../commun/relais";
import { accesBoite, brancheDe, type Domaine, jetonsBoite } from "./comptes";
import type { Magasin } from "./magasin";

/** Un accès à la boîte : son fournisseur, un jeton d'accès valable, l'adresse du compte. */
export interface Acces {
  fournisseur: Fournisseur;
  acces: string;
  courriel: string;
}

/** Une recherche, dans la langue de Gmail. */
export function versGmail(r: RechercheMail): string {
  const q: string[] = [];
  if (r.dossier === "envoyes") q.push("in:sent");
  else if (r.dossier === "recus") q.push("-in:sent", "-in:chats", "-in:drafts");
  else if (r.dossier === "reception") q.push("in:inbox", "-in:sent", "-in:chats");
  else q.push("-in:chats", "-in:drafts");
  // « in:sent to:… » : le destinataire tout de suite après le dossier.
  if (r.a) q.splice(1, 0, `to:${r.a}`);
  if (r.de) q.push(`from:(${r.de})`);
  if (r.messageId) q.push(`rfc822msgid:${r.messageId.replace(/[<>]/g, "")}`);
  if (r.depuis) q.push(`after:${Math.floor(r.depuis / 1000)}`);
  if (r.jours) q.push(`newer_than:${Math.max(1, Math.round(r.jours))}d`);
  if (r.nonLus) q.push("is:unread");
  if (r.sansPromotions) q.push("-category:promotions", "-category:social", "-category:updates", "-category:forums");
  if (r.mots) q.push(r.mots);
  return q.join(" ");
}

export function lot(m: Magasin, a: Acces, recherche: RechercheMail, o: { page?: string; nombre?: number; corps?: boolean } = {}): Promise<{ mails: MailLu[]; suivante: string | null; estimation: number }> {
  if (a.fournisseur === "microsoft") {
    // Ces derniers jours : une date, pour Microsoft.
    const r = recherche.jours ? { ...recherche, jours: undefined, depuis: Math.max(recherche.depuis ?? 0, Date.now() - recherche.jours * 86_400_000) } : recherche;
    return m.env.RELAIS.lotOutlook({ acces: a.acces, recherche: r, ...o });
  }
  return m.env.RELAIS.lotGmail({ acces: a.acces, recherche: versGmail(recherche), ...o });
}

export const mail = (m: Magasin, a: Acces, id: string): Promise<MailLu | null> =>
  a.fournisseur === "microsoft" ? m.env.RELAIS.mailOutlook({ acces: a.acces, id }) : m.env.RELAIS.mailGmail({ acces: a.acces, id });

export const fil = (m: Magasin, a: Acces, f: string): Promise<MailLu[]> =>
  a.fournisseur === "microsoft" ? m.env.RELAIS.filOutlook({ acces: a.acces, fil: f }) : m.env.RELAIS.filGmail({ acces: a.acces, fil: f });

export const agenda = (m: Magasin, a: Acces, d: { depuis: string; jusqua: string; page?: string }): Promise<{ evenements: EvenementLu[]; suivante: string | null }> =>
  a.fournisseur === "microsoft" ? m.env.RELAIS.lotAgendaMicrosoft({ acces: a.acces, ...d, moi: a.courriel }) : m.env.RELAIS.lotAgenda({ acces: a.acces, ...d });

export const envoyer = (m: Magasin, a: Acces, d: { a: string; sujet: string; corps: string; messageId: string; enReponseA?: string; pieces?: PieceJointe[] }): Promise<MailParti> =>
  a.fournisseur === "microsoft" ? m.env.RELAIS.envoyerOutlook({ acces: a.acces, ...d }) : m.env.RELAIS.envoyerGmail({ acces: a.acces, ...d });

export const archiver = (m: Magasin, a: Acces, id: string): Promise<boolean> =>
  a.fournisseur === "microsoft" ? m.env.RELAIS.archiverOutlook({ acces: a.acces, id }) : m.env.RELAIS.archiverGmail({ acces: a.acces, id });

export const etiqueter = (m: Magasin, a: Acces, id: string, etiquette: string): Promise<boolean> =>
  a.fournisseur === "microsoft" ? m.env.RELAIS.etiqueterOutlook({ acces: a.acces, id, etiquette }) : m.env.RELAIS.etiqueterGmail({ acces: a.acces, id, etiquette });

export const creerEvenement = (m: Magasin, a: Acces, d: { id: string; titre: string; debut: string; fin: string; avec: string[]; fuseau: string }): Promise<EvenementCree> =>
  a.fournisseur === "microsoft" ? m.env.RELAIS.creerEvenementMicrosoft({ acces: a.acces, ...d }) : m.env.RELAIS.creerEvenementGoogle({ acces: a.acces, ...d });

export const modifierEvenement = (m: Magasin, a: Acces, d: { id: string; titre?: string; debut?: string; fin?: string; fuseau: string }): Promise<EvenementCree> =>
  a.fournisseur === "microsoft" ? m.env.RELAIS.modifierEvenementMicrosoft({ acces: a.acces, ...d }) : m.env.RELAIS.modifierEvenementGoogle({ acces: a.acces, ...d });

export const repondreInvitation = (m: Magasin, a: Acces, d: { id: string; reponse: "accepted" | "declined" | "tentative" }): Promise<EvenementCree> =>
  a.fournisseur === "microsoft" ? m.env.RELAIS.repondreInvitationMicrosoft({ acces: a.acces, ...d }) : m.env.RELAIS.repondreInvitationGoogle({ acces: a.acces, ...d });

/** Le lien vers un fil, dans le bon compte : chez Gmail seulement (Outlook n'ouvre pas un fil par une adresse sûre). */
export function lienFil(a: { fournisseur: Fournisseur; courriel: string }, f: string): string | null {
  if (a.fournisseur !== "google") return null;
  return a.courriel && /^[A-Za-z0-9_-]{1,64}$/.test(f) ? `https://mail.google.com/mail/?authuser=${encodeURIComponent(a.courriel)}#all/${f}` : null;
}

/**
 * Un accès aux mails ou à l'agenda de la boîte branchée ; null si ce service n'est pas branché, ou si le compte est à
 * rebrancher. Lève si le fournisseur est en panne.
 */
export async function ouvrir(m: Magasin, d: Domaine): Promise<Acces | null> {
  const j = await jetonsBoite(m);
  if (!j || !brancheDe(j, d)) return null;
  const a = await accesBoite(m);
  return a ? { fournisseur: j.fournisseur, acces: a, courriel: j.courriel } : null;
}
