import type { Portrait } from "./clone-accueil";
import { texteDe } from "./clone-confiee";

// Les règles du titulaire (clone/src/titulaire/regles.ts) : une règle dite en mots guide le clone tout de suite, et le moteur en
// tire des mots à chercher dans chaque action. Tant que le titulaire ne les a pas confirmés, une action qui en contient un attend
// son accord ; confirmés, elle est refusée. Une règle ajoutée à la main avec ses mots vaut dès l'ajout. Relu champ par champ, à la
// route comme à l'écran. Des fonctions pures, sans React.

/** Les bornes du moteur : la règle, et ses mots réunis (autonomie.ts, termesDuMotif). */
export const REGLE_MAX = 500;
export const MOTIF_MAX = 200;
/** Où une règle s'applique ; null : partout. */
export const DOMAINES_REGLE = ["mails", "agenda", "administratif"] as const;
export type DomaineRegle = (typeof DOMAINES_REGLE)[number];
export const domaineDe = (v: unknown): DomaineRegle | null => DOMAINES_REGLE.find((d) => d === v) ?? null;

/**
 * attente : le clone cherche les mots ; proposee : trouvés, à confirmer ; active : elle bloque ; consigne : elle guide, sans rien
 * bloquer ; preference : une façon d'écrire apprise, qui ne se confirme pas ici.
 */
export type EtatRegle = { etat: "attente" | "consigne" | "preference" } | { etat: "proposee" | "active"; mots: string[] };
type RegleLue = Portrait["regles"][number];

/**
 * Les mots d'une règle, à lire et à renvoyer. À l'écran, la virgule sépare deux mots : dans un terme (« Dupont, Jean »), elle
 * devient une espace, sans quoi le terme en ferait deux, et la règle bloquerait plus. Le moteur cherche l'un comme l'autre.
 */
const motsDe = (l: readonly unknown[]): string[] => l.map((x) => texteDe(x, MOTIF_MAX).replace(/[\s,|]+/g, " ").trim()).filter(Boolean);

/** Où en est une règle ; un champ illisible ne fait jamais dire qu'elle bloque ni qu'elle attend une réponse. */
export function etatRegle(r: RegleLue): EtatRegle {
  if (r.dure === false) return { etat: "preference" };
  const actifs = typeof r.motif === "string" ? motsDe(r.motif.split("|")) : [];
  if (actifs.length) return { etat: "active", mots: actifs };
  const t = r.traduction && typeof r.traduction === "object" ? (r.traduction as Record<string, unknown>) : null;
  if (t?.etat === "a_traduire") return { etat: "attente" };
  const proposes = t?.etat === "proposee" && Array.isArray(t.termes) ? motsDe(t.termes) : [];
  return proposes.length ? { etat: "proposee", mots: proposes } : { etat: "consigne" };
}

/** autre : un domaine du moteur que l'écran ne propose pas (sa mémoire), jamais dit « partout ». */
export type LieuRegle = DomaineRegle | "partout" | "autre";

/** Où elle s'applique : le choix du titulaire l'emporte sur celui que le clone a deviné, comme dans le moteur. */
export function lieuRegle(r: RegleLue): LieuRegle {
  const t = r.traduction && typeof r.traduction === "object" ? (r.traduction as Record<string, unknown>) : null;
  const d = r.domaine ?? (t?.etat === "proposee" ? t.domaine : null) ?? null;
  return d === null ? "partout" : (domaineDe(d) ?? "autre");
}
export const domaineRegle = (r: RegleLue): DomaineRegle | null => domaineDe(lieuRegle(r));

/**
 * « Confirmer » envoie ce que la personne lit, ses mots et où ils s'appliquent : une proposition changée entre-temps ne se
 * confirme pas à sa place. Un domaine que l'écran ne sait pas nommer reste celui de la porte.
 */
export function confirmationDe(r: RegleLue): { decision: "accepter"; mots?: string; domaine?: DomaineRegle | null } {
  const e = etatRegle(r);
  const lieu = lieuRegle(r);
  return { decision: "accepter", ...("mots" in e ? { mots: e.mots.join(", ") } : {}), ...(lieu === "autre" ? {} : { domaine: domaineDe(lieu) }) };
}

/**
 * Les mots saisis, séparés par des virgules ou des retours, à la forme du moteur (« virement|iban ») ; "" : aucun mot ; null :
 * refusés, avec les mêmes bornes que lui (deux lettres ou chiffres au moins chacun, ni parenthèse ni signe de recherche).
 */
export function motifDe(saisie: string): string | null {
  const mots = [...new Set(saisie.split(/[,\n|]/).map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean))];
  if (!mots.length) return "";
  if (mots.some((x) => /[()\\[\]^$*+?]/.test(x) || (x.match(/[\p{L}\p{N}]/gu)?.length ?? 0) < 2)) return null;
  const motif = mots.join("|");
  return motif.length <= MOTIF_MAX ? motif : null;
}

/** Ce que l'écran envoie pour une nouvelle règle, relu ; null : refusé. */
export function nouvelleRegleDe(v: unknown): { texte: string; domaine?: DomaineRegle; motif?: string } | null {
  const c = v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  if (typeof c?.texte !== "string" || !c.texte.trim() || c.texte.trim().length > REGLE_MAX) return null;
  const lu = motsEtDomaine(c);
  return lu && { texte: c.texte.trim(), ...(lu.domaine ? { domaine: lu.domaine } : {}), ...(lu.motif ? { motif: lu.motif } : {}) };
}

/** La réponse du titulaire : confirmer (tels quels, ou avec ses mots et où elle s'applique), ou ne rien bloquer ; null : refusée. */
export type DecisionRegle = { decision: "consigne" } | { decision: "accepter"; motif?: string; domaine?: DomaineRegle | null };
export function decisionDe(v: unknown): DecisionRegle | null {
  const c = v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  if (c?.decision === "consigne") return { decision: "consigne" };
  if (c?.decision !== "accepter") return null;
  const lu = motsEtDomaine(c);
  return lu && { decision: "accepter", ...(lu.motif ? { motif: lu.motif } : {}), ...(lu.domaine !== undefined ? { domaine: lu.domaine } : {}) };
}

function motsEtDomaine(c: Record<string, unknown>): { motif: string; domaine?: DomaineRegle | null } | null {
  if (c.mots !== undefined && typeof c.mots !== "string") return null;
  const motif = motifDe(c.mots ?? "");
  if (motif === null || (c.domaine !== undefined && c.domaine !== null && !domaineDe(c.domaine))) return null;
  return { motif, ...(c.domaine === undefined ? {} : { domaine: domaineDe(c.domaine) }) };
}
