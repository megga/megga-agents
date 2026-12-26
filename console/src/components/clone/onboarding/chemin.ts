import { usePathname, useSearchParams } from "next/navigation";
import { useSyncExternalStore } from "react";
import { prevenir, suivre } from "@/components/clone/premiers-pas/garde";
import { lireAdresse } from "@/lib/clone-premiers-pas";

// Une adresse par temps, sans quitter la page : Précédent et Suivant du navigateur passent d'un temps à l'autre, les champs
// restent remplis.

/**
 * L'adresse lue comme une source extérieure (Précédent, Suivant) ; au rendu du serveur et à l'hydratation, `demandee`, celle
 * que le proxy garde dans son en-tête : Next n'y connaît que la page où il ramène tous les écrans (proxy.ts). Sans elle, celle
 * que Next connaît.
 */
export function useChemin(demandee: string | null = null): string | null {
  const next = usePathname();
  return useSyncExternalStore(suivre, () => window.location.pathname, () => lireAdresse(demandee).chemin) ?? next;
}

const jamais = () => () => {};
/** La recherche de l'adresse (?parrain=…), avec la même règle : au rendu du serveur et à l'hydratation, celle de `demandee`. */
export function useRecherche(demandee: string | null): Pick<URLSearchParams, "get"> {
  const next = useSearchParams();
  const premier = useSyncExternalStore(jamais, () => false, () => true);
  return premier && demandee !== null ? lireAdresse(demandee).recherche : next;
}

/** Un temps de plus dans l'historique. */
export function pousser(adresse: string) {
  window.history.pushState(null, "", adresse);
  prevenir();
}
