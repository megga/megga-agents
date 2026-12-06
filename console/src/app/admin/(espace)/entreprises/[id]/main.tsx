"use client";

import { useDemande } from "@/components/admin/demande";
import { useGeste } from "@/components/admin/gestes-dossier";
import { useNote } from "@/components/admin/note";
import { BOUTON2 } from "@/components/admin/pieces";
import { TA } from "@/lib/admin/textes";
import { TE } from "@/lib/admin/textes-entreprises";

// Qui tient l'agent, en tête du dossier d'une entreprise (toile, Entreprises.dc.html ; clients.piloter) : reprendre la main
// (seul MEGGA met alors en service) ou la rendre au client. La question, puis le geste, que le toast dit ; un refus se dit à
// côté.
export function BasculerMain({ id, gere, entreprise, agent }: { id: string; gere: boolean; entreprise: string; agent: string }) {
  const { erreur, faire } = useGeste();
  const { demander, fenetre } = useDemande();
  const dire = useNote();
  const bouton = gere ? TA.rendreMain : TA.reprendreMain;
  const basculer = async () => {
    if (await faire(`/api/admin/clients/${encodeURIComponent(id)}/reprise`, "POST", { gere_par_megga: !gere })) dire(gere ? TE.renduAuClient(agent) : TE.meggaTient(agent));
  };
  return (
    <>
      {erreur && <span role="alert" className="text-[13px] font-[500] text-rouge">{erreur}</span>}
      <button type="button" className={BOUTON2} onClick={() => demander(gere ? TE.rendreTitre(entreprise) : TE.reprendreTitre(agent), bouton, () => void basculer())}>
        {bouton}
      </button>
      {fenetre}
    </>
  );
}
