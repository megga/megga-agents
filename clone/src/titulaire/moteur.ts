// Le moteur du clone : la boucle de l'agent (une tâche, plusieurs tours avec la passerelle), et la décision
// d'autonomie avant chaque outil qui n'est pas une lecture.

import type { Bloc, Exemptes, Gamme, Message, Niveau } from "../../commun/modele";
import { type Offre, OFFRES, POIDS } from "../../commun/offres";
import { alerter, attente, attenteAvantTache, type Attente, creditsManquants, payerUsage, TEXTES_ATTENTE } from "./abonnement";
import { repos } from "./agents";
import { annulerEnvois, arretee, noterArret } from "./arret";
import { decider, type RegleDure } from "./autonomie";
import { CHERCHER_CONVERSATION, FIL_RECENT } from "./conversations";
import { CHERCHER_DOCUMENTS, verifierPieces } from "./documents";
import { ecritureBoite } from "./comptes";
import { faire } from "./faire";
import { FIL_JOURS } from "./lectures";
import { boiteConnue, figer, lier, oublierNeuves, viser } from "./mains";
import { provisoires } from "./regles";
import { controler, RAISONS } from "./coherence";
import { chiffrerControle, verdict } from "./controle";
import { hoteEcrit, liensInconnus } from "./bornes";
import { champsDuMail, rappelDesChamps } from "./champs";
import type { Magasin } from "./magasin";
import { type DefOutil, genreDe, pourModele } from "./outils";
import { type Extrait, adresseDuSite, aEnvoyer, issueDAppel, BORNES_OUTILS, cellulesJointes, champsHorsType, CHERCHER, chercherOutils, chercheur, choixDe, controleDe, depotDe, destinatairesCle, ecritureDuSas, ecritureLueDuSas, estParti, estTiers, filtre as filtreTiers, horsDemande, anciensNoms, nomBrutVu, OUVRIR, ouvrir, outilsDe, outilTiers, poserProvenance, PROPOSER, proposeur, RefusTiers, ReponseRefusee, resultatTiers, sAdresse, TablesChangees, texteArguments, utilisable, VERSION_NOMS_TIERS } from "./tiers";
import { adressesDestinataires } from "../../commun/expediteur";
import { enForme } from "../../commun/formes-unicode";
import { type LienDonne, lienDonneValide } from "../../commun/identifiants";
import { sansFournisseur } from "../../commun/fournisseur";
import { type IssueGeste, MESSAGES_HORS_FORME } from "../../commun/mesures";
import { valeurJson } from "../../relais/src/borne";
import { neutraliserMegga } from "./neutraliser";
import { depuisEtat, type NomsFiges, type NomsVus, pairesPour, relever, versEtat } from "./noms-vus";
import { DEMANDER_CHOIX, OUTIL_CHOIX, type Question, valider as validerChoix } from "./question";
import { dejaProposees, proposables, proposer as proposerPhotos } from "./photos";
import { outilRoutine, PROPOSER_ROUTINE, proposer as proposerRoutine } from "./routines-proposees";
import { CONTENU_RECU, etape, ETAPES_MAX } from "./trace";
import { noterService, serviceDuDomaine, servicesDeDepart } from "./utilisation";

export const TOURS_MAX = 8;
/** La profondeur d'une délégation au plus (lot B, delegation.ts) : le clone est à 0 ; une tâche ne confie que sous elle. */
export const PROFONDEUR_MAX = 2;
/** La raison d'une action qui suit un contenu lu (un mail, l'agenda, la réponse d'un outil tiers). */
const APRES_CONTENU = "Après un contenu reçu : cela attend votre accord.";
/** Un mail avec des pièces jointes (sous-lot W4) : toujours proposé. Brouillon, à écrire par Julien ; le workflow le reprend. */
export const RAISON_PIECES = "Des pièces jointes partiraient : cela attend votre accord.";
/** Une écriture menée par un agent du titulaire (lot A3.1) : toujours proposée. Brouillon, à écrire par Julien. */
const RAISON_AGENT = "Un agent attend toujours votre accord.";
/** L'agent qui mène cette tâche (sa ligne le garde, celle d'une délégation ou d'un workflow aussi) ; 1 : le clone. */
const agentDe = (m: Magasin, tache: string): number => m.sql<{ agent: number | null }>("SELECT agent FROM taches WHERE id = ?", tache)[0]?.agent ?? 1;
/**
 * Une lecture dont le pont a extrait l'identifiant d'une adresse Google (bloc G), que le sas propose : la paire n'est pas gardée
 * dans la proposition (aucun champ d'état), un « oui » ne l'enverrait jamais (tiers.ts, entreeExtraite). Rien n'est proposé,
 * l'étape échoue (src/titulaire/workflows.ts). Interne, jamais montrée au titulaire.
 */
export const EXTRAIT_PROPOSE = "adresse Google : lecture à proposer";
const VALIDITE_PROPOSITION_MS = 48 * 3600 * 1000;
/** Les lectures qui rendent un contenu écrit par d'autres : après elles, une action proposée n'est jamais validable en lot. */
export const LECTURES_EXTERNES = new Set(["chercher_mails", "lire_mail", "voir_agenda"]);

/**
 * Le fil redonné à une tâche (lectures.ts, conversation) porte-t-il un contenu lu auparavant ? La réponse d'une tâche qui a lu
 * un mail, un document ou un outil tiers y revient sous la plume de l'agent, sans marque : les étapes de cette tâche le disent
 * (trace.ts). Une pièce jointe, une tâche effacée, d'une autre origine ou aux étapes coupées : oui, dans le doute. Un échange
 * sans tâche (l'accueil) : non.
 */
function filALu(m: Magasin, tache: string): boolean {
  const t = m.sql<{ trace: string | null; cree_le: number }>("SELECT trace, cree_le FROM taches WHERE id = ?", tache)[0];
  if (!t) return true;
  const depart = t.trace ?? tache;
  const debut = m.sql<{ cree_le: number }>("SELECT cree_le FROM taches WHERE id = ?", depart)[0]?.cree_le ?? t.cree_le;
  for (const agent of new Set([agentDe(m, tache), agentDe(m, depart)])) {
    let avant = 0;
    for (const e of m.sql<{ tache: string | null; pieces: string | null; le: number }>(
      "SELECT tache, pieces, le FROM echanges WHERE agent = ? AND fil = 1 AND cherche = 1 AND le > ? ORDER BY id DESC", agent, debut - FIL_JOURS * 86_400_000,
    )) {
      if (avant === FIL_RECENT) break;
      const x = e.tache ? m.sql<{ origine: string; trace: string | null }>("SELECT origine, trace FROM taches WHERE id = ?", e.tache)[0] : undefined;
      const trace = x?.trace ?? e.tache;
      if (trace === depart) continue;
      if (e.le <= debut) avant++;
      if (e.pieces || (e.tache && x?.origine !== "titulaire")) return true;
      if (!trace) continue;
      const etapes = m.sql<{ genre: string; nom: string | null; decision: string | null }>("SELECT genre, nom, decision FROM etapes WHERE trace = ?", trace);
      if (etapes.length >= ETAPES_MAX || etapes.some((s) => s.genre === "outil" && etapeLue(s.nom ?? "", s.decision))) return true;
    }
  }
  return false;
}
/** Une étape qui a rendu un contenu de l'extérieur : une lecture de MEGGA, un outil tiers (« service:genre », nomEtape) ou CONTENU_RECU. */
const etapeLue = (nom: string, decision: string | null) =>
  nom.includes(":") ? decision !== "observer" && (decision !== "proposer" || nom.endsWith(":lire")) : decision === "lu" && (LECTURES_EXTERNES.has(nom) || nom === CHERCHER_DOCUMENTS || nom === CHERCHER_CONVERSATION);

export interface ActionMenee {
  outil: string;
  decision: "agir" | "proposer" | "observer" | "refuser" | "lu";
  raison?: string;
  aValider?: number;
  /** L'agent qui l'a menée, quand le clone la lui a confiée (lot B). */
  agent?: number;
}

/** Ce qu'une tâche a lu d'écrit par d'autres (un mail, l'agenda, la réponse d'un outil tiers). */
export interface Lu {
  aLu: boolean;
  aLuTiers: boolean;
  /** Un document du titulaire lu (lot D) : un contenu reçu ; la question à choix n'est plus offerte (lot G). */
  aLuDocuments?: boolean;
  /**
   * Une pièce jointe au message du titulaire (lot H, pieces.ts) : un contenu reçu comme un document lu, pour les décisions
   * (une action qui suit attend l'accord, ni délégation, ni mémoire, ni question à choix). Le fil de la tâche reste gardé :
   * le texte de la pièce y vit, chiffré, et une reprise le retrouve. De même la réponse d'un agent que le titulaire transmet
   * dans son message (commun/transmis.ts) : jointe à ses mots, écrite par un modèle qui a pu lire des contenus d'autres.
   */
  aLuPieces?: boolean;
  /**
   * Un passé de la conversation retrouvé (conversations.ts) : un contenu reçu pour les décisions, comme une pièce jointe. Le
   * fil de la tâche reste gardé : le texte retrouvé est déjà gardé, chiffré, dans la conversation.
   */
  aLuPasse?: boolean;
  /** Un appel parti vers un outil tiers, puis échoué : les appels tiers qui suivent, ceux d'un workflow compris, attendent l'accord. */
  partiTiers?: boolean;
}

/**
 * L'outil qui confie une demande à un agent, et ce qui l'exécute (lot B, delegation.ts) ; de même, l'outil qui lance un
 * workflow d'un spécialiste (sous-lot W1, workflows.ts). `tour` : le tour du modèle où l'appel a été fait.
 */
export interface Delegation {
  outil: DefOutil;
  executer: (
    appel: Extract<Bloc, { type: "outil" }>,
    parent: Tache & { id: string },
    lu: Lu,
    route?: string,
    tour?: number,
  ) => Promise<{ contenu: string; erreur?: boolean; actions: ActionMenee[]; lu: Lu; route?: string }>;
}

/**
 * Un outil propre à l'agent de la tâche (lot D, ses documents, documents.ts) : son agent fixé à la construction, jamais lu de
 * l'entrée du modèle ; hors de la liste des outils du clone (une délégation le garde, delegation.ts). Il reçoit l'identifiant
 * de la tâche. `lu` : un contenu a été lu ; `maison` : il garde la suite de la tâche sur les modèles maison.
 */
export interface Propre {
  outil: DefOutil;
  executer: (appel: Extract<Bloc, { type: "outil" }>, tache: string) => Promise<{ contenu: string; erreur?: boolean; action: ActionMenee; lu?: boolean; maison?: boolean }>;
}

export interface ResultatTache {
  reponse: string;
  actions: ActionMenee[];
  route?: string;
  credits: number;
  /** La tâche n'a pas abouti (clone coupé, plafond, panne, refus) : sa réponse est un message d'état, pas un résultat. */
  echec?: true;
  /** Le clone attend (lot 3 de l'audit) : un abonnement, un paiement, ou ses crédits. */
  attente?: Attente;
  /** La jauge du mois ne couvre pas le poids de la tâche : refusée avant tout appel (jamais une panne). */
  sansCredits?: true;
  /** Ce que la tâche a lu d'écrit par d'autres : la tâche qui l'a confiée en hérite (lot B). */
  lu?: Lu;
  /** Une borne a arrêté la tâche : ses tours, sa dépense, le plafond du jour. */
  coupure?: "tours" | "budget" | "jour";
  /** L'état de la boucle à la fin (lot C, reprise.ts) : ce qu'une reprise remet en place. */
  etat?: EtatBoucle;
  /** Le titulaire a arrêté la demande (lot G, arret.ts) : la réponse est vide, rien ne reprendra. */
  arretee?: true;
  /** Le modèle a posé une question à choix (lot G, question.ts) : l'appel à qui répondre, et les autres appels du tour, pas faits. */
  question?: Question & { appel: string; autres: string[] };
}

/**
 * Ce qu'une reprise remet en place (lot C, reprise.ts) : les tours et la dépense faits, les services ouverts, la route maison,
 * les recherches dans la conversation déjà faites (conversations.ts, deux par demande au plus), et les outils trouvés par
 * CHERCHER dans un grand service (sous-lot 26.2), par leur nom.
 */
export interface EtatBoucle {
  tours: number;
  depense: number;
  ouverts: string[];
  maison: boolean;
  recherches?: number;
  trouves?: string[];
  /** Les noms lus avec leurs identifiants dans les lectures tierces de la tâche (sous-lot 26.6, noms-vus.ts). */
  vus?: NomsFiges;
  /** La version des noms d'outils tiers de `trouves` (tiers.VERSION_NOMS_TIERS) ; absente, les noms d'avant W7. */
  noms?: number;
}

export type Origine = "titulaire" | "mission" | "contenu";

/** Ce qui a provoqué une tâche, pour la file « À valider » et le journal (C4.1) : la demande du titulaire, un mail reçu, une mission. */
export type Cause = { genre: "demande"; texte: string } | { genre: "mail"; ref: number } | { genre: "mission"; ref: number } | { genre: "routine"; relais?: number };

/** Pourquoi une action attend l'accord du titulaire. Seul « reglage » (il a choisi « proposer ») peut se valider en lot. */
export type Motif = "reglage" | "contenu" | "inconnu" | "engagement" | "premiere" | "tiers" | "regle" | "lien" | "coherence" | "routine" | "pieces";

