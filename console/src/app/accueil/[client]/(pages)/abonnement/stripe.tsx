"use client";

import { useState } from "react";
import { T } from "@/lib/textes";

// Le geste de l'abonnement (lot E4.3) : payer par carte (le lien de Stripe), ou gérer son paiement (le portail de Stripe).
// La route rend une adresse de Stripe seulement ; le navigateur y part, et revient sur l'adresse de retour de MEGGA.
// surFacture : payé sans carte, le portail n'en parle pas.
export function GesteStripe({ client, quoi, surFacture = false }: { client: string; quoi: "lien" | "portail"; surFacture?: boolean }) {
  const [occupe, setOccupe] = useState(false);
  const [souci, setSouci] = useState<string | null>(null);
  async function ouvrir() {
    if (occupe) return;
    setOccupe(true);
    setSouci(null);
    try {
      const r = await fetch(`/api/accueil/${encodeURIComponent(client)}/stripe/${quoi}`, { method: "POST" });
      const lu = await r.json().catch(() => ({}));
      if (r.ok && typeof lu.url === "string") {
        window.location.assign(lu.url);
        return;
      }
      setSouci(typeof lu.erreur === "string" ? lu.erreur : T.erreurGenerale);
    } catch {
      setSouci(T.serviceIndisponible);
    }
    setOccupe(false);
  }
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" onClick={ouvrir} disabled={occupe}
        className="rounded-full bg-marque px-5 py-2.5 text-[14.5px] font-bold text-on-marque disabled:bg-eteint-fond disabled:text-eteint-texte">
        {occupe ? T.ouvertureStripe : quoi === "lien" ? T.payerCarte : T.gererPaiement}
      </button>
      {quoi === "portail" && <span className="text-[13.5px] text-muted-ink">{surFacture ? T.gererPaiementFacture : T.gererPaiementDetail}</span>}
      {souci && <span role="alert" className="text-[13.5px] font-semibold text-marque">{souci}</span>}
    </div>
  );
}
