import { type Conservation, estConservation } from "@/lib/clone-conservation";
import { lireJson, poster } from "../gestes";

// Ce que « Garder vos conversations » envoie à la porte (api/clone/conservation), comme la jauge d'un domaine d'autonomie
// (gestes.tsx, Jauge) : un seul envoi à la fois, et d'une rafale de clics seul le dernier choix part à la suite de l'envoi en
// route, donc le dernier clic gagne. Un échec ramène à ce que la porte garde : relu, sinon la dernière valeur qu'elle a dite.

const lue = (c: { garde?: unknown } | null): Conservation | null => (estConservation(c?.garde) ? c.garde : null);

/**
 * La suite des envois d'une ligne affichée. `poser` rend la main tout de suite ; une fois le dernier choix réglé, `montrer` dit
 * ce que la porte garde, et si le choix a échoué.
 */
export function suiteConservation(initiale: Conservation, montrer: (garde: Conservation, echec: boolean) => void) {
  let gardee = initiale;
  let voulue: Conservation | null = null;
  let enRoute = false;
  const envoyer = async () => {
    enRoute = true;
    try {
      while (voulue !== null) {
        const choix: Conservation = voulue;
        const r = await poster("/api/clone/conservation", { garde: choix });
        const dite = r.ok ? lue(r.corps) : null;
        if (dite) gardee = dite;
        // Un choix plus récent attend : il part à son tour, et dira lui-même ce que la porte garde.
        if (voulue !== choix) continue;
        if (!dite) {
          gardee = lue(await lireJson("/api/clone/conservation")) ?? gardee;
          if (voulue !== choix) continue;
        }
        voulue = null;
        montrer(gardee, !dite);
      }
    } finally {
      enRoute = false;
    }
  };
  return {
    poser(choix: Conservation) {
      voulue = choix;
      if (!enRoute) void envoyer();
    },
  };
}
