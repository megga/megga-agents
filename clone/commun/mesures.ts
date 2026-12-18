// Les mesures des workflows et des gestes (plan 29, lot S9, section 4 « L'observabilité » et section 5) : les listes fermées
// que l'instance, le relais et l'annuaire partagent. Un seul import, sans cycle : le message de la table changée (empreinte.ts).

import { TABLES_CHANGEES } from "./empreinte";

/**
 * L'issue d'un appel de geste, une ligne de journal et une mesure par appel. Les trois premières sont des échecs techniques,
 * les seules que compte l'alerte (ECHECS_TECHNIQUES) ; les autres sont un succès, une attente ou un refus :
 * - ok : l'appel est parti et l'application a répondu ;
 * - propose : l'action attend le « oui » du titulaire, rien n'est parti ;
 * - erreur_application : l'application, ou le service qui la joint, a répondu par une erreur ou une panne ;
 * - delai : parti sans réponse, l'appel a pu se faire ;
 * - hors_forme : une réponse qui n'a pas la forme attendue (la coupe, un filtre, une conversion), jamais lue ;
 * - refus : refusé avant l'application (le sas, une connexion à refaire, un plafond, une entrée invalide) ;
 * - gestes_changes : la correspondance ou la table du relais a changé depuis le lancement ;
 * - droits : hors des droits de l'agent, ou sa spécialité a changé ;
 * - pont : l'appel n'a pas pu être préparé (aucune application branchée, plusieurs, une entrée incomplète).
 */
export const ISSUES_GESTE = ["ok", "propose", "erreur_application", "delai", "hors_forme", "refus", "gestes_changes", "droits", "pont"] as const;
export type IssueGeste = (typeof ISSUES_GESTE)[number];

/** Les échecs techniques : ceux que compte l'alerte. Un refus (sas, gestes_changes, droits) n'en est jamais un. */
export const ECHECS_TECHNIQUES: readonly IssueGeste[] = ["erreur_application", "delai", "hors_forme"];

/** L'alerte à MEGGA : plus de 25 % d'échecs techniques, sur 20 appels au moins, pour une application, un jour, une zone. */
export const SEUIL_ALERTE = { part: 0.25, appels: 20 } as const;

/** Un jour de mesure : minuit UTC, en ms. */
export const JOUR_MS = 86_400_000;
export const jourDe = (t: number): number => Math.floor(t / JOUR_MS) * JOUR_MS;

/** Un identifiant du catalogue tel que les tables de mesures l'acceptent (schema.ts, IDENTIFIANT ; 0007_mesures.sql). */
export const identifiantMesure = (x: unknown, vide = false): x is string =>
  typeof x === "string" && x.length <= 120 && (vide || x.length > 0) && !/[^a-z0-9._:-]/.test(x);

/** La version d'une correspondance (« 20261208_00 ») en entier (2026120800) ; absente ou illisible : 0. */
export function versionMesure(v: unknown): number {
  if (typeof v === "number") return Number.isSafeInteger(v) && v >= 0 ? v : 0;
  if (typeof v !== "string") return 0;
  const n = Number(v.replace(/\D/g, "").slice(0, 15));
  return Number.isSafeInteger(n) ? n : 0;
}

/**
 * Les messages d'erreur d'un appel d'outil tiers qui sont un refus avant l'application (une demande hors de sa forme, une
 * connexion à refaire ou refusée, un accès que le compte n'a pas, une application ou un outil inconnus, une adresse refusée) :
 * ceux que le relais lève (relais/src) et celui de l'instance pour un serveur à rebrancher. Une seule liste, lue par les deux
 * journaux (issueDuMessage), pour qu'un même appel y soit classé pareil.
 */
