// La file « À valider » et le journal du clone (lot C4.1) : ce que rend la porte (GET /a-valider, GET /journal), et la
// phrase de chaque action, faite ici à partir de ses éléments. Les textes sont dans textes-clone.ts.

import { applicationDe } from "./clone-cle";
import { enRoute, type PhotosAValider, photosAValiderDe } from "./clone-photos";
import { motsDe } from "./clone-savoir-faire";
import { logoAdmis } from "./clone-outils";
import { LOGOS } from "./clone-utilisation";
import { TC } from "./textes-clone";

export type Contact = { adresse: string; nom: string | null };
export type MailVu = { de: Contact; sujet: string } | null;

/** pieces : ce que le mail emporte, chaque pièce par son nom, son type et sa taille en octets ; absent sans pièce jointe. */
export type ApercuMail = { outil: "envoyer_mail"; a: Contact; sujet: string; corps: string; reponseA: MailVu; signature?: string; pieces?: { nom: string; type: string; taille: number }[] };
export type ApercuArchive = { outil: "archiver_mail"; mail: MailVu };
export type ApercuEvenement = { outil: "creer_evenement"; titre: string; debut: string; fin: string; avec: Contact[] };
export type EvenementVu = { titre: string; debut: string; fin: string; avec: string[] } | null;
export type ApercuEtiquette = { outil: "etiqueter_mail"; mail: MailVu; etiquette: string };
export type ApercuModification = { outil: "modifier_evenement"; evenement: EvenementVu; titre?: string; debut?: string; fin?: string };
export type ApercuReponse = { outil: "repondre_invitation"; evenement: EvenementVu; reponse: string };
/**
 * Un appel à un outil tiers (lot C4.6a du clone) : le service, l'outil chez lui, et les arguments exacts qui partiront ;
 * `outil` le nomme par son service et son genre (« k-stripe:engager »), jamais par son nom brut.
 */
export type ApercuTiers = { outil: string; serveur: string; nom: string; arguments: Record<string, unknown> };
/**
 * La réponse à la question d'un visiteur, passée par l'agent d'une entreprise (docs/pont-agent-clone.md) : la question en
 * entier et la réponse préparée, qui se corrige comme un mail. `question` est vide une fois la réponse remise : le clone n'en
 * garde pas le texte.
 */
export type ApercuQuestion = { outil: "repondre_question"; question: string; de: string | null; sujet: string | null; corps: string };
export type Apercu = ApercuQuestion | ApercuMail | ApercuArchive | ApercuEvenement | ApercuEtiquette | ApercuModification | ApercuReponse | ApercuTiers | { outil: string };

export type Cause = { genre: "demande"; texte: string } | { genre: "mail"; de?: Contact; sujet?: string } | { genre: "mission" } | { genre: "routine"; titre?: string; relais?: number } | { genre: "regle" } | { genre: "entreprise" } | null;

/** Un signal inconnu, d'un moteur plus récent, n'est pas montré. */
const SIGNAUX = ["inconnu", "non_verifie", "lien"] as const;
export type Signal = (typeof SIGNAUX)[number];

export type Carte = {
  id: number;
  /** Qui a préparé l'action : 1, le clone ; sinon l'un des agents (docs/clones-et-agents.md, règle 5). Absent d'un clone d'avant. */
  agent?: number;
  domaine: string;
  genre: string;
  outil: string;
  apercu: Apercu;
  cause: Cause;
  motif: string;
  /** Ce qu'il faut vérifier : un destinataire nouveau pour le clone, ou qu'il n'a pas pu lire, un lien nouveau. */
  signaux?: Signal[];
  lot: boolean;
  /** Au plancher, la porte exigeant la preuve (PLANCHER_PREUVE) : le cadenas, et la preuve tient lieu de confirmation. */
  plancher?: boolean;
  cree: string;
  expire: string;
  /** Le lancement d'où vient la carte, quand ses cartes peuvent se valider ensemble : son numéro et son titre. */
  lancement?: { id: string; titre: string };
  /** Les pièces jointes de ce mail qui n'existent plus : le moteur ne les met pas dans l'aperçu, et refuse l'envoi. */
  piecesDisparues?: number;
  /** Des photos pour une annonce du système de l'agence : la carte montre leurs images, et où en est leur envoi. */
  photos?: PhotosAValider;
};
/** La carte telle que la porte la rend : `entree`, l'action brute, ne va jamais au navigateur. */
export type CarteLue = Omit<Carte, "lancement" | "signaux" | "photos"> & { entree?: unknown; lancement?: unknown; signaux?: unknown; photos?: unknown };

