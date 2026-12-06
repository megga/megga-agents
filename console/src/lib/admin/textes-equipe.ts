import type { Droit } from "./droits";
import { TA } from "./textes";

// Les textes de l'écran Équipe de la console (toile Console MEGGA, Equipe.dc.html, 06.12.2026) qui ne sont pas déjà dans
// textes.ts, mot pour mot de la toile. Les noms des droits suivent ceux de la toile (deux diffèrent de textes.ts, qui les garde
// pour les autres écrans).

export const TQ = {
  toutes: "Toutes",
  membre: "Membre",
  invitation: "Invitation",
  aucunResultat: "Aucun résultat",
  invitationExpiree: "Invitation expirée",
  renvoyer: "Renvoyer",
  renvoyerInvitation: "Renvoyer l'invitation",
  /** La double authentification d'un membre, dans le tableau, sa fiche et le filtre. */
  doubles: { application: "Application", cle: "Clé d'accès", codeMail: "Code par e-mail", sans: "Sans" },
  // Les toasts d'après un geste
  estRole: (nom: string, role: string) => `${nom} est ${role}`,
  plusAcces: (nom: string) => `${nom} n'a plus accès à la console`,
  invitationRetiree: "Invitation retirée",
  roleCree: "Rôle créé",
  roleRenomme: "Rôle renommé",
  roleSupprime: "Rôle supprimé",
  nomsDroits: {
    ...TA.nomsDroits,
    "comptes.voir": "Voir les comptes des clients",
    "alertes.regler": "Régler les alertes",
  } satisfies Record<Droit, string>,
};
