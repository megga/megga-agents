"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Confirmation } from "@/components/admin/confirmation";
import { envoyer } from "@/components/admin/envoyer";
import { Fait } from "@/components/admin/erreurs";
import { TCA } from "@/lib/admin/textes-clones";

// Les gestes de MEGGA sur un clone, chacun derrière une confirmation qui dit son effet : couper (une personne) ; relancer,
// à deux (demander, puis une autre personne confirme).
export function GestesClone({ id, coupe, demandeParAutre, demandeParMoi }: { id: string; coupe: boolean; demandeParAutre: boolean; demandeParMoi: boolean }) {
  const router = useRouter();
  const [fait, setFait] = useState<string | null>(null);
  const adresse = `/api/admin/clones/${encodeURIComponent(id)}`;
  // texte : la phrase qui dit le geste fait ; vide quand la page le dit déjà (la demande de relance, sous la fiche). Le geste
  // voulu part avec la requête : la porte de la console refuse s'il ne correspond plus à l'état (une demande faite entre-temps).
  const agir = async (chemin: string, corps: unknown, texte: string) => {
    try {
      await envoyer(`${adresse}/${chemin}`, "POST", corps);
      setFait(texte || null);
    } finally {
      router.refresh();
    }
  };
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {!coupe && (
          <Confirmation titre={TCA.couperTitre} effet={TCA.couperEffet} bouton={TCA.couper} onConfirmer={() => agir("couper", {}, TCA.coupeFait)}>
            {TCA.couper}
          </Confirmation>
        )}
        {coupe && !demandeParAutre && (
          <Confirmation titre={TCA.relancerTitre} effet={TCA.relancerEffet} bouton={TCA.relancer} desactive={demandeParMoi} onConfirmer={() => agir("relancer", { geste: "demander" }, "")}>
            {TCA.relancer}
          </Confirmation>
        )}
        {coupe && demandeParAutre && (
          <Confirmation
            titre={TCA.confirmerRelanceTitre}
            effet={TCA.confirmerRelanceEffet}
            bouton={TCA.confirmerRelance}
            onConfirmer={() => agir("relancer", { geste: "confirmer" }, TCA.relanceFaite)}
          >
            {TCA.confirmerRelance}
          </Confirmation>
        )}
      </div>
      <Fait texte={fait} />
    </div>
  );
}