/** Le numéro d'un lancement, tel que la porte l'accepte. */
export const estLancement = (v: unknown): v is string => typeof v === "string" && /^[\w-]{1,100}$/.test(v);

function lancementLu(v: unknown): Carte["lancement"] {
  const o = v && typeof v === "object" ? (v as Record<string, unknown>) : null;
  const mots = typeof o?.nom === "string" ? motsDe(o.nom) : null;
  return mots && estLancement(o?.id) ? { id: o.id, titre: mots.titre } : undefined;
}

/** Ce que Google dit d'une action (lot C4.2) : en_attente (un mail dans sa fenêtre d'annulation), parti, annule, echec. */
export type Sortie = { etat: string; lien: string | null; part?: string; signature?: string } | null;

/** tache : la tâche qui a fait l'action (« Voir » d'une routine ouvre les lignes de sa dernière tâche) ; absente d'un clone d'avant. */
export type LigneJournal = { id: number; tache?: string | null; domaine: string; genre: string; apercu: Apercu; cause: Cause; resultat: string; sortie?: Sortie; le: string };

/** Le mot d'une ligne du journal : ce que Google en dit quand l'action n'est pas (encore) partie, sinon le résultat. */
export const etatLigne = (l: LigneJournal) =>
  (l.sortie && l.sortie.etat !== "parti" ? TC.resultats[l.sortie.etat] : undefined) ?? TC.resultats[l.resultat] ?? TC.actions.autre;

/** Le texte d'un mail n'est montré que s'il est vraiment parti (ou part, s'il n'est pas allé chez Google). */
export const textePartie = (l: LigneJournal) => PARTIE.has(l.resultat) && (!l.sortie || l.sortie.etat === "parti");

/** Un lien vers Gmail ou l'agenda, et rien d'autre. */
export function lienSur(u: string | null | undefined): string | null {
  if (!u) return null;
  try {
    // L'adresse lue comme le navigateur la lira (« /calendar/../url » ramené à « /url ») : Gmail, ou l'agenda, rien d'autre.
    const x = new URL(u);
    if (x.protocol !== "https:") return null;
    if (x.host === "mail.google.com" && x.pathname.startsWith("/mail/")) return x.toString();
    if (x.host === "www.google.com" && x.pathname.startsWith("/calendar/")) return x.toString();
    return null;
  } catch {
    return null;
  }
}

/** Le texte d'un mail parti, avec sa signature telle qu'elle est partie (une fois). */
export function texteParti(a: ApercuMail): string {
  const sig = a.signature;
  return sig && !a.corps.trimEnd().endsWith(sig) ? `${a.corps.trimEnd()}\n\n${sig}` : a.corps;
}

export const estMail = (a: Apercu): a is ApercuMail => a.outil === "envoyer_mail";
export const estQuestion = (a: Apercu): a is ApercuQuestion => a.outil === "repondre_question";
/** Le texte qui se corrige avant de partir : celui d'un mail ou d'une réponse à un visiteur ; null pour toute autre action. */
export const texteCorrigeable = (a: Apercu): string | null => (estMail(a) || estQuestion(a) ? a.corps : null);
/** Le plus long texte corrigé, en signes : la réponse à un visiteur s'arrête où le clone la refuserait (BORNES_PONT.reponse). */
export const longueurMax = (a: Apercu): number => (estQuestion(a) ? 1500 : 20000);
export const estArchive = (a: Apercu): a is ApercuArchive => a.outil === "archiver_mail";
export const estEvenement = (a: Apercu): a is ApercuEvenement => a.outil === "creer_evenement";
export const estEtiquette = (a: Apercu): a is ApercuEtiquette => a.outil === "etiqueter_mail";
export const estModification = (a: Apercu): a is ApercuModification => a.outil === "modifier_evenement";
export const estReponse = (a: Apercu): a is ApercuReponse => a.outil === "repondre_invitation";
// Reconnu à sa forme : le clone le nomme par son service et son genre (« k-stripe:engager »), jamais par son nom brut.
export const estTiers = (a: Apercu): a is ApercuTiers =>
  typeof (a as ApercuTiers).serveur === "string" && typeof (a as ApercuTiers).nom === "string" && !!(a as ApercuTiers).arguments && typeof (a as ApercuTiers).arguments === "object";

/** La valeur d'un argument, telle quelle : un texte tel qu'il est écrit, le reste en JSON. */
export const valeurArgument = (v: unknown): string => (typeof v === "string" ? v : JSON.stringify(v) ?? "");

/** Le nom confirmé, sinon l'adresse ; vide pour un expéditeur dont le mail n'a pas d'adresse lisible. */
export const qui = (c: Contact) => c.nom?.trim() || c.adresse;

