"use client";

import { useState } from "react";
import { R_CARTE, R_LIGNE, R_PETIT, R_PETIT_ROUGE, R_TXT } from "@/components/clone/styles";
import type { EtatAbonnement, Offre } from "@/lib/clone-paiement";
import type { Facteurs } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";
import { FenetresDonnees, type GesteDonnees } from "../donnees";

/**
 * Ce qui s'arrête avec le compte, sous sa confirmation (la toile) : l'essai, ou l'abonnement d'un abonné (même impayé ou en
 * pause) ; rien sans abonnement, paiement coupé, ni pour un accès offert par l'équipe.
 */
export function ceQuiSArrete(a: { etat: EtatAbonnement; offre: Offre | null } | null): string | null {
  if (a?.etat === "essai") return TC.essaiArrete;
  if (a && a.offre && (a.etat === "actif" || a.etat === "impaye" || a.etat === "pause")) return TC.abonnementArrete(TC.essai.noms[a.offre]);
  return null;
}

// Réglages, Confidentialité (la toile) : télécharger toutes vos données, ou supprimer le compte (la raison, la confirmation,
// puis l'identité au plancher). « Garder vos conversations » attend que le moteur sache les garder une durée choisie (Q10).
// `cloneSeul` : le compte a une place en cours dans une entreprise, seul le clone se supprime.
export function ReglagesConfidentialite({ facteurs, abonnement = null, cloneSeul = false }: { facteurs: Facteurs; abonnement?: { etat: EtatAbonnement; offre: Offre | null } | null; cloneSeul?: boolean }) {
  const [geste, setGeste] = useState<GesteDonnees | null>(null);
  return (
    <>
      <div className={R_CARTE}>
        <div className={R_LIGNE}>
          <span className={R_TXT}>{TC.toutesVosDonnees}</span>
          <button type="button" className={R_PETIT} onClick={() => setGeste("telecharger")}>{TC.telechargerBouton}</button>
        </div>
        <div className={R_LIGNE}>
          <span className={R_TXT}>{cloneSeul ? TC.supprimerLeClone : TC.supprimerLeCompte}</span>
          <button type="button" className={R_PETIT_ROUGE} onClick={() => setGeste("effacer")}>{TC.supprimer}</button>
        </div>
      </div>
      <FenetresDonnees geste={geste} fermer={() => setGeste(null)} facteurs={facteurs} arrete={ceQuiSArrete(abonnement)} cloneSeul={cloneSeul} />
    </>
  );
}
