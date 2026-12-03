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
  /** Les appels d'outils de la réponse, par identifiant neutre : à garder au fil si la réponse y entre. */
  appels: Record<string, AppelGoogle>;
}

// Les fins qui sont un refus du modèle ou de ses filtres : la montée d'un palier peut les surmonter.
const REFUS = new Set(["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII", "RECITATION", "LANGUAGE", "IMAGE_SAFETY", "IMAGE_PROHIBITED_CONTENT", "IMAGE_RECITATION"]);
// Les statuts qu'on réessaie (deux fois au plus, comme le SDK de Claude) : trop de requêtes, une panne passagère.
const REESSAYER = new Set([408, 429, 500, 502, 503, 504]);

interface ReponseGoogle {
  candidates?: { content?: { parts?: PartGoogle[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: { promptTokenCount?: number; cachedContentTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
}

/** Les blocs neutres d'une réponse : le texte et les appels d'outils ; la réflexion et les signatures restent au fil. */
function versBlocs(parts: PartGoogle[]): { blocs: Bloc[]; appels: Record<string, AppelGoogle> } {
  const blocs: Bloc[] = [];
  const appels: Record<string, AppelGoogle> = {};
  for (const p of parts) {
    if (p.thought) continue;
    if (p.functionCall) {
      const id = p.functionCall.id || `appel_${crypto.randomUUID()}`;
      appels[id] = { nom: p.functionCall.name, natif: !!p.functionCall.id };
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
): Promise<SortieGoogle> {
  const usage = { entree: 0, sortie: 0, cache: 0, creation: 0 };
  const vide = (arret: SortieGoogle["arret"]): SortieGoogle => ({ contenu: [], blocs: [], arret, usage, long: false, appels: {} });
  const base = (env.GOOGLE_BASE_URL || "https://generativelanguage.googleapis.com").replace(/\/+$/, "");
  const corps = JSON.stringify({
    // La partie stable des consignes en tête : le cache implicite de Google porte sur le début de la requête.
    systemInstruction: { parts: [{ text: systeme.stable }, ...(systeme.variable ? [{ text: systeme.variable }] : [])] },
    contents,
    ...(outils.length ? { tools: [{ functionDeclarations: outils.map((o) => ({ name: o.nom, description: o.description, parametersJsonSchema: o.schema })) }] } : {}),
    generationConfig: { maxOutputTokens: 16000, thinkingConfig: { thinkingLevel: NIVEAU[reflexion] } },
  });

  let reponse: ReponseGoogle | null = null;
  let statut: number | "réseau" = "réseau";
  for (let essai = 0; essai < 3; essai++) {
    if (essai) await attendre(300 * essai);
    try {
      const r = await fetch(`${base}/v1beta/models/${encodeURIComponent(modeleGoogle(env, palier))}:generateContent`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": env.GOOGLE_API_KEY },
        body: corps,
        signal: AbortSignal.timeout(300_000),
      });
      statut = r.status;
      if (r.ok) {
        reponse = (await r.json()) as ReponseGoogle;
        break;
      }
      await r.body?.cancel();
      if (!REESSAYER.has(r.status)) break;
    } catch {
      statut = "réseau";
    }
  }
  if (!reponse) {
    // Une erreur du fournisseur : son genre seulement, jamais le contenu de la requête.
    console.log(JSON.stringify({ passerelle: "erreur-exterieur", fournisseur: "google", statut }));
    return vide("erreur");
  }

  const u = reponse.usageMetadata ?? {};
  // promptTokenCount compte aussi ce qui est lu dans le cache ; la réflexion se paie au prix de la sortie.
  usage.cache = u.cachedContentTokenCount ?? 0;
  usage.entree = Math.max(0, (u.promptTokenCount ?? 0) - usage.cache);
  usage.sortie = (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0);

  const candidat = reponse.candidates?.[0];
  if (!candidat) return vide(reponse.promptFeedback?.blockReason ? "refus" : "erreur");
  const raison = candidat.finishReason ?? "";
  let parts = candidat.content?.parts ?? [];
  let arret: SortieGoogle["arret"];
  if (raison === "STOP" || raison === "") arret = parts.some((p) => p.functionCall) ? "outils" : "fin";
  else if (REFUS.has(raison)) arret = "refus";
  else arret = "erreur";
  if (arret === "refus" || arret === "erreur") {
    if (raison !== "MAX_TOKENS") console.log(JSON.stringify({ passerelle: "arret-exterieur", fournisseur: "google", raison: raison.slice(0, 40) }));
    // Un appel d'outil d'une réponse interrompue n'aurait jamais de résultat : il ne part pas, et n'entre pas au fil.
    parts = parts.filter((p) => !p.functionCall);
  }
  const { blocs, appels } = versBlocs(parts);
  return { contenu: parts, blocs, arret, usage, long: false, appels };
}
