"use client";

import { useRouter } from "next/navigation";
import { Confirmation } from "@/components/admin/confirmation";
import { envoyer, refusDe } from "@/components/admin/envoyer";
import { TE } from "@/lib/admin/textes-entreprises";

// « Changer de code » (toile, Entreprises.dc.html, tarifs.regler) : un nouveau code de parrainage, derrière la question de la
// toile ; l'ancien cesse de valoir. L'onglet se relit ensuite.
export function ChangerCode({ id }: { id: string }) {
  const router = useRouter();
  return (
    <Confirmation
      titre={TE.changerCodeTitre}
      bouton={TE.changer}
      onConfirmer={async () => {
        try {
          await envoyer(`/api/admin/clients/${encodeURIComponent(id)}/parrainage/code`, "POST");
        } catch (e) {
          throw new Error(refusDe(e).erreur);
        }
        router.refresh();
      }}
    >
      {TE.changerCode}
    </Confirmation>
  );
}
