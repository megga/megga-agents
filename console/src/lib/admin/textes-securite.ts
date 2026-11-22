// La double authentification de Mon compte (lot C1.4c), proposée aux entreprises, jamais imposée. À part de textes.ts, déjà
// long ; relus avec le spécialiste des textes à la fin des lots. Français, courts, sans phrase d'aide.

export const TS = {
  titre: "Double authentification",
  activer: "Activer",
  activerConfirmer: "Activer la double authentification ?",
  retirer: "Retirer",
  retirerConfirmer: "Retirer la double authentification ?",
  motDePasse: "Votre mot de passe",
  cle: "Clé",
  code: "Code à 6 chiffres",
  verifier: "Vérifier",
  annuler: "Annuler",
  codesSecours: "Codes de secours",
  codesNotes: "J'ai noté mes codes",
  codesNotesConfirmer: "Avez-vous noté vos codes de secours ?",
  activee: "Double authentification activée.",
  // Le geste de l'admin sur un compte (Comptes) : pour qui a perdu son application et ses codes de secours.
  retirerPour: (nom: string) => `Retirer la double authentification de ${nom} ?`,
  effetRetirerPour: "Sa clé et ses codes de secours ne valent plus. Ses sessions se ferment.",
  retirerDoubleAuthentification: "Retirer la double authentification",
  retiree: "Double authentification retirée.",
  erreurMotDePasse: "Mot de passe incorrect.",
  erreurCode: "Code incorrect.",
} as const;
