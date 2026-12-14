// Les textes de la Vue d'ensemble et de Santé (toile Console MEGGA, Vue.dc.html et Sante.dc.html, 06.12.2026), repris mot pour
// mot de la toile ; ceux que la toile n'a pas, tirés d'elle ou du code de l'atelier, sont marqués « nouveau » pour Julien.
// Règles de textes.ts : ni point médian, ni tiret long ; espace insécable avant « ? : ! ; » et après « « ».

const NOMBRE = new Intl.NumberFormat("fr-CH");
const UNE_DECIMALE = new Intl.NumberFormat("fr-CH", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Une durée en minutes et secondes, comme la toile (« 4 min 20 s », « 46 min », « 12 s ») ; au-delà d'une heure, en heures. */
export function duree(secondes: number): string {
  const s = Math.max(0, Math.round(secondes));
  if (s < 60) return `${s} s`;
  if (s < 3600) {
    const m = Math.floor(s / 60);
    const r = s % 60;
    return r ? `${m} min ${r} s` : `${m} min`;
  }
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return m ? `${h} h ${m} min` : `${h} h`;
}

export const TV = {
  // La Vue d'ensemble
  qui: "Qui",
  periode: "Période",
  aujourdhui: "Aujourd'hui",
  maintenant: "Maintenant",
  conversations: "Conversations",
  personnes: "Personnes",
  echecs: "Échecs",
  reponse: "Réponse",
  vocaux: "Vocaux",
  outilsAppeles: "Outils les plus appelés",
  appels: "Appels",
  pays: "Pays",
  clients: "Clients",
  /** Les pays de moins de 5 titulaires, que la porte regroupe (repris de l'écran Clones). */
  autres: "Autres",
  toutVoir: "Tout voir",
  /** La variation des personnes par jour sur la période d'avant (« 14 % »). */
  variation: (pourcent: number) => `${NOMBRE.format(Math.abs(pourcent))} %`,
  /** nouveau : pour un lecteur d'écran, le sens de la variation que l'icône montre. */
  hausse: "En hausse",
  baisse: "En baisse",
  /** Une valeur à une décimale (la réponse moyenne, « 1,2 »), comme la toile. */
  uneDecimale: (n: number) => UNE_DECIMALE.format(n),
  casLents: (s: number) => `Cas lents ${UNE_DECIMALE.format(s)} s`,
  tauxDesTours: (pourcent: number) => `${UNE_DECIMALE.format(pourcent)} % des tours`,

  // « Tout voir » : la liste entière, avec sa recherche
  outilsAppelesTitre: "Outils appelés",
  paysDesClients: "Pays des clients",
  outil: "Outil",
  outils: "Outils",
  chercherOutil: "Chercher un outil",
  chercherPays: "Chercher un pays",
  chercher: "Chercher",
  aucunResultat: "Aucun résultat",
  retourVue: "Retour à la vue d'ensemble",

  // Santé
  sante: "Santé",
  reglesAlertes: "Règles des alertes",
  pointsARegarder: (n: number) => (n === 0 ? "Tout fonctionne" : n === 1 ? "1 point à regarder" : `${NOMBRE.format(n)} points à regarder`),
  briques: { atelier: "Atelier", entreprises: "Entreprises", sauvegardes: "Sauvegardes" },
  fonctionne: "Fonctionne",
  gravites: { panne: "En panne", souci: "Dégradé", ecart: "Écart de version", silence: "Silencieux" },
  /** Le nombre de points d'une brique, à côté de son état ; la toile les sépare d'un point médian, que les textes n'écrivent pas. */
  nombrePoints: (n: number) => NOMBRE.format(n),
  rienARegarder: "Rien à regarder",
  voirAutres: (n: number) => `Voir les ${NOMBRE.format(n)} autres`,
  reduire: "Réduire",
  types: { entreprise: "Entreprise", brique: "Brique", sauvegarde: "Sauvegarde" },
  /** La cause d'un point et depuis quand (« Pannes du conteneur depuis 14:05 »). */
  depuis: (cause: string, quand: string) => `${cause} depuis ${quand}`,
  hier: "Hier",
  dejaFait: "Déjà fait",
  ensuite: "Ensuite",
  ouvrirDossier: "Ouvrir le dossier",
  voirJournal: "Voir le Journal",
  mettreEnPauseRegle: "Mettre la règle en pause",
  mettreEnPause: "Mettre en pause",
  confirmerPause: (nom: string) => `Mettre la règle en pause : ${nom} ?`,
  reglePause: "Règle en pause",
  annuler: "Annuler",

  // Les soldes des fournisseurs (toile, Sante.dc.html, bloc Soldes), mot pour mot. Aucun autre texte : l'état d'un solde se dit
  // par un seul mot, et un solde pas encore estimé n'en dit aucun.
  soldes: {
    titre: "Soldes",
    noms: { telnyx: "Telnyx", elevenlabs: "ElevenLabs", google: "Google" },
    unites: { USD: "USD", caracteres: "caractères" },
    /** Pas de solde lisible : le tiret court des valeurs inconnues (le demi-cadratin de la toile n'est écrit nulle part dans le code). */
    inconnu: "-",
    /** Un solde en caractères : en millions dès un million (la toile : « 21,8 M », l'espace insécable devant le M), en entier au-dessous, où « 0,0 M » ne dit rien. */
    millions: (n: number) => (n < 1_000_000 ? NOMBRE.format(Math.round(n)) : `${UNE_DECIMALE.format(n / 1_000_000)}\u00a0M`),
    /** Un jour court (« 4 janv. »). */
    remiseAZero: (jour: string) => `Remise à zéro le ${jour}`,
    estime: "Estimé",
    etats: { bas: "Bas", vide: "Vide", indisponible: "Indisponible" },
    saisirRecharge: "Saisir une recharge",
    rechargeTitre: "Recharge Google",
    montant: "Montant",
    date: "Date",
    modeleDate: "JJ.MM.AAAA",
    enregistrer: "Enregistrer",
    rechargeEnregistree: "Recharge enregistrée.",
  },

  // Les points des entreprises (relevé chiffré et alertes envoyées de l'atelier)
  pannesDuConteneur: "Pannes du conteneur",
  /** nouveau, d'après la toile (« 3 pannes du conteneur en cours, seuil 1. ») quand aucune règle ne la suit. */
  pannesEnCours: (n: number) => (n === 1 ? "1 panne du conteneur en cours." : `${NOMBRE.format(n)} pannes du conteneur en cours.`),
  /** nouveau, d'après la toile (« Aucun relevé depuis 46 min ») : la cause d'un agent silencieux, puis sa phrase. */
  aucunReleve: "Aucun relevé",
  aucunReleveDepuis: (d: string) => `Aucun relevé depuis ${d}.`,
  /** La phrase de l'atelier (atelier/routes_suivi.py) pour un écart de version. */
  ecartVersions: (annuaire: number | null, atelier: number | null) =>
    annuaire == null ? `L'atelier sert la version ${atelier ?? "?"}` : `L'annuaire sert la version ${annuaire}, l'atelier la ${atelier ?? "?"}`,
  /** Le détail d'une règle franchie, comme l'atelier l'écrit dans l'alerte (atelier/alertes.py, message). */
  detailRegle: (libelle: string, valeur: string, seuil: string | null) => `${libelle} : ${valeur}${seuil ? `, seuil ${seuil}` : ""}.`,
  regleFranchie: "Règle franchie",
  /** La valeur d'une mesure absente, comme l'atelier l'écrit (atelier/alertes.py, nombre). */
  sansDonnees: "sans données",
  /** « Alerte envoyée par e-mail et sur Slack », « Avertissement envoyé sur Slack » (toile) ; web : nouveau. */
  envoye: (avertissement: boolean, moyens: string[]) =>
    `${avertissement ? "Avertissement envoyé" : "Alerte envoyée"}${moyens.length ? " " + moyens.join(" et ") : ""}`,
  moyens: { courriel: "par e-mail", slack: "sur Slack", web: "par webhook" } as Record<string, string>,
  rappelSiRien: "Rappel si rien ne change",
  auRetour: "Au retour",
  messageRetabli: "Message « Rétabli »",
  aSeuil: (seuil: string) => `À ${seuil}`,
  avertissementDevientAlerte: "L'avertissement devient une alerte",

  // Les briques de MEGGA
  neRepondPlus: "Ne répond plus",
  /** nouveau, d'après la toile (« L'atelier ne répond plus depuis 13:54, il y a 18 min. ») : l'instant de la panne n'est pas su. */
  atelierNeRepondPlus: "L'atelier ne répond plus.",
  console: "Console",
  recopieEnRetard: (d: string) => `Recopie en retard de ${d}`,
  ecartRecopie: (d: string, seuil: string) => `Écart de recopie de ${d}, alerte au-delà de ${seuil}.`,
  ecartReleve: "Écart relevé",
  /** nouveau : la recopie de la base de la console ne se lit pas (la socket de Litestream ne répond pas). */
  recopieIllisible: "Recopie illisible",
};
