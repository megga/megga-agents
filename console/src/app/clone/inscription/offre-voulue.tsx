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

/** « Votre essai » passé (l'onboarding, puis le logiciel) : l'offre gardée part, un autre compte de ce navigateur n'en hérite pas. */
export function OublierOffreVoulue() {
  useEffect(() => {
    document.cookie = `${COOKIE_OFFRE}=; path=/; max-age=0; samesite=lax`;
  }, []);
  return null;
}
