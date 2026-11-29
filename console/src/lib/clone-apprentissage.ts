// Apprendre : le mode Learning et le learning score du clone (docs/clone-agent/20-learning.md), tels que la porte les donne
// (GET /apprentissage, GET /apprentissage/questions). Tout est relu champ par champ : rien d'autre n'arrive au navigateur.
// L'écran suit la maquette de Thomas reprise dans la toile du logiciel (Apprendre.dc.html).

export const DIMENSIONS = ["ecriture", "decisions", "connaissances", "habitudes", "fidelite"] as const;
export type Dimension = (typeof DIMENSIONS)[number];
export const GESTES = ["questions", "jeu", "activer", "ecran", "valider", "sources", "brancher"] as const;
export type Geste = (typeof GESTES)[number];

export type EtatApprentissage = {
  actif: boolean;
  canaux: { comptes: boolean; ecran: boolean };
  ecranObserve: boolean;
  score: number;
  erosion: number;
  tendance: number;
  dimensions: Record<Dimension, number>;
  joursApprentissage: number;
  prochainPas: { dimension: Dimension; geste: Geste };
  questions: { ouvertes: number; aujourdhui: number; parJour: number };
  jeu: { boite: boolean; restantes: number; parJour: number };
  /** Le score jour après jour, les 90 derniers jours au plus. */
  historique: number[];
};

export type QuestionSeance = { id: string; dimension: Dimension; origine: string; texte: string; minimum: number; ancienne?: string };

const nombre = (v: unknown, defaut = 0) => (typeof v === "number" && Number.isFinite(v) ? v : defaut);
const chaine = (v: unknown) => (typeof v === "string" ? v : "");
const objet = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const dimensionDe = (v: unknown): Dimension => (DIMENSIONS.includes(v as Dimension) ? (v as Dimension) : "ecriture");

/** L'état du mode Learning, champ par champ ; null si la porte n'a pas répondu un état lisible. */
export function etatApprentissage(v: unknown): EtatApprentissage | null {
  const e = objet(v);
  if (typeof e.score !== "number" || !Number.isFinite(e.score)) return null;
  const canaux = objet(e.canaux);
  const dims = Object.fromEntries(DIMENSIONS.map((k) => [k, 0])) as Record<Dimension, number>;
  for (const d of Array.isArray(e.dimensions) ? e.dimensions : []) {
    const x = objet(d);
    if (DIMENSIONS.includes(x.cle as Dimension)) dims[x.cle as Dimension] = Math.max(0, Math.min(100, nombre(x.valeur)));
  }
  const pas = objet(e.prochainPas);
  const q = objet(e.questions);
  const j = objet(e.jeu);
  return {
    actif: e.actif === true,
    canaux: { comptes: canaux.comptes !== false, ecran: canaux.ecran === true },
    ecranObserve: e.ecranObserve === true,
    score: e.score,
    erosion: nombre(e.erosion),
    tendance: nombre(e.tendance),
    dimensions: dims,
    joursApprentissage: nombre(e.joursApprentissage),
    prochainPas: { dimension: dimensionDe(pas.dimension), geste: GESTES.includes(pas.geste as Geste) ? (pas.geste as Geste) : "questions" },
    questions: { ouvertes: nombre(q.ouvertes), aujourdhui: nombre(q.aujourdhui), parJour: nombre(q.parJour, 15) },
    jeu: { boite: j.boite === true, restantes: nombre(j.restantes), parJour: nombre(j.parJour, 3) },
    historique: (Array.isArray(e.historique) ? e.historique : []).slice(-90).map((h) => nombre(objet(h).score)),
  };
}

/** Les questions d'une séance, champ par champ (cinq au plus). */
export function questionsSeance(v: unknown): QuestionSeance[] {
  const s = objet(v);
  return (Array.isArray(s.questions) ? s.questions : [])
    .slice(0, 5)
    .map((x) => objet(x))
    .filter((q) => typeof q.id === "string" && q.id.length > 0 && q.id.length <= 40 && typeof q.texte === "string")
    .map((q) => ({
      id: q.id as string,
      dimension: dimensionDe(q.dimension),
      origine: chaine(q.origine),
      texte: q.texte as string,
      minimum: Math.max(1, nombre(q.minimum, 2)),
      ...(typeof q.ancienne === "string" ? { ancienne: q.ancienne } : {}),
    }));
}

/** Les questions qu'une séance peut encore poser aujourd'hui : cinq au plus, dans le plafond du jour. */
export function questionsPossibles(e: EtatApprentissage): number {
  return Math.max(0, Math.min(5, e.questions.parJour - e.questions.aujourdhui, e.questions.ouvertes));
}

/** Un nombre à une décimale, à la française : 45,7 ; « 46 » plutôt que « 46,0 » quand rond vaut vrai. */
export function fr(x: number, rond = false): string {
  const t = x.toLocaleString("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return rond ? t.replace(/,0$/, "") : t;
}

/** Une variation signée : « +0,8 », « −0,3 » (le vrai signe moins). */
export const signe = (x: number) => (x > 0 ? "+" : "−") + fr(Math.abs(x));

/** Les espaces insécables du français avant ? ! : ; » et après «, pour qu'un signe ne passe jamais seul à la ligne. */
export const fine = (t: string) => t.replace(/ ([?!:;»])/g, " $1").replace(/« /g, "« ");

/** La courbe des 90 jours, dans un cadre de 300 × 96 : le trait et l'aire dessous ; vide sous deux points. */
export function courbe(h: readonly number[]): { trait: string; aire: string } {
  if (h.length < 2) return { trait: "", aire: "" };
  const max = Math.max(10, ...h) * 1.1;
  const x = (i: number) => (i * 300) / (h.length - 1);
  const y = (v: number) => 96 - (v / max) * 90;
  const trait = h.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(" ");
  return { trait, aire: `${trait} L300 96 L0 96 Z` };
}

/** L'écart entre deux scores, à une décimale. */
export const ecart = (avant: number, apres: number) => Math.round((apres - avant) * 10) / 10;
