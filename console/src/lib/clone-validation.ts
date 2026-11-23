// La file « À valider » et le journal du clone (lot C4.1) : ce que rend la porte (GET /a-valider, GET /journal), et la
// phrase de chaque action, faite ici à partir de ses éléments. Les textes sont dans textes-clone.ts.

import { TC } from "./textes-clone";

export type Contact = { adresse: string; nom: string | null };
export type MailVu = { de: Contact; sujet: string } | null;

export type ApercuMail = { outil: "envoyer_mail"; a: Contact; sujet: string; corps: string; reponseA: MailVu };
export type ApercuArchive = { outil: "archiver_mail"; mail: MailVu };
export type ApercuEvenement = { outil: "creer_evenement"; titre: string; debut: string; fin: string; avec: Contact[] };
export type Apercu = ApercuMail | ApercuArchive | ApercuEvenement | { outil: string };

export type Cause = { genre: "demande"; texte: string } | { genre: "mail"; de?: Contact; sujet?: string } | { genre: "mission" } | { genre: "regle" } | null;

export type Carte = {
  id: number;
  domaine: string;
  genre: string;
  outil: string;
  apercu: Apercu;
  cause: Cause;
  motif: string;
  lot: boolean;
  cree: string;
  expire: string;
};

export type LigneJournal = { id: number; domaine: string; genre: string; apercu: Apercu; cause: Cause; resultat: string; le: string };

export const estMail = (a: Apercu): a is ApercuMail => a.outil === "envoyer_mail";
export const estArchive = (a: Apercu): a is ApercuArchive => a.outil === "archiver_mail";
export const estEvenement = (a: Apercu): a is ApercuEvenement => a.outil === "creer_evenement";

export const qui = (c: Contact) => c.nom?.trim() || c.adresse;

function heure(d: Date): string {
  const m = d.getMinutes();
  return `${d.getHours()} h${m ? String(m).padStart(2, "0") : ""}`;
}

/** « 2026-12-01T14:00 » : « mar. 1 déc., 14 h ». Une date illisible reste telle quelle. Lue dans le fuseau de l'écran :
 * à rendre avec suppressHydrationWarning (le serveur n'a pas le fuseau du titulaire). */
export function quand(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" })}, ${heure(d)}`;
}

/** Un événement : son début, puis sa fin (l'heure seule, le même jour). */
export function plage(debut: string, fin: string): string {
  const a = new Date(debut);
  const b = new Date(fin);
  if (Number.isNaN(b.getTime())) return quand(debut);
  const memeJour = !Number.isNaN(a.getTime()) && a.toDateString() === b.toDateString();
  return TC.plage(quand(debut), memeJour ? heure(b) : quand(fin));
}

/** L'action en mots simples. */
export function phrase(a: Apercu): string {
  if (estMail(a)) return a.reponseA ? TC.actions.repondre(qui(a.a)) : TC.actions.ecrire(qui(a.a));
  if (estArchive(a)) return a.mail ? TC.actions.archiverDe(qui(a.mail.de)) : TC.actions.archiver;
  if (estEvenement(a)) return TC.actions.creer(a.titre);
  return TC.actions.autre;
}

/** Le geste qui fait partir l'action : Envoyer, Archiver, Inviter, Créer. */
export function verbe(a: Apercu): string {
  if (estMail(a)) return TC.envoyer;
  if (estArchive(a)) return TC.archiver;
  if (estEvenement(a)) return a.avec.length ? TC.inviter : TC.creerEvenement;
  return TC.valider;
}

/**
 * Ce qui a provoqué l'action, ou null quand cela ne dirait rien de plus que l'action elle-même (archiver le mail qui l'a
 * provoquée).
 */
export function causeEnMots(c: Cause, a: Apercu): string | null {
  if (!c) return null;
  if (c.genre === "demande") return TC.causes.demande(c.texte.length > 140 ? `${c.texte.slice(0, 140).trimEnd()}…` : c.texte);
  if (c.genre === "mission") return TC.causes.mission;
  if (c.genre === "regle") return TC.causes.regle;
  if (!c.de) return TC.causes.mailRecu;
  if (estArchive(a) && a.mail && a.mail.de.adresse === c.de.adresse && a.mail.sujet === c.sujet) return null;
  // Une réponse au mail qui l'a provoquée : l'action nomme déjà l'expéditeur, l'objet redit le sujet.
  if (estMail(a) && a.reponseA && a.reponseA.de.adresse.toLowerCase() === c.de.adresse.toLowerCase() && a.reponseA.sujet === c.sujet) return null;
  return TC.causes.mail(qui(c.de), c.sujet ?? "");
}

/** Ce que l'écran garde d'une carte de la porte : rien d'autre ne va au navigateur (ni l'entrée brute, ni la raison). */
export function carte(x: Carte): Carte {
  return { id: x.id, domaine: x.domaine, genre: x.genre, outil: x.outil, apercu: x.apercu, cause: x.cause, motif: x.motif, lot: x.lot, cree: x.cree, expire: x.expire };
}

/** Les résultats d'une action vraiment partie : seuls ceux-là montrent le texte envoyé. */
export const PARTIE = new Set(["fait", "valide", "valide_lot", "retouche"]);

/** Le genre d'action d'une carte, pour le lot : « mails:agir ». */
export const groupe = (c: { domaine: string; genre: string }) => `${c.domaine}:${c.genre}`;
