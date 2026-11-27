"use client";

import { useState } from "react";
import { Confirmation } from "@/components/admin/confirmation";
import { envoyer } from "@/components/admin/envoyer";
import { TA } from "@/lib/admin/textes";

/**
 * Le lien à envoyer à un abonné en retard (tarifs.regler) : sans Stripe, le lien de paiement de son abonnement (il y saisit sa
 * carte) ; relié à Stripe, son portail (il y met sa carte à jour). Le lien se crée derrière une confirmation, puis se copie
 * pour être envoyé ; la console ne l'envoie pas elle-même.
 */
export function LienPaiement({ client, portail }: { client: string; portail: boolean }) {
  const [url, setUrl] = useState<string | null>(null);
  const [copie, setCopie] = useState(false);
  if (url) {
    return (
      <button
        type="button"
        title={url}
        onClick={() => navigator.clipboard.writeText(url).then(() => setCopie(true), () => {})}
        className="h-9 rounded-full bg-champ px-3.5 text-[13px] font-[500] whitespace-nowrap text-ink hover:bg-side"
      >
        {copie ? TA.copie : TA.copierLien}
      </button>
    );
  }
  return (
    <Confirmation
      titre={portail ? TA.portailPaiementTitre : TA.lienPaiementTitre}
      effet={portail ? TA.portailPaiementEffet : TA.lienPaiementEffet}
      bouton={portail ? TA.portailPaiement : TA.lienPaiement}
      onConfirmer={async () => {
        const r = await envoyer<{ url: string }>(`/api/admin/clients/${encodeURIComponent(client)}/stripe/${portail ? "portail" : "lien"}`, "POST");
        setCopie(false);
        setUrl(r?.url ?? null);
      }}
    >
      {portail ? TA.portailPaiementCourt : TA.lienPaiementCourt}
    </Confirmation>
  );
}