function heure(d: Date): string {
  const m = d.getMinutes();
  return `${d.getHours()} h${m ? String(m).padStart(2, "0") : ""}`;
}

/** « 2026-12-01T14:00 » : « mar. 1 déc., 14 h ». Une date illisible reste telle quelle. Lue dans le fuseau de l'écran :
 * à rendre par `Heures` (a-valider/ecran.tsx) : le serveur n'a pas le fuseau du titulaire. */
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
  if (estQuestion(a)) return a.de?.trim() ? TC.actions.repondre(a.de.trim()) : TC.actions.repondreVisiteur;
  if (estArchive(a)) return a.mail && qui(a.mail.de) ? TC.actions.archiverDe(qui(a.mail.de)) : TC.actions.archiver;
  if (estEvenement(a)) return TC.actions.creer(a.titre);
  if (estEtiquette(a)) return a.mail && qui(a.mail.de) ? TC.actions.etiqueterDe(qui(a.mail.de)) : TC.actions.etiqueter;
  if (estModification(a)) return a.evenement ? TC.actions.modifier(a.evenement.titre) : TC.actions.modifierUn;
  // Une réponse inconnue n'est jamais dite « accepter ».
  if (estReponse(a))
    return Object.hasOwn(TC.actions.repondreInvitation, a.reponse) ? TC.actions.repondreInvitation[a.reponse](a.evenement?.titre ?? "") : TC.actions.autre;
  if (estTiers(a)) return TC.actions.tiers(a.nom, a.serveur);
  return TC.actions.autre;
}

/** Le geste qui fait partir l'action : Envoyer, Archiver, Inviter, Créer, Étiqueter, Modifier, Envoyer la réponse. */
export function verbe(a: Apercu): string {
  if (estMail(a)) return TC.envoyer;
  if (estQuestion(a)) return TC.envoyerReponse;
  if (estArchive(a)) return TC.archiver;
  if (estEvenement(a)) return a.avec.length ? TC.inviter : TC.creerEvenement;
  if (estEtiquette(a)) return TC.etiqueter;
  if (estModification(a)) return TC.modifier;
  if (estReponse(a)) return TC.envoyerReponse;
  return TC.valider;
}

/** Le titre d'une carte : ses photos et la référence de l'annonce, sinon l'action en mots simples. */
export const titreDeCarte = (c: Pick<Carte, "apercu" | "photos">): string => (c.photos ? TC.photos.titre(c.photos.reference) : phrase(c.apercu));
/** Le geste d'une carte : « Ajouter » pour des photos, « Valider » pour un événement à modifier (« Modifier » ouvrirait une édition), sinon son verbe. */
export const gesteDeCarte = (c: Pick<Carte, "apercu" | "photos">): string => (c.photos ? TC.photos.ajouter : estModification(c.apercu) ? TC.valider : verbe(c.apercu));

/**
 * Ce qui a provoqué l'action, ou null quand cela ne dirait rien de plus que l'action elle-même (archiver le mail qui l'a
 * provoquée).
 */
export function causeEnMots(c: Cause, a: Apercu): string | null {
  if (!c) return null;
  if (c.genre === "demande") return TC.causes.demande(c.texte.length > 140 ? `${c.texte.slice(0, 140).trimEnd()}…` : c.texte);
  if (c.genre === "mission") return TC.causes.mission;
  // Une routine qui a un titre (la routine dite) : « Routine « titre » » ; sans titre, le brouillon.
  if (c.genre === "routine") return typeof c.titre === "string" && c.titre.trim() ? TC.causes.routineTitre(c.titre.trim()) : TC.causes.routine;
  if (c.genre === "regle") return TC.causes.regle;
  if (c.genre === "entreprise") return TC.causes.entreprise;
  if (!c.de) return TC.causes.mailRecu;
  if ((estArchive(a) || estEtiquette(a)) && a.mail && a.mail.de.adresse === c.de.adresse && a.mail.sujet === c.sujet) return null;
  // Une réponse au mail qui l'a provoquée : l'action nomme déjà l'expéditeur, l'objet redit le sujet.
  if (estMail(a) && a.a.adresse.toLowerCase() === c.de.adresse.toLowerCase() && a.reponseA && a.reponseA.de.adresse.toLowerCase() === c.de.adresse.toLowerCase() && a.reponseA.sujet === c.sujet) return null;
  return qui(c.de) ? TC.causes.mail(qui(c.de), c.sujet ?? "") : TC.causes.mailRecu;
}

