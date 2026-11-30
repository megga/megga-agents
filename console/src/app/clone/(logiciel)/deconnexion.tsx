"use client";

import { useRouter } from "next/navigation";
import { ActionsFenetre, BOUTON, BOUTON2_FEN, Fenetre } from "@/components/clone/fenetre";
import { authClient } from "@/lib/auth-client";
import { TC } from "@/lib/textes-clone";

/** Se déconnecter, après confirmation : les sessions de la porte sont révoquées, puis celle de la console. */
export function FenetreDeconnexion({ ouvert, fermer }: { ouvert: boolean; fermer: () => void }) {
  const router = useRouter();
  return (
    <Fenetre ouvert={ouvert} fermer={fermer} titre={TC.seDeconnecterConfirmer}>
      <ActionsFenetre>
        <button type="button" className={BOUTON2_FEN} onClick={fermer}>{TC.annuler}</button>
        <button
          type="button"
          className={BOUTON}
          onClick={async () => {
            await fetch("/api/clone/deconnexion", { method: "POST" }).catch(() => null);
            await authClient.signOut();
            // Fermée avant de partir : la console garde l'état de l'écran du clone (cacheComponents), et la fenêtre se
            // rouvrirait à la connexion suivante.
            fermer();
            router.replace("/connexion");
            router.refresh();
          }}
        >
          {TC.seDeconnecter}
        </button>
      </ActionsFenetre>
    </Fenetre>
  );
}
