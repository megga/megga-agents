"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Confirmation } from "@/components/admin/confirmation";
import { envoyer } from "@/components/admin/envoyer";
import { Fait } from "@/components/admin/erreurs";
import { TA } from "@/lib/admin/textes";
import { T } from "@/lib/textes";

// Revenir à une version d'avant, depuis l'espace du client (lot E4.1) : le geste de l'admin (derrière une confirmation qui dit
// son effet), en mots du client. La route refait les contrôles et l'atelier tient ses règles : un refus dit sa raison.
// Rendu pour toute version ouverte : après le retour, la page relue n'offre plus le geste, la réussite reste dite.
export function Revenir({ client, numero, possible }: { client: string; numero: number; possible: boolean }) {
  const router = useRouter();
  const [fait, setFait] = useState<string | null>(null);
  if (!possible && !fait) return null;
  return (
    <div className="flex flex-wrap items-center gap-3">
      {possible && !fait && (
        <Confirmation
          titre={TA.revenirTitre(numero)}
          effet={T.revenirEffet(numero)}
          bouton={TA.revenirVersion}
          onConfirmer={async () => {
            await envoyer(`/api/accueil/${encodeURIComponent(client)}/versions/${numero}/activer`, "POST", {});
            setFait(TA.enServiceFait(numero));
            router.refresh();
          }}
        >
          {TA.revenirVersion}
        </Confirmation>
      )}
      <Fait texte={fait} />
    </div>
  );
}
