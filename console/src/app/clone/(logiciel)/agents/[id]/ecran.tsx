"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAgents } from "@/components/clone/agents";
import { Panne, Squelette } from "@/components/clone/etats";
import { EnTeteAgent } from "@/components/clone/fil";
import { TC } from "@/lib/textes-clone";
import { Conversation } from "../../conversation";

// L'agent de l'adresse, lu dans la liste que la coquille tient (components/clone/agents.tsx) : tant qu'elle n'est pas lue,
// la forme de l'écran ; lue sans lui, l'écran le dit (l'adresse d'un agent qui n'existe pas, ou celle d'un autre compte).

function useAgentDe(id: number) {
  const { agents } = useAgents();
  return agents ? (agents.find((a) => a.id === id && !a.premier) ?? null) : undefined;
}

/** Sa pastille, en tête ; rien tant qu'on ne sait pas qui il est (la forme de l'écran garde alors sa place). */
export function EnTeteDeLAgent({ id }: { id: number }) {
  const agent = useAgentDe(id);
  return agent ? <EnTeteAgent agent={agent} /> : null;
}

/** La liste des agents qui ne vient pas : passé ce délai, la forme de l'écran cède à une panne qu'on peut relancer. */
const ATTENTE_LISTE_MS = 8000;

/** Sa conversation, remontée quand l'agent change. */
export function ConversationAgent({ id, cloneAttend }: { id: number; cloneAttend: boolean }) {
  const agent = useAgentDe(id);
  const { relire } = useAgents();
  const router = useRouter();
  // L'agent était là, il n'y est plus (supprimé depuis sa fiche, ou ailleurs) : retour à la conversation du clone, plutôt
  // que de rester sur un écran sans issue. Une adresse qui n'a jamais été celle d'un agent garde son message.
  const [vu, setVu] = useState(false);
  if (agent && !vu) setVu(true);
  const parti = vu && agent === null;
  useEffect(() => {
    if (parti) router.replace("/clone");
  }, [parti, router]);
  // La liste pas encore lue : la forme de l'écran, puis une panne à relancer si elle tarde (la porte muette).
  const [tarde, setTarde] = useState(false);
  const attend = agent === undefined;
  useEffect(() => {
    if (!attend) return;
    const t = setTimeout(() => setTarde(true), ATTENTE_LISTE_MS);
    return () => clearTimeout(t);
  }, [attend]);
  if (attend)
    return tarde ? (
      <Panne
        texte={TC.conversationIndisponible}
        reessayer={() => {
          setTarde(false);
          void relire();
        }}
      />
    ) : (
      <Squelette conversation />
    );
  if (!agent) return parti ? <Squelette conversation /> : <Panne texte={TC.agents.introuvable} />;
  return <Conversation key={agent.id} agent={agent} cloneAttend={cloneAttend} />;
}
