"use client";

import { useRouter } from "next/navigation";
import { useLayoutEffect, useState, useTransition } from "react";
import { Confirmation } from "@/components/admin/confirmation";
import { envoyer } from "@/components/admin/envoyer";
import { Fait } from "@/components/admin/erreurs";
import { TA } from "@/lib/admin/textes";
import { T } from "@/lib/textes";

// Revenir à une version d'avant, depuis l'espace du client (lot E4.1) : le geste de l'admin (derrière une confirmation qui dit
// son effet), en mots du client. La route refait les contrôles et l'atelier tient ses règles : un refus dit sa raison.
// Rendu pour toute version ouverte : la réussite se dit pendant que la page se relit, puis tant que cette version est en
// service, et le bouton disparaît ; la page gardée cachée par le routeur (Activity) l'oublie : au retour, rien de périmé.
// Hors Cloudflare, la réussite dit quand l'installation l'applique.

type Reussite = "service" | "ordre" | "accord";

const PHRASE: Record<Reussite, (n: number) => string> = { service: TA.enServiceFait, ordre: T.revenirOrdre, accord: T.revenirAccord };

export function Revenir({ client, numero, possible, enService }: { client: string; numero: number; possible: boolean; enService: number | null }) {
  const router = useRouter();
  const [fait, setFait] = useState<Reussite | null>(null);
  const [relit, transition] = useTransition();
  useLayoutEffect(() => () => setFait(null), []);
  const reussi = fait !== null && (relit || enService === numero);
  if (!(possible && !relit) && !reussi) return null;
  return (
    <div className="flex flex-wrap items-center gap-3">
      {possible && !relit && (
        <Confirmation
          titre={TA.revenirTitre(numero)}
          effet={T.revenirEffet(numero)}
          bouton={TA.revenirVersion}
          onConfirmer={async () => {
            const r = await envoyer<{ ordre?: boolean; accord?: boolean }>(`/api/accueil/${encodeURIComponent(client)}/versions/${numero}/activer`, "POST", {});
            setFait(r?.accord ? "accord" : r?.ordre ? "ordre" : "service");
            transition(() => router.refresh());
          }}
        >
          {TA.revenirVersion}
        </Confirmation>
      )}
      <Fait texte={reussi && fait ? PHRASE[fait](numero) : null} />
    </div>
  );
}
