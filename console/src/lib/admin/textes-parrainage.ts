// Les textes du parrainage dans l'admin (docs/parrainage.md) : l'onglet Parrainage de Payants (les entreprises) et celui des
// Clones, la création d'un client ; à part de textes.ts, déjà long. Mêmes règles : français, courts, ni point médian, ni tiret
// long ou demi-cadratin, espace insécable avant « ? : ! ; » (test : textes.test.ts).

export const TP = {
  parrainage: "Parrainage",
  titulaires: "Titulaires",
  // Le réglage de l'atelier
  reglage: "Réglage",
  actif: "Parrainage ouvert",
  reglageQuestion: "Enregistrer le réglage du parrainage ?",
  reglageEnregistre: "Réglage enregistré.",
  reglageInvalide: "Réglage invalide : des nombres entiers, au plus 10 000 conversations et 1 000 parrainages.",
  oui: "Oui",
  non: "Non",
  // Les totaux
  totaux: {
    codes: "Codes",
    inscrits: "Inscrits",
    recompenses: "Récompensés",
    plafond: "Au plafond",
    refuses: "Refusés",
    credits_donnes: "Crédits donnés",
    conversations_donnees: "Conversations données",
  } as Record<string, string>,
  // La liste
  filleul: "Filleul",
  parrain: "Parrain",
  etat: "État",
  code: "Code",
  geste: "Geste",
  inscritLe: "Inscrit le",
  vide: "Aucun parrainage.",
  etats: { inscrit: "Inscrit", recompense: "Récompensé", plafond: "Plafond atteint", refuse: "Refusé" } as Record<string, string>,
  motifs: { meme_client: "même client Stripe", megga: "par MEGGA" } as Record<string, string>,
  etatInconnu: "Inconnu",
  refuser: "Refuser",
  refuserTitre: "Refuser ce parrainage ?",
  // Le code d'un client ou d'un titulaire
  codeDe: "Le code d'un parrain",
  client: "Client",
  choisirClient: "Choisir un client",
  identifiantTitulaire: "Identifiant d'un titulaire",
  suspendre: "Suspendre le code",
  suspendreTitre: "Suspendre ce code ?",
  retablir: "Rétablir le code",
  retablirTitre: "Rétablir ce code ?",
  codeSuspendu: "Code suspendu",
  codeActif: "Code actif",
  codeSuspenduFait: "Code suspendu.",
  codeRetabliFait: "Code rétabli.",
  suspenduInvalide: "Requête invalide : suspendu doit valoir vrai ou faux.",
  // La création d'un client
  codeParrainage: "Code de parrainage",
  codeInvalide: "Un code de parrainage a 8 caractères, sans I, L, O, 0 ni 1.",
  parrainageRattache: "Parrainage enregistré : le client a son parrain.",
  parrainageIgnore: "Code de parrainage ignoré (inconnu, changé ou suspendu) : le client est créé sans parrain.",
} as const;
