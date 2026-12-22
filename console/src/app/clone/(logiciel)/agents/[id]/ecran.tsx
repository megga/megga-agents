"use client";

import { useAgents } from "@/components/clone/agents";
import { Panne, Squelette } from "@/components/clone/etats";
import { EnTeteAgent } from "@/components/clone/fil";
import { TC } from "@/lib/textes-clone";
import { Conversation } from "../../conversation";

// L'agent de l'adresse, lu dans la liste que la coquille tient (components/clone/agents.tsx) : tant qu'elle n'est pas lue,
// la forme de l'écran ; lue sans lui, l'écran le dit (un agent supprimé, ou l'adresse d'un autre compte).

function useAgentDe(id: number) {
  const { agents } = useAgents();
  return agents ? (agents.find((a) => a.id === id && !a.premier) ?? null) : undefined;
}

/** Sa pastille, en tête ; rien tant qu'on ne sait pas qui il est (la forme de l'écran garde alors sa place). */
export function EnTeteDeLAgent({ id }: { id: number }) {
  const agent = useAgentDe(id);
  return agent ? <EnTeteAgent agent={agent} /> : null;
}

/** Sa conversation, remontée quand l'agent change. */
export function ConversationAgent({ id, cloneAttend }: { id: number; cloneAttend: boolean }) {
  const agent = useAgentDe(id);
  if (agent === undefined) return <Squelette conversation />;
  if (!agent) return <Panne texte={TC.agents.introuvable} />;
  return <Conversation key={agent.id} agent={agent} cloneAttend={cloneAttend} />;
}
