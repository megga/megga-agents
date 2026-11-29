import { T } from "@/lib/textes";

// Le code d'une erreur de connexion en une phrase de T : celui que Better Auth rend au formulaire, ou celui de ?error= au retour
// de Google, Microsoft ou Apple (errorCallbackURL). Le texte reçu n'est jamais montré tel quel : un code inconnu donne la phrase
// générale. À part du composant client (connexion.tsx) pour que la page, côté serveur, puisse l'appeler aussi.

export function messageErreur(code: unknown): string {
  if (typeof code !== "string" || !code) return T.erreurGenerale;
  if (code === "INVALID_EMAIL_OR_PASSWORD" || code === "INVALID_EMAIL" || code === "INVALID_PASSWORD") return T.erreurIdentifiants;
  if (code.startsWith("USER_ALREADY_EXISTS")) return T.erreurDejaInscrit;
  if (code === "PASSWORD_TOO_SHORT") return T.erreurMotDePasse;
  if (code === "BANNED_USER") return T.compteSuspendu;
  // Un compte à double authentification (ou de clone) refusé au retour de Google ou Microsoft (auth.ts).
  if (code === "MOT_DE_PASSE_ET_CODE") return T.connexionParMotDePasse;
  // L'inscription sur invitation : par courriel (auth.ts), ou au retour d'un fournisseur sans inscription demandée.
  if (code === "INSCRIPTION_SUR_INVITATION" || code === "signup_disabled") return T.inscriptionSurInvitation;
  // Microsoft ou Apple sur une adresse qui a déjà un compte (lib/fournisseurs.ts) ; l'équipe de MEGGA par un fournisseur.
  if (code === "account_not_linked") return T.adresseDejaInscrite;
  if (code === "connexion_equipe") return T.connexionParMotDePasse;
  return T.erreurGenerale;
}

/** Une connexion annulée chez le fournisseur (Google, Microsoft : access_denied ; Apple : user_cancelled_authorize) : rien à dire. */
export const estAnnulation = (code: unknown) => code === "access_denied" || code === "user_cancelled_authorize";
