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

export interface RelaisRpc {
  /** L'adresse de l'écran de consentement de Google, pour un service, avec l'état et le défi PKCE de l'instance. */
  lienGoogle(d: { service: ServiceGoogle; etat: string; defi: string; indice?: string }): Promise<string>;
  /** Le code rendu par Google, échangé contre les jetons (avec le vérificateur PKCE). */
  echangerGoogle(d: { code: string; verificateur: string }): Promise<JetonsGoogle>;
  /** Retirer l'autorisation chez Google (débrancher, tout effacer). Vrai si Google l'a confirmé. */
  revoquerGoogle(jeton: string): Promise<boolean>;
}
