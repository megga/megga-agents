// L'accueil du clone tel qu'il s'affiche (lot C2.3, docs/clone-agent/03) : les bulles de la conversation et les cartes que
// l'agent d'accueil pose (la porte les envoie en AG-UI comme des appels d'outils « carte_… », clone/src/titulaire/instance.ts).
// Des fonctions pures, sans React : l'écran les suit, les essais les vérifient.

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

export type Carte =
  | { genre: "compte"; service: Service }
  | { genre: "mission"; id: number }
  | { genre: "portrait" }
  | { genre: "autonomie"; domaine: Domaine; suggestion: Niveau };

/** Où en est l'accueil (GET /accueil de la porte). */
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

/** Un échange gardé par la porte (GET /conversation). */
export type Echange = { id: number; auteur: "titulaire" | "clone"; canal: string; texte: string; le: string; cartes?: unknown[] };

export type Element =
  | { id: string; genre: "bulle"; role: "user" | "assistant"; texte: string }
  | { id: string; genre: "carte"; carte: Carte };

type Appel = { id?: unknown; function?: { name?: unknown; arguments?: unknown } };
export type MessageAgui = { id: string; role: string; content?: unknown; toolCalls?: Appel[]; toolCallId?: unknown };

const entier = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v > 0;

/** Une carte lue telle que la porte l'envoie, vérifiée champ par champ ; sinon rien. */
export function carteDe(v: unknown): Carte | null {
  let o: unknown = v;
  if (typeof v === "string") {
    try {
      o = JSON.parse(v);
    } catch {
      return null;
    }
  }
  if (!o || typeof o !== "object") return null;
  const c = o as Record<string, unknown>;
  if (c.genre === "compte" && SERVICES.includes(c.service as Service)) return { genre: "compte", service: c.service as Service };
  if (c.genre === "mission" && entier(c.id)) return { genre: "mission", id: c.id };
  if (c.genre === "portrait") return { genre: "portrait" };
  if (c.genre === "autonomie" && DOMAINES.includes(c.domaine as Domaine) && NIVEAUX.includes(c.suggestion as Niveau))
    return { genre: "autonomie", domaine: c.domaine as Domaine, suggestion: c.suggestion as Niveau };
  return null;
}

function texteDe(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.map((p) => (p && typeof p === "object" && "text" in p ? String((p as { text: unknown }).text ?? "") : "")).join("");
  return "";
}

/** Les bulles et les cartes, dans l'ordre de la conversation. */
export function elements(messages: readonly MessageAgui[]): Element[] {
  const sortie: Element[] = [];
  const appels = new Set<string>();
  for (const m of messages) for (const a of m.toolCalls ?? []) if (typeof a.id === "string" && String(a.function?.name ?? "").startsWith("carte_")) appels.add(a.id);
  for (const m of messages) {
    if (m.role === "user" || m.role === "assistant") {
      const texte = texteDe(m.content);
      if (texte.trim()) sortie.push({ id: m.id, genre: "bulle", role: m.role, texte });
    } else if (m.role === "tool" && typeof m.toolCallId === "string" && appels.has(m.toolCallId)) {
      const carte = carteDe(m.content);
      if (carte) sortie.push({ id: m.id, genre: "carte", carte });
    }
  }
  return sortie;
}

/**
 * La conversation gardée par la porte, mise au format des messages d'AG-UI : l'écran se recharge sur ce que le clone a
 * gardé, jamais sur un fil gardé dans le navigateur. Une réponse avec des cartes devient ses appels d'outils, puis le texte.
 */
export function versMessages(echanges: readonly Echange[]): MessageAgui[] {
  const l: MessageAgui[] = [];
  for (const e of echanges) {
    if (e.auteur === "titulaire") {
      l.push({ id: `e${e.id}`, role: "user", content: e.texte });
      continue;
    }
    const cartes = (e.cartes ?? []).map(carteDe).filter((c): c is Carte => !!c);
    if (cartes.length) {
      const appels = cartes.map((c, i) => ({ id: `e${e.id}-${i}`, type: "function", function: { name: `carte_${c.genre}`, arguments: JSON.stringify(c) } }));
      l.push({ id: `e${e.id}-appels`, role: "assistant", content: "", toolCalls: appels });
      cartes.forEach((c, i) => l.push({ id: `e${e.id}-r${i}`, role: "tool", toolCallId: `e${e.id}-${i}`, content: JSON.stringify(c) }));
    }
    if (e.texte.trim()) l.push({ id: `e${e.id}`, role: "assistant", content: e.texte });
  }
  return l;
}

/** Pour chaque carte, seule la dernière de son genre et de son objet est active (un curseur, un compte, le portrait). */
export function actives(els: readonly Element[]): Set<string> {
  const sortie = new Set<string>();
  const vus = new Set<string>();
  for (let i = els.length - 1; i >= 0; i--) {
    const e = els[i];
    if (e.genre !== "carte") continue;
    const c = e.carte;
    const cle = c.genre === "compte" ? `compte:${c.service}` : c.genre === "mission" ? `mission:${c.id}` : c.genre === "autonomie" ? `autonomie:${c.domaine}` : c.genre;
    if (!vus.has(cle)) sortie.add(e.id);
    vus.add(cle);
  }
  return sortie;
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
