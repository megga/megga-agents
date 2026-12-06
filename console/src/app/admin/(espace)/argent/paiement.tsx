"use client";

import { useState } from "react";
import { useDemande } from "@/components/admin/demande";
import { envoyer, refusDe } from "@/components/admin/envoyer";
import { useNote } from "@/components/admin/note";
import { TA } from "@/lib/admin/textes";

/**
 * Le lien à envoyer à un abonné en retard (tarifs.regler) : sans Stripe, le lien de paiement de son abonnement (il y saisit sa
 * carte) ; relié à Stripe, son portail (il y met sa carte à jour). Le lien se crée derrière une confirmation, puis se copie
 * pour être envoyé ; la console ne l'envoie pas elle-même (l'envoi par e-mail de la toile n'existe pas : bloc C).
 */
export function LienPaiement({ client, portail }: { client: string; portail: boolean }) {
  const dire = useNote();
  const { demander, fenetre } = useDemande();
  const [url, setUrl] = useState<string | null>(null);
  const [copie, setCopie] = useState(false);
  const creer = async () => {
    try {
      const r = await envoyer<{ url: string }>(`/api/admin/clients/${encodeURIComponent(client)}/stripe/${portail ? "portail" : "lien"}`, "POST");
      setCopie(false);
      setUrl(r?.url ?? null);
    } catch (e) {
      dire(refusDe(e).erreur);
    }
  };
  if (url) {
    return (
      <button type="button" title={url} className="ko-btn2" onClick={() => navigator.clipboard.writeText(url).then(() => setCopie(true), () => {})}>
        {copie ? TA.copie : TA.copierLien}
      </button>
    );
  }
  return (
    <>
      <button type="button" className="ko-btn" onClick={() => demander(portail ? TA.portailPaiementTitre : TA.lienPaiementTitre, portail ? TA.portailPaiement : TA.lienPaiement, () => void creer())}>
        {portail ? TA.portailPaiementCourt : TA.lienPaiementCourt}
      </button>
      {fenetre}
    </>
  );
}
