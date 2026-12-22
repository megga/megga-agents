"use client";

import { useRouter } from "next/navigation";
import { useEffect, useReducer } from "react";
import { useAgents } from "@/components/clone/agents";
import { Panne, Squelette } from "@/components/clone/etats";
import { EnTeteAgent } from "@/components/clone/fil";
import { ATTENTE_LISTE, attenteListe, ecranDeLAgent } from "@/lib/clone-agents";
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
  const { relire, supprimes } = useAgents();
  const router = useRouter();
  // Supprimé par le titulaire dans cet onglet (depuis sa fiche) : retour à la conversation du clone. Disparu autrement
  // (supprimé ailleurs, vu à un 404 de la lecture ou de l'envoi), ou une adresse qui n'est pas celle d'un agent : l'écran le
  // dit, sans renvoi muet (lib/clone-agents.ts).
  const ecran = ecranDeLAgent({ lue: agent !== undefined, present: !!agent, supprimeIci: supprimes.has(id) });
  useEffect(() => {
    if (ecran === "retour") router.replace("/clone");
  }, [ecran, router]);
  // La liste pas encore lue : la forme de l'écran, puis une panne à relancer si elle tarde (la porte muette). La minuterie
  // repart à chaque « Réessayer » (`essai`) : un essai qui échoue encore ramène la panne.
  const [attente, dire] = useReducer(attenteListe, ATTENTE_LISTE);
  useEffect(() => {
    if (ecran !== "attente") return;
    const t = setTimeout(() => dire("delai"), ATTENTE_LISTE_MS);
    return () => clearTimeout(t);
  }, [ecran, attente.essai]);
  if (ecran === "attente")
    return attente.tarde ? (
      <Panne
        texte={TC.conversationIndisponible}
        reessayer={() => {
          dire("reessayer");
          void relire();
        }}
      />
    ) : (
      <Squelette conversation />
    );
  if (ecran === "retour") return <Squelette conversation />;
  // « Réessayer » relit la liste des agents : relire l'écran (le défaut de Panne) ne la relirait pas.
  if (!agent) return <Panne texte={TC.agents.introuvable} reessayer={() => void relire()} />;
  return <Conversation key={agent.id} agent={agent} cloneAttend={cloneAttend} />;
}
