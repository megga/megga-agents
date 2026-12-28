"use client";

import { useRouter } from "next/navigation";
import { Confirmation } from "@/components/admin/confirmation";
import { envoyer, refusDe } from "@/components/admin/envoyer";
import { useNote } from "@/components/admin/note";
import { TE } from "@/lib/admin/textes-entreprises";
import type { ChoixDepassement } from "@/lib/depassement";

/** Noter le choix de l'entreprise pour ses conversations épuisées : l'autre que le sien, ou les deux tant qu'elle n'a pas choisi. */
export function ChoisirDepassement({ id, choix }: { id: string; choix: ChoixDepassement | null }) {
  const router = useRouter();
  const dire = useNote();
  return (["usage", "arret"] as const).filter((c) => c !== choix).map((c) => (
    <Confirmation key={c} titre={TE.depassementTitres[c]} effet={TE.depassementEffets[c]} bouton={TE.depassementBoutons[c]}
      onConfirmer={async () => {
        try {
          await envoyer(`/api/admin/clients/${encodeURIComponent(id)}/depassement`, "PUT", { choix: c });
        } catch (e) {
          throw new Error(refusDe(e).erreur);
        }
        dire(TE.depassementNote);
        router.refresh();
      }}>
      {TE.depassementBoutons[c]}
    </Confirmation>
  ));
}