/** La cause d'une routine relue : son titre, une ligne de 80 signes au plus, l'agent d'un relais, et rien d'autre ; les autres causes, telles quelles. */
function causeLue(c: Cause): Cause {
  if (!c || c.genre !== "routine") return c;
  const titre = typeof c.titre === "string" ? c.titre.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 80) : "";
  const relais = Number.isSafeInteger(c.relais) && (c.relais as number) > 0 ? { relais: c.relais } : {};
  return { genre: "routine", ...(titre ? { titre } : {}), ...relais };
}

/** Combien de pièces l'action demande, moins celles que l'aperçu montre encore. */
function piecesDisparues(x: CarteLue): number {
  const e = x.entree && typeof x.entree === "object" ? (x.entree as { pieces?: unknown }).pieces : null;
  if (!estMail(x.apercu) || !Array.isArray(e)) return 0;
  return Math.max(0, e.length - (x.apercu.pieces?.length ?? 0));
}

/**
 * Ce que l'écran garde d'une carte de la porte : rien d'autre ne va au navigateur (ni l'entrée brute, ni la raison). La réponse
 * à un visiteur et des photos ne se valident jamais en lot, quoi que dise la porte : elles se voient avant de partir.
 */
export function carte(x: CarteLue): Carte {
  const agent = Number.isInteger(x.agent) && (x.agent as number) > 0 ? { agent: x.agent as number } : {};
  const disparues = piecesDisparues(x);
  const signaux = SIGNAUX.filter((s) => Array.isArray(x.signaux) && x.signaux.includes(s));
  const lancement = lancementLu(x.lancement);
  const photos = photosAValiderDe(x.photos);
  return { id: x.id, ...agent, domaine: x.domaine, genre: x.genre, outil: x.outil, apercu: x.apercu, cause: causeLue(x.cause), motif: x.motif, lot: x.lot && x.outil !== "repondre_question" && !photos, plancher: x.plancher === true, cree: x.cree, expire: x.expire, ...(lancement ? { lancement } : {}), ...(signaux.length ? { signaux } : {}), ...(disparues ? { piecesDisparues: disparues } : {}), ...(photos ? { photos } : {}) };
}

/** Les résultats d'une action vraiment partie : seuls ceux-là montrent le texte envoyé. */
export const PARTIE = new Set(["fait", "valide", "valide_lot", "retouche"]);

/** Le genre d'action d'une carte, pour le lot : « mails:agir ». */
export const groupe = (c: { domaine: string; genre: string }) => `${c.domaine}:${c.genre}`;

/** Les comptes directs d'un domaine de la file : un seul branché dit le service de ses cartes. */
const FAMILLES: Record<string, readonly string[]> = { mails: ["gmail", "outlook"], agenda: ["google_agenda", "outlook_agenda"] };

/**
 * Le service d'une carte, son nom et son logo (la toile, À valider : la ligne et l'en-tête du détail). Un appel tiers : son
 * serveur, tel que la phrase le nomme déjà, et le logo copié de son application s'il en a un. Un mail ou un événement : le
 * compte direct branché du domaine, s'il n'y en a qu'un ; la carte ne dit pas lequel, donc rien quand il y en a deux.
 */
export function serviceDe(c: Pick<Carte, "domaine" | "apercu">, comptes: readonly string[]): { nom: string; logo: string | null } | null {
  const a = c.apercu;
  if (estTiers(a)) {
    const app = applicationDe(a.serveur);
    return { nom: a.serveur, logo: app ? logoAdmis(`/logos/${app}.svg`) : null };
  }
  if (estQuestion(a)) return { nom: TC.votreEntreprise, logo: null };
  const l = (Object.hasOwn(FAMILLES, c.domaine) ? FAMILLES[c.domaine] : []).filter((s) => comptes.includes(s));
  if (l.length !== 1) return null;
  return { nom: TC.services[l[0]] ?? l[0], logo: Object.hasOwn(LOGOS, l[0]) ? LOGOS[l[0]] : null };
}

/** Les cartes qui attendent encore : sans échéance passée, ou dont les photos sont en route (la file les garde jusqu'au bout). */
export const nombreAValider = (file: readonly Carte[], maintenant: number): number =>
  file.filter((c) => !c.expire || Date.parse(c.expire) > maintenant || enRoute(c.photos)).length;

/** Les heures qui restent à une carte dans ses 12 dernières heures (la toile, « Plus que 3 h ») ; sinon null. */
export function heuresRestantes(expire: string, maintenant: number): number | null {
  const t = Date.parse(expire);
  if (Number.isNaN(t)) return null;
  const ms = t - maintenant;
  if (ms <= 0 || ms > 12 * 3_600_000) return null;
  return Math.max(1, Math.ceil(ms / 3_600_000));
}
