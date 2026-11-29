"use client";

import { useEffect } from "react";

/** La palette des écrans d'entrée et Poppins aussi pour ce qui s'ouvre hors de la page (fenêtres, listes), tant qu'elle est ouverte. */
export function ActiverEntree({ classes }: { classes: string }) {
  useEffect(() => {
    const racine = document.documentElement;
    const ajoutees = ["entree-actif", ...classes.split(/\s+/).filter(Boolean)];
    racine.classList.add(...ajoutees);
    return () => racine.classList.remove(...ajoutees);
  }, [classes]);
  return null;
}
