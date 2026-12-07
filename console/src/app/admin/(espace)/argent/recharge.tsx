"use client";

import { useRouter } from "next/navigation";
import { useDemande } from "@/components/admin/demande";
import { envoyer, refusDe } from "@/components/admin/envoyer";
import { useNote } from "@/components/admin/note";
import { TA } from "@/lib/admin/textes";
import { TAG } from "@/lib/admin/textes-argent";

/**
 * Recharger un client près de son enveloppe vide (tarifs.regler) : la recharge de son forfait, telle que le catalogue la
 * fixe, derrière une question qui dit combien et pour quel prix (toile : « Ajouter 500 conversations à …, pour 90 CHF ? »),
 * puis le toast. Une recharge hors Stripe, par la route existante ; un refus se dit dans le toast.
 */
export function BoutonRecharge({ client, nom, conversations, prix, prixTexte }: {
  client: string;
  nom: string;
  conversations: number;
  prix: number;
  prixTexte: string;
}) {
  const router = useRouter();
  const dire = useNote();
  const { demander, fenetre } = useDemande();
  const recharger = async () => {
    try {
      await envoyer(`/api/admin/clients/${encodeURIComponent(client)}/recharges`, "POST", { conversations, prix });
      dire(TAG.conversationsAjoutees(conversations));
      router.refresh();
    } catch (e) {
      dire(refusDe(e).erreur);
    }
  };
  return (
    <>
      <button type="button" className="ko-btn2" onClick={() => demander(TA.rechargerQuestion(nom, conversations, prixTexte), TA.recharger, () => void recharger())}>
        {TA.recharger}
      </button>
      {fenetre}
    </>
  );
}
