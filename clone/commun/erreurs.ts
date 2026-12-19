// Le catalogue des erreurs du moteur et de la passerelle (lot 2 de solidité du multi-agents) : chaque erreur déjà connue,
// nommée une fois, avec son domaine, si un nouvel essai automatique est permis, si la tâche est remboursée, et ce que le
// titulaire en voit (un texte qui existait déjà, jamais un nouveau). Il ne décide rien de neuf : il est lu là où la décision
// était déjà prise (la reprise de la passerelle, le remboursement du moteur, le statut qu'une délégation rend au clone).
//
// Une seule reprise automatique existe : celle de la passerelle, sur un statut reçu (STATUTS_REJOUABLES, REPRISES_MAX). Le
// moteur ne réessaie jamais un tour : une erreur clôt la tâche, la rembourse et le dit au titulaire.

/** Les statuts que la passerelle réessaie : trop de requêtes, une panne passagère. Jamais un délai ni une coupure. */
export const STATUTS_REJOUABLES: ReadonlySet<number> = new Set([408, 429, 500, 502, 503, 504]);
/** Les reprises au plus d'un appel de modèle (trois requêtes en tout), sur chaque voie extérieure. */
export const REPRISES_MAX = 2;

export type DomaineErreur = "passerelle" | "moteur";

export type ErreurConnue = {
  domaine: DomaineErreur;
  /** Un nouvel essai automatique est permis (la passerelle seule en fait). */
  rejouable: boolean;
  /** La tâche n'est pas facturée (moteur.ts, rembourser) : une erreur de la passerelle revient au moteur en tour en erreur. */
  rembourse: boolean;
  /** Ce que le titulaire lit, ou null quand il ne voit rien de cette erreur. */
  titulaire: string | null;
  /** Les compteurs de l'instance qu'elle fait monter. */
  compteurs: readonly string[];
};

const passerelle = (rejouable: boolean): ErreurConnue => ({ domaine: "passerelle", rejouable, rembourse: true, titulaire: null, compteurs: [] });
const moteur = (titulaire: string, ...compteurs: string[]): ErreurConnue & { titulaire: string } => ({ domaine: "moteur", rejouable: false, rembourse: true, titulaire, compteurs });

const PAS_PU_TERMINER = "Je n'ai pas pu terminer pour le moment.";

export const ERREURS = {
  // La passerelle, un appel de modèle : rendu au moteur comme un tour en erreur (son `arret`), sans détail.
  /** Un statut de STATUTS_REJOUABLES : réessayé, REPRISES_MAX fois au plus. */
  statut_passager: passerelle(true),
  /** Un autre statut d'erreur : la requête est refusée, rien n'est réessayé. */
  statut_refuse: passerelle(false),
  /** Un délai dépassé, une coupure, un 200 illisible : la requête a pu être traitée, donc facturée. Jamais réessayé. */
  sans_reponse: passerelle(false),

  // Le moteur, un tour : la tâche s'arrête, remboursée.
  /** Le tour est revenu en erreur (passerelle ou modèle). */
  tour_erreur: moteur(PAS_PU_TERMINER),
  /** Le modèle ou ses filtres ont refusé la demande. */
  tour_refus: moteur("Je ne peux pas faire cela."),
  /** La passerelle injoignable ou en panne. */
  passerelle_panne: moteur(PAS_PU_TERMINER, "passerelle_pannes"),
  /** Un tour qui ne revient pas avant DELAI_TOUR (moteur.ts, TourSansFin). */
  tour_sans_fin: moteur(PAS_PU_TERMINER, "passerelle_pannes", "passerelle_delais"),
  /** Le plafond du jour atteint pendant la tâche. */
  plafond_jour: moteur("J'ai atteint ma limite du jour.", "plafond_atteint"),
  /** Le clone coupé par MEGGA. */
  coupe_megga: moteur("Votre clone est en pause."),
} as const satisfies Record<string, ErreurConnue>;

export type CodeErreur = keyof typeof ERREURS;

/**
 * Le statut qu'une délégation rend au clone (delegation.ts, resultat et bilan), une donnée qu'il lit : `actionsSures`, la
 * liste des actions faites est exacte ; sinon (« unknown »), des actions ont pu partir sans y être. Aucun n'est réessayé
 * d'office : le clone décide de redemander, ses bornes comptent chaque délégation.
 */
export const STATUTS_DELEGATION = {
  done: { actionsSures: true },
  waiting_approval: { actionsSures: true },
  cut: { actionsSures: true },
  failed: { actionsSures: true },
  unknown: { actionsSures: false },
} as const satisfies Record<string, { actionsSures: boolean }>;

export type StatutDelegation = keyof typeof STATUTS_DELEGATION;

/** Le statut d'une délégation finie : une action douteuse l'emporte, puis la coupure, l'échec, l'attente d'un accord. */
export function statutDelegation(r: { douteux: boolean; coupure?: unknown; echec?: boolean; enAttente: boolean }): StatutDelegation {
  return r.douteux ? "unknown" : r.coupure ? "cut" : r.echec ? "failed" : r.enAttente ? "waiting_approval" : "done";
}
