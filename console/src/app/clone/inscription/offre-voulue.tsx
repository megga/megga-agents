"use client";

import { useEffect } from "react";
import { COOKIE_OFFRE, offreVoulue, valeurCookieOffre } from "@/lib/clone-paiement";

/**
 * L'offre venue du site (?offre=pro&rythme=an, lot 3 de l'audit) : gardée dans un cookie de ce navigateur jusqu'à « Votre
 * essai », qui en fait son bouton plein et son rythme. Rien sans offre connue ; une offre gardée d'avant reste si le lien n'en
 * dit pas. La déconnexion l'efface.
 */
export function GarderOffreVoulue({ offre, rythme }: { offre?: string; rythme?: string }) {
  useEffect(() => {
    const v = offreVoulue({ offre, rythme });
    if (!v) return;
    const sur = window.location.protocol === "https:" ? "; secure" : "";
    document.cookie = `${COOKIE_OFFRE}=${valeurCookieOffre(v)}; path=/; max-age=${30 * 86_400}; samesite=lax${sur}`;
  }, [offre, rythme]);
  return null;
}

/**
 * Le logiciel atteint (lot O6 : « Votre essai » à la fin du parcours, ou rien à choisir) : l'offre gardée part, un autre compte
 * de ce navigateur n'en hérite pas. L'onboarding la garde : l'écran 8 vient après lui.
 */
export function OublierOffreVoulue() {
  useEffect(() => {
    document.cookie = `${COOKIE_OFFRE}=; path=/; max-age=0; samesite=lax`;
  }, []);
  return null;
}