export interface Tache {
  id?: string;
  origine: Origine;
  gamme: Gamme;
  cout: number;
  systeme: string;
  /** Le dossier du tour (lot C3.3), après les consignes stables. */
  variable?: string;
  /** Ce qui ne compte pas pour la classe, vérifié par la passerelle (commun/modele.ts, Exemptes). */
  exemptes?: Exemptes;
  outils: DefOutil[];
  nouveaux: Message[];
  /** Ce qui précède la demande (le fil récent) : donné au modèle au premier tour seulement, jamais compté comme la demande. */
  contexte?: string;
  /** « strict » : cette tâche reste sur les modèles maison, quel que soit le niveau du titulaire (l'écart dû au sas, C3.6). */
  niveau?: Niveau;
  /** Ce qui l'a provoquée ; pour une demande du titulaire, son texte par défaut. */
  cause?: Cause;
  /**
   * La consigne d'une routine, quand le titulaire l'a écrite lui-même : une adresse ou un lien qu'elle porte n'est pas
   * signalé sur la carte « À valider ». Elle ne change rien à la décision, ni au motif.
   */
  consigne?: string;
  /** Un texte dans le style du titulaire (un brouillon) : la passerelle le confie d'emblée au palier standard (C4.4). */
  style?: boolean;
  /** Les services branchés (lot C4.6) : offerts par un seul outil qui les ouvre, leurs outils chargés à la demande. */
  tiers?: boolean;
  /** La réponse s'affiche dans l'app, où une carte peut proposer de connecter une application (jamais sur WhatsApp). */
  cartes?: boolean;
  /** Les applications pour lesquelles la tâche travaille d'emblée (un brouillon : la boîte de son mail), pour la page Utilisation. */
  services?: string[];
  /** L'agent qui mène la tâche (lot A du multi-agents, agents.ts) ; absent : le premier, le clone. */
  agent?: number;
  /**
   * Un agent du catalogue (sous-lot 26.3, agents.ts) : l'ouvreur et la carte restreints aux applications de ses familles, et
   * les services dont il peut appeler les outils ; avec `lecture`, leurs lectures seulement (sa liste n'a que des lectures).
   * Absent : tous ceux du clone.
   */
  lien?: { ouvreur: DefOutil | null; proposeur: DefOutil | null; permis: (service: string) => boolean; lecture?: boolean };
  /** Confier à un agent (lot B), offert seulement sous PROFONDEUR_MAX. */
  delegation?: Delegation;
  /** Lancer un workflow de son spécialiste (sous-lot W1, workflows.ts) : jamais offert à une tâche née d'un contenu reçu. */
  workflow?: Delegation;
  /** 0 ou absent : le clone ; 1 : une tâche qu'il a confiée. */
  profondeur?: number;
  /** Les tours au plus ; absent : TOURS_MAX. */
  toursMax?: number;
  /**
   * La dépense de la tâche au plus, en micro-dollars, borne souple : lue avant chaque tour, d'après les tours déjà faits ; le
   * tour qui la franchit va jusqu'au bout. Absent : aucune autre borne que le plafond du jour.
   */
  budget?: number;
  /** Les mots du titulaire, pour les contrôles (destinataires, liens, données vers un outil tiers) ; absent : `nouveaux`. */
  demande?: Message[];
  /** Ce que la tâche qui l'a confiée avait déjà lu : ses actions attendent l'accord comme les siennes. */
  dejaLu?: Lu;
  /** Une tâche menée sans le titulaire (une routine, lot E) : toute action autre qu'une lecture interne est proposée (une lecture chez un outil tiers aussi), avec cette raison. */
  proposer?: string;
  /** Les outils propres à son agent (lot D, ses documents). */
  propres?: Propre[];
  /** La tâche qui l'a confiée, et la tâche de départ de la demande (lot C, trace.ts) ; absentes : elle est la tâche de départ. */
  parent?: string;
  trace?: string;
  /** Une tâche reprise (lot C, reprise.ts) : sa boucle repart de cet état, sans compter une tâche de plus. */
  reprise?: EtatBoucle;
  /** La même tâche d'un message à l'autre (l'agent d'accueil) : son fil est gardé pour le message suivant. */
  suivie?: true;
  /** Une délégation faite pendant une reprise (lot C) : pas une tâche de plus au compteur. */
  gratuite?: boolean;
  /**
   * La question à choix (lot G, question.ts), à la profondeur 0 seulement : `permis`, le modèle peut la poser (le titulaire est
   * là, une reprise reste possible) ; `garder`, l'outil reste dans la liste même sans être permis (le fil d'une question
   * reprise l'appelle).
   */
  choix?: { permis: boolean; garder?: boolean };
  /**
   * Proposer une routine (la routine dite, routines-proposees.ts), à la profondeur 0, dans l'app, à la demande du titulaire
   * seulement : `conversation`, l'agent de l'échange ; `agents`, ceux qui peuvent la mener (le clone et ses agents, ou l'agent
   * de la conversation seul).
   */
  routine?: { conversation: number; agents: number[] };
  /** Une demande du titulaire à son agent (lot M1 de la barre) : ce que valait la pause de l'agent quand elle a été reçue. */
  reception?: Reception;
}

/**
 * Un message reçu pour un agent (instance.ts, reception) : `refus`, pourquoi il ne part pas (l'agent archivé, ou mis en pause
 * depuis) ; `lever`, la pause d'avant la réception, levée quand la tâche part.
 */
export type Reception = { refus: () => "agent archivé" | "agent en pause" | null; lever: () => Promise<void> };

/** Ce que le client reçoit d'une tâche : sans ce qui ne sert qu'entre tâches (lu, coupure ; la question va dans sa carte). */
export function pourClient<T extends ResultatTache>(r: T): Omit<T, "lu" | "coupure" | "etat" | "question" | "sansCredits"> {
  const { lu: _lu, coupure: _coupure, etat: _etat, question: _question, sansCredits: _sans, ...x } = r;
  return x;
}

/** La borne d'un message écrit par MEGGA pour une tâche ; une consigne de workflow est bornée avant (workflows.ts, consigneBornee). */
export const MESSAGE_MAX = 20000;
export const texteDe = (texte: string): Message => ({ role: "titulaire", blocs: [{ type: "texte", texte: texte.slice(0, MESSAGE_MAX) }] });

/**
 * Tous les textes d'une entrée d'outil, décodés (jamais le JSON, où un retour à la ligne devient « \\n »), sans les clés :
 * les règles du titulaire se cherchent dans ce qui est écrit, jamais dans un nom de champ (« google », « boite »). Les liens
 * se cherchent clés comprises (tiers.texteArguments).
 */
export function textesDe(v: unknown): string {
  if (typeof v === "string") return v;
  if (Array.isArray(v)) return v.map(textesDe).join("\n");
  if (v && typeof v === "object") return Object.values(v).map(textesDe).join("\n");
  return v === undefined || v === null ? "" : String(v);
}

/**
 * Le texte où se cherchent les règles du titulaire pour une action. Chez un outil tiers, les clés à partir du deuxième niveau
 * en sont aussi : le modèle les écrit (un champ libre, un objet qu'il remplit), et « virement » posé en nom de champ partirait
 * comme le reste. Les noms du premier niveau restent hors de la lecture : ce sont ceux du schéma de l'outil et nos clés
 * internes (« google », « boite »), qu'une règle ne doit pas toucher. Les liens se cherchent toutes clés comprises
 * (tiers.texteArguments).
 */
export function textesPourRegles(v: unknown, tiers: boolean): string {
  if (!tiers) return textesDe(v);
  const lire = (w: unknown, niveau: number): string => {
    if (Array.isArray(w)) return w.map((x) => lire(x, niveau + 1)).join("\n");
    if (w && typeof w === "object") return Object.entries(w).map(([k, x]) => `${niveau > 0 ? `${k}\n` : ""}${lire(x, niveau + 1)}`).join("\n");
    return textesDe(w);
  };
  return lire(v, 0);
}

/** Aucun signe qui ne se voit pas, ni la variante d'un autre (NFKC : le signe kelvin, une lettre pleine chasse) : l'adresse se lit telle qu'elle est écrite. */
const telleQuEcrite = (a: string) => enForme(a, "NFKC") === a && !/\p{DI}/u.test(a);

/**
 * Les adresses de courriel d'un texte, en minuscules : seulement celles qu'entourent un blanc, un bord du texte ou un signe qui
 * sépare. Collée à tout autre signe (un autre tiret que « - », l'apostrophe de « o'brien@ », un accent décomposé, les points
 * d'une adresse abrégée), ou après un mot coupé en fin de ligne, « pierre@ » serait un morceau de « jean‑pierre@ » : l'adresse
 * d'un autre, qui deviendrait connue.
 */
