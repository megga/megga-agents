import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";
import { prevenir, suivre } from "@/components/clone/premiers-pas/garde";

// Une adresse par temps, sans quitter la page : Précédent et Suivant du navigateur passent d'un temps à l'autre, les champs
// restent remplis.

/** L'adresse lue comme une source extérieure (Précédent, Suivant) ; au rendu du serveur, celle que Next connaît. */
export function useChemin(): string | null {
  const serveur = usePathname();
  return useSyncExternalStore(suivre, () => window.location.pathname, () => null) ?? serveur;
}

/** Un temps de plus dans l'historique. */
export function pousser(adresse: string) {
  window.history.pushState(null, "", adresse);
  prevenir();
}
