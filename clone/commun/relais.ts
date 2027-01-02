// Le contrat entre l'instance du titulaire et le relais des connecteurs (docs/clone-agent/12, « La passerelle unique » ;
// 09, le relais filtrant). Le relais est la seule sortie réseau vers les services des titulaires (Google, au lot C2.2) :
// il détient seul les clés de MEGGA chez eux, ne garde rien, et ne parle qu'aux adresses de sa liste. Les jetons d'un
// titulaire lui reviennent, à lui seul, qui les garde chiffrés.

import type { Cle, DepotFichier, IssueDepot } from "./applications";
import type { ApplicationComposio, ConfigOAuth, JetonsOutils, OutilTiers, ReponseTiers } from "./tiers";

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

/**
 * Les comptes Microsoft (lot C4.5) : Outlook et son agenda, par Microsoft Graph, sur le modèle de Google. Une seule boîte à
 * la fois, Google ou Microsoft (choix de Julien du 23.11.2026).
 */
export const SERVICES_MICROSOFT = ["outlook", "outlook_agenda"] as const;
export type ServiceMicrosoft = (typeof SERVICES_MICROSOFT)[number];

/** Tous les services qu'un titulaire peut brancher. */
export const SERVICES = [...SERVICES_GOOGLE, ...SERVICES_MICROSOFT] as const;
export type Service = ServiceGoogle | ServiceMicrosoft;
export type Fournisseur = "google" | "microsoft";
export const fournisseurDe = (s: Service): Fournisseur => ((SERVICES_MICROSOFT as readonly string[]).includes(s) ? "microsoft" : "google");
/** Le service des mails et celui de l'agenda, chez chaque fournisseur. */
export const MAIL: Record<Fournisseur, Service> = { google: "gmail", microsoft: "outlook" };
export const AGENDA: Record<Fournisseur, Service> = { google: "google_agenda", microsoft: "outlook_agenda" };

/**
 * Les accès Microsoft, service par service : la lecture d'abord, puis les actions par une autorisation de plus. Plusieurs
 * accès sont séparés par une espace ; Microsoft les rend sans le préfixe de Graph.
 */
export const PORTEES_MICROSOFT: Record<ServiceMicrosoft, string> = { outlook: "Mail.Read", outlook_agenda: "Calendars.Read" };
export const PORTEES_ECRITURE_MICROSOFT: Record<ServiceMicrosoft, string> = { outlook: "Mail.ReadWrite Mail.Send", outlook_agenda: "Calendars.ReadWrite" };

/** Les accès de lecture et d'écriture de chaque service, tous fournisseurs. */
export const LECTURE: Record<Service, string> = { ...PORTEES, ...PORTEES_MICROSOFT };
export const ECRITURE: Record<Service, string> = { ...PORTEES_ECRITURE, ...PORTEES_ECRITURE_MICROSOFT };

/**
 * Une recherche de mails, sans la langue d'un fournisseur (lot C4.5) : l'instance la traduit pour Gmail, le relais pour
 * Microsoft Graph.
 */
export interface RechercheMail {
  /** envoyes : les envoyés ; recus : tout sauf les envoyés et les brouillons (archivés compris) ; reception : la boîte de réception ; tous : sauf les brouillons. */
  dossier: "envoyes" | "recus" | "reception" | "tous";
  /** Depuis cette date, en millisecondes. */
  depuis?: number;
  /** Ces derniers jours (« newer_than » chez Gmail). */
  jours?: number;
  /** L'expéditeur, le destinataire, des mots : des termes simples (sans guillemets ni parenthèses). */
  de?: string;
  a?: string;
  mots?: string;
  nonLus?: boolean;
  /** L'identifiant de message (« <…@clone.megga.ai> ») d'un mail envoyé par le clone. */
  messageId?: string;
  /** Sans les promotions, les réseaux, les notifications et les forums (Gmail seulement). */
  sansPromotions?: boolean;
}

/** Un mail parti, confirmé par Gmail. */
export interface MailParti {
  id: string;
  fil: string;
}

/**
 * Une pièce jointe d'un mail envoyé (sous-lot W4) : un document du titulaire, déjà vérifié par l'instance (son agent, non
 * sensible). Le relais revérifie la forme : 3 au plus, 10 Mio au plus chacune, pdf, png, jpeg ou csv.
 */
export interface PieceJointe {
  nom: string;
  type: string;
  octets: Uint8Array;
}

