// Le contrat entre l'instance du titulaire et la passerelle des modèles (docs/clone-agent/12 et 13).
//
// L'instance ne connaît ni les fournisseurs, ni leurs formats, ni leurs clés : elle envoie des messages dans ce format
// neutre, en clair, et reçoit la réponse en clair. La passerelle classe, pseudonymise, choisit la route, appelle le
// modèle, et ré-identifie. Le fil de la tâche (au format du fournisseur, pseudonymisé, avec la table des jetons) lui
// revient opaque : l'instance le garde chiffré et le renvoie tel quel au tour suivant.

/** Un bloc de message. */
export type Bloc =
  | { type: "texte"; texte: string }
  | { type: "outil"; id: string; nom: string; entree: Record<string, unknown> }
  | { type: "resultat"; id: string; contenu: string; erreur?: boolean };

/** Un message : du titulaire (ou d'un résultat d'outil), ou du clone. */
export interface Message {
  role: "titulaire" | "clone";
  blocs: Bloc[];
}

/** Un outil que le modèle peut appeler. */
export interface OutilDef {
  nom: string;
  description: string;
  schema: Record<string, unknown>;
}

/** Une valeur que l'instance sait être une donnée personnelle : la passerelle la remplace toujours par un jeton. */
export interface Connu {
  valeur: string;
  genre: "titulaire" | "personne" | "organisation" | "courriel" | "telephone" | "adresse" | "identifiant";
}

/**
 * La difficulté de l'étape. `simple` : trier, résumer, extraire ; toujours sur les modèles maison.
 * `standard` : rédiger, agir. `difficile` : décider dans un cas délicat.
 */
export type Gamme = "simple" | "standard" | "difficile";

/**
 * Le modèle extérieur qui répond (lot C4.4) : `leger` d'abord, `standard` quand il le faut, `difficile` seulement si
 * l'instance le demande (gamme difficile). Une tâche ne redescend jamais.
 */
export type Palier = "leger" | "standard" | "difficile";

/**
 * Pourquoi une tâche a quitté le palier léger : un échec, une écriture au nom du titulaire, un texte dans son style, une
 * tâche difficile que l'offre n'ouvre pas.
 */
export type Montee = "echec" | "ecriture" | "style" | "difficile";

/** Standard : un modèle extérieur ne reçoit que du pseudonymisé. Strict : rien ne sort, même pseudonymisé. */
export type Niveau = "standard" | "strict";

export interface RequeteModele {
  /** Identifiant opaque du titulaire (jamais son nom). */
  titulaire: string;
  tache: string;
  gamme: Gamme;
  niveau: Niveau;
  systeme: string;
  /**
   * La partie des consignes propre à ce tour (le dossier du tour, lot C3.3), placée après `systeme` : `systeme` reste
   * stable d'un tour à l'autre et profite du cache du fournisseur.
   */
  variable?: string;
  outils: OutilDef[];
  /** Le fil rendu par la passerelle au tour précédent de la même tâche ; vide au premier tour. */
  fil?: string;
  /** Ce qui s'ajoute au fil : le message du titulaire, ou les résultats des outils. En clair. */
  nouveaux: Message[];
  connus: Connu[];
  /** La langue du titulaire (code à deux lettres), pour la réponse neutre de l'identité. */
  langue?: string;
  /** Une extraction, lue par le moteur et jamais montrée ni envoyée : la passerelle n'y contrôle pas l'identité. */
  lecture?: boolean;
  /** Des textes marqués sensibles par l'instance (faits sensibles, sources marquées) : classe A d'office. */
  sensibles?: string[];
  /** Un titulaire de l'offre gratuite : sa dépense compte aussi dans la part des gratuits (passerelle/src/tresorerie.ts). */
  gratuit?: boolean;
  /**
   * Les outils qui écrivent au nom du titulaire (lot C4.4) : un appel du modèle léger à l'un d'eux est écarté, et le tour
   * rejoué au palier standard.
   */
  ecritures?: string[];
  /** Un texte dans le style du titulaire (un brouillon de réponse) : directement au palier standard. */
  style?: boolean;
  /**
   * Une tâche difficile que l'offre du titulaire n'ouvre pas (la réflexion approfondie : Pro et Ultra) : faite en gamme
   * standard, directement au palier standard.
   */
  reflechie?: boolean;
}

