"use client";

import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { authClient } from "@/lib/auth-client";
import { TC } from "@/lib/textes-clone";

/** Se déconnecter, après confirmation : les sessions de la porte sont révoquées, puis celle de la console. */
export function FenetreDeconnexion({ ouvert, fermer }: { ouvert: boolean; fermer: () => void }) {
  const router = useRouter();
  return (
    <Dialog open={ouvert} onOpenChange={(o) => !o && fermer()}>
      <DialogContent className="max-w-[360px] rounded-[24px]">
        <DialogTitle className="pr-6 text-[17px] font-bold">{TC.seDeconnecterConfirmer}</DialogTitle>
        <div className="mt-2 flex gap-2">
          <Button type="button" variant="outline" className="h-10 flex-1 rounded-full" onClick={fermer}>{TC.annuler}</Button>
          <Button
            type="button"
            className="h-10 flex-1 rounded-full font-bold"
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
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