export const MESSAGES_REFUS: readonly string[] = [
  "demande invalide", "serveur d'outils : à rebrancher", "serveur d'outils : connexion refusée", "serveur d'outils : accès refusé",
  "serveur d'outils : accès interdit", "serveur d'outils : redirection refusée", "adresse du serveur invalide", "application inconnue",
  "outil tiers inconnu", "service inconnu", "application : fermée", "application : connexion à refaire", "application : connexion refusée",
  "application : connexion non prise en charge", "application : accès refusé", "application : compte étranger", "application : compte introuvable",
  "adresse adoptée refusée", "accord indisponible",
  // Une demande du titulaire que l'agenda ou la boîte refusent, et un état de connexion qui ne correspond pas. Les codes de
  // connexion refusés et les accès refusés par Google ou Microsoft restent hors d'ici : ils couvrent aussi une panne chez eux
  // (un 5xx, un quota) ou un secret faux chez MEGGA, et comptent comme pannes.
  "demande refusée : vous organisez cet événement", "demande refusée : le titulaire n'est pas invité", "demande refusée : l'événement est organisé par un autre",
  "demande refusée : étiquette du système", "état ou défi invalide",
];
/** Les messages d'une réponse reçue qui n'a pas la forme attendue : jamais lue. */
export const MESSAGES_HORS_FORME: readonly string[] = [
  "application : réponse hors de sa forme", "application : réponse non coupée", "réponse du serveur trop grande", "réponse du serveur illisible",
];
/**
 * Le message du relais quand il lui manque un secret ou une liaison (la voie du fournisseur de connexions, applications.ts) : une panne de
 * MEGGA, hors des refus, donc comptée par l'alerte. Il ne correspond à aucun genre de refus de la console (clone-cle.ts) : le
 * titulaire y lit le même avis qu'avant, celui d'un service indisponible.
 */
export const NON_CONFIGURE = "application : service non configuré";


/**
 * L'issue d'un appel d'outil tiers d'après le message de son erreur : un délai (« incertain… »), la table changée, une réponse
 * hors de sa forme, un refus de la liste ; null pour tout autre message (une panne, à classer par l'appelant).
 */
export function issueDuMessage(message: string): IssueGeste | null {
  if (message.startsWith("incertain")) return "delai";
  if (message === TABLES_CHANGEES) return "gestes_changes";
  if (MESSAGES_HORS_FORME.includes(message)) return "hors_forme";
  if (MESSAGES_REFUS.includes(message)) return "refus";
  return null;
}

/** Un nom d'outil pour une ligne de journal du relais : tel quel s'il n'a que des signes sûrs, sinon null. */
export const outilJournal = (x: unknown): string | null => (typeof x === "string" && /^[A-Za-z0-9_.:-]{1,100}$/.test(x) ? x : null);

/**
 * Les motifs d'une clôture de workflow, une liste fermée (src/titulaire/workflows.ts) : ceux de ses échecs (Echec), de ses
 * abandons (arret, Abandon) et de ses fins déclarées (Fin). Un motif hors de la liste n'entre dans aucune mesure ('' à sa place).
 */
export const MOTIFS_WORKFLOW = [
  // Les échecs d'une étape.
  "adresse", "adresse_titulaire", "calcul", "chemin_absent", "commentaire_commande", "commentaire_mention", "commentaire_reference",
  "contenu_efface", "contenu_recu", "corps_absent", "creneau_pris", "devises", "droits", "entree_effacee", "filtre", "gestes_changes", "graphe_change", "identite",
  "liste_trop_longue", "micros", "montant", "pieces_invalides", "pieces_recues", "pieces_sans_outil", "pont_aucune",
  "pont_choix_invalide", "pont_choix_recu", "pont_date", "pont_entree", "pont_lus_lecture", "pont_non_connectee",
  "pont_outil_absent", "pont_plusieurs", "pont_sensible", "reponse_refusee", "sans_correspondance", "specialite_changee",
  // Les abandons : le clone arrêté (reprise.arret, Abandon), le titulaire qui l'arrête, une pause trop longue, un retour à un
  // instant donné ; et l'échec d'un workflow perdu en pleine étape.
  "coupure", "pause", "attente", "jour", "abonnement", "credits", "arret", "pause_max", "restauration", "perdu",
  // Les fins déclarées d'une rédaction (ARRETS_REDACTION).
  "ne_pas_envoyer",
] as const;
export type MotifWorkflow = (typeof MOTIFS_WORKFLOW)[number];
export const motifWorkflow = (x: unknown): MotifWorkflow | "" => (typeof x === "string" && (MOTIFS_WORKFLOW as readonly string[]).includes(x) ? (x as MotifWorkflow) : "");
