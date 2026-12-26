"use client";

import { estConversation } from "@/lib/clone-agents";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { AvisHorsLigne, Panne } from "@/components/clone/etats";
import { EtatReglages, useOuReglages } from "@/components/clone/reglages";
import { TC } from "@/lib/textes-clone";

// Une erreur imprévue dans un écran du logiciel : la phrase, et « Réessayer », sous la coquille qui reste en place (la toile,
// réglage « Réseau », Erreur). Jamais la page d'erreur de Next, en anglais. Dans les Réglages, la panne reste dans le bento.
export default function ErreurLogiciel({ error, retry }: { error: unknown; retry: () => void }) {
  const chemin = usePathname();
  const ou = useOuReglages();
  useEffect(() => console.error(error), [error]);
  if (ou)
    return (
      <EtatReglages chemin={chemin} ou={ou}>
        <Panne reessayer={retry} />
      </EtatReglages>
    );
  // La conversation tombée : la coquille ne pose pas « Hors ligne » sur elle, la panne le garde à sa place.
  if (estConversation(chemin))
    return (
      <>
        <AvisHorsLigne />
        <Panne texte={TC.conversationIndisponible} reessayer={retry} />
      </>
    );
  return <Panne texte={TC.souci} reessayer={retry} />;
}