/** Les bornes des pièces jointes, les mêmes pour l'instance et le relais : 3 pièces, 10 Mio chacune, 20 Mio par mail. */
export const BORNES_PIECES = {
  nombre: 3,
  taille: 10 * 1024 * 1024,
  total: 20 * 1024 * 1024,
  types: ["application/pdf", "image/png", "image/jpeg", "text/csv"] as readonly string[],
} as const;

/** Des pièces jointes dans leur forme : 3 au plus, chacune avec un nom, un type permis et 1 octet à 10 Mio, 20 Mio en tout. */
export function piecesConformes(l: unknown): l is PieceJointe[] {
  return (
    Array.isArray(l) &&
    l.length <= BORNES_PIECES.nombre &&
    l.reduce((n: number, p) => n + (p?.octets instanceof Uint8Array ? p.octets.length : 0), 0) <= BORNES_PIECES.total &&
    l.every(
      (p) =>
        p &&
        typeof p === "object" &&
        typeof p.nom === "string" &&
        p.nom.length > 0 &&
        p.nom.length <= 200 &&
        !/[\p{Cc}]/u.test(p.nom) &&
        BORNES_PIECES.types.includes(p.type) &&
        p.octets instanceof Uint8Array &&
        p.octets.length > 0 &&
        p.octets.length <= BORNES_PIECES.taille,
    )
  );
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
  /** L'expéditeur, son adresse entière même après un nom très long (commun/expediteur.ts). */
  de: string;
  a: string;
  sujet: string;
  /** En millisecondes. */
  date: number;
  corps: string;
  /** L'identifiant de message (« <…@…> ») ; absent d'un relais d'avant, ou d'un mail qui n'en a pas. */
  messageId?: string;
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
  /**
   * Les outils d'un serveur MCP (lot C4.6a) : la liste qu'il annonce, bornée. Le relais seul lui parle, et seulement à
   * cette adresse.
   */
  listerOutilsTiers(d: { url: string; jeton?: string }): Promise<{ outils: OutilTiers[]; ecart?: number }>;
  /** Appeler un outil d'un serveur MCP, avec ses arguments ; le texte de sa réponse, borné. */
  appelerOutilTiers(d: { url: string; jeton?: string; outil: string; arguments: Record<string, unknown> }): Promise<ReponseTiers>;
  /** Où se connecter à un serveur du catalogue, et un client enregistré pour ce titulaire (lot C4.6b). */
  preparerOutils(d: { url: string }): Promise<ConfigOAuth>;
  /** L'adresse de l'écran de connexion de l'éditeur, avec l'état et le défi PKCE de l'instance. */
  lienOutils(d: { config: ConfigOAuth; serveur: string; etat: string; defi: string }): Promise<string>;
  /** Le code rendu par l'éditeur, échangé contre les jetons. */
  echangerOutils(d: { config: ConfigOAuth; serveur: string; code: string; verificateur: string }): Promise<JetonsOutils>;
  /** Un jeton d'accès neuf ; null si l'autorisation n'existe plus chez l'éditeur. */
  renouvelerOutils(d: { config: ConfigOAuth; serveur: string; renouvellement: string }): Promise<JetonsOutils | null>;
  /** Retirer l'accès donné à MEGGA chez l'éditeur (RFC 7009) ; vrai seulement s'il l'a confirmé. */
  revoquerOutils(d: { config: ConfigOAuth; serveur: string; jeton: string }): Promise<boolean>;
  /** Le catalogue des applications de Composio, cherché (lot C4.6c). */
  applicationsComposio(d: { recherche?: string; curseur?: string }): Promise<{ applications: ApplicationComposio[]; suivant?: string }>;
  /** Le lien de connexion de Composio pour une application, au nom d'un titulaire opaque. */
  lienComposio(d: { toolkit: string; utilisateur: string; etat: string }): Promise<{ url: string; compte: string; nom: string }>;
  /** Un compte branché chez Composio : son statut et son application. */
  compteComposio(d: { compte: string }): Promise<{ statut: string; toolkit: string; utilisateur?: string }>;
  /** Retirer un compte branché chez Composio ; vrai s'il n'y est plus. */
  supprimerCompteComposio(d: { compte: string }): Promise<boolean>;
  /** Les outils d'une application de Composio. */
  outilsComposio(d: { toolkit: string }): Promise<{ outils: OutilTiers[]; ecart?: number; version?: string }>;
  /**
   * Appeler un outil du fournisseur de connexions par le compte branché du titulaire, à la version de la liste relue
   * (sous-lot 26.0b). Ses erreurs connues : « application : connexion à refaire » (compte désactivé ou en connexion),
   * « application : compte introuvable » (disparu, à relire), « application : compte étranger » (d'un autre titulaire),
   * « application : accès refusé », « outil tiers inconnu », et celles qui commencent par « incertain » (il a pu se faire).
   * `coupeReponse` (W10) : le nom d'une coupe fermée de la réponse (commun/coupes.ts), qui vise exactement cet outil ; la
   * réponse réussie est coupée avant la recherche des secrets et la borne, et `coupeReponse` revient avec elle. Une coupe
   * inconnue ou qui vise un autre outil : « demande invalide », avant tout appel ; une réponse hors de sa forme :
   * « application : réponse hors de sa forme ». `empreinteCoupe` (lot S2d du plan 29) : l'empreinte de cette coupe dans la table
   * de l'instance (empreinteCoupe, commun/coupes.ts) ; sans `coupeReponse` ou hors de sa forme : « demande invalide » ; différente
   * de celle du relais, pour une coupe qu'il n'a pas, ou absente avec une coupe de sa table (lot S2e) : l'erreur TABLES_CHANGEES
   * (commun/empreinte.ts), avant tout appel.
   */
  appelerComposio(d: { outil: string; utilisateur: string; compte: string; arguments: Record<string, unknown>; version?: string; coupeReponse?: string; empreinteCoupe?: string }): Promise<ReponseTiers>;
  /** Les actions d'une application à clé (sous-lot 26.4), lues dans son Worker d'applications. */
  outilsApplication(d: { application: string }): Promise<{ outils: OutilTiers[] }>;
  /**
   * La clé du titulaire est-elle acceptée par l'application ? Vrai ou faux, et, pour WordPress et WooCommerce, l'adresse du
   * site adoptée après une redirection à « www. » près (26.8), jumelle de celle de la clé ; rien d'autre.
   */
  verifierCle(d: { application: string; cle: Cle }): Promise<{ valide: boolean; adresse?: string }>;
  /**
   * L'adresse de la page d'accord de l'éditeur (26.8, WordPress et WooCommerce) pour ce site, avec l'état de l'instance et
   * les adresses de retour de la console ; « accord indisponible » si le site ne l'offre pas. `adresse` : l'adresse du site
   * adoptée après une redirection à « www. » près, que l'instance garde avec l'état.
   */
  accordApplication(d: { application: string; adresse: string; etat: string }): Promise<{ url: string; adresse?: string }>;
  /**
   * Faire une action d'une application à clé, avec la clé du titulaire, pour ce seul appel. `coupeReponse` (lot N1 du plan 29) :
   * le nom d'une coupe fermée d'application à clé (commun/coupes.ts, `cle`), qui vise exactement cette application et cette
   * action ; la réponse réussie est coupée avant la recherche des secrets et la borne, et `coupeReponse` revient avec elle. Une
   * coupe inconnue ou qui vise autre chose : « demande invalide », avant tout appel ; une réponse hors de sa forme :
   * « application : réponse hors de sa forme ». `empreinteCoupe` (lot S2d) : comme pour appelerComposio.
   * `oui` : l'identifiant du « oui » du titulaire, pour une application qui l'exige (ApplicationCle.exigeOui) et elle seule ;
   * d'une autre forme, ou pour une autre : « demande invalide ».
   */
  appelerApplication(d: { application: string; action: string; cle: Cle; arguments: Record<string, unknown>; coupeReponse?: string; empreinteCoupe?: string; oui?: string }): Promise<ReponseTiers>;
  /**
   * Déposer un fichier chez une application à clé, pour une écriture qui en porte (ApplicationCle.depots), et pour elle seule :
   * toute autre demande, une taille ou un type hors de la déclaration : « demande invalide », avant tout appel. Une réponse
   * absente ou passagère : « application : injoignable » ; le fichier se redépose, rien n'y est rattaché.
   */
  deposerFichier(d: DepotFichier): Promise<IssueDepot>;
  /** L'adresse de l'écran d'accord de Microsoft (lot C4.5), pour un service, avec l'état et le défi PKCE de l'instance. */
  lienMicrosoft(d: { service: ServiceMicrosoft; etat: string; defi: string; indice?: string; ecriture?: boolean }): Promise<string>;
  /** Le code rendu par Microsoft, échangé contre les jetons. */
  echangerMicrosoft(d: { code: string; verificateur: string }): Promise<JetonsGoogle>;
  /**
   * Un jeton d'accès neuf ; null si l'autorisation n'existe plus. Microsoft rend aussi un nouveau jeton de longue durée, qui
   * remplace l'ancien.
   */
  renouvelerMicrosoft(d: { renouvellement: string; portees: string[] }): Promise<{ acces: string; expire: number; portees: string[]; renouvellement?: string } | null>;
  /** Un lot de mails Outlook (20 au plus), et la page suivante. */
  lotOutlook(d: { acces: string; recherche: RechercheMail; page?: string; nombre?: number; corps?: boolean }): Promise<{ mails: MailLu[]; suivante: string | null; estimation: number }>;
  mailOutlook(d: { acces: string; id: string }): Promise<MailLu | null>;
  filOutlook(d: { acces: string; fil: string }): Promise<MailLu[]>;
  /** Un lot d'événements de l'agenda Outlook ; `moi` : l'adresse du titulaire, retirée des invités. */
  lotAgendaMicrosoft(d: { acces: string; depuis: string; jusqua: string; page?: string; moi?: string }): Promise<{ evenements: EvenementLu[]; suivante: string | null }>;
  envoyerOutlook(d: { acces: string; a: string; sujet: string; corps: string; messageId: string; enReponseA?: string; pieces?: PieceJointe[] }): Promise<MailParti>;
  archiverOutlook(d: { acces: string; id: string }): Promise<boolean>;
  etiqueterOutlook(d: { acces: string; id: string; etiquette: string }): Promise<boolean>;
  creerEvenementMicrosoft(d: { acces: string; id: string; titre: string; debut: string; fin: string; avec: string[]; fuseau: string }): Promise<EvenementCree>;
  modifierEvenementMicrosoft(d: { acces: string; id: string; titre?: string; debut?: string; fin?: string; fuseau: string }): Promise<EvenementCree>;
  repondreInvitationMicrosoft(d: { acces: string; id: string; reponse: "accepted" | "declined" | "tentative" }): Promise<EvenementCree>;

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
  envoyerGmail(d: { acces: string; a: string; sujet: string; corps: string; messageId: string; enReponseA?: string; pieces?: PieceJointe[] }): Promise<MailParti>;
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

// ---------- Les entreprises (plan 26.E, E3) : une entrée à part du relais, que seul clone/entreprises relie ----------

/** La marque que la liaison du Worker des entreprises pose dans ses `props` : sans elle, l'entrée refuse tout appel. */
export const MARQUE_ENTREPRISES = "megga-clone-entreprises";

/** Un appel que l'instance a bâti et signé (commun/enveloppe.ts) : le relais l'envoie octet pour octet, à l'adresse de sa liste. */
export interface AppelSigne {
  /** L'empreinte `relais:` de l'entreprise. */
  entreprise: string;
  /** La clé d'entrée chez l'entreprise, envoyée en « Authorization: Bearer ». */
  cle: string;
  enveloppe: string;
  signature: string;
  corps: Uint8Array;
}

/** Un geste annoncé, avec la forme de sa réponse. */
export type GesteAnnonce = OutilTiers & { sortie?: Record<string, unknown> };

/**
 * Pourquoi un appel n'a pas abouti. `liste` : l'entreprise n'a pas d'adresse ou de canal dans la liste du relais ; `enveloppe` : elle ne
 * nomme pas cette adresse, ou l'appel n'a pas la forme attendue ; les autres viennent du serveur joint.
 */
export type RefusSortie = "liste" | "enveloppe" | "redirection" | "injoignable" | "delai" | "acces" | "statut" | "illisible" | "trop_grande" | "demande" | "secret";

export type CanalMeta = "whatsapp" | "instagram";

/** Ce que l'entrée des entreprises expose. Un refus se rend, il ne se lève pas. */
export interface RelaisEntreprisesRpc {
  /** L'adresse que la liste donne à cette entreprise : l'instance signe pour elle. */
  destination(d: { entreprise: string }): Promise<{ adresse: string } | { refus: "liste" }>;
  listerGestes(d: AppelSigne): Promise<{ gestes: GesteAnnonce[] } | { refus: RefusSortie }>;
  /** `contenu` : le `structuredContent` de la réponse, en JSON, 20 000 signes au plus. `erreur` : le geste dit avoir échoué. */
  appelerGeste(d: AppelSigne): Promise<{ contenu: string; erreur: boolean } | { refus: RefusSortie }>;
  /** La route des signaux, à la même adresse (E4). */
  remettreSignal(d: AppelSigne): Promise<{ remis: true } | { refus: RefusSortie }>;
  /** Un envoi à Meta, pour un compte de canal que la liste donne à cette entreprise (E5, E7). Le corps est du JSON. */
  envoyerMeta(d: { entreprise: string; canal: CanalMeta; compte: string; jeton: string; corps: Uint8Array }): Promise<{ statut: number; reponse: string } | { refus: RefusSortie }>;
}
