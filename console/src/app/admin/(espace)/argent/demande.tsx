"use client";

import { useRouter } from "next/navigation";
import { Confirmation } from "@/components/admin/confirmation";
import { envoyer, refusDe } from "@/components/admin/envoyer";
import { useNote } from "@/components/admin/note";
import { TE } from "@/lib/admin/textes-entreprises";

/** Écarter le forfait demandé par une entreprise : sa demande disparaît de son espace, son abonnement ne change pas. */
export function EcarterDemande({ id }: { id: string }) {
  const router = useRouter();
  const dire = useNote();
  return (
    <Confirmation titre={TE.ecarterDemandeTitre} effet={TE.ecarterDemandeEffet} bouton={TE.ecarterDemande}
      onConfirmer={async () => {
        try {
          await envoyer(`/api/admin/clients/${encodeURIComponent(id)}/demande-forfait`, "DELETE");
        } catch (e) {
          throw new Error(refusDe(e).erreur);
        }
        dire(TE.demandeEcartee);
        router.refresh();
      }}>
      {TE.ecarterDemande}
    </Confirmation>
  );
}
