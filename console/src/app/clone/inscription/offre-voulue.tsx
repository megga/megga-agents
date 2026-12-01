"use client";

import { useEffect } from "react";
import { CLE_OFFRE_VOULUE, offreVoulue } from "@/lib/clone-paiement";

/**
 * L'offre venue du site (?offre=pro&rythme=an, lot 3 de l'audit) : gardée dans ce navigateur jusqu'à « Votre essai », qui en
 * fait son bouton plein. Rien sans offre connue ; une offre gardée d'avant reste si le lien n'en dit pas.
 */
export function GarderOffreVoulue({ offre, rythme }: { offre?: string; rythme?: string }) {
  useEffect(() => {
    const v = offreVoulue({ offre, rythme });
    if (!v) return;
    try {
      localStorage.setItem(CLE_OFFRE_VOULUE, JSON.stringify(v));
    } catch {
      // Le navigateur sans stockage : Plus, au mois, à « Votre essai ».
    }
  }, [offre, rythme]);
  return null;
}
