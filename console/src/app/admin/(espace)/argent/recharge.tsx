"use client";

import { useRouter } from "next/navigation";
import { Confirmation } from "@/components/admin/confirmation";
import { envoyer, refusDe } from "@/components/admin/envoyer";
import { TA } from "@/lib/admin/textes";

/**
 * Recharger un client près de son enveloppe vide (tarifs.regler) : la recharge de son forfait, telle que le catalogue la
 * fixe, derrière une confirmation qui dit combien et pour quel prix (une recharge hors Stripe, comme dans Forfaits).
 */
export function BoutonRecharge({ client, nom, conversations, prix, prixTexte }: {
  client: string;
  nom: string;
  conversations: number;
  prix: number;
  prixTexte: string;
}) {
  const router = useRouter();
  return (
    <Confirmation
      titre={TA.rechargerQuestion(nom)}
      effet={TA.rechargerEffet(conversations, prixTexte)}
      bouton={TA.recharger}
      onConfirmer={async () => {
        try {
          await envoyer(`/api/admin/clients/${encodeURIComponent(client)}/recharges`, "POST", { conversations, prix });
        } catch (e) {
          throw new Error(refusDe(e).erreur);
        }
        router.refresh();
      }}
    >
      {TA.recharger}
    </Confirmation>
  );
}
