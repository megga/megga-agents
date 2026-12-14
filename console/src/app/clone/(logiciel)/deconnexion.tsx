"use client";

import { partirVersABientot } from "@/components/clone/a-bientot";
import { oublierSaisie } from "@/components/clone/etats";
import { ActionsFenetre, BOUTON, BOUTON2_FEN, Fenetre } from "@/components/clone/fenetre";
import { authClient } from "@/lib/auth-client";
import { TC } from "@/lib/textes-clone";

/**
 * Se déconnecter : les sessions de la porte sont révoquées, puis celle de la console ; le logiciel s'efface, puis « À bientôt »
 * par une vraie navigation (la toile). Le prénom : celui donné (hors du logiciel), sinon celui que la coquille a retenu.
 */
export async function seDeconnecter(prenom?: string): Promise<void> {
  await fetch("/api/clone/deconnexion", { method: "POST" }).catch(() => null);
  await authClient.signOut();
  oublierSaisie();
  await partirVersABientot(prenom);
}

/** Se déconnecter, après confirmation. */
export function FenetreDeconnexion({ ouvert, fermer }: { ouvert: boolean; fermer: () => void }) {
  return (
    <Fenetre ouvert={ouvert} fermer={fermer} titre={TC.seDeconnecterConfirmer}>
      <ActionsFenetre>
        <button type="button" className={BOUTON2_FEN} onClick={fermer}>{TC.annuler}</button>
        <button
          type="button"
          className={BOUTON}
          onClick={() => {
            // La fenêtre se ferme d'abord, puis le logiciel s'efface (la toile).
            fermer();
            void seDeconnecter();
          }}
        >
          {TC.seDeconnecter}
        </button>
      </ActionsFenetre>
    </Fenetre>
  );
}
