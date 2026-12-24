"use client";

import { useState } from "react";
import { Glisse } from "@/components/clone/glisse";
import { R_CARTE, R_LIGNE, R_PETIT, R_PETIT_ROUGE, R_TXT } from "@/components/clone/styles";
import { type Conservation, CONSERVATIONS } from "@/lib/clone-conservation";
import type { EtatAbonnement, Offre } from "@/lib/clone-paiement";
import type { Facteurs } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";
import { FenetresDonnees, type GesteDonnees } from "../donnees";
import { suiteConservation } from "./conservation";

/**
 * Ce qui s'arrête avec le compte, sous sa confirmation (la toile) : l'essai, ou l'abonnement d'un abonné (même impayé ou en
 * pause) ; rien sans abonnement, paiement coupé, ni pour un accès offert par l'équipe.
 */
export function ceQuiSArrete(a: { etat: EtatAbonnement; offre: Offre | null } | null): string | null {
  if (a?.etat === "essai") return TC.essaiArrete;
  if (a && a.offre && (a.etat === "actif" || a.etat === "impaye" || a.etat === "pause")) return TC.abonnementArrete(TC.essai.noms[a.offre]);
  return null;
}

/**
 * Combien de temps garder les conversations (la toile) : trois choix, appliqués dès le clic, sans confirmation. Le choix se
 * montre aussitôt ; un échec le ramène à ce que la porte garde, et le dit sous la ligne, comme pour l'autonomie. Au clavier, les
 * flèches s'arrêtent aux bouts, comme pour l'autonomie aussi : jamais de « Toujours » à « 30 jours » d'une flèche. Le texte garde
 * 170 px (la toile, .c-ligne .r-txt) : plus serré, le choix passe dessous au lieu de le couvrir.
 */
function GarderConversations({ gardee }: { gardee: Conservation }) {
  const [montree, setMontree] = useState(gardee);
  const [echec, setEchec] = useState(false);
  const [suite] = useState(() =>
    suiteConservation(gardee, (garde, rate) => {
      setMontree(garde);
      setEchec(rate);
    }),
  );
  const choisir = (choix: Conservation) => {
    if (choix === montree) return;
    setMontree(choix);
    setEchec(false);
    suite.poser(choix);
  };
  return (
    <div className={R_LIGNE}>
      <span className={`${R_TXT} min-w-[min(170px,100%)]!`}>{TC.garderConversations}</span>
      <Glisse libelle={TC.garderConversations} valeurs={CONSERVATIONS} nom={(c) => TC.conservations[c]} valeur={montree} choisir={choisir} boucle={false} className="flex-none @max-[700px]:flex-[1_1_100%]" />
      <span role="status" className={echec ? "basis-full text-[14px] text-c-texte-2" : "sr-only"}>{echec ? TC.erreurGenerale : null}</span>
    </div>
  );
}

// Réglages, Confidentialité (la toile) : combien de temps garder les conversations, télécharger toutes vos données, ou supprimer
// le compte (la raison, la confirmation, puis l'identité au plancher). `garde` est lue avec la page : nulle (une porte en panne,
// ou d'avant ce réglage), la ligne n'est pas là, plutôt qu'une valeur qui ne serait pas la vraie ; rien ne bouge ensuite.
// `cloneSeul` : le compte a une place en cours dans une entreprise, seul le clone se supprime.
export function ReglagesConfidentialite({ facteurs, garde = null, abonnement = null, cloneSeul = false }: { facteurs: Facteurs; garde?: Conservation | null; abonnement?: { etat: EtatAbonnement; offre: Offre | null } | null; cloneSeul?: boolean }) {
  const [geste, setGeste] = useState<GesteDonnees | null>(null);
  return (
    <>
      <div className={R_CARTE}>
        {/* La clé : la section gardée par Next, puis relue avec une autre valeur (réglée sur un autre appareil), la montre. */}
        {garde && <GarderConversations key={garde} gardee={garde} />}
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