export type Route = "maison" | "exterieur";
export type Classe = "A" | "B" | "C";

export interface ReponseModele {
  route: Route;
  classe: Classe;
  arret: "fin" | "outils" | "refus" | "erreur";
  /** La réponse du modèle, ré-identifiée : texte et appels d'outils en clair. */
  blocs: Bloc[];
  fil: string;
  usage: { entree: number; sortie: number; cache: number; creation?: number };
  /** Le coût de l'appel, en millionièmes de dollar (passerelle/src/tresorerie.ts). */
  cout: number;
  /** Combien d'éléments ont été masqués avant un envoi extérieur, pour le journal de confidentialité. */
  masques: number;
  /** Pourquoi la tâche est restée sur les modèles maison, quand c'est le cas. */
  motif?: string;
  /** Une réponse qui nommait la technique a été remplacée par la réponse neutre (passerelle/src/identite.ts). */
  identite?: boolean;
  /** Le palier qui a donné la réponse, quand elle vient de l'extérieur. */
  palier?: Palier;
  /** La tâche vient de monter d'un palier, à ce tour, et pourquoi. */
  montee?: Montee;
  /** Chaque appel extérieur du tour (deux quand il est monté) : son palier et son coût, en millionièmes de dollar. */
  appels?: { palier: Palier; cout: number }[];
}

/** Ce que la passerelle expose, par une liaison de service : rien d'autre. */
export interface PasserelleRpc {
  generer(requete: RequeteModele): Promise<ReponseModele>;
  /**
   * Les vecteurs de quelques textes (lot C3.3), sur le modèle d'embedding maison : la recherche par le sens se fait dans
   * l'instance, parmi les vecteurs du seul titulaire. Le coût en millionièmes de dollar.
   */
  vecteurs(d: { titulaire: string; textes: string[]; gratuit?: boolean }): Promise<{ vecteurs: number[][]; cout: number }>;
  /**
   * La description d'une image jointe à un message (lot H), sur le modèle de vision maison seulement : l'image ne prend jamais
   * une autre route, et rien n'en est gardé ; seul le texte revient, dans la langue du titulaire (son code à deux lettres). Le
   * coût en millionièmes de dollar. Au plafond des modèles maison ou en panne, un refus lisible, jamais une exception.
   * Facultative : une passerelle d'avant ne l'a pas, et l'instance refuse alors l'image (« image_indisponible »). À mettre en
   * ligne avant le clone.
   */
  decrire?(d: DemandeDescription): Promise<{ texte: string; cout: number } | { refus: "plafond" | "panne"; cout: number }>;
  /**
   * Le solde estimé de Google, pour l'administration de MEGGA seule : calculé par la trésorerie (recharges saisies moins
   * dépense comptée), jamais lu chez le fournisseur. Facultatif comme `decrire` : une passerelle d'avant ne l'a pas.
   */
  soldeGoogle?(): Promise<SoldeEstime>;
  /** Saisir une recharge de Google : le solde estimé après elle, ou le refus en une ligne. */
  rechargerGoogle?(d: { montant: unknown; date: unknown }): Promise<RechargeGoogle>;
}

/**
 * Le solde estimé d'un fournisseur (passerelle/src/soldes.ts). `restant` : les recharges moins la dépense comptée depuis la
 * première, en dollars ; `reference` : ce qui restait juste après la dernière recharge, jamais moins que `restant`. Les deux
 * sont null tant qu'aucune recharge n'est saisie.
 */
export interface SoldeEstime {
  id: "google";
  unite: "USD";
  restant: number | null;
  reference: number | null;
  estime: true;
  /** Le moment du calcul, ISO 8601 en UTC. */
  releve_le: string;
  recharges: number;
}

export type RechargeGoogle = { ok: true; solde: SoldeEstime } | { ok: false; erreur: string };

/** Les types d'image que le modèle de vision maison lit. */
export type TypeImage = "image/png" | "image/jpeg" | "image/webp";

export interface DemandeDescription {
  titulaire: string;
  /** Les octets de l'image, tels quels (la liaison RPC les passe sans base64). */
  image: Uint8Array;
  type: TypeImage;
  langue?: string;
  gratuit?: boolean;
}
