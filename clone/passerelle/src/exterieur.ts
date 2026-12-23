// La route extérieure : Claude, par l'API de messages d'Anthropic (SDK officiel). Ne reçoit que du pseudonymisé.
//
// Le fil reste « append-only » : chaque réponse est ajoutée telle quelle (blocs de réflexion compris), jamais
// modifiée, comme l'exige la réflexion préservée des modèles 5.5. Les secours côté serveur sont activés
// (`fallbacks: "default"`) sur les modèles qui les ont : si le modèle refuse pour une raison de sécurité, l'API rejoue
// la requête sur un modèle de secours dans le même appel. Le modèle léger n'en a pas (un refus y reste un refus) : la
// passerelle monte alors elle-même la tâche d'un palier (index.ts).

import Anthropic from "@anthropic-ai/sdk";
import type { Bloc, OutilDef, Palier } from "../../commun/modele";
import type { Reflexion } from "./moteurs";

/** La réflexion réglée par MEGGA (moteurs.ts), traduite en effort de Claude. */
export const EFFORT: Record<Reflexion, "low" | "medium" | "high"> = { bas: "low", moyen: "medium", haut: "high" };

export interface EnvExterieur {
  ANTHROPIC_API_KEY: string;
  ANTHROPIC_BASE_URL?: string;
  /** Le premier palier (lot C4.4) : tout ce qui sort commence là, sauf un texte dans le style du titulaire. */
  MODELE_LEGER: string;
  MODELE_STANDARD: string;
  MODELE_DIFFICILE: string;
}

/** Au-delà de ce nombre de jetons lus par une requête, le modèle léger se paie au prix long (PRIX_LEGER_LONG). */
export const SEUIL_LONG = 100_000;

/** Les jetons de sortie d'une requête, réflexion comprise, quand l'instance ne les borne pas (RequeteModele.sortieMax). */
export const SORTIE_EXTERIEUR = 16_000;

export const modeleDe = (env: EnvExterieur, p: Palier) => (p === "leger" ? env.MODELE_LEGER : p === "difficile" ? env.MODELE_DIFFICILE : env.MODELE_STANDARD);

export interface Sortie {
  contenu: Anthropic.Beta.Messages.BetaContentBlock[];
  blocs: Bloc[];
  arret: "fin" | "outils" | "refus" | "erreur";
  usage: { entree: number; sortie: number; cache: number; creation: number };
  /** Une des requêtes a lu plus de SEUIL_LONG jetons. */
  long: boolean;
}

/** Les blocs neutres d'une réponse : le texte et les appels d'outils ; le reste (réflexion, secours) reste au fil. */
export function versBlocs(contenu: Anthropic.Beta.Messages.BetaContentBlock[]): Bloc[] {
  const blocs: Bloc[] = [];
  for (const b of contenu) {
    if (b.type === "text") blocs.push({ type: "texte", texte: b.text });
    else if (b.type === "tool_use") blocs.push({ type: "outil", id: b.id, nom: b.name, entree: (b.input ?? {}) as Record<string, unknown> });
  }
  return blocs;
}

export async function appelerExterieur(
  env: EnvExterieur,
  palier: Palier,
  systeme: { stable: string; variable: string },
  messages: Anthropic.Beta.Messages.BetaMessageParam[],
  outils: OutilDef[],
  reflexion: Reflexion = "moyen",
  /**
   * La borne de sortie demandée par l'instance, déjà relue (index.ts). Bornée, la requête part une seule fois : un
   * `pause_turn` n'est pas relancé et finit en erreur, la dépense ne passe jamais ce que la trésorerie a réservé.
   */
  borne?: number,
): Promise<Sortie> {
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, baseURL: env.ANTHROPIC_BASE_URL || undefined, maxRetries: 2 });
  const usage = { entree: 0, sortie: 0, cache: 0, creation: 0 };
  let long = false;
  // Le modèle léger n'a pas de secours côté serveur : ni l'option, ni son en-tête (une liste y vaut une erreur 400).
  const secours = palier === "leger" ? {} : { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const };
  const contenu: Anthropic.Beta.Messages.BetaContentBlock[] = [];
  let suite = messages;
  // `pause_turn` : le tour s'est interrompu côté serveur ; on renvoie pour qu'il continue (trois fois au plus).
  for (let essai = 0; essai < (borne === undefined ? 3 : 1); essai++) {
    let reponse: Anthropic.Beta.Messages.BetaMessage;
    try {
      reponse = await client.beta.messages.create({
        model: modeleDe(env, palier),
        max_tokens: borne ?? SORTIE_EXTERIEUR,
        ...secours,
        output_config: { effort: EFFORT[reflexion] },
        // La partie stable des consignes en tête, gardée en cache ; la partie du tour ensuite, en cache aussi pour les tours
        // suivants de la même tâche (lot C3.3).
        system: [
          { type: "text", text: systeme.stable, cache_control: { type: "ephemeral" } },
          ...(systeme.variable ? [{ type: "text" as const, text: systeme.variable, cache_control: { type: "ephemeral" as const } }] : []),
        ],
        tools: outils.map((o) => ({ name: o.nom, description: o.description, input_schema: o.schema as Anthropic.Beta.Messages.BetaTool.InputSchema })),
        messages: suite,
      });
    } catch (e) {
      // Une erreur du fournisseur : son genre seulement, jamais le contenu de la requête.
      const statut = e instanceof Anthropic.APIError ? e.status : "réseau";
      console.log(JSON.stringify({ passerelle: "erreur-exterieur", statut }));
      return { contenu, blocs: versBlocs(contenu), arret: "erreur", usage, long };
    }
    usage.entree += reponse.usage.input_tokens;
    usage.sortie += reponse.usage.output_tokens;
    usage.cache += reponse.usage.cache_read_input_tokens ?? 0;
    // L'écriture du cache est facturée à part (input_tokens ne la compte pas).
    usage.creation += reponse.usage.cache_creation_input_tokens ?? 0;
    if (reponse.usage.input_tokens + (reponse.usage.cache_read_input_tokens ?? 0) + (reponse.usage.cache_creation_input_tokens ?? 0) > SEUIL_LONG) long = true;
    contenu.push(...reponse.content);
    if (reponse.stop_reason === "pause_turn") {
      suite = [...suite, { role: "assistant", content: reponse.content }];
      continue;
    }
    const arret =
      reponse.stop_reason === "tool_use" ? "outils" : reponse.stop_reason === "refusal" ? "refus" : reponse.stop_reason === "max_tokens" ? "erreur" : "fin";
    return { contenu, blocs: versBlocs(contenu), arret, usage, long };
  }
  return { contenu, blocs: versBlocs(contenu), arret: "erreur", usage, long };
}
