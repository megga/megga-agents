// La route extérieure chez Google : l'API generateContent, appelée en direct (sans SDK). Ne reçoit que du pseudonymisé.
//
// Le fil reste « append-only » comme chez Claude : chaque réponse est ajoutée telle quelle, ses parts gardées octet pour
// octet, car la signature de la réflexion (thoughtSignature) d'un appel d'outil doit revenir exactement où elle est
// apparue (sinon finishReason MISSING_THOUGHT_SIGNATURE, ou une erreur 400). Pas de secours côté serveur chez Google : un
// refus (SAFETY, PROHIBITED_CONTENT…) devient `arret: "refus"`, et la passerelle monte elle-même la tâche d'un palier
// depuis le léger (index.ts), comme chez Claude.

import type { Bloc, OutilDef, Palier } from "../../commun/modele";
import type { Reflexion } from "./moteurs";

export interface EnvGoogle {
  GOOGLE_API_KEY: string;
  /** Surchargée par les essais ; l'adresse de l'API de Google sinon. */
  GOOGLE_BASE_URL?: string;
  MODELE_GOOGLE_LEGER: string;
  MODELE_GOOGLE_STANDARD: string;
  MODELE_GOOGLE_DIFFICILE: string;
}

export const modeleGoogle = (env: EnvGoogle, p: Palier) =>
  p === "leger" ? env.MODELE_GOOGLE_LEGER : p === "difficile" ? env.MODELE_GOOGLE_DIFFICILE : env.MODELE_GOOGLE_STANDARD;

/** La réflexion réglée par MEGGA (moteurs.ts), traduite en niveau de réflexion de Google. */
export const NIVEAU: Record<Reflexion, "LOW" | "MEDIUM" | "HIGH"> = { bas: "LOW", moyen: "MEDIUM", haut: "HIGH" };

export interface PartGoogle {
  text?: string;
  thought?: boolean;
  thoughtSignature?: string;
  functionCall?: { id?: string; name: string; args?: Record<string, unknown> };
  functionResponse?: { id?: string; name: string; response: Record<string, unknown> };
}

export interface ContenuGoogle {
  role: "user" | "model";
  parts: PartGoogle[];
}

/** Un appel d'outil vu par l'instance : son nom, et si l'identifiant vient de Google (sinon, il ne lui est pas renvoyé). */
export type AppelGoogle = { nom: string; natif: boolean };

export interface SortieGoogle {
  contenu: PartGoogle[];
  blocs: Bloc[];
  arret: "fin" | "outils" | "refus" | "erreur";
  usage: { entree: number; sortie: number; cache: number; creation: number };
  long: false;
  /**
   * Les appels d'outils de la réponse, par identifiant neutre : à garder au fil si la réponse y entre. Sans prototype : un
   * identifiant « __proto__ » reste une clé comme une autre.
   */
  appels: Record<string, AppelGoogle>;
  /**
   * La requête a pu être traitée, donc facturée, sans qu'on en connaisse le coût : un délai dépassé, une coupure du réseau,
   * un 200 illisible. La trésorerie la règle alors au coût maximal de l'appel ; l'usage, lui, reste à zéro.
   */
  facturationIncertaine: boolean;
}

/** Une table d'appels sans prototype (« __proto__ », « constructor » y sont des identifiants comme les autres). */
export const tableAppels = (depuis?: Record<string, AppelGoogle>): Record<string, AppelGoogle> => Object.assign(Object.create(null) as Record<string, AppelGoogle>, depuis ?? {});

// Les fins qui sont un refus du modèle ou de ses filtres : la montée d'un palier peut les surmonter.
const REFUS = new Set(["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII", "RECITATION", "LANGUAGE", "IMAGE_SAFETY", "IMAGE_PROHIBITED_CONTENT", "IMAGE_RECITATION"]);
// Les statuts qu'on réessaie (deux fois au plus, comme le SDK de Claude) : trop de requêtes, une panne passagère. Seulement
// sur un statut reçu : un délai dépassé ou une coupure du réseau a peut-être été traité, donc facturé, chez Google.
const REESSAYER = new Set([408, 429, 500, 502, 503, 504]);
// Le temps d'un essai et celui de tout l'appel, reprises comprises.
const DELAI_ESSAI = 120_000;
const DELAI_TOTAL = 180_000;
// Un 429 qui demande d'attendre plus longtemps n'est pas réessayé.
const ATTENTE_MAX = 10_000;

/** L'attente demandée par Retry-After (en secondes ou en date), en millisecondes ; null si l'en-tête est absent ou illisible. */
export function attenteDemandee(valeur: string | null, maintenant = Date.now()): number | null {
  if (valeur === null || !valeur.trim()) return null;
  if (/^\d+$/.test(valeur.trim())) return Number(valeur.trim()) * 1000;
  const date = Date.parse(valeur);
  return Number.isNaN(date) ? null : Math.max(0, date - maintenant);
}

