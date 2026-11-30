"use client";

import { useState } from "react";
import { R_CARTE, R_LIGNE, R_PETIT, R_PETIT_ROUGE, R_TXT } from "@/components/clone/styles";
import type { Facteurs } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";
import { FenetresDonnees, type GesteDonnees } from "../donnees";

// Réglages, Confidentialité (la toile) : télécharger toutes vos données, ou supprimer le compte (la raison, la confirmation,
// puis l'identité au plancher). « Garder vos conversations » attend que le moteur sache les garder une durée choisie (Q10).
export function ReglagesConfidentialite({ facteurs }: { facteurs: Facteurs }) {
  const [geste, setGeste] = useState<GesteDonnees | null>(null);
  return (
    <>
      <div className={R_CARTE}>
        <div className={R_LIGNE}>
          <span className={R_TXT}>{TC.toutesVosDonnees}</span>
          <button type="button" className={R_PETIT} onClick={() => setGeste("telecharger")}>{TC.telechargerBouton}</button>
        </div>
        <div className={R_LIGNE}>
          <span className={R_TXT}>{TC.supprimerLeCompte}</span>
          <button type="button" className={R_PETIT_ROUGE} onClick={() => setGeste("effacer")}>{TC.supprimer}</button>
        </div>
      </div>
      <FenetresDonnees geste={geste} fermer={() => setGeste(null)} facteurs={facteurs} />
    </>
  );
}
