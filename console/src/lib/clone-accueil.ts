// Ce que la porte du clone dit de son titulaire, tel que les écrans du logiciel le lisent : les comptes et l'autonomie (GET
// /accueil), le portrait, les sources, les brouillons, les questions, le jeu. L'accueil conversationnel (lot C2.3) a laissé la
// place à l'onboarding en étapes (lot 6 de l'audit, Q12). Des fonctions pures, sans React : l'écran les suit, les essais les
// vérifient.

export const SERVICES = ["gmail", "google_agenda", "outlook", "outlook_agenda"] as const;
/** Le fournisseur de chaque service : une seule boîte à la fois, Google ou Microsoft (lot C4.5 du clone). */
export const FOURNISSEURS = ["google", "microsoft"] as const;
export type Fournisseur = (typeof FOURNISSEURS)[number];
export const fournisseurDe = (s: string): Fournisseur => (s === "outlook" || s === "outlook_agenda" ? "microsoft" : "google");
/** Le témoin qui dit où revenir après l'écran de consentement du fournisseur (lot C2.4). */
export const RETOUR_TEMOIN = "clone-retour";
export const DOMAINES = ["mails", "agenda", "administratif"] as const;
export const NIVEAUX = ["observer", "proposer", "agir"] as const;
export type Service = (typeof SERVICES)[number];
export type Domaine = (typeof DOMAINES)[number];
export type Niveau = (typeof NIVEAUX)[number];

/** Où en est le clone (GET /accueil de la porte) : l'onboarding fini (termine), ses comptes, ses curseurs d'autonomie. */
export type EtatAccueil = {
  etape: string;
  termine: boolean;
  restants: number;
  portraitMontre: boolean;
  comptes: { service: string; etat: string; compte?: string; agir?: boolean }[];
  autonomie: Record<string, Niveau | null>;
};

/** Le portrait (GET /portrait de la porte). */
export type Portrait = {
  prenom: string;
  faits: { id: number; attribut: string; valeur: string; source: string; certitude: number; confirme: boolean; sensible: boolean; vu?: number }[];
  personnes: { id: number; nom: string; courriel: string; lien: string | null; tutoiement: boolean; source: string; confirme: boolean; vu?: number }[];
  regles: { id: number; texte: string; domaine: string | null; active: boolean }[];
  missions: { id: number; description: string; corvee: string | null; domaine: string; frequence: string | null; autonomie: string | null; etat: string }[];
  styles: { contexte: string; description: string }[];
};

/** Les sources que le clone lit chez Google, et ce qu'il en a appris (GET /ingestion de la porte, lot C3.4). */
export const GENRES_SOURCE = ["gmail_envoyes", "gmail_recus", "agenda"] as const;
export type GenreSource = (typeof GENRES_SOURCE)[number];
export const PERIODES = [1, 3, 6, 12, 24] as const;
export type Source = { genre: GenreSource; service: string; branche: boolean; moisParDefaut: number; etat: string; mois?: number; lus?: number; estimation?: number };
export type Ingestion = { sources: Source[]; appris: { mails: number; evenements: number; personnes: number; faits: number; exemples: number; decisions: number; questions: number } };
export type Brouillon = { id: number; de: string; sujet: string; texte: string; etat: "propose" | "garde"; lien: string | null };
export type Question = { id: number; genre: string; texte: string; etat: string };

/** Le jeu « Qui a écrit ça ? » (GET /jeu de la porte, lot C3.5). */
export type TourJeu = { id: number; numero: number; de: string; sujet: string; recu: string; a: string; b: string };
export type EtatJeu = {
  partie: { tours: number; trompes: number; finie: boolean; total: number } | null;
  tour: TourJeu | null;
  historique: { le: string; tours: number; trompes: number }[];
};

const nombre = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const chaine = (v: unknown) => (typeof v === "string" ? v : "");

/** Un tour du jeu, champ par champ : rien d'autre de la porte n'arrive au navigateur (jamais la bonne réponse). */
export function tourJeu(v: unknown): TourJeu | null {
  if (!v || typeof v !== "object") return null;
  const t = v as Record<string, unknown>;
  if (!Number.isInteger(t.id)) return null;
  return { id: t.id as number, numero: nombre(t.numero) || 1, de: chaine(t.de), sujet: chaine(t.sujet), recu: chaine(t.recu), a: chaine(t.a), b: chaine(t.b) };
}

/** L'état du jeu, champ par champ. */
export function etatJeu(v: unknown): EtatJeu {
  const e = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const p = e.partie && typeof e.partie === "object" ? (e.partie as Record<string, unknown>) : null;
  return {
    partie: p ? { tours: nombre(p.tours), trompes: nombre(p.trompes), finie: p.finie === true, total: nombre(p.total) } : null,
    tour: tourJeu(e.tour),
    historique: (Array.isArray(e.historique) ? e.historique : []).slice(0, 20).map((h: Record<string, unknown>) => ({ le: chaine(h?.le), tours: nombre(h?.tours), trompes: nombre(h?.trompes) })),
  };
}

/**
 * Le nom d'un expéditeur, sans son adresse : « Paul Durand <paul@exemple.fr> », « "Durand, Paul" <…> », « 'Paul' <…> » et
 * « paul@exemple.fr (Paul Durand) » donnent le nom ; d'une liste, le premier ; sans nom, l'adresse seule. Jamais l'en-tête
 * brut avec ses chevrons.
 */
export function nomDe(de: string): string {
  // Le premier expéditeur d'une liste : une virgule hors guillemets.
  let t = de.trim();
  let guillemets = false;
  for (let i = 0; i < t.length; i++) {
    if (t[i] === '"' && t[i - 1] !== "\\") guillemets = !guillemets;
    else if (t[i] === "," && !guillemets) {
      t = t.slice(0, i).trim();
      break;
    }
  }
  const sans = (x: string) => x.replace(/\\"/g, '"').replace(/^\s*(["'])(.*)\1\s*$/, "$2").trim();
  const chevrons = t.match(/^(.*?)\s*<([^<>]*)>?\s*$/);
  if (chevrons) return sans(chevrons[1]) || chevrons[2].trim();
  const parentheses = t.match(/^(\S+@\S+)\s*\((.+)\)\s*$/);
  if (parentheses) return parentheses[2].trim() || parentheses[1];
  return sans(t);
}
