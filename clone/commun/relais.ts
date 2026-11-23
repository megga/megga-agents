// Le contrat entre l'instance du titulaire et le relais des connecteurs (docs/clone-agent/12, « La passerelle unique » ;
// 09, le relais filtrant). Le relais est la seule sortie réseau vers les services des titulaires (Google, au lot C2.2) :
// il détient seul les clés de MEGGA chez eux, ne garde rien, et ne parle qu'aux adresses de sa liste. Les jetons d'un
// titulaire lui reviennent, à lui seul, qui les garde chiffrés.

/** Les comptes Google qu'un titulaire branche lui-même (docs/clone-agent/03, « Brancher les comptes »). */
export const SERVICES_GOOGLE = ["gmail", "google_agenda"] as const;
export type ServiceGoogle = (typeof SERVICES_GOOGLE)[number];

/**
 * Les accès demandés, service par service : la lecture seule d'abord (l'ingestion de C3). Écrire, envoyer, créer un
 * événement viendront avec les actions de C4, par une autorisation de plus que le titulaire donne lui-même.
 */
export const PORTEES: Record<ServiceGoogle, string> = {
  gmail: "https://www.googleapis.com/auth/gmail.readonly",
  google_agenda: "https://www.googleapis.com/auth/calendar.readonly",
};

/**
 * Les accès en écriture (lot C4.2), demandés par une autorisation de plus que le titulaire donne lui-même, service par
 * service : Gmail (envoyer, répondre, archiver), l'agenda (créer un événement). La lecture seule reste suffisante pour lire.
 */
export const PORTEES_ECRITURE: Record<ServiceGoogle, string> = {
  gmail: "https://www.googleapis.com/auth/gmail.modify",
  google_agenda: "https://www.googleapis.com/auth/calendar.events",
};

/** Un mail parti, confirmé par Gmail. */
export interface MailParti {
  id: string;
  fil: string;
}

/** Un événement créé, confirmé par l'agenda. */
export interface EvenementCree {
  id: string;
  lien: string | null;
}

export interface JetonsGoogle {
  /** Le jeton de longue durée, à garder chiffré ; absent si Google n'en rend pas (déjà donné à ce titulaire). */
  renouvellement?: string;
  acces: string;
  /** La fin du jeton d'accès, en millisecondes. */
  expire: number;
  /** Les accès vraiment accordés : le titulaire peut en décocher sur l'écran de Google. */
  portees: string[];
  /** L'adresse du compte Google, lue dans le jeton d'identité rendu par Google lui-même ; vide si elle n'est pas vérifiée. */
  courriel: string;
  /** L'identifiant stable du compte Google (« sub ») : c'est lui qui dit si deux branchements sont le même compte. */
  sujet: string;
}

/** Un mail lu chez Gmail (lot C3.1) : ce qui sert à l'extraction, rien d'autre ; le corps en texte, borné. */
export interface MailLu {
  /** L'identifiant du mail chez Gmail : il reste quand le corps est effacé, pour retrouver l'original. */
  id: string;
  fil: string;
  sens: "envoye" | "recu";
  de: string;
  a: string;
  sujet: string;
  /** En millisecondes. */
  date: number;
  corps: string;
}

/** Un événement lu dans Google Agenda. */
export interface EvenementLu {
  id: string;
  titre: string;
  debut: string;
  fin: string;
  avec: string[];
  /** La réponse du titulaire, s'il est invité (lot C4.2c). */
  reponse?: string;
}

export interface RelaisRpc {
  /** L'adresse de l'écran de consentement de Google, pour un service, avec l'état et le défi PKCE de l'instance. */
  lienGoogle(d: { service: ServiceGoogle; etat: string; defi: string; indice?: string; ecriture?: boolean }): Promise<string>;
  /** Le code rendu par Google, échangé contre les jetons (avec le vérificateur PKCE). */
  echangerGoogle(d: { code: string; verificateur: string }): Promise<JetonsGoogle>;
  /** Un jeton d'accès neuf, d'après le jeton de longue durée ; null si l'autorisation n'existe plus chez Google. */
  renouvelerGoogle(renouvellement: string): Promise<{ acces: string; expire: number; portees: string[] } | null>;
  /** Un lot de mails Gmail (une recherche Gmail, 20 au plus), et la page suivante. Sans corps (corps: false) : les en-têtes seulement. */
  lotGmail(d: { acces: string; recherche: string; page?: string; nombre?: number; corps?: boolean }): Promise<{ mails: MailLu[]; suivante: string | null; estimation: number }>;
  /** Un mail, relu chez Gmail par son identifiant, avec son corps (le premier service, lot C3.4) ; null s'il n'existe plus. */
  mailGmail(d: { acces: string; id: string }): Promise<MailLu | null>;
  /** Les mails d'un fil Gmail, avec leur corps, dans l'ordre (le jeu « Qui a écrit ça ? », lot C3.5) ; les 20 derniers ; [] s'il n'existe plus. */
  filGmail(d: { acces: string; fil: string }): Promise<MailLu[]>;
  /** Un lot d'événements de l'agenda principal, d'une date à une autre, et la page suivante. */
  lotAgenda(d: { acces: string; depuis: string; jusqua: string; page?: string }): Promise<{ evenements: EvenementLu[]; suivante: string | null }>;
  /**
   * Envoyer un mail (lot C4.2) : un seul destinataire, le sujet et le texte tels quels ; en réponse à un mail Gmail, dans son
   * fil. Rendu seulement une fois Gmail l'a accepté.
   */
  envoyerGmail(d: { acces: string; a: string; sujet: string; corps: string; messageId: string; enReponseA?: string }): Promise<MailParti>;
  /** Archiver un mail Gmail (retirer la boîte de réception). Vrai si Gmail l'a confirmé ; faux s'il n'existe plus. */
  archiverGmail(d: { acces: string; id: string }): Promise<boolean>;
  /** Créer un événement dans l'agenda principal ; avec des invités, Google leur envoie l'invitation. */
  creerEvenementGoogle(d: { acces: string; id: string; titre: string; debut: string; fin: string; avec: string[]; fuseau: string }): Promise<EvenementCree>;
  /** Étiqueter un mail Gmail (lot C4.2c) : l'étiquette trouvée par son nom, créée si elle n'existe pas. Vrai si Gmail l'a confirmé. */
  etiqueterGmail(d: { acces: string; id: string; etiquette: string }): Promise<boolean>;
  /** Changer le titre ou l'heure d'un événement ; ses invités prévenus par Google. */
  modifierEvenementGoogle(d: { acces: string; id: string; titre?: string; debut?: string; fin?: string; fuseau: string }): Promise<EvenementCree>;
  /** Répondre à une invitation (accepted, declined, tentative) ; l'organisateur prévenu par Google. */
  repondreInvitationGoogle(d: { acces: string; id: string; reponse: "accepted" | "declined" | "tentative" }): Promise<EvenementCree>;
  /** Retirer l'autorisation chez Google (débrancher, tout effacer). Vrai si Google l'a confirmé. */
  revoquerGoogle(jeton: string): Promise<boolean>;
}
