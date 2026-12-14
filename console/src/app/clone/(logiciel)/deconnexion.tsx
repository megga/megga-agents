"use client";

import { useState } from "react";
import { partirVersABientot } from "@/components/clone/a-bientot";
import { Erreur } from "@/components/clone/erreur";
import { oublierSaisie } from "@/components/clone/etats";
import { ActionsFenetre, BOUTON, BOUTON2_FEN, Fenetre } from "@/components/clone/fenetre";
import { authClient } from "@/lib/auth-client";
import { TC } from "@/lib/textes-clone";

/**
 * Se déconnecter : les sessions de la porte sont révoquées, puis celle de la console ; le logiciel s'efface, puis « À bientôt »
 * par une vraie navigation (la toile). Le prénom : celui donné (hors du logiciel), sinon celui que la coquille a retenu.
 * La session de la console pas fermée (réseau coupé, refus) : false, et rien ne part ; l'écran ne dit jamais « À bientôt »
 * à une session encore ouverte. `avant` : ce qui se ferme juste avant l'effacement (la fenêtre de confirmation).
 */
export async function seDeconnecter(prenom?: string, avant?: () => void): Promise<boolean> {
  await fetch("/api/clone/deconnexion", { method: "POST" }).catch(() => null);
  const r = await authClient.signOut().catch(() => null);
  if (!r || r.error) return false;
  oublierSaisie();
  avant?.();
  await partirVersABientot(prenom);
  return true;
}

/** Se déconnecter, après confirmation. */
export function FenetreDeconnexion({ ouvert, fermer: fermerFenetre }: { ouvert: boolean; fermer: () => void }) {
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  // Pendant l'envoi, la fenêtre reste : l'issue (le départ ou l'erreur) doit se voir.
  const fermer = () => {
    if (envoi) return;
    setErreur(null);
    fermerFenetre();
  };
  return (
    <Fenetre ouvert={ouvert} fermer={fermer} titre={TC.seDeconnecterConfirmer}>
      <Erreur texte={erreur} />
      <ActionsFenetre>
        <button type="button" className={BOUTON2_FEN} disabled={envoi} onClick={fermer}>{TC.annuler}</button>
        <button
          type="button"
          className={BOUTON}
          disabled={envoi}
          onClick={async () => {
            setEnvoi(true);
            setErreur(null);
            // La session fermée, la fenêtre se ferme, puis le logiciel s'efface (la toile) ; sinon elle reste, avec l'erreur.
            const parti = await seDeconnecter(undefined, fermerFenetre);
            setEnvoi(false);
            if (!parti) setErreur(TC.erreurGenerale);
          }}
        >
          {TC.seDeconnecter}
        </button>
      </ActionsFenetre>
    </Fenetre>
  );
}
