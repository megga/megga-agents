"use client";

import { useDemande } from "@/components/admin/demande";
import { useGeste } from "@/components/admin/gestes-dossier";
import { TA } from "@/lib/admin/textes";

// Qui tient l'agent, en tête du dossier d'un client (toile Console MEGGA, C-Clients, lot D5 ; clients.piloter) : reprendre la
// main (seul MEGGA met alors en service) ou la rendre au client. La question, puis le geste ; un refus se dit dessous.
export function BasculerMain({ id, gere }: { id: string; gere: boolean }) {
  const { erreur, faire } = useGeste();
  const { demander, fenetre } = useDemande();
  const bouton = gere ? TA.rendreMain : TA.reprendreMain;
  return (
    <div className="flex flex-col items-start gap-1">
      <button
        type="button"
        onClick={() => demander(gere ? TA.rendreTitre : TA.reprendreTitre, bouton, () => void faire(`/api/admin/clients/${encodeURIComponent(id)}/reprise`, "POST", { gere_par_megga: !gere }))}
        className="flex h-9 flex-none items-center rounded-full bg-champ px-3.5 text-[13px] font-[500] text-ink hover:bg-side"
      >
        {bouton}
      </button>
      {erreur && <p role="alert" className="m-0 text-[13px] font-[500] text-rouge">{erreur}</p>}
      {fenetre}
    </div>
  );
}
