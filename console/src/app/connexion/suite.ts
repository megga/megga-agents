import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useChemin } from "@/components/clone/onboarding/chemin";

/** Un refus se dit à l'écran d'où la demande est partie ; quitté entre-temps (Précédent), il se tait. */
export function surPlace(): () => boolean {
  const depart = window.location.pathname;
  return () => window.location.pathname === depart;
}

/**
 * La connexion acceptée mène à `vers`. Next garde la page de connexion derrière la suivante, avec son état : revue (Précédent,
 * Suivant), elle renvoie aussitôt à `vers`, par un chargement complet. La page neuve lit la session : fermée depuis, elle montre
 * la connexion au lieu d'y renvoyer sans fin.
 */
export function useSuite(vers: string): [acceptee: boolean, accepter: () => void] {
  const [acceptee, setAcceptee] = useState(false);
  const partie = useRef(false);
  const router = useRouter();
  const chemin = useChemin();
  useEffect(() => {
    if (!acceptee || !window.location.pathname.startsWith("/connexion")) return;
    if (partie.current) return window.location.replace(vers);
    partie.current = true;
    // Une seule navigation : la page suivante est rendue à la demande, avec la nouvelle session (pas de refresh en plus).
    router.replace(vers);
  }, [acceptee, chemin, router, vers]);
  return [acceptee, useCallback(() => setAcceptee(true), [])];
}
