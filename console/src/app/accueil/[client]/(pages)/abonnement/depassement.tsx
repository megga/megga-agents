"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { TA } from "@/lib/admin/textes";
import type { ChoixDepassement, Depassement } from "@/lib/depassement";
import { T } from "@/lib/textes";

// Ce qui se passe quand les conversations du mois sont épuisées : le paiement à l'usage, ou l'arrêt de l'agent. Le choix
// se fait avant de payer (l'atelier refuse le lien de paiement sans lui) et se change ici à tout moment. Rien n'est coché
// d'avance : l'entreprise choisit.
export function ChoixDepassementClient({ client, depassement, devise }: { client: string; depassement: Depassement; devise: string }) {
  const router = useRouter();
  const [choix, setChoix] = useState<ChoixDepassement | null>(depassement.choix);
  const [occupe, setOccupe] = useState(false);
  const [souci, setSouci] = useState<string | null>(null);
  async function enregistrer() {
    if (occupe || !choix) return;
    setOccupe(true);
    setSouci(null);
    try {
      const r = await fetch(`/api/accueil/${encodeURIComponent(client)}/depassement`, {
        method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ choix }),
      });
      if (r.ok) router.refresh();
      else {
        const lu = await r.json().catch(() => ({}));
        setSouci(typeof lu.erreur === "string" ? lu.erreur : T.erreurGenerale);
      }
    } catch {
      setSouci(T.serviceIndisponible);
    }
    setOccupe(false);
  }
  const options: [ChoixDepassement, string, string][] = [
    ["usage", T.depassementUsage, T.depassementUsageDetail],
    ["arret", T.depassementArret, T.depassementArretDetail],
  ];
  return (
    <section className="flex flex-col gap-3">
      <h2 className="m-0 text-[18px] font-extrabold">{T.depassementTitre}</h2>
      {depassement.choix === null && <p className="m-0 text-[14px] text-muted-ink">{T.depassementAChoisir}</p>}
      <fieldset className="m-0 flex flex-col gap-3 border-0 p-0" disabled={occupe}>
        <legend className="sr-only">{T.depassementTitre}</legend>
        {options.map(([id, titre, detail]) => (
          <label key={id} className="flex cursor-pointer items-start gap-3">
            <input type="radio" name="depassement" value={id} checked={choix === id}
              disabled={id === "usage" && !depassement.disponible && depassement.choix !== "usage"} onChange={() => setChoix(id)} className="mt-1" />
            <span className="flex flex-col gap-0.5">
              <b className="text-[14.5px]">{titre}</b>
              <span className="text-[13.5px] text-muted-ink">{detail}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {depassement.impaye && <p role="alert" className="m-0 text-[13.5px] font-semibold text-marque">{T.depassementImpaye}</p>}
      {!!depassement.conversations && (
        <p className="m-0 text-[13.5px] text-muted-ink">
          {T.depassementEnCours(TA.nombre(depassement.conversations), depassement.montant === null ? null : TA.montantEn(depassement.montant, devise))}
        </p>
      )}
      {choix !== depassement.choix && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={enregistrer} disabled={occupe}
            className="rounded-full bg-marque px-5 py-2.5 text-[14.5px] font-bold text-on-marque disabled:bg-eteint-fond disabled:text-eteint-texte">
            {T.depassementEnregistrer}
          </button>
        </div>
      )}
      {souci && <span role="alert" className="text-[13.5px] font-semibold text-marque">{souci}</span>}
    </section>
  );
}
