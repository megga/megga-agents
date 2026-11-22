"use client";

import { useRouter } from "next/navigation";
import { useLayoutEffect, useState } from "react";
import { Confirmation } from "@/components/admin/confirmation";
import { envoyer } from "@/components/admin/envoyer";
import { Fait } from "@/components/admin/erreurs";
import { TA } from "@/lib/admin/textes";
import { T } from "@/lib/textes";

// Revenir à une version d'avant, depuis l'espace du client (lot E4.1) : le geste de l'admin (derrière une confirmation qui dit
// son effet), en mots du client. La route refait les contrôles et l'atelier tient ses règles : un refus dit sa raison.
// Rendu pour toute version ouverte : après le retour, la page relue n'offre plus le geste et la réussite reste dite, tant que
// cette version est en service. La page gardée cachée par le routeur (Activity) l'oublie : au retour, rien de périmé.
export function Revenir({ client, numero, possible, enService }: { client: string; numero: number; possible: boolean; enService: number | null }) {
  const router = useRouter();
  const [fait, setFait] = useState<"service" | "ordre" | null>(null);
  useLayoutEffect(() => () => setFait(null), []);
  const reussi = fait !== null && enService === numero;
  if (!possible && !reussi) return null;
  return (
    <div className="flex flex-wrap items-center gap-3">
      {possible && (
        <Confirmation
          titre={TA.revenirTitre(numero)}
          effet={T.revenirEffet(numero)}
          bouton={TA.revenirVersion}
          onConfirmer={async () => {
            const r = await envoyer<{ ordre?: boolean }>(`/api/accueil/${encodeURIComponent(client)}/versions/${numero}/activer`, "POST", {});
            setFait(r?.ordre ? "ordre" : "service");
            router.refresh();
          }}
        >
          {TA.revenirVersion}
        </Confirmation>
      )}
      <Fait texte={!reussi ? null : fait === "ordre" ? T.revenirOrdre(numero) : TA.enServiceFait(numero)} />
    </div>
  );
}