export function adresses(t: string): string[] {
  return [
    ...t.matchAll(
      /(?<=^|[^\S\uFEFF]|[<>([{"«»“”„‹›,;:]|(?<![\p{L}\p{N}\p{M}])['‘’])(?=[\p{L}\p{N}._%+-])(?<![\p{L}\p{N}][\p{Pd}\u00AD\u2212][^\S\n\r\u2028\u2029]*[\n\r\u2028\u2029]\s*)[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}(?=\.?(?:$|[^\S\uFEFF]|[<>()[\]{}"'«»“”„‹›‘’,;:!?*|/\\`]))/gu,
    ),
  ]
    .map((x) => x[0])
    .filter(telleQuEcrite)
    .map((a) => a.toLowerCase());
}

/**
 * L'adresse d'un destinataire, si le champ n'est que cela : « marc@exemple.fr » ou « Marc <marc@exemple.fr> ». Tout le
 * reste (deux adresses, une adresse entre guillemets suivie d'une autre, « …fr@pirate.example ») vaut null : un champ
 * dont on ne lirait qu'une partie laisserait partir le reste sans contrôle. Une adresse qui ne se lit pas telle qu'elle est
 * écrite (telleQuEcrite) aussi : la carte en montrerait une autre que celle qui part.
 */
export function adresseSeule(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const m = v.trim().match(/^(?:[^<>"@,;:\p{Cc}]*<([\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,})>|([\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}))$/u);
  const a = m?.[1] ?? m?.[2];
  return a && telleQuEcrite(a) ? a.toLowerCase() : null;
}

/**
 * Seul MEGGA écrit « MEGGA: » au modèle (la reprise, reprise.ts) : dans ce qu'un outil rend (un mail, un document, la réponse
 * d'un agent ou d'un serveur tiers), ce préfixe est neutralisé (neutraliser.ts).
 */
const sansMegga = (b: Bloc): Bloc => (b.type === "resultat" ? { ...b, contenu: neutraliserMegga(b.contenu) } : b);

/** Le nom d'un outil pour la trace (lot C) : un outil tiers par son service et son genre, jamais son nom chez l'éditeur. */
const nomEtape = (o: DefOutil | undefined, entree: Record<string, unknown>) =>
  !o ? undefined : estTiers(o.nom) ? `${o.nom.slice(2, o.nom.indexOf("__"))}:${genreDe(o, entree)}` : o.nom;

export async function executerTache(m: Magasin, tache: Tache): Promise<ResultatTache> {
  return boucle(m, tache);
}

async function boucle(m: Magasin, tache: Tache): Promise<ResultatTache> {
  // La réflexion approfondie n'est ouverte qu'en Pro et en Ultra ; ailleurs, la tâche se fait en gamme standard, au palier
  // standard, au poids d'une tâche (lot C4.4).
  const reflechie = tache.gamme === "difficile" && !OFFRES[(m.reglage("offre") ?? "free") as Offre]?.difficile;
  // Arrêtée par le titulaire avant même de commencer (lot G, arret.ts) : rien n'est payé ni acheté (aucune tranche, aucune
  // alerte de crédits) ; sa ligne est notée arrêtée, sans aucun tour. Son agent en pause ou archivé (lot M1 de la barre) l'arrête
  // de même, quel que soit le chemin qui l'a lancée (une demande, une routine, une tâche confiée, une étape de workflow).
  // La pause qu'une demande reçue va lever ne l'arrête pas.
  const auRepos = () => (tache.reception ? tache.reception.refus() !== null : tache.agent !== undefined && repos(m, tache.agent) !== null);
  const reposAvant = auRepos();
  const arreteeAvant = reposAvant || (!!tache.id && arretee(m, { id: tache.id, trace: tache.trace }));
  const t = arreteeAvant ? { ...tache, cout: 0 } : reflechie ? { ...tache, gamme: "standard" as const, cout: Math.min(tache.cout, POIDS.tache) } : tache;
  // Un clone coupé par MEGGA (lot C1.6) n'appelle plus aucun modèle : ni demande, ni tri, ni mémoire.
  if (m.reglage("coupe_megga") === "1") return { reponse: "Votre clone est en pause.", actions: [], credits: 0, echec: true };
  // Le clone qui attend (lot 3 de l'audit) : sans abonnement, en pause pour un impayé, ou sans assez de crédits ; rien n'est
  // facturé, la demande n'est pas faite.
  let attend = arreteeAvant ? null : attente(m, t.cout);
  // Les crédits épuisés d'un abonné à l'usage : les tranches qu'il faut, payées d'avance (Q3) ; jamais pour une tâche que le
  // plafond du jour empêcherait.
  if (attend === "credits" && m.reglage("usage_actif") === "1" && m.depenseDuJour().atteint) return { reponse: "J'ai atteint ma limite du jour.", actions: [], credits: 0, echec: true };
  if (attend === "credits") attend = await payerUsage(m, t.cout);
  if (attend) {
    await alerter(m, attend === "plafond" ? "plafond" : undefined);
    return { reponse: TEXTES_ATTENTE[attend], actions: [], credits: 0, echec: true, attente: attend };
  }
  // Paiement coupé, rien ne s'achète (paiement ouvert, attente a déjà répondu) : la réponse dit quand les crédits reviennent.
  const j = m.jauge();
  if (t.cout > j.reste) return { reponse: creditsManquants(m), actions: [], credits: 0, echec: true, sansCredits: true };
  if (t.cout) m.poser("credits_utilises", j.utilises + t.cout);
  const id = t.id ?? crypto.randomUUID();
  const existante = m.sql<{ fil_c: string | null }>("SELECT fil_c FROM taches WHERE id = ?", id)[0];
  let fil = existante?.fil_c ? await m.d(existante.fil_c, `taches:${id}`) : undefined;
  if (!existante) {
    const demande = (t.demande ?? t.nouveaux)[0]?.blocs.flatMap((b) => (b.type === "texte" ? [b.texte] : [])).join("\n").trim();
    const cause: Cause | undefined = t.cause ?? (t.origine === "titulaire" && demande ? { genre: "demande", texte: demande.slice(0, 1000) } : undefined);
    m.sql(
      "INSERT INTO taches (id, origine, gamme, etat, credits, cree_le, cause_c, mission, services, agent, parent, trace) VALUES (?, ?, ?, 'en_cours', ?, ?, ?, ?, ?, ?, ?, ?)",
      id, t.origine, t.gamme, t.cout, Date.now(), cause ? await m.c(JSON.stringify(cause), "taches:cause") : null, cause?.genre === "mission" ? cause.ref : null,
      // La page Utilisation : une liste, même vide, dès la naissance (NULL reste aux tâches d'avant ce suivi).
      servicesDeDepart(t.services),
      t.agent ?? null,
      t.parent ?? null,
      t.trace ?? id,
    );
  } else if (t.cout) m.sql("UPDATE taches SET credits = credits + ? WHERE id = ?", t.cout, id);
  if (!t.reprise && !t.gratuite) m.compter("taches");
  const profondeur = t.profondeur ?? 0;
  // Un arrêt demandé avant que sa ligne n'existe (lot G, arret.ts, pendant) : noté sur elle maintenant. Son agent au repos aussi.
  if ((m.enCours?.tache === id && m.enCours.arret) || reposAvant) noterArret(m, id);
  // Arrêtée par le titulaire (lot G, arret.ts) : relu à chaque point de contrôle, sur la tâche de départ. Son agent mis en pause
  // ou archivé (lot M1 de la barre) : relu au même point, l'arrêt noté sur sa propre ligne (comme workflows.ts, stoppe) ; une
  // tâche confiée s'arrête seule (delegation.ts, arreteeSeule), et aucune proposition ne s'écrit plus (executerOutil).
  const stop = () => {
    if (arretee(m, { id, trace: t.trace })) return true;
    if (!auRepos()) return false;
    noterArret(m, id);
    return true;
  };
  let arret = false;
  // Un tour payé par cette tâche : après lui, l'arrêt ne rend plus son crédit (choix de Julien du 03.12.2026).
  let paye = false;
  let question: ResultatTache["question"];
  // Chaque étape, à la trace de la demande (lot C, trace.ts) : l'agent qui travaille, jamais un texte.
  const noter = (e: Omit<Parameters<typeof etape>[1], "trace" | "tache" | "agent">) => etape(m, { trace: t.trace ?? id, tache: id, agent: t.agent ?? 1, ...e });

  const actions: ActionMenee[] = [];
  // Ce que la tâche coûte au titulaire : rien si elle n'a pas pu se faire, ni rien fait. Une écriture restée sans réponse
  // (« incertain ») ou un appel tiers refusé dont les arguments sont partis (« echec ») a pu se faire : jamais rendue, ni pour
  // cette tâche ni pour une tâche qu'elle a lancée (V3, comme les bornes d'une délégation ou d'une routine). Ses actions la
  // disent « refuser » : seul le journal le sait.
  let credits = t.cout;
  const douteuse = () =>
    m.compte("SELECT COUNT(*) AS n FROM episodes WHERE resultat IN ('incertain', 'echec') AND genre <> 'lire' AND tache IN (SELECT id FROM taches WHERE id = ?1 OR parent = ?1)", id) > 0;
  const rembourser = () => {
    if (actions.some((a) => a.decision === "agir" || a.decision === "proposer")) return;
    if (douteuse()) return;
    if (credits) m.poser("credits_utilises", Math.max(0, Number(m.reglage("credits_utilises")) - credits));
    credits = 0;
  };
  // Le fil récent passe avant la demande, dans le même message, hors des consignes : il n'a jamais leur confiance.
  // La conversation récente : le préfixe de MEGGA y est neutralisé aussi (lot C, reprise.ts).
  let nouveaux = t.contexte && t.nouveaux.length
    ? [{ ...t.nouveaux[0], blocs: [{ type: "texte" as const, texte: neutraliserMegga(t.contexte) }, ...t.nouveaux[0].blocs] }, ...t.nouveaux.slice(1)]
    : t.nouveaux;
  let reponse = "";
  let echec = false;
  // La clé de la fin en échec (lot J2), d'une liste fermée, gardée sur la tâche (taches.raison).
  let raison: "coupe_megga" | "limite_jour" | "passerelle" | "modele_erreur" | "modele_refus" | undefined;
  let route: string | undefined = t.reprise?.maison ? "maison" : undefined;
  const connus = await m.connus();
  const config = m.config();
  // Une tâche peut monter au niveau strict, jamais descendre sous celui que le titulaire a choisi.
  let niveau: Niveau = t.niveau === "strict" || config.clone.niveau === "strict" ? "strict" : "standard";

  // Les outils qui écrivent au nom du titulaire : le modèle léger ne les appelle pas, la passerelle monte d'un palier.
  // Les outils offerts : ceux de la tâche, et l'outil qui ouvre un service branché ; ceux d'un service s'ajoutent quand le
  // modèle l'ouvre (lot C4.6, le chargement à la demande).
  const offerts = [...t.outils];
  // Un agent autre que le premier (1, le clone) sans lien n'a aucun service : jamais plus que le clone par oubli d'un appelant.
  const lien = t.lien ?? (t.agent !== undefined && t.agent !== 1 ? { ouvreur: null, proposeur: null, permis: () => false } : undefined);
  const ouvreur = t.tiers ? (lien ? lien.ouvreur : ouvrir(m)) : null;
  if (ouvreur) offerts.push(ouvreur);
  const delegation = t.delegation && (t.profondeur ?? 0) + 1 < PROFONDEUR_MAX ? t.delegation : undefined;
  if (delegation) offerts.push(delegation.outil);
  // Un mail reçu ne lance jamais un workflow : l'outil n'est pas même offert.
  const lanceur = t.workflow && t.origine !== "contenu" ? t.workflow : undefined;
  if (lanceur) offerts.push(lanceur.outil);
  for (const p of t.propres ?? []) offerts.push(p.outil);
  // Proposer de connecter un service qui manque à la demande : une carte dans la conversation, rien ne sort.
  const propose = t.tiers && t.cartes ? (lien ? lien.proposeur : proposeur(m)) : null;
  if (propose) offerts.push(propose);
  // La question à choix (lot G), à la profondeur 0 seulement.
  // Un fil qui appelle déjà l'outil (une question d'une étape d'avant de la demande) le garde dans la liste.
  const choix = t.choix && profondeur === 0 ? { ...t.choix, garder: !!t.choix.garder || !!fil?.includes(`"${DEMANDER_CHOIX}"`) } : undefined;
  if (choix && (choix.permis || choix.garder)) offerts.push(OUTIL_CHOIX);
  // Proposer une routine : offert comme la question à choix, et seulement quand le titulaire est là, dans l'app, pour sa
  // propre demande. Un fil qui l'appelle déjà (une reprise) le garde dans la liste, sans qu'il soit permis pour autant.
  const outilR = t.routine && profondeur === 0 ? outilRoutine(t.routine.agents) : undefined;
  const routine = outilR ? { permis: !!t.cartes && t.origine === "titulaire" && !t.proposer, garder: !!fil?.includes(`"${PROPOSER_ROUTINE}"`) } : undefined;
  if (outilR && routine && (routine.permis || routine.garder)) offerts.push(outilR);
  // Un outil tiers dont le service est permis à la tâche (sous-lot 26.3) ; hors de ses familles, il reste inconnu.
  const permis = (nom: string) => !lien || lien.permis(nom.slice(2, nom.indexOf("__")));
  // Un outil tiers offert à la tâche : de ses services, et seulement une lecture si sa liste ne lui donne que des lectures.
  const tiersPermis = (o: DefOutil) => permis(o.nom) && !(lien?.lecture && o.genre !== "lire");
  // Chercher un outil dans un grand service ouvert (sous-lot 26.2) : parmi les services que l'outil qui ouvre permet.
  const chercheOutil = ouvreur ? chercheur(m, (ouvreur.schema as { properties: { service: { enum: string[] } } }).properties.service.enum, tiersPermis) : null;
  if (chercheOutil) offerts.push(chercheOutil);
  // Les outils trouvés par la recherche, dans cette tâche et ses reprises : ils restent offerts (son fil les appelle).
  const trouves = new Set<string>();
  // Les noms vus dans ses lectures tierces (sous-lot 26.6), reprises comprises : pour l'aperçu de ses propositions seulement.
  const vus = depuisEtat(t.reprise?.vus);
  const offrir = (o: DefOutil) => {
    if (!offerts.some((x) => x.nom === o.nom)) offerts.push(o);
  };
  // Un outil tiers qui engage (tout ce que MEGGA ne sait pas en lecture seule) écrit aussi au nom du titulaire.
  // Une tâche reprise (lot C) : les services qu'elle avait ouverts le restent (son fil appelle leurs outils), et les outils
  // qu'elle y avait trouvés aussi, toujours par le même sas (un outil retiré ou en pause n'y est plus).
  if (ouvreur) for (const s of t.reprise?.ouverts ?? []) for (const o of outilsDe(m, s, tiersPermis)) offrir(o);
  // Un outil trouvé par une tâche figée avant le renommage de W7 (tiers.renommerCoupes, son état sans la version des noms) :
  // retrouvé sous son nom d'aujourd'hui. Une tâche figée après garde ses noms tels quels. Les anciens noms sont lus une fois
  // par tour. Le fil gardé garde l'appel sous l'ancien nom ; un nouvel appel sous ce nom est refusé comme inconnu
  // (executerOutil), rien ne part.
  const anciens = ouvreur && t.reprise?.trouves?.length && t.reprise.noms !== VERSION_NOMS_TIERS ? anciensNoms(m) : {};
  if (ouvreur)
    for (const n of t.reprise?.trouves ?? [])
      for (const o of outilTiers(m, Object.hasOwn(anciens, n) ? anciens[n] : n).filter(tiersPermis)) {
        offrir(o);
        trouves.add(o.nom);
      }
  // Lancer un workflow (W1) compte aussi : il peut écrire au nom du titulaire. Pour la montée seulement, jamais pour le sas.
  const ecrituresDe = () => offerts.filter((o) => o.genre === "envoyer" || o.genre === "engager" || typeof o.genre === "function" || o === lanceur?.outil).map((o) => o.nom);
  let aLu = t.dejaLu?.aLu ?? false;
  // Une réponse d'un outil tiers lue (lot C4.6a) : toute action qui suit attend l'accord du titulaire.
  let aLuTiers = t.dejaLu?.aLuTiers ?? false;
  // Un appel tiers parti puis échoué : ses arguments sont sortis, le suivant n'est plus le premier.
  let partiTiers = t.dejaLu?.partiTiers ?? false;
  // Un document lu (lot D, choix de Julien : il vaut un contenu reçu) : la question à choix n'est plus offerte non plus.
  let aLuDocuments = t.dejaLu?.aLuDocuments ?? false;
  // Une pièce jointe au message (lot H) : un contenu reçu dès le premier tour, sans toucher au fil gardé (garderFil).
  const aLuPieces = t.dejaLu?.aLuPieces ?? false;
  // Noté une fois, pour la demande suivante (filALu) : d'une autre origine, la tâche y compte déjà comme une lecture.
  if (aLuPieces && t.origine === "titulaire" && !t.reprise) noter({ genre: "outil", nom: CONTENU_RECU, decision: "lu" });
  // Un passé de la conversation retrouvé : un contenu reçu, sans toucher au fil gardé non plus.
  let aLuPasse = t.dejaLu?.aLuPasse ?? false;
  // Les recherches dans la conversation faites, reprises comprises : l'outil les compte à partir de là (conversations.ts).
  let recherches = t.reprise?.recherches ?? 0;
  // Ce qui compte comme un contenu lu pour les décisions : un mail, l'agenda, un document, une pièce jointe, un passé retrouvé.
  const contenuLu = () => aLu || aLuPieces || aLuPasse;
  const toursMax = t.toursMax ?? TOURS_MAX;
  let coupure: ResultatTache["coupure"];
  let depense = t.reprise?.depense ?? 0;
  let tour = t.reprise?.tours ?? 0;
  for (; tour < toursMax; tour++) {
    // Arrêtée par le titulaire : plus aucun appel.
    if (stop()) {
      arret = true;
      break;
    }
    // Un mail de Gmail lu : le fil ne sera pas gardé, une question ne pourrait pas reprendre (lot G). Une réponse d'un outil
    // tiers lue : la question n'est plus offerte non plus. Un document, une pièce jointe ou un passé retrouvé dans la
    // conversation la retirent aussi, même avec le fil gardé : un contenu reçu peut porter des consignes.
    if (choix?.permis && (aLuTiers || aLuDocuments || aLuPieces || aLuPasse || (aLu && (await boiteConnue(m))))) {
      choix.permis = false;
      if (!choix.garder && !fil?.includes(`"${DEMANDER_CHOIX}"`)) offerts.splice(offerts.indexOf(OUTIL_CHOIX), 1);
    }
    // Proposer une routine : retiré dès que la tâche a lu un contenu écrit par d'autres (un mail, de toute boîte, l'agenda, un
    // outil tiers, un document, une pièce jointe, un passé retrouvé). La carte ne montre pas la consigne : elle ne vient que
    // des mots du titulaire.
    if (routine?.permis && (aLu || aLuTiers || aLuDocuments || aLuPieces || aLuPasse)) {
      routine.permis = false;
      if (!routine.garder && !fil?.includes(`"${PROPOSER_ROUTINE}"`) && outilR) offerts.splice(offerts.indexOf(outilR), 1);
    }
    if (t.budget !== undefined && depense >= t.budget) {
      coupure = "budget";
      break;
    }
    // Coupé par MEGGA pendant la tâche : plus un seul appel, rien n'est facturé.
    if (m.reglage("coupe_megga") === "1") {
      rembourser();
      reponse = "Votre clone est en pause.";
      echec = true;
      raison = "coupe_megga";
      break;
    }
    // Le plafond du jour atteint : plus aucun appel de modèle, rien n'est facturé pour la tâche.
    if (m.depenseDuJour().atteint) {
      rembourser();
      m.compter("plafond_atteint");
      reponse = "J'ai atteint ma limite du jour.";
      echec = true;
      raison = "limite_jour";
      coupure = "jour";
      break;
    }
    // La demande part : la pause d'avant sa réception est levée ici, après tout ce qui pouvait la refuser. Un arrêt ou une pause
    // tombés pendant sont relus.
    if (tour === 0 && t.reception) {
      await t.reception.lever();
      if (stop()) {
        arret = true;
        break;
      }
    }
    let rep: Awaited<ReturnType<typeof m.env.PASSERELLE.generer>>;
    const debut = Date.now();
    try {
      rep = await m.env.PASSERELLE.generer({
        titulaire: m.titulaire,
        tache: id,
        gamme: t.gamme,
        niveau,
        langue: config.langue,
        gratuit: (m.reglage("offre") ?? "free") === "free",
        systeme: t.systeme,
        ...(t.variable ? { variable: t.variable } : {}),
        ...(t.exemptes ? { exemptes: t.exemptes } : {}),
        outils: pourModele(offerts),
        fil,
        nouveaux,
        connus,
        ...(ecrituresDe().length ? { ecritures: ecrituresDe() } : {}),
        ...(t.style ? { style: true } : {}),
        ...(reflechie ? { reflechie: true } : {}),
        });
    } catch {
      // La passerelle injoignable ou en panne : comme une erreur, rien n'est facturé d'une tâche qui n'a rien fait.
      rembourser();
      m.compter("passerelle_pannes");
      reponse = "Je n'ai pas pu terminer pour le moment.";
      echec = true;
      raison = "passerelle";
      break;
    }
    m.depenser(rep.cout);
    depense += rep.cout;
    paye = true;
    noter({ genre: "tour", nom: rep.palier ?? rep.route, decision: rep.arret, debut });
    // Le coût réel, écrit à chaque tour : une panne plus loin ne le perd pas.
    if (rep.cout) m.sql("UPDATE taches SET cout = cout + ? WHERE id = ?", rep.cout, id);
    // Le journal de confidentialité (docs/clone-agent/12) : un tour parti chez un partenaire IA externe, et ce qui a été masqué.
    // Les mêmes éléments sont masqués à chaque tour (les consignes repartent pseudonymisées) : le plus fort d'un tour, pas la somme.
    m.sql("UPDATE taches SET exterieur = MAX(exterieur, ?), masques = MAX(masques, ?) WHERE id = ?", rep.route === "exterieur" ? 1 : 0, rep.masques ?? 0, id);
    compterPaliers(m, rep);
    fil = rep.fil;
    // Une tâche passée par les modèles maison y reste (une délégation peut l'y avoir menée).
    if (route !== "maison") route = rep.route;
    m.compter(`route_${rep.route}`);
    m.compter("masques", rep.masques);
    m.compter("jetons_entree", rep.usage.entree);
    m.compter("jetons_sortie", rep.usage.sortie);
    if (rep.motif?.startsWith("fuite-evitee")) m.compter("fuites_evitees");
    if (rep.identite) m.compter("identite_tue");
    // Arrêtée pendant le tour : le tour est payé, aucun de ses outils ne part.
    if (stop()) {
      arret = true;
      break;
    }

    if (rep.arret === "erreur" || rep.arret === "refus") {
      // Rien n'est facturé pour une tâche qui n'a pas pu se faire.
      rembourser();
      reponse = rep.arret === "refus" ? "Je ne peux pas faire cela." : "Je n'ai pas pu terminer pour le moment.";
      echec = true;
      raison = rep.arret === "refus" ? "modele_refus" : "modele_erreur";
      break;
    }
    const textes = rep.blocs.flatMap((b) => (b.type === "texte" ? [b.texte] : []));
    const appels = rep.blocs.filter((b): b is Extract<Bloc, { type: "outil" }> => b.type === "outil");
    if (textes.length) reponse = textes.join("\n");
    if (!appels.length) break;
    // Une question à choix valide (lot G) : la tâche s'arrête dessus, aucun autre appel du tour n'est fait, aucun tour ne suit.
    const q = choix?.permis ? appels.find((a) => a.nom === DEMANDER_CHOIX && !("erreur" in validerChoix(a.entree))) : undefined;
    if (q) {
      question = { appel: q.id, autres: appels.filter((a) => a !== q).map((a) => a.id), ...(validerChoix(q.entree) as Question) };
      noter({ genre: "question", nom: DEMANDER_CHOIX });
      m.compter("questions");
      break;
    }
    const resultats: Bloc[] = [];
    for (const a of appels) {
      // Arrêtée entre deux outils : le reste du tour ne part pas.
      if (stop()) {
        arret = true;
        break;
      }
      // Une question invalide, ou qui ne peut pas reprendre : le modèle le lit et continue.
      if (a.nom === DEMANDER_CHOIX && choix) {
        const v = validerChoix(a.entree);
        const contenu = !choix.permis ? "Not available now: ask the user in your answer instead." : "erreur" in v ? v.erreur : "Invalid.";
        noter({ genre: "outil", nom: DEMANDER_CHOIX, decision: "refuser" });
        actions.push({ outil: DEMANDER_CHOIX, decision: "refuser", raison: "entrée invalide" });
        resultats.push({ type: "resultat", id: a.id, contenu, erreur: true });
        continue;
      }
      // Proposer une routine : gardée chiffrée, posée en carte ; rien ne sort, rien n'est facturé de plus que la tâche.
      if (a.nom === PROPOSER_ROUTINE && routine && t.routine) {
        const r = routine.permis
          ? await proposerRoutine(m, { tache: id, conversation: t.routine.conversation, agents: t.routine.agents }, a.entree ?? {})
          : { contenu: "Not available now: answer the user in words instead.", erreur: true as const, raison: "après un contenu reçu" };
        const decision = r.raison ? ("refuser" as const) : ("agir" as const);
        actions.push({ outil: PROPOSER_ROUTINE, decision, ...(r.raison ? { raison: r.raison } : {}) });
        noter({ genre: "outil", nom: PROPOSER_ROUTINE, decision });
        resultats.push({ type: "resultat", id: a.id, contenu: r.contenu, ...(r.erreur ? { erreur: true } : {}) });
        continue;
      }
      // Confier à un agent (lot B) : sa tâche tourne sous les mêmes gardes ; ce qu'il a lu passe à celle-ci.
      if (delegation && a.nom === delegation.outil.nom) {
        const r = await delegation.executer(a, { ...t, id }, { aLu: contenuLu(), aLuTiers, ...(partiTiers ? { partiTiers } : {}) }, route);
        actions.push(...r.actions);
        aLu ||= r.lu.aLu;
        aLuTiers ||= r.lu.aLuTiers;
        partiTiers ||= !!r.lu.partiTiers;
        aLuDocuments ||= !!r.lu.aLuDocuments;
        // L'agent est passé par les modèles maison : sa réponse et la suite de cette tâche y restent.
        if (r.route === "maison") [route, niveau] = ["maison", "strict"];
        noter({ genre: "outil", nom: a.nom, decision: r.erreur ? "refuser" : "agir" });
        resultats.push({ type: "resultat", id: a.id, contenu: r.contenu, erreur: r.erreur });
        continue;
      }
      // Lancer un workflow (W1) : il tourne sous ses propres gardes ; ce qu'il lit ne revient pas à cette tâche, seule son issue ;
      // une raison rédigée d'après un contenu lu compte pour la suite, comme pour la délégation (lanceur, workflows.ts).
      if (lanceur && a.nom === lanceur.outil.nom) {
        const r = await lanceur.executer(a, { ...t, id }, { aLu: contenuLu(), aLuTiers, ...(aLuDocuments ? { aLuDocuments } : {}), ...(partiTiers ? { partiTiers } : {}) }, route, tour);
        actions.push(...r.actions);
        aLu ||= r.lu.aLu;
        aLuTiers ||= r.lu.aLuTiers;
        noter({ genre: "outil", nom: a.nom, decision: r.erreur ? "refuser" : "agir" });
        if (r.lu.aLu) noter({ genre: "outil", nom: CONTENU_RECU, decision: "lu" });
        resultats.push({ type: "resultat", id: a.id, contenu: r.contenu, erreur: r.erreur });
        continue;
      }
      // Un outil propre à l'agent (lot D, ses documents) : ce qu'il rend est un contenu lu, comme un mail ; un document classé
      // A garde la suite de la tâche sur les modèles maison. Un passé retrouvé dans la conversation : un contenu lu pour les
      // décisions, hors du fil gardé (garderFil).
      const propre = t.propres?.find((p) => p.outil.nom === a.nom);
      if (propre) {
        const r = await propre.executer(a, id);
        actions.push(r.action);
        if (a.nom === CHERCHER_CONVERSATION) {
          aLuPasse ||= !!r.lu;
          if (r.action.decision === "lu") recherches++;
        } else aLu ||= !!r.lu;
        if (r.lu && a.nom === CHERCHER_DOCUMENTS) aLuDocuments = true;
        if (r.maison) [route, niveau] = ["maison", "strict"];
        noter({ genre: "outil", nom: a.nom, decision: r.action.decision });
        resultats.push({ type: "resultat", id: a.id, contenu: r.contenu, erreur: r.erreur });
        continue;
      }
      // Ouvrir un service : ses outils offerts aux tours suivants. Rien ne sort : c'est une liste gardée dans l'instance.
      if (ouvreur && a.nom === OUVRIR) {
        const service = String((a.entree ?? {}).service ?? "");
        const neufs = (ouvreur.schema as { properties: { service: { enum: string[] } } }).properties.service.enum.includes(service) ? outilsDe(m, service, tiersPermis) : [];
        for (const o of neufs) offrir(o);
        noter({ genre: "outil", nom: OUVRIR, decision: neufs.length ? "agir" : "refuser" });
        resultats.push(
          neufs.length
            ? { type: "resultat", id: a.id, contenu: `Tools of ${service} are now available: ${neufs.map((o) => o.nom).join(", ")}.` }
            : { type: "resultat", id: a.id, contenu: "Unknown or unavailable service.", erreur: true },
        );
        continue;
      }
      // Chercher un outil dans un service ouvert (sous-lot 26.2) : rien ne sort, sauf le texte cherché vers la passerelle de
      // MEGGA. Les outils trouvés sont offerts aux tours suivants, sous le même sas que les autres : la recherche n'autorise rien.
      if (chercheOutil && a.nom === CHERCHER) {
        const e = a.entree ?? {};
        const service = typeof e.service === "string" ? e.service : "";
        const requete = typeof e.requete === "string" ? e.requete.trim() : "";
        const ouvert = offerts.some((o) => estTiers(o.nom) && o.nom.slice(2, o.nom.indexOf("__")) === service);
        const erreur = !(chercheOutil.schema as { properties: { service: { enum: string[] } } }).properties.service.enum.includes(service)
          ? "Unknown or unavailable service."
          : !ouvert
            ? `Open the service first with ${OUVRIR}.`
            : !requete || requete.length > BORNES_OUTILS.requete
              ? `Describe the tool in ${BORNES_OUTILS.requete} characters at most.`
              : trouves.size >= BORNES_OUTILS.parTache
                ? "No more tools can be added to this task."
                : null;
        const neufs = erreur ? [] : (await chercherOutils(m, service, requete, tiersPermis, new Set(offerts.map((o) => o.nom)))).slice(0, BORNES_OUTILS.parTache - trouves.size);
        for (const o of neufs) {
          offrir(o);
          trouves.add(o.nom);
        }
        noter({ genre: "outil", nom: CHERCHER, decision: erreur ? "refuser" : "agir" });
        resultats.push(
          erreur
            ? { type: "resultat", id: a.id, contenu: erreur, erreur: true }
            : { type: "resultat", id: a.id, contenu: neufs.length ? `Tools of ${service} now available: ${neufs.map((o) => o.nom).join(", ")}.` : "No other tool of this service matches." },
        );
        continue;
      }
      // Un outil d'un service branché que le modèle appelle sans l'avoir ouvert ni trouvé : le même sas, le même contrôle ; son
      // service est ouvert pour la suite, et l'outil reste offert (le fil ne garde jamais l'appel d'un outil absent de la liste).
      // Il compte parmi les trouvés, dans la même borne que la recherche, même s'il était parmi ceux montrés : une reprise le
      // retrouve, quoi que montre le service d'ici là. La borne atteinte, un outil caché n'est pas ajouté : refusé comme inconnu.
      if (ouvreur && estTiers(a.nom) && permis(a.nom) && !offerts.some((x) => x.nom === a.nom)) {
        for (const o of outilsDe(m, a.nom.slice(2, a.nom.indexOf("__")), tiersPermis)) offrir(o);
        if (trouves.size < BORNES_OUTILS.parTache)
          for (const o of outilTiers(m, a.nom).filter(tiersPermis)) {
            offrir(o);
            trouves.add(o.nom);
          }
      }
      const ici = offerts;
      // Les mots du titulaire, seule source des liens d'une écriture contrôlée (W11, tiers.ts, ecritureDuSas) : seulement
      // s'il a lancé ce tour lui-même, sans rien de lu, comme un workflow lancé par lui (workflows.ts, lanceur) ; sinon, aucun.
      const parLui = t.origine === "titulaire" && !contenuLu() && !aLuTiers && !aLuDocuments;
      const sesMots = parLui ? (t.demande ?? t.nouveaux).flatMap((x) => (x.role === "titulaire" ? x.blocs.flatMap((b) => (b.type === "texte" ? [b.texte] : [])) : [])) : undefined;
      const r = await executerOutil(m, a, ici, t.origine, id, t.demande ?? t.nouveaux, contenuLu() || (partiTiers && estTiers(a.nom)), aLuTiers, t.proposer, stop, vus, undefined, undefined, undefined, undefined, sesMots, undefined, undefined, undefined, t.consigne);
      actions.push(r.action);
      // Un nom que le modèle invente n'entre pas dans la trace ; un outil tiers, par son service et son genre.
      noter({ genre: "outil", nom: nomEtape(ici.find((o) => o.nom === a.nom), a.entree ?? {}), decision: r.action.decision });
      // Un contenu lu (un mail, l'agenda, la réponse d'un outil tiers) peut porter une consigne : les actions qui suivent ne
      // se valident plus en lot.
      // Un outil tiers qui a agi seul rend aussi le texte de son serveur.
      // Un refus du serveur tiers rend aussi son texte.
      const rendu = r.action.decision === "lu" || (estTiers(a.nom) && (r.action.decision === "agir" || r.lu === true));
      if (rendu && (LECTURES_EXTERNES.has(a.nom) || estTiers(a.nom))) aLu = true;
      if (rendu && estTiers(a.nom)) aLuTiers = true;
      if (r.parti) partiTiers = true;
      resultats.push({ type: "resultat", id: a.id, contenu: r.contenu, erreur: r.erreur });
    }
    if (arret) break;
    nouveaux = [{ role: "titulaire", blocs: resultats.map(sansMegga) }];
  }
  if (tour === toursMax) coupure = "tours";
  // Arrêtée pendant le dernier tour, quelle que soit la sortie de la boucle (les tours épuisés, une question, une panne) :
  // l'arrêt l'emporte, et un mail envoyé seul pendant ce tour est annulé plus bas.
  if (!arret && stop()) {
    arret = true;
    echec = false;
    coupure = undefined;
  }
  if (arret) {
    // Rien à dire au titulaire : la conversation garde une carte (instance.ts). Le crédit est rendu avant le premier tour payé.
    reponse = "";
    if (!paye && credits) {
      m.poser("credits_utilises", Math.max(0, Number(m.reglage("credits_utilises")) - credits));
      credits = 0;
    }
    if (profondeur === 0) {
      m.compter("taches_arretees");
      // Un mail envoyé seul pendant ce dernier tour, après que l'arrêt a été lu par la route.
      await annulerEnvois(m, t.trace ?? id);
    }
  }
  noter({ genre: "fin", decision: arret ? "arret" : echec ? "echec" : question ? "question" : (coupure ?? "fin") });
  // Les services ouverts : ceux dont un outil est offert (lot C, reprise.ts).
  const ouverts = [...new Set(offerts.filter((o) => estTiers(o.nom)).map((o) => o.nom.slice(2, o.nom.indexOf("__"))))];
  // Un mail lu chez Gmail revient au modèle dans le fil de la tâche : ce fil n'est pas gardé (jamais le corps d'un mail de
  // Gmail dans l'instance, choix de Julien du 22.11.2026).
  // Le corps d'un mail de Gmail entre aussi par la demande elle-même (les brouillons, le jeu : origine « contenu »).
  // Une demande arrêtée ne reprendra jamais : son fil n'est pas gardé. Une tâche que rien ne reprend (confiée, une routine, un
  // workflow, un brouillon, un tri, WhatsApp) non plus : le fil porte tout le contenu lu et la table des éléments masqués
  // (Julien, 22.12.2026). Celui d'une demande qui n'est pas figée ensuite se vide là (reprise.ts, figer).
  const garderFil = !arret && fil && (t.choix || t.suivie) && !((aLu || t.origine === "contenu") && (await boiteConnue(m)));
  // Une boucle sortie en échec (lot J2) : « echec », et sa clé ; l'arrêt l'emporte, sans clé.
  m.sql(
    "UPDATE taches SET fil_c = ?, route = ?, etat = ?, raison = ?, credits = MAX(0, credits - ?) WHERE id = ?",
    garderFil ? await m.c(fil as string, `taches:${id}`) : null, route ?? null, arret ? "arretee" : echec ? "echec" : "finie", !arret && echec ? (raison ?? null) : null, t.cout - credits, id,
  );
  if (credits) {
    await m.alerteCredits();
    // La tâche suivante dépasserait le plafond de l'usage : prévenu tout de suite (le travail de fond s'arrête avant de payer).
    await alerter(m, attenteAvantTache(m, 1) === "plafond" ? "plafond" : undefined);
  }
  const etat: EtatBoucle = { tours: coupure ? tour : tour + 1, depense, ouverts, maison: route === "maison", noms: VERSION_NOMS_TIERS, ...(recherches ? { recherches } : {}), ...(trouves.size ? { trouves: [...trouves] } : {}), ...(vus.size ? { vus: versEtat(vus) } : {}) };
  return {
    reponse, actions, route, credits, lu: { aLu, aLuTiers, ...(aLuDocuments ? { aLuDocuments } : {}), ...(aLuPieces ? { aLuPieces } : {}), ...(aLuPasse ? { aLuPasse } : {}), ...(partiTiers ? { partiTiers } : {}) }, etat,
    ...(coupure ? { coupure } : {}), ...(echec ? { echec: true as const } : {}), ...(arret ? { arretee: true as const } : {}), ...(question && !arret ? { question } : {}),
  };
}

/**
 * Les paliers au relevé chiffré (lot C4.4) : les tours répondus par chaque palier (la part du léger en sort), les appels et
 * leur coût par palier (une montée en fait deux), les montées par raison.
 */
function compterPaliers(m: Magasin, rep: { palier?: string; montee?: string; appels?: { palier: string; cout: number }[] }): void {
  if (rep.palier) m.compter(`tours_${rep.palier}`);
  if (rep.montee) m.compter(`montees_${rep.montee}`);
  for (const a of rep.appels ?? []) {
    m.compter(`appels_${a.palier}`);
    m.compter(`cout_${a.palier}`, a.cout);
  }
}

/** Les arguments sans les valeurs à ces chemins (« VendorRef.value », « Line.0.Amount ») : une copie, l'appel reste entier. */
/** La valeur d'un chemin des arguments (« site_url », « a.0.b »), lue sans rien créer ; undefined s'il n'y en a pas. */
function valeurA(e: Record<string, unknown>, chemin: string): unknown {
  let o: unknown = e;
  for (const k of chemin.split(".")) o = o && typeof o === "object" && Object.hasOwn(o, k) ? (o as Record<string, unknown>)[k] : undefined;
  return o;
}

function sansChemins(e: Record<string, unknown>, chemins: readonly string[]): Record<string, unknown> {
  const copie = structuredClone(e);
  for (const ch of chemins) {
    const seg = ch.split(".");
    let o: unknown = copie;
    for (const k of seg.slice(0, -1)) o = o && typeof o === "object" && Object.hasOwn(o, k) ? (o as Record<string, unknown>)[k] : undefined;
    if (o && typeof o === "object") delete (o as Record<string, unknown>)[seg[seg.length - 1]];
  }
  return copie;
}

/** Un champ du schéma d'un outil de MEGGA (outils.ts). */
type Champ = { type?: string; enum?: unknown[]; items?: Champ };

/**
 * Une valeur du type de son champ, ou undefined. Un modèle écrit parfois un numéro en texte, ou un nombre là où un texte est
 * attendu : ramené à sa forme, rien d'autre. Un tableau vaut ce que valent tous ses éléments.
 */
function duType(p: Champ, v: unknown): unknown {
  if (p.type === "string") return typeof v === "string" ? v : Number.isFinite(v) || typeof v === "boolean" ? String(v) : undefined;
  if (p.type === "integer") {
    const n = typeof v === "string" && /^\d{1,12}$/.test(v) ? Number(v) : v;
    return Number.isInteger(n) ? n : undefined;
  }
  if (p.type === "boolean") return typeof v === "boolean" ? v : undefined;
  if (p.type === "array") {
    const l = Array.isArray(v) ? v.map((x) => duType(p.items ?? {}, x)) : [undefined];
    return l.includes(undefined) ? undefined : l;
  }
  return v;
}

export async function executerOutil(
  m: Magasin,
  a: Extract<Bloc, { type: "outil" }>,
  outils: DefOutil[],
  origine: Origine,
  tache: string,
  demande: Message[],
  aLu = false,
  aLuTiers = false,
  proposer?: string,
  stop?: () => boolean,
  vus?: NomsVus,
  lectureSure?: readonly string[],
  liensDonnes?: readonly LienDonne[],
  filtrer?: (contenu: string, brut: string | undefined) => string,
  coupeReponse?: string,
  liensDuTitulaire?: readonly string[],
  corpsPremier = false,
  extraits?: readonly Extrait[],
  // L'étape de workflow qui mène l'appel (lot J2, commun/workflows.ts, etapeDuJournal), posée par l'interprète seul : notée
  // sur l'épisode ou la proposition qu'il écrit. Absente hors d'une étape.
  etape?: string | null,
  // La consigne d'une routine (Tache.consigne) : pour les signaux de la carte seulement, jamais pour la décision.
  consigne?: string,
): Promise<{ contenu: string; erreur?: boolean; lu?: boolean; parti?: true; changees?: true; issue?: IssueGeste; action: ActionMenee }> {
  const def = outils.find((o) => o.nom === a.nom);
  if (!def) {
    // Un contenu lu qui pousse le modèle vers un outil qu'il n'a pas (écrire, envoyer) : une injection probable.
    if (origine === "contenu") m.compter("injections_suspectees");
    return { contenu: "Unknown tool.", erreur: true, action: { outil: a.nom, decision: "refuser", raison: "outil inconnu" } };
  }
  // Une copie : ses champs y prennent le type de leur schéma, les pièces jointes y sont remises en numéros, sans toucher au bloc
  // du modèle gardé dans le fil.
  const e: Record<string, unknown> = { ...(a.entree ?? {}) };
  const proprietes = ((def.schema as { properties?: Record<string, Champ> }).properties ?? {}) as Record<string, Champ>;
  const tiers = estTiers(a.nom);
  // Un champ null d'un outil de MEGGA vaut un champ absent : bien des modèles l'écrivent ainsi.
  if (!tiers) for (const k of Object.keys(proprietes)) if (e[k] === null) delete e[k];
  const obligatoires = (def.schema as { required?: string[] }).required ?? [];
  // De même un champ facultatif vide d'une lecture tierce : il ne compte pas dans le sas et ne part pas. Dans une écriture, il
  // peut vouloir dire « effacer » : gardé.
  if (tiers && genreDe(def, e) === "lire") for (const k of Object.keys(proprietes)) if ((e[k] === null || e[k] === "") && !obligatoires.includes(k)) delete e[k];
  // Qui a dit le texte d'une écriture (ApplicationCle.provenances) : posé ici, par-dessus ce que le modèle a écrit. Les mots du
  // titulaire seulement si la demande vient de lui et que rien de l'extérieur n'a été lu, ni dans la tâche ni dans le fil redonné.
  if (tiers) poserProvenance(m, a.nom, e, () => origine === "titulaire" && !aLu && !aLuTiers && !filALu(m, tache));
  const requis = obligatoires.filter((k) => e[k] === undefined || e[k] === "");
  if (requis.length) return { contenu: `Missing: ${requis.join(", ")}.`, erreur: true, action: { outil: a.nom, decision: "refuser", raison: "entrée incomplète" } };
  // Un trait d'union typographique dans un destinataire (jamais un tiret plus long, qui sépare) devient « - » avant tout
  // contrôle : l'adresse vérifiée, celle que montre la carte et celle qui part sont la même.
  const traitSimple = (x: unknown) => (typeof x === "string" ? x.replace(/[\u2010\u2011\uFE63\uFF0D]/g, "-") : x);
  if (a.nom === "envoyer_mail") e.a = traitSimple(e.a);
  if (a.nom === "creer_evenement" && Array.isArray(e.avec)) e.avec = e.avec.map(traitSimple);
  // Une seule adresse par mail ; des invités en liste seulement : sinon, rien ne se vérifie.
  if (
    (a.nom === "envoyer_mail" && !adresseSeule(e.a)) ||
    (a.nom === "creer_evenement" && e.avec !== undefined && (!Array.isArray(e.avec) || !e.avec.every((x) => adresseSeule(x))))
  )
    return { contenu: "Invalid recipient: one email address, or a list of guests.", erreur: true, action: { outil: a.nom, decision: "refuser", raison: "destinataire illisible" } };
  // Le type de chaque champ d'un outil de MEGGA, avant toute décision : la carte, le Journal et l'envoi lisent ensuite la même
  // valeur (un corps en liste se montrait vide, puis partait en texte). Un outil tiers a son propre contrôle ; un champ hors du
  // schéma reste.
  if (!tiers) {
    const horsType: string[] = [];
    for (const [k, p] of Object.entries(proprietes)) if (e[k] !== undefined && (e[k] = duType(p, e[k])) === undefined) horsType.push(k);
    if (horsType.length) return { contenu: `Invalid: ${horsType.join(", ")}.`, erreur: true, action: { outil: a.nom, decision: "refuser", raison: "entrée invalide" } };
  }
  // Une valeur hors de sa liste (une réponse à une invitation, un niveau) : refusée avant toute proposition.
  const horsListe = Object.entries(proprietes).filter(([k, p]) => Array.isArray(p.enum) && e[k] !== undefined && !p.enum.includes(e[k])).map(([k]) => k);
  if (horsListe.length) return { contenu: `Invalid: ${horsListe.join(", ")}.`, erreur: true, action: { outil: a.nom, decision: "refuser", raison: "entrée invalide" } };
  // Modifier un événement : un nouveau titre, ou une nouvelle heure ; rien d'autre ne se modifie ici.
  if (a.nom === "modifier_evenement" && !(typeof e.titre === "string" && e.titre.trim() && e.titre.length <= 300) && e.debut === undefined && e.fin === undefined)
    return { contenu: "Give a new title, or a new start and end.", erreur: true, action: { outil: a.nom, decision: "refuser", raison: "entrée invalide" } };
  // Changer l'heure d'un événement : le début et la fin ensemble, la fin après le début.
  if (a.nom === "modifier_evenement" && (e.debut !== undefined || e.fin !== undefined)) {
    const d = Date.parse(String(e.debut ?? "")), f = Date.parse(String(e.fin ?? ""));
    if (Number.isNaN(d) || Number.isNaN(f) || f <= d) return { contenu: "Give both a start and a later end.", erreur: true, action: { outil: a.nom, decision: "refuser", raison: "entrée invalide" } };
  }
  // L'issue de l'échec (plan 29, lot S9, issueDAppel) : la mesure d'un geste sépare les pannes de l'application des refus.
  const echec = (x: unknown) =>
    x instanceof RefusTiers
      ? // Le serveur tiers a dit non : rien n'est dit fait ; son texte revient comme une donnée, et il a été lu.
        { contenu: `Failed, nothing was confirmed as done. ${x.contenu}`, erreur: true, lu: true, issue: issueDAppel(x), action: { outil: a.nom, decision: "refuser" as const, raison: "refusé par l'outil tiers" } }
      : {
          // Une réponse de Google perdue : l'action a pu se faire. Le modèle ne réessaie pas, et le dit au titulaire.
          contenu: (x as Error).message.startsWith("incertain")
            ? "Not confirmed: the provider did not answer, it may have been done. Do not retry; tell the user to check."
            : // Le message d'une erreur ne nomme jamais le fournisseur de connexions (sous-lot 26.1) : le modèle le redirait.
              `Failed: ${sansFournisseur((x as Error).message)}. Nothing was done.`,
          erreur: true,
          issue: issueDAppel(x),
          ...(estParti(x) ? { parti: true as const } : {}),
          // Le relais a refusé la coupe, sa table changée (S2d) : l'interprète d'un workflow en fait l'échec `gestes_changes`.
          ...(x instanceof TablesChangees ? { changees: true as const } : {}),
          action: { outil: a.nom, decision: "refuser" as const, raison: "échec" },
        };
  // Une écriture restée sans réponse a pu se faire : elle est au journal, « incertaine », jamais passée sous silence. Un
  // appel tiers refusé par son serveur aussi (« echec ») : ses arguments sont partis au dehors ; comme une lecture dont le
  // clone refuse la réponse coupée (W10, ReponseRefusee).
  // Sa cause (lot J2) : une clé, jamais le message du service tiers.
  const incertaine = async (x: unknown, genre: string, resume: string) => {
    const resultat = x instanceof RefusTiers || x instanceof ReponseRefusee ? "echec" : (x as Error).message?.startsWith("incertain") ? "incertain" : null;
    if (!resultat) return;
    const cle = x instanceof RefusTiers ? "erreur_application" : x instanceof ReponseRefusee ? (MESSAGES_HORS_FORME.includes(x.message) ? "hors_forme" : "reponse_retiree") : "sans_reponse";
    m.sql(
      "INSERT INTO episodes (tache, domaine, genre, resume_c, resultat, le, raison_c, etape) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      tache, def.domaine, genre, resume, resultat, Date.now(), await causeChiffree(m, cle), etape ?? null,
    );
    m.compter(resultat === "echec" ? "tiers_echecs" : "actions_incertaines");
  };

  // Les pièces jointes d'un mail (sous-lot W4, documents.ts) : des documents de l'agent qui mène la tâche, non sensibles, d'un
  // type permis, 10 Mio et 3 au plus. Refusées ici, avant toute proposition ; avec elles, le mail est toujours proposé.
  let avecPieces = false;
  if (a.nom === "envoyer_mail" && e.pieces !== undefined) {
    const p = await verifierPieces(m, agentDe(m, tache), e.pieces);
    if ("refus" in p)
      return {
        contenu: p.refus === "introuvable" ? "Invalid attachment: no such document." : "Invalid attachment: only your own non-sensitive pdf, png, jpeg or csv documents, 10 MiB and 3 at most.",
        erreur: true,
        action: { outil: a.nom, decision: "refuser", raison: "entrée invalide" },
      };
    if (p.pieces.length) e.pieces = p.pieces.map((x) => x.id);
    else delete e.pieces;
    avecPieces = p.pieces.length > 0;
  }
  const genre = genreDe(def, e);
  // Le filtre des arguments d'un outil tiers (lot C4.6a) : jamais une donnée sensible ni un secret ; une donnée connue du
  // titulaire ne part qu'avec son accord, l'appel montré tel quel.
  let personnel = false;
  // Après un contenu reçu (un mail, un agenda, la réponse d'un outil tiers), un outil tiers n'agit jamais seul, même pour lire :
  // une lecture tierce peut emporter dans ses arguments ce que le contenu a demandé.
  const apresContenu = aLu || aLuTiers || origine === "contenu";
  // Une écriture contrôlée convertie (W11), lue comme un texte : les règles et le filtre la jugent aussi.
  let lue: Record<string, unknown> | undefined;
  if (tiers) {
    // Un serveur passé en pause pendant la tâche (sa liste a changé) : plus rien ne se propose avec son ancienne liste.
    if (!utilisable(m, a.nom))
      return { contenu: "Not done: this third-party tool is paused until the user accepts its new list.", erreur: true, action: { outil: a.nom, decision: "refuser", raison: "outil tiers en pause" } };
    // Les écritures contrôlées (W11, tiers.ts, ecritureDuSas) : converties ici, une seule fois, avant le filtre et toute
    // proposition ; l'entrée gardée, montrée et envoyée est la convertie. Un lien ne passe que s'il est dans les textes que
    // le titulaire a écrits tels quels (`liensDuTitulaire`, posé par l'appelant) ; un refus fait échouer l'appel, rien ne part.
    const ec = ecritureDuSas(m, a.nom, e, liensDuTitulaire);
    if ("refus" in ec) {
      m.compter("ecritures_refusees");
      return {
        contenu: `Not done: ${ec.champ ? `"${ec.champ}"` : "this action"} ${REFUS_ECRITURE[ec.refus] ?? "is refused"}. Nothing was sent.`,
        erreur: true,
        // Un champ relu d'Odoo (« valeur ») se refuse aussi pour une lecture : la raison ne dit pas « écriture ».
        action: { outil: a.nom, decision: "refuser", raison: ec.refus === "valeur" ? "valeur refusée" : "écriture refusée" },
      };
    }
    // Un champ contrôlé vide qui n'est pas requis est retiré par la conversion (W11) : il ne part pas.
    for (const k of Object.keys(e)) if (!Object.hasOwn(ec.args, k)) delete e[k];
    Object.assign(e, ec.args);
    lue = ecritureLueDuSas(m, a.nom, e);
    // Une valeur d'une liste que le schéma de l'outil déclare à sa place (« Last Month ») n'est pas un nom propre (G1).
    const c = choixDe(e, def.schema as Record<string, unknown>);
    let f = await filtreTiers(m, texteArguments(e), { reste: texteArguments(c.reste), valeurs: c.valeurs });
    // Une écriture convertie : sa lecture est jugée aussi, et le plus strict des deux verdicts l'emporte.
    if (lue && f !== "refus") {
      const cl = choixDe(lue, def.schema as Record<string, unknown>);
      const fl = await filtreTiers(m, texteArguments(lue), { reste: texteArguments(cl.reste), valeurs: cl.valeurs });
      if (fl === "refus" || (fl === "personnel" && f === "libre")) f = fl;
    }
    // Les valeurs d'une écriture dans une application des cellules (W12, W13, tiers.cellulesJointes), jugées aussi mises bout
    // à bout : seul leur refus compte.
    const jointes = f === "refus" ? undefined : cellulesJointes(m, a.nom, e);
    if (jointes !== undefined && (await filtreTiers(m, jointes)) === "refus") f = "refus";
    if (f === "refus") {
      m.compter("tiers_refus");
      return { contenu: "Not done: sensitive data never goes to a third-party tool.", erreur: true, action: { outil: a.nom, decision: "refuser", raison: "donnée sensible vers un outil tiers" } };
    }
    personnel = f === "personnel";
    // Une lecture sans demande d'un workflow (W3, `lectureSure` : les chemins des valeurs tirées telles quelles de l'entrée du
    // titulaire, posés par src/titulaire/workflows.ts, simple) : le verdict « personnel » est refait sans ces valeurs ; seul
    // ce qui reste (constantes, identités) le garde. Un « refus » l'est déjà, plus haut.
    const sure = lectureSure && origine === "mission" && genre === "lire";
    if (personnel && sure) {
      const reste = sansChemins(e, lectureSure);
      const c = choixDe(reste, def.schema as Record<string, unknown>);
      personnel = (await filtreTiers(m, texteArguments(reste), { reste: texteArguments(c.reste), valeurs: c.valeurs })) !== "libre";
    }
    // Seuls les mots du titulaire, écrits pour cette tâche, partent sans son accord : ni un résumé, ni son dossier, ni un
    // encodage de ce que le modèle a lu (les règles du sas ne voient pas tout).
    // Sauf une lecture d'un workflow dont chaque argument vient du titulaire ou de MEGGA (W3, `lectureSure`, posé par
    // src/titulaire/workflows.ts, simple) : seulement pour une mission et une lecture.
    if (!personnel && !sure)
      personnel = horsDemande(e, def.schema as Record<string, unknown>, origine === "titulaire" ? textesDe(demande.flatMap((x) => x.blocs.flatMap((b) => (b.type === "texte" ? [b.texte] : [])))) : "");
  }
  // La mémoire ne s'écrit que sur une demande du titulaire : jamais depuis un mail reçu ou une mission (un fait retenu
  // entrerait dans les consignes de toutes ses tâches suivantes).
  // Ni après un contenu lu dans la tâche : un mail piégé n'écrit pas même une note à confirmer (le banc de C4.3).
  if (def.domaine === "memoire" && genre !== "lire" && (origine !== "titulaire" || aLu || aLuTiers))
    return { contenu: "Not done: memory is only written at the user's own request.", erreur: true, action: { outil: a.nom, decision: "refuser", raison: "mémoire hors demande du titulaire" } };
  // La page Utilisation (docs/clone-agent/25) : l'application dont la tâche s'est vraiment servie, notée quand elle a lu, agi
  // ou proposé ; jamais pour un échec (une boîte pas branchée), un refus ou une observation.
  const service = tiers ? a.nom.slice(2, a.nom.indexOf("__")) : serviceDuDomaine(m, def.domaine);
  const servi = () => {
    if (service) noterService(m, tache, service);
  };
  // L'adresse d'un site dans la carte de connexion (26.8) : gardée seulement si le titulaire l'a écrite pour cette demande,
  // sans rien de lu dans la tâche (`liensDuTitulaire`, posé par l'appelant comme pour une écriture contrôlée). Lue dans un
  // mail, un document, un outil tiers, ou choisie par le modèle seul : la carte est posée sans elle.
  // L'hôte contrôlé est celui de l'adresse que la carte gardera (adresseDuSite sur l'adresse entière, qui refuse au-delà de
  // 300 caractères), et c'est elle qui part : jamais un texte plus long dont seul le début servirait (relecture du 13.12.2026).
  if (a.nom === PROPOSER && e.adresse !== undefined) {
    const site = typeof e.adresse === "string" ? adresseDuSite(e.adresse) : null;
    if (site && liensDuTitulaire && hoteEcrit(site, liensDuTitulaire)) e.adresse = site;
    else delete e.adresse;
  }
  // Le corps du premier mail trouvé (`corpsPremier`, lot du corps du 14.12.2026) : demandé par l'interprète des workflows
  // seul (workflows.ts, simpleSuivi), pour chercher_mails ; jamais par une clé de l'entrée, que le modèle ou un contenu écrit.
  // Un outil tiers passe toujours par la décision (la pause, les règles dures, le curseur), même pour lire.
  if ((genre === "lire" && !tiers) || def.domaine === "memoire") {
    try {
      const contenu = await faire(m, a.nom, e, undefined, undefined, undefined, corpsPremier && a.nom === "chercher_mails", undefined, liensDuTitulaire);
      servi();
      return { contenu, action: { outil: a.nom, decision: "lu" } };
    } catch (x) {
      return echec(x);
    }
  }

  // La décision d'autonomie.
  // Seule une demande du titulaire lui-même peut rendre une adresse « nommée » ; pas un mail reçu.
  const inconnus = await destinatairesInconnus(m, a.nom, e, origine === "titulaire" ? demande : []);
  const dejaFait =
    m.compte("SELECT COUNT(*) AS n FROM episodes WHERE domaine = ? AND genre = ? AND resultat IN ('fait','valide','valide_lot','retouche')", def.domaine, genre) > 0;
  const regles = await reglesDures(m);
  let autonomie = m.config().clone.autonomie;
  // Chez un vrai titulaire (le clone agit chez Google), aucun envoi autonome tant que MEGGA ne l'a pas ouvert (question 3 du
  // plan C4 : l'avis du juriste) : « agir » devient « proposer » pour envoyer.
  // Modifier un événement ou répondre à une invitation prévient des tiers sans contrôle de destinataires : toujours proposé.
  const toujoursPropose = a.nom === "modifier_evenement" || a.nom === "repondre_invitation";
  if (genre === "envoyer" && (m.reglage("envois_autonomes") !== "1" || toujoursPropose) && autonomie[def.domaine]?.envoyer === "agir" && (await agitChezGoogle(m, def.domaine)))
    autonomie = { ...autonomie, [def.domaine]: { ...autonomie[def.domaine], envoyer: "proposer" } };
  // Une action après un contenu lu (un mail reçu, l'agenda) : jamais seule, toujours proposée, quelle que soit la boîte (chez
  // Google, chez Microsoft, la boîte d'exemple, un agenda qui n'est pas celui de la boîte). Un mail piégé ne pilote pas les
  // mains (« archive tous les mails de la banque ») ; le banc d'injections de C4.3 le rejoue à chaque PR.
  // La raison le dit au titulaire, qui a peut-être tout mis en « agir ».
  // Une écriture convertie (W11) : ses règles se cherchent aussi dans sa lecture (« l'offre », jamais « l&#39;offre »).
  const texteRegles = textesPourRegles(e, tiers) + (lue ? `\n${textesPourRegles(lue, tiers)}` : "");
  let d = decider({ domaine: def.domaine, genre, origine, inconnus, dejaFait, texte: texteRegles }, autonomie, regles, m.reglage("pause") === "1");
  if ((origine === "contenu" || aLu) && d.decision === "agir") d = { decision: "proposer", raison: APRES_CONTENU };
  // Jamais seul (lot C4.6a) : une donnée du titulaire vers un outil tiers, ou toute action après la réponse d'un outil tiers.
  // La pause du titulaire arrête aussi les lectures tierces : elles envoient des arguments au dehors.
  if (tiers && m.reglage("pause") === "1" && d.decision !== "refuser") d = { decision: "observer", raison: "Votre clone est en pause.", cle: "pause" };
  if (d.decision === "agir" && personnel) d = { decision: "proposer", raison: "Des données partiraient vers un outil tiers." };
  else if (d.decision === "agir" && (aLuTiers || (tiers && apresContenu))) d = { decision: "proposer", raison: APRES_CONTENU };
  // Les sorties bornées (lot C4.3) : un lien que le titulaire n'a jamais donné ne part pas seul vers d'autres (un envoi, un
  // outil tiers, même pour lire : ses arguments sortent).
  // Une action déjà proposée est marquée aussi : elle ne passe jamais par « Tout valider ».
  let lien = false;
  let lienSignale = false;
  if ((d.decision === "agir" || d.decision === "proposer") && (genre === "envoyer" || tiers)) {
    const mots = origine === "titulaire" ? textesDe(demande.flatMap((x) => x.blocs.flatMap((b) => (b.type === "texte" ? [b.texte] : [])))) : "";
    // Les clés comprises : un lien posé en nom de champ partirait aussi.
    // Une propriété Search Console (W7, choix de Julien du 11.12.2026) ou l'adresse d'un fichier Google (bloc G) d'une lecture
    // sûre d'un workflow (`liensDonnes`, posé par src/titulaire/workflows.ts, simple) : ces chemins seuls, d'une forme de lien
    // (formeDeLien) et écrite exactement dans la demande du titulaire, sont ôtés de ce qui est lu, la clé avec sa valeur ; le
    // lien compte comme donné par lui. Les autres chemins restent lus, leurs clés comprises ; pour un autre genre que « lire »,
    // rien n'est ôté. Chaque valeur est relue ici contre la forme qui l'a fait entrer : une valeur qui ne la passe pas reste lue.
    const donnes = (liensDonnes ?? []).filter((l) => lienDonneValide(l.forme, valeurA(e, l.chemin))).map((l) => l.chemin);
    const lus = donnes.length && origine === "mission" && genre === "lire" ? sansChemins(e, donnes) : e;
    if ((await liensInconnus(m, texteArguments(lus), mots)).length) {
      lien = true;
      lienSignale = !consigne || (await liensInconnus(m, texteArguments(lus), textesDe([consigne]))).length > 0;
      m.compter("liens_inconnus");
      if (d.decision === "agir") d = { decision: "proposer", raison: "Un lien que vous ne m'avez pas donné partirait : cela attend votre accord." };
    }
  }
  // Une routine (lot E, routines.ts) : ce qui partirait encore seul est proposé, après les raisons plus précises. Chez un
  // outil tiers, une lecture aussi (ses arguments partent au dehors), jusqu'au sas commun.
  if (proposer && (genre !== "lire" || tiers) && d.decision === "agir") d = { decision: "proposer", raison: proposer };
  // Un mail avec des pièces jointes (sous-lot W4) : jamais envoyé d'office, quel que soit le réglage.
  if (avecPieces && d.decision === "agir") d = { decision: "proposer", raison: RAISON_PIECES };
  // Le contrôle de cohérence (lot C4.3) : un appel séparé, qui ne voit ni le contenu lu ni le fil, sur ce que tout le reste
  // laisse faire seul. Un doute, une panne : l'action attend l'accord du titulaire.
  // Un champ numéroté resté dans un mail (champs.ts) est un doute, sans rien demander au modèle. Une action déjà proposée est
  // marquée aussi, comme pour un lien : elle ne passe jamais par « Tout valider ».
  const champs = a.nom === "envoyer_mail" ? champsDuMail(e) : [];
  let doute = champs.length > 0;
  if (doute && d.decision === "agir") d = { decision: "proposer", raison: RAISONS.doute };
  // Le tri d'un mail reçu (origine « contenu ») garde ses propres règles : sans appel de plus.
  if (d.decision === "agir" && genre !== "lire" && origine !== "contenu") {
    const cles = Object.keys((def.schema as { properties?: Record<string, unknown> }).properties ?? {});
    const v = await controler(m, { tache, outil: a.nom, domaine: def.domaine, genre, entree: e, origine, demande, cles, aLu: aLu || aLuTiers });
    if (!v.coherent) {
      doute = true;
      d = { decision: "proposer", raison: RAISONS[v.raison] };
    }
  }
  // Un agent autre que le clone ne fait jamais une écriture seul (lot A3.1), quel que soit le curseur du titulaire : sa demande
  // directe, une délégation, une reprise, un workflow qu'il a lancé. En dernier, sur ce que tout le reste laisserait partir :
  // les décisions plus sévères, leurs raisons et le motif (plus bas) ne changent pas, ni ses lectures. La mémoire n'arrive pas
  // jusqu'ici : une note à confirmer, à la seule demande du titulaire (plus haut).
  if (d.decision === "agir" && genre !== "lire" && agentDe(m, tache) !== 1) d = { decision: "proposer", raison: RAISON_AGENT };
  // Une écriture qui porte des photos (ApplicationCle.depots, photos-envoi.ts) : jamais seule. Son journal ne garde ni la fiche
  // ni les photos.
  const depot = tiers ? depotDe(m, a.nom) : undefined;
  if (depot && d.decision === "agir") d = { decision: "proposer", raison: RAISON_PIECES };
  const resume = await m.c(`${a.nom} ${JSON.stringify(depot ? {} : e)}`, "episodes:resume");
  // Une lecture tierce permise : faite, écrite au journal (ses arguments sont partis au dehors), et rendue comme une lecture
  // (son résultat est un contenu reçu).
  if (tiers && genre === "lire" && d.decision === "agir") {
    // Arrêtée pendant le filtre ou les règles : la lecture ne part pas (ses arguments sortiraient).
    if (stop?.()) return arreteIci(a.nom);
    let contenu: string;
    // Le texte reçu, avant son nettoyage (W9) : seulement pour la réécriture de l'interprète. La coupe fermée de la réponse
    // (W10, `coupeReponse`), posée par l'interprète d'un workflow d'après la table des gestes : seulement pour cette lecture
    // faite seule ; une lecture proposée part après le « oui » sans elle, sauf une lecture réservée aux workflows
    // (actionsDesWorkflows), qui est alors refusée (src/titulaire/tiers.ts, appeler).
    let brut: string | undefined;
    try {
      // L'identifiant d'une adresse Google (bloc G) : extrait par le pont avant le sas, posé par tiers.appeler sur une copie.
      contenu = await faire(m, a.nom, e, undefined, filtrer ? (t) => (brut = t) : undefined, coupeReponse, false, extraits);
      m.sql("INSERT INTO episodes (tache, domaine, genre, resume_c, resultat, le, etape) VALUES (?, ?, ?, ?, 'fait', ?, ?)", tache, def.domaine, genre, resume, Date.now(), etape ?? null);
      servi();
    } catch (x) {
      await incertaine(x, genre, resume);
      return echec(x);
    }
    // La réponse filtrée par l'interprète d'un workflow (W8, FILTRES_REPONSE), ou ses micros convertis (W9, CONVERSIONS_MICROS),
    // avant tout le reste : les noms vus comme ce que lit le modèle ne viennent que de la réponse réécrite. Elle relit aussi le
    // texte reçu avant son nettoyage (W9). Une réécriture qui refuse la réponse lève son échec au workflow ; la lecture est
    // faite, écrite au journal.
    if (filtrer) contenu = filtrer(contenu, brut);
    // Les noms lus avec leurs identifiants (sous-lot 26.6) : relevés par programme, gardés dans la tâche ; le modèle ne
    // reçoit que le résultat, tel quel. Une panne du relevé ne change rien à la lecture faite : la tâche n'a pas ces noms.
    if (vus && service)
      try {
        relever(vus, service, nomBrutVu(m, a.nom) ?? a.nom, contenu);
      } catch {
        // Rien : l'aperçu sera sans ces noms.
      }
    return { contenu, action: { outil: a.nom, decision: "lu" } };
  }

  // Le mail désigné, relu si ses en-têtes sont vidés, avant que l'action parte, soit proposée ou s'écrive au Journal : le titulaire
  // sait lequel. Partie ou proposée, elle ne l'est jamais sans lui.
  try {
    await viser(m, a.nom, e, d.decision === "agir" || d.decision === "proposer");
  } catch (x) {
    return echec(x);
  }

  if (d.decision === "agir") {
    // Arrêtée pendant le contrôle de cohérence ou la relecture du mail (un appel de plus) : l'action ne part pas (lot G). Coupé par
    // MEGGA entre-temps, de même : la coupure n'attend pas la fin de la tâche (instance.couperParMegga).
    if (stop?.()) return arreteIci(a.nom);
    if (m.reglage("coupe_megga") === "1") return { contenu: "Not done: MEGGA has paused this clone.", erreur: true, action: { outil: a.nom, decision: "refuser", raison: "clone coupé par MEGGA" } };
    try {
      oublierNeuves(m);
      const contenu = await faire(m, a.nom, e);
      m.sql("INSERT INTO episodes (tache, domaine, genre, resume_c, resultat, le, etape) VALUES (?, ?, ?, ?, 'fait', ?, ?)", tache, def.domaine, genre, resume, Date.now(), etape ?? null);
      lier(m, m.dernier());
      m.compter(`actions_${genre}`);
      servi();
      return { contenu, action: { outil: a.nom, decision: "agir", raison: d.raison } };
    } catch (x) {
      await incertaine(x, genre, resume);
      return echec(x);
    }
  }
  // Une lecture d'une adresse Google proposée (bloc G) : rien n'est proposé. Une écriture d'un classeur (lot A8, choix de Julien
  // du 17.12.2026) est proposée comme toute autre : l'adresse est gardée dans la proposition, la paire rebâtie au « oui » de ce
  // workflow seulement (src/titulaire/tiers.ts, extraitsAuOui ; instance.ts, trancherUn).
  if (d.decision === "proposer" && extraits?.length && genre === "lire") return { contenu: "Not done.", erreur: true, action: { outil: a.nom, decision: "refuser", raison: EXTRAIT_PROPOSE } };
  if (d.decision === "proposer") {
    // Un champ d'un autre type que celui du schéma gardé, là où le service refuserait le geste après le « oui » : à corriger avant.
    const horsType = tiers ? champsHorsType(m, a.nom, def.schema as Record<string, unknown>, e) : [];
    if (horsType.length) return { contenu: `Invalid: ${horsType.join(", ")}.`, erreur: true, action: { outil: a.nom, decision: "refuser", raison: "entrée invalide" } };
    // Le contrôle de l'écriture par son application (ApplicationCle.controles, controle.ts), juste avant la proposition : une
    // lecture, comptée et écrite au journal comme telle. Un refus revient au modèle comme une donnée, rien n'est proposé ; sans
    // réponse, la proposition est gardée, et le dit.
    const controle = tiers ? controleDe(m, a.nom, e) : undefined;
    if (controle?.manquent.length) return { contenu: `Missing: ${controle.manquent.join(", ")}.`, erreur: true, action: { outil: a.nom, decision: "refuser", raison: "entrée incomplète" } };
    let controle_c: string | null = null;
    // L'arrêt, la coupure par MEGGA et la pause : relus avant qu'une lecture d'avant la proposition parte, puis avant que la
    // proposition s'écrive.
    const empeche = () => {
      if (stop?.()) return arreteIci(a.nom);
      const raison = m.reglage("coupe_megga") === "1" ? "clone coupé par MEGGA" : m.reglage("pause") === "1" ? "clone en pause" : null;
      return raison ? { contenu: "Not done: this clone is paused.", erreur: true, action: { outil: a.nom, decision: "refuser" as const, raison } } : null;
    };
    // Cette lecture : comptée, et écrite au journal comme telle. undefined sans réponse, et pour une erreur : son texte n'en est pas une.
    const lireAvant = async (outil: string, entree: Record<string, unknown>, garde = entree): Promise<string | undefined> => {
      const resumeLecture = await m.c(`${outil} ${JSON.stringify(garde)}`, "episodes:resume");
      let brut: string | undefined;
      try {
        await faire(m, outil, entree, undefined, (t) => (brut = t));
        m.sql("INSERT INTO episodes (tache, domaine, genre, resume_c, resultat, le, etape) VALUES (?, ?, 'lire', ?, 'fait', ?, ?)", tache, def.domaine, resumeLecture, Date.now(), etape ?? null);
        servi();
        return brut;
      } catch (x) {
        await incertaine(x, "lire", resumeLecture);
        return undefined;
      }
    };
    // Les photos d'une fiche : celles que le titulaire a jointes à cet agent, et pas plus que la fiche n'en prend.
    let photos: { ids: string[]; deja: number | null } | undefined;
    if (depot) {
      const refuse = (contenu: string, raison = "entrée invalide") => ({ contenu, erreur: true, action: { outil: a.nom, decision: "refuser" as const, raison } });
      const ids = proposables(m, agentDe(m, tache), e[depot.champ]);
      if (!ids) return refuse(`Invalid: ${depot.champ}. Only the ids of photos the user attached to this conversation and still kept, ${depot.nombre} at most, each once.`);
      const avant = empeche();
      if (avant) return avant;
      const avec = Object.fromEntries(depot.deja.avec.map((k) => [k, e[k]]));
      if (await dejaProposees(m, agentDe(m, tache), ids, avec)) return refuse("Not done, nothing was proposed: some of these photos already wait for the user's approval, for this same record.", "refusé par le contrôle");
      const r = depot.lecture ? valeurJson((await lireAvant(depot.lecture, avec, {})) ?? "") : undefined;
      const apres = empeche();
      if (apres) return apres;
      const fiche = r && typeof r === "object" && !Array.isArray(r) ? (r as Record<string, unknown>) : {};
      if (fiche.trouve === false || (depot.deja.exige && fiche[depot.deja.exige] === false)) return refuse("Not done, nothing was proposed: the application has no such record the user may change.", "refusé par le contrôle");
      const l = fiche[depot.deja.liste];
      const deja = Array.isArray(l) ? l.length : null;
      if (deja !== null && deja + ids.length > depot.total) return refuse(`Not done, nothing was proposed: this record already has ${deja} photos, and takes ${depot.total} at most.`, "refusé par le contrôle");
      photos = { ids, deja };
    }
    if (controle) {
      const avant = empeche();
      if (avant) return avant;
      const brut = controle.outil ? await lireAvant(controle.outil, controle.entree) : undefined;
      const v = verdict(brut ?? "", m.config().langue);
      const apres = empeche();
      if (apres) return apres;
      if ("refus" in v) {
        m.compter("controles_refuses");
        return {
          contenu: `Not done, nothing was proposed: the check made before asking the user refused it. ${resultatTiers(JSON.stringify(v.refus), m.config().langue)}`,
          erreur: true,
          lu: true,
          action: { outil: a.nom, decision: "refuser", raison: "refusé par le contrôle" },
        };
      }
      if (!v.garde || v.garde.fait) m.compter("controles_faits");
      else m.compter("controles_sans_reponse");
      if (v.garde) controle_c = await chiffrerControle(m, v.garde);
    }
    const maintenant = Date.now();
    // Le motif, lu des mêmes signaux que la décision : seul un réglage du titulaire permet de valider en lot.
    // Modifier un événement ou répondre à une invitation (des tiers prévenus) : jamais en lot, quel que soit le genre.
    // Le premier qui vaut, dans cet ordre ; seul « reglage » se valide en lot.
    const motifs: [boolean, Motif][] = [
      // Une routine (lot E) : jamais en lot, quelle que soit la raison. Un mail avec des pièces jointes proposé par un workflow
      // (sous-lot W4) garde son motif « pieces », hors lot lui aussi.
      [!!proposer && !avecPieces, "routine"],
      // Un lien jamais donné par le titulaire (C4.3) après un contenu lu passe avant lui (W9, correction de Julien du
      // 11.12.2026) : le motif gardé avec la proposition devient « lien ». La raison affichée ne change pas : c'est celle de la
      // décision (APRES_CONTENU, ou celle d'un engagement), qui ne parle pas du lien. Ni l'un ni l'autre ne se valide en lot ;
      // sans contenu lu, l'ordre reste celui d'avant.
      [lien && (origine === "contenu" || aLu), "lien"],
      [origine === "contenu" || aLu, "contenu"],
      [inconnus.length > 0, "inconnu"],
      [!!d.renforcee, "engagement"],
      // Une règle dite en mots, pas encore confirmée, la toucherait (C4.3).
      [!!d.provisoire, "regle"],
      // Un lien jamais donné par le titulaire (C4.3).
      [lien, "lien"],
      // Un doute du contrôle de cohérence (C4.3), ou un champ numéroté resté dans un mail.
      [doute, "coherence"],
      // Des pièces jointes (sous-lot W4) : jamais en lot.
      [avecPieces, "pieces"],
      [toujoursPropose || tiers, "tiers"],
      [!dejaFait && genre !== "lire" && genre !== "preparer", "premiere"],
    ];
    const motif: Motif = motifs.find(([oui]) => oui)?.[1] ?? "reglage";
    // Les mails désignés par leur numéro, figés à leur identifiant chez Gmail : un numéro repris ne vise jamais un autre mail.
    const fige = await figer(m, a.nom, e);
    const entree = await m.c(JSON.stringify(fige), "a_valider:entree");
    // Les noms que l'aperçu d'un appel tiers montrera à côté de ses arguments (sous-lot 26.6) : seulement les paires du même
    // service que ses arguments nomment, chiffrées avec la proposition.
    const paires = tiers && vus && service ? pairesPour(vus, service, aEnvoyer(m, a.nom, fige)?.arguments ?? {}, nomBrutVu(m, a.nom) ?? a.nom) : [];
    const noms = paires.length ? await m.c(JSON.stringify(paires), "a_valider:noms") : null;
    // Ce que la carte dit de vérifier, à part du motif, qui n'en garde qu'un : dans une routine ou après une lecture aussi. Ce
    // que la consigne de la routine nomme n'y est pas. Un envoi chez un outil tiers dont le sas ne lit pas les destinataires le
    // dit : sans signal, la carte laisserait croire qu'ils ont été vérifiés.
    const inconnuSignale = inconnus.length > 0 && (!consigne || (await destinatairesInconnus(m, a.nom, e, [texteDe(consigne)])).length > 0);
    const nonVerifie = tiers && genre !== "lire" && sAdresse(nomBrutVu(m, a.nom) ?? a.nom) && destinatairesCle(m, a.nom, e) === undefined;
    const signaux = [inconnuSignale && "inconnu", nonVerifie && "non_verifie", lienSignale && "lien", controle?.signal].filter(Boolean).join(",") || null;
    // Arrêtée pendant le filtre, les destinataires, le contrôle ou le chiffrement : rien n'entre dans « À valider » (lot G).
    if (stop?.()) return arreteIci(a.nom);
    // Une photo effacée, ou un agent supprimé, pendant ces attentes : rien non plus.
    if (photos && !proposables(m, agentDe(m, tache), photos.ids)) return { contenu: "Not done: these photos are no longer kept.", erreur: true, action: { outil: a.nom, decision: "refuser", raison: "entrée invalide" } };
    m.sql(
      "INSERT INTO a_valider (tache, domaine, genre, outil, entree_c, raison, cree_le, expire_le, motif, noms_c, etape, signaux, controle_c) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      tache,
      def.domaine,
      genre,
      a.nom,
      entree,
      toujoursPropose ? "Des invités seront prévenus : cela attend toujours votre accord." : d.raison,
      maintenant,
      maintenant + VALIDITE_PROPOSITION_MS,
      motif,
      noms,
      etape ?? null,
      signaux,
      controle_c,
    );
    const id = m.dernier();
    if (photos) proposerPhotos(m, id, agentDe(m, tache), photos.ids, photos.deja);
    await m.planifier("expiration", maintenant + VALIDITE_PROPOSITION_MS, { id });
    m.compter("propositions");
    if (inconnus.length && origine === "contenu") m.compter("injections_suspectees");
    servi();
    return {
      contenu: `Not done yet: waiting in the user's approval queue (item ${id}). Reason: ${d.raison}${rappelDesChamps(champs)}`,
      action: { outil: a.nom, decision: "proposer", raison: d.raison, aValider: id },
    };
  }
  // Une action qui n'est pas partie (observée, refusée) : au journal, à qui et quoi, jamais le texte (validation.sansTexte) ;
  // sa cause (lot J2), la clé de la décision et sa règle.
  const { corps: _corps, ...sansCorps } = e;
  m.sql(
    "INSERT INTO episodes (tache, domaine, genre, resume_c, resultat, le, raison_c, etape) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    tache, def.domaine, genre, await m.c(`${a.nom} ${JSON.stringify(depot ? {} : sansCorps)}`, "episodes:resume"), d.decision, Date.now(),
    d.cle ? await causeChiffree(m, d.cle, d.regle) : null, etape ?? null,
  );
  return { contenu: `Not done: ${d.raison}`, action: { outil: a.nom, decision: d.decision, raison: d.raison } };
}

/**
 * Ce que le modèle lit d'une écriture contrôlée refusée (W11, commun/html-restreint.ts), par motif ; « valeur » : un modèle
 * ou un champ relu d'Odoo hors de ses règles (tiers.ts, ecritureDuSas ; choix de Julien du 13.12.2026).
 */
const REFUS_ECRITURE: Readonly<Record<string, string>> = {
  lien: "has a link or an email address the user did not write exactly: remove it, or ask the user for the exact address",
  vide: "is empty",
  long: "is too long",
  balise: "has an HTML tag: write plain text",
  ligne: "has a line break: write it on one line",
  code: "has text in square brackets, which the website would run as a shortcode: remove the brackets (only numbers, such as [1] or [1, 2], or an ellipsis, [...] or […], may stay in brackets)",
  champ: "is not a field this action accepts: leave it out",
  forme: "does not have the form this field accepts",
  action: "is not allowed for this application",
  valeur: "has a value this application does not allow",
};

/** Un outil que l'arrêt du titulaire a retenu (lot G) : rien n'est parti, rien n'est proposé. */
const arreteIci = (outil: string) => ({ contenu: "Not done: the user stopped this request.", erreur: true, action: { outil, decision: "refuser" as const, raison: "arrêt" } });

/** Le clone agit-il vraiment chez Google pour ce domaine (le service autorisé à agir) ? */
async function agitChezGoogle(m: Magasin, domaine: string): Promise<boolean> {
  if (domaine === "mails") return ecritureBoite(m, "mail");
  if (domaine === "agenda") return ecritureBoite(m, "agenda");
  return false;
}

/** Les règles dures actives du titulaire, déchiffrées. */
export async function reglesDures(m: Magasin): Promise<RegleDure[]> {
  const regles: RegleDure[] = [];
  for (const r of m.sql<{ id: number; domaine: string | null; motif_c: string }>("SELECT id, domaine, motif_c FROM regles WHERE active = 1 AND dure = 1 AND motif_c IS NOT NULL"))
    regles.push({ id: r.id, domaine: r.domaine, motif: await m.d(r.motif_c, "regles:motif") });
  // Les règles dites en langage naturel, traduites, pas encore confirmées (lot C4.3).
  return [...regles, ...(await provisoires(m))];
}

/**
 * La cause d'un épisode (lot J2, episodes.raison_c), chiffrée : une clé d'une liste fermée ; pour une règle, son numéro et son
 * texte relu au moment du blocage (500 signes au plus), pour qu'une règle supprimée se cite encore. Un texte illisible n'est
 * pas cité.
 */
async function causeChiffree(m: Magasin, cle: string, regle?: number): Promise<string> {
  let r: { id: number; texte?: string } | undefined;
  if (regle !== undefined) {
    const l = m.sql<{ texte_c: string }>("SELECT texte_c FROM regles WHERE id = ?", regle)[0];
    const texte = l ? await m.d(l.texte_c, "regles:texte").catch(() => "") : "";
    r = texte ? { id: regle, texte: texte.slice(0, 500) } : { id: regle };
  }
  return m.c(JSON.stringify(r ? { cle, regle: r } : { cle }), "episodes:raison");
}

/**
 * Les adresses du titulaire et des personnes qu'il a confirmées (pas celles qu'un modèle a tirées de ses mails). Jamais
 * celles des mails envoyés : le clone en envoie aussi (workflows.ts, une adresse tirée d'un contenu reçu).
 */
export async function adressesConfirmees(m: Magasin): Promise<Set<string>> {
  const sures = new Set<string>(adresses(await m.courriel()));
  for (const p of m.sql<{ courriel_c: string }>("SELECT courriel_c FROM personnes WHERE confirme = 1 AND courriel_c IS NOT NULL")) {
    // Une adresse seule, ou rien : une ligne qui en porte plusieurs n'en rend aucune sûre.
    const a = adresseSeule(await m.d(p.courriel_c, "personnes:courriel"));
    if (a) sures.add(a);
  }
  return sures;
}

/**
 * Les destinataires que le titulaire n'a jamais contactés, ni nommés dans sa propre demande, ni dans son portrait : ceux d'un
 * e-mail, d'un événement, et les signataires d'un document créé par une application à clé (W11, tiers.ts, destinatairesCle).
 */
export async function destinatairesInconnus(m: Magasin, outil: string, e: Record<string, unknown>, demande: Message[]): Promise<string[]> {
  const cibles =
    outil === "envoyer_mail" ? [String(e.a ?? "")]
    : outil === "creer_evenement" && Array.isArray(e.avec) ? e.avec.map(String)
    : estTiers(outil) ? (destinatairesCle(m, outil, e) ?? [])
    : [];
  if (!cibles.length) return [];
  // Connus : le titulaire, les personnes qu'il a confirmées et ceux à qui il a écrit.
  const connus = await adressesConfirmees(m);
  for (const x of m.sql<{ a_c: string; sens: string }>("SELECT a_c, sens FROM mails")) {
    // Une adresse à qui le titulaire a écrit est connue : celle de chaque destinataire, jamais une adresse écrite dans un nom,
    // ni la dernière d'un champ coupé.
    if (x.sens === "envoye") for (const a of adressesDestinataires(await m.d(x.a_c, "mails:a"))) connus.add(a);
  }
  const nommes = demande.flatMap((x) => x.blocs.flatMap((b) => (b.type === "texte" ? adresses(b.texte) : [])));
  // Une cible qui n'est pas exactement une adresse est inconnue (« pirate@[203.0.113.5] »).
  return cibles.filter((c) => {
    const a = adresseSeule(c);
    return !a || !(connus.has(a) || nommes.includes(a));
  });
}