interface ReponseGoogle {
  candidates?: { content?: { parts?: PartGoogle[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: { promptTokenCount?: number; cachedContentTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
}

/** Un appel d'outil lisible : un nom non vide, des arguments en objet (absents : aucun). */
const appelLisible = (f: unknown): boolean => {
  if (!f || typeof f !== "object") return false;
  const { name, args } = f as { name?: unknown; args?: unknown };
  return typeof name === "string" && name.length > 0 && (args === undefined || (!!args && typeof args === "object" && !Array.isArray(args)));
};

/** Seize consonnes, une par chiffre hexadécimal. */
const CONSONNES = "bcdfghjklmnpqrst";
/**
 * L'identifiant que MEGGA donne à un appel d'outil : le hasard d'un UUID, écrit en consonnes et d'un seul tenant. Le contrôle de
 * sortie (index.ts) le lit avec le reste du tour ; un chiffre ou un mot tiré au hasard y passerait pour une donnée, et la
 * tâche irait sans raison aux modèles maison. Le contrôle, lui, ne fait aucune exception : l'identifiant que Google choisit
 * y est lu comme tout texte.
 */
export const identifiantAppel = () => `appel_${crypto.randomUUID().replace(/-/g, "").replace(/./g, (c) => CONSONNES[parseInt(c, 16)])}`;

/**
 * Les blocs neutres d'une réponse : le texte et les appels d'outils ; la réflexion et les signatures restent au fil. Un
 * identifiant déjà pris (dans la réponse, ou par un appel du fil qui attend son résultat) n'écrase rien : l'appel en reçoit
 * un neuf, comme un appel sans identifiant.
 */
function versBlocs(parts: PartGoogle[], pris: Record<string, AppelGoogle>): { blocs: Bloc[]; appels: Record<string, AppelGoogle> } {
  const blocs: Bloc[] = [];
  const appels = tableAppels();
  for (const p of parts) {
    if (p.thought) continue;
    if (p.functionCall) {
      const recu = typeof p.functionCall.id === "string" && p.functionCall.id && !Object.hasOwn(pris, p.functionCall.id) && !Object.hasOwn(appels, p.functionCall.id) ? p.functionCall.id : null;
      const id = recu ?? identifiantAppel();
      appels[id] = { nom: p.functionCall.name, natif: recu !== null };
      blocs.push({ type: "outil", id, nom: p.functionCall.name, entree: (p.functionCall.args ?? {}) as Record<string, unknown> });
    } else if (typeof p.text === "string" && p.text) blocs.push({ type: "texte", texte: p.text });
  }
  return { blocs, appels };
}

const attendre = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function appelerGoogle(
  env: EnvGoogle,
  palier: Palier,
  systeme: { stable: string; variable: string },
  contents: ContenuGoogle[],
  outils: OutilDef[],
  reflexion: Reflexion = "moyen",
  /** Les appels du fil qui attendent encore leur résultat : leurs identifiants sont pris. */
  pris: Record<string, AppelGoogle> = tableAppels(),
  /** La borne de sortie demandée par l'instance, déjà relue (index.ts) ; sans elle, 16 000 jetons. */
  borne?: number,
): Promise<SortieGoogle> {
  const usage = { entree: 0, sortie: 0, cache: 0, creation: 0 };
  const vide = (arret: SortieGoogle["arret"], facturationIncertaine = false): SortieGoogle => ({ contenu: [], blocs: [], arret, usage, long: false, appels: tableAppels(), facturationIncertaine });
  const base = (env.GOOGLE_BASE_URL || "https://generativelanguage.googleapis.com").replace(/\/+$/, "");
  const corps = JSON.stringify({
    // La partie stable des consignes en tête : le cache implicite de Google porte sur le début de la requête.
    systemInstruction: { parts: [{ text: systeme.stable }, ...(systeme.variable ? [{ text: systeme.variable }] : [])] },
    contents,
    ...(outils.length ? { tools: [{ functionDeclarations: outils.map((o) => ({ name: o.nom, description: o.description, parametersJsonSchema: o.schema })) }] } : {}),
    generationConfig: { maxOutputTokens: borne ?? 16000, thinkingConfig: { thinkingLevel: NIVEAU[reflexion] } },
  });

  let reponse: ReponseGoogle | null = null;
  let statut: number | "réseau" | "illisible" = "réseau";
  const fin = Date.now() + DELAI_TOTAL;
  for (let essai = 0; essai < 3; essai++) {
    let r: Response;
    try {
      r = await fetch(`${base}/v1beta/models/${encodeURIComponent(modeleGoogle(env, palier))}:generateContent`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": env.GOOGLE_API_KEY },
        body: corps,
        signal: AbortSignal.timeout(Math.min(DELAI_ESSAI, Math.max(1, fin - Date.now()))),
      });
    } catch {
      // Un délai dépassé ou une coupure : la requête a peut-être été traitée, et facturée. Pas de reprise.
      statut = "réseau";
      break;
    }
    statut = r.status;
    if (r.ok) {
      // Une réponse 200 est déjà facturée : illisible, elle devient une erreur, jamais une seconde requête.
      try {
        const v: unknown = await r.json();
        if (v && typeof v === "object" && !Array.isArray(v)) reponse = v as ReponseGoogle;
        else statut = "illisible";
      } catch {
        statut = "illisible";
      }
      break;
    }
    const demandee = r.status === 429 ? attenteDemandee(r.headers.get("retry-after")) : null;
    await r.body?.cancel();
    if (!REESSAYER.has(r.status) || essai === 2) break;
    const attente = demandee ?? 300 * (essai + 1);
    // Une attente trop longue, ou qui ne laisse plus le temps d'un essai : l'appel s'arrête là.
    if (attente > ATTENTE_MAX || Date.now() + attente >= fin) break;
    await attendre(attente);
  }
  if (!reponse) {
    // Une erreur du fournisseur : son genre seulement, jamais le contenu de la requête.
    // Un délai dépassé, une coupure ou un 200 illisible : la requête a peut-être été facturée chez Google.
    const facturationIncertaine = statut === "réseau" || statut === "illisible";
    console.log(JSON.stringify({ passerelle: "erreur-exterieur", fournisseur: "google", statut, ...(facturationIncertaine ? { facturationIncertaine } : {}) }));
    return vide("erreur", facturationIncertaine);
  }

  const u: Record<string, unknown> = reponse.usageMetadata && typeof reponse.usageMetadata === "object" ? (reponse.usageMetadata as Record<string, unknown>) : {};
  // Chaque compteur, un nombre fini et positif ; sinon zéro, et une ligne au journal (jamais NaN dans la dépense du jour).
  const compteur = (nom: string): number => {
    const v = u[nom];
    if (v === undefined) return 0;
    if (typeof v === "number" && Number.isFinite(v) && v >= 0) return v;
    console.log(JSON.stringify({ passerelle: "usage-illisible", fournisseur: "google", compteur: nom }));
    return 0;
  };
  // promptTokenCount compte aussi ce qui est lu dans le cache ; la réflexion se paie au prix de la sortie.
  usage.cache = compteur("cachedContentTokenCount");
  usage.entree = Math.max(0, compteur("promptTokenCount") - usage.cache);
  usage.sortie = compteur("candidatesTokenCount") + compteur("thoughtsTokenCount");

  const candidat = Array.isArray(reponse.candidates) ? reponse.candidates[0] : undefined;
  if (!candidat || typeof candidat !== "object") return vide(reponse.promptFeedback?.blockReason ? "refus" : "erreur");
  const raison = typeof candidat.finishReason === "string" ? candidat.finishReason : "";
  const brutes = candidat.content?.parts;
  // Un appel d'outil à null compte comme absent : la clé quitte la part (le reste, signature comprise, est gardé tel quel).
  let parts: PartGoogle[] = Array.isArray(brutes)
    ? brutes
        .filter((p): p is PartGoogle => !!p && typeof p === "object" && !Array.isArray(p))
        .map((p): PartGoogle => {
          if (p.functionCall !== null) return p;
          const { functionCall: _, ...reste } = p;
          return reste;
        })
    : [];
  // Un appel d'outil illisible (sans nom, des arguments qui ne sont pas un objet) : toute la réponse est une erreur.
  const illisible = parts.some((p) => p.functionCall !== undefined && !appelLisible(p.functionCall));
  let arret: SortieGoogle["arret"];
  if (illisible) arret = "erreur";
  else if (raison === "STOP" || raison === "") arret = parts.some((p) => p.functionCall) ? "outils" : "fin";
  else if (REFUS.has(raison)) arret = "refus";
  else arret = "erreur";
  if (arret === "refus" || arret === "erreur") {
    if (raison !== "MAX_TOKENS" || illisible) console.log(JSON.stringify({ passerelle: "arret-exterieur", fournisseur: "google", raison: illisible ? "appel-illisible" : raison.slice(0, 40) }));
    // Un appel d'outil d'une réponse interrompue n'aurait jamais de résultat : il ne part pas, et n'entre pas au fil.
    parts = parts.filter((p) => p.functionCall === undefined);
  }
  const { blocs, appels } = versBlocs(parts, pris);
  return { contenu: parts, blocs, arret, usage, long: false, appels, facturationIncertaine: false };
}
