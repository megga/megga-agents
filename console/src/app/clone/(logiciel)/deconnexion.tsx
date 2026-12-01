"use client";

import { oublierSaisie } from "@/components/clone/etats";
import { ActionsFenetre, BOUTON, BOUTON2_FEN, Fenetre } from "@/components/clone/fenetre";
import { authClient } from "@/lib/auth-client";
import { TC } from "@/lib/textes-clone";

/** Se déconnecter : les sessions de la porte sont révoquées, puis celle de la console, et une vraie navigation. */
export async function seDeconnecter(): Promise<void> {
  await fetch("/api/clone/deconnexion", { method: "POST" }).catch(() => null);
  await authClient.signOut();
  oublierSaisie();
  // Une vraie navigation : Next garderait sinon les écrans du titulaire, cachés, dans la page (cacheComponents).
  window.location.replace("/connexion");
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
          onClick={async () => {
            await seDeconnecter();
            fermer();
          }}
        >
          {TC.seDeconnecter}
        </button>
      </ActionsFenetre>
    </Fenetre>
  );
}
