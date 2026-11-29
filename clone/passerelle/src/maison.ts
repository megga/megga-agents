// La route maison : des modèles ouverts, qui voient les données en clair (docs/clone-agent/12 et 13). Au départ,
// Workers AI de Cloudflare, à la demande (décision de Julien du 22.11.2026, docs/clone-agent/14) ; plus tard, nos
// propres cartes. Tous parlent le format de discussion « compatible OpenAI » : un seul adaptateur pour tous. En ligne, par la
// liaison Workers AI du Worker (AI), sans jeton d'API (vérifié le 22.11.2026 : même format de réponse que l'adresse REST) ;
// dans les essais, par MAISON_URL.

import type { Bloc, Gamme, Message, OutilDef } from "../../commun/modele";

export interface EnvMaison {
  AI?: { run(modele: string, entree: Record<string, unknown>): Promise<unknown> };
  MAISON_URL?: string;
  MAISON_CLE?: string;
  MAISON_MODELE_PETIT: string;
  MAISON_MODELE_GRAND: string;
  /** Le modèle d'embedding (choix de Julien du 22.11.2026 : bge-m3, multilingue). */
  MAISON_MODELE_VECTEURS?: string;
}

interface AppelOutil {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

type MessageChat =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string; tool_calls?: AppelOutil[] }
  | { role: "tool"; tool_call_id: string; content: string };

function versChat(systeme: string, fil: Message[]): MessageChat[] {
  const sortie: MessageChat[] = [{ role: "system", content: systeme }];
  for (const m of fil) {
    if (m.role === "clone") {
      const texte = m.blocs.flatMap((b) => (b.type === "texte" ? [b.texte] : [])).join("\n");
      const appels = m.blocs.flatMap((b) =>
        b.type === "outil" ? [{ id: b.id, type: "function" as const, function: { name: b.nom, arguments: JSON.stringify(b.entree) } }] : [],
      );
      // Un contenu vide, jamais null : Workers AI refuse null (vérifié le 22.11.2026).
      sortie.push({ role: "assistant", content: texte, ...(appels.length ? { tool_calls: appels } : {}) });
      continue;
    }
    for (const b of m.blocs) {
      if (b.type === "resultat") sortie.push({ role: "tool", tool_call_id: b.id, content: b.erreur ? `Erreur : ${b.contenu}` : b.contenu });
      else if (b.type === "texte") sortie.push({ role: "user", content: b.texte });
    }
  }
  return sortie;
}

export interface SortieMaison {
  blocs: Bloc[];
  arret: "fin" | "outils" | "erreur";
  usage: { entree: number; sortie: number; cache: number };
}

