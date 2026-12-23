"use client";

import { estConversation } from "@/lib/clone-agents";
import { usePathname } from "next/navigation";
import { Squelette } from "@/components/clone/etats";
import { useOuReglages } from "@/components/clone/reglages";

// Un clic dans la barre montre tout de suite la forme de l'écran, sous la coquille qui reste en place : des bulles pour la
// conversation, un titre et des cartes pour les autres (la toile, réglage « Réseau », Chargement). Next pose ce chargement
// aussi dans la case des Réglages, à côté de l'écran : pour eux, rien, le bento arrive quand il est prêt.
export default function Attente() {
  const chemin = usePathname();
  if (useOuReglages()) return null;
  return <Squelette conversation={estConversation(chemin)} />;
}
