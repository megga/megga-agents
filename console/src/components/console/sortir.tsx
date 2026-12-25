"use client";

import { useDemande } from "@/components/admin/demande";
import { oublierSaisie } from "@/components/clone/etats";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import { T } from "@/lib/textes";

/** Se déconnecter de la console, d'un menu ou d'une page qui n'en a pas. */
export async function sortir() {
  await authClient.signOut();
  // Le titulaire d'un clone peut se déconnecter d'ici aussi : rien de ses brouillons ne reste dans l'onglet.
  oublierSaisie();
  // Un rechargement complet : rien de la session (conversations gardées en mémoire) ne reste dans la page.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign("/connexion");
}

/** Le même geste en un bouton, confirmé comme dans le menu, pour une page sans menu du compte. */
export function BoutonSortir() {
  const { demander, fenetre } = useDemande();
  return (
    <>
      <Button type="button" variant="outline" onClick={() => demander(T.confirmerDeconnexion, T.seDeconnecter, () => void sortir())} className="h-11 w-full rounded-full text-[14.5px] font-semibold">
        {T.seDeconnecter}
      </Button>
      {fenetre}
    </>
  );
}