export async function appelerMaison(env: EnvMaison, gamme: Gamme, systeme: string, fil: Message[], outils: OutilDef[]): Promise<SortieMaison> {
  const usage = { entree: 0, sortie: 0, cache: 0 };
  const corps = {
    model: gamme === "simple" ? env.MAISON_MODELE_PETIT : env.MAISON_MODELE_GRAND,
    // La borne que réserve la trésorerie (passerelle/src/index.ts).
    max_tokens: 8000,
    messages: versChat(systeme, fil),
    ...(outils.length ? { tools: outils.map((o) => ({ type: "function", function: { name: o.nom, description: o.description, parameters: o.schema } })) } : {}),
  };
  type Reponse = {
    choices?: { message?: { content?: string | null; tool_calls?: AppelOutil[] }; finish_reason?: string }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  let d: Reponse;
  try {
    if (env.AI) d = (await env.AI.run(corps.model, corps)) as Reponse;
    else {
      if (!env.MAISON_URL) throw new Error("aucune route maison");
      const r = await fetch(`${env.MAISON_URL.replace(/\/$/, "")}/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json", ...(env.MAISON_CLE ? { authorization: `Bearer ${env.MAISON_CLE}` } : {}) },
        body: JSON.stringify(corps),
      });
      if (!r.ok) {
        console.log(JSON.stringify({ passerelle: "erreur-maison", statut: r.status }));
        return { blocs: [], arret: "erreur", usage };
      }
      d = (await r.json()) as Reponse;
    }
  } catch (e) {
    // Le genre de l'erreur seulement : son message peut citer la demande.
    console.log(JSON.stringify({ passerelle: "erreur-maison", statut: e instanceof Error ? e.name : "réseau" }));
    return { blocs: [], arret: "erreur", usage };
  }
  // Une réponse d'un autre format (sans choices) n'est pas une réponse vide : c'est une erreur, jamais une fin.
  if (!Array.isArray(d?.choices) || !d.choices.length) {
    console.log(JSON.stringify({ passerelle: "erreur-maison", statut: "format" }));
    return { blocs: [], arret: "erreur", usage };
  }
  const m = d.choices[0]?.message;
  // Sans compte de jetons, une estimation par excès (trois caractères par jeton) : jamais zéro.
  usage.entree = d.usage?.prompt_tokens ?? Math.ceil(JSON.stringify(corps).length / 3);
  usage.sortie = d.usage?.completion_tokens ?? Math.ceil(JSON.stringify(m ?? {}).length / 3) + 1;
  const blocs: Bloc[] = [];
  if (m?.content) blocs.push({ type: "texte", texte: m.content });
  for (const a of m?.tool_calls ?? []) {
    let entree: Record<string, unknown> = {};
    try {
      entree = JSON.parse(a.function.arguments || "{}");
    } catch {
      // Des arguments illisibles : l'outil les refusera et le dira au modèle.
    }
    blocs.push({ type: "outil", id: a.id, nom: a.function.name, entree });
  }
  // Une réponse coupée par la borne de jetons n'est pas finie : elle compte comme une erreur, jamais comme une fin.
  if (d.choices?.[0]?.finish_reason === "length") return { blocs: [], arret: "erreur", usage };
  return { blocs, arret: blocs.some((b) => b.type === "outil") ? "outils" : "fin", usage };
}

/** Les vecteurs de quelques textes, et le nombre de jetons lus (estimé à un pour quatre caractères si le modèle ne le dit pas). */
export async function vecteursMaison(env: EnvMaison, textes: string[]): Promise<{ vecteurs: number[][]; entree: number }> {
  const modele = env.MAISON_MODELE_VECTEURS || "@cf/baai/bge-m3";
  const estime = Math.ceil(textes.reduce((n, t) => n + t.length, 0) / 4);
  if (env.AI) {
    // Le champ des vecteurs n'est pas décrit par la documentation de bge-m3 (vérifié le 23.11.2026) : data, ou response.
    const d = (await env.AI.run(modele, { text: textes, truncate_inputs: true })) as { data?: number[][]; response?: number[][] };
    const v = d.data ?? d.response;
    if (!Array.isArray(v) || v.length !== textes.length || !v.every((x) => Array.isArray(x) && x.length > 0)) throw new Error("vecteurs illisibles");
    return { vecteurs: v, entree: estime };
  }
  if (!env.MAISON_URL) throw new Error("aucune route maison");
  const r = await fetch(`${env.MAISON_URL.replace(/\/$/, "")}/embeddings`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(env.MAISON_CLE ? { authorization: `Bearer ${env.MAISON_CLE}` } : {}) },
    body: JSON.stringify({ model: modele, input: textes }),
  });
  if (!r.ok) throw new Error(`vecteurs indisponibles (${r.status})`);
  const d = (await r.json()) as { data?: { embedding: number[] }[]; usage?: { prompt_tokens?: number } };
  if (!Array.isArray(d.data) || d.data.length !== textes.length) throw new Error("vecteurs illisibles");
  return { vecteurs: d.data.map((x) => x.embedding), entree: d.usage?.prompt_tokens ?? estime };
}
