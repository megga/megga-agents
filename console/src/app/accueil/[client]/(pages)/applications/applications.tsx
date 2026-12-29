"use client";

import { Confirmation } from "@/components/admin/confirmation";
import { ErreursChamps } from "@/components/admin/erreurs";
import { useBranchements } from "@/components/console/accueil-offre";
import { BOUTON_LIGNE, LigneEspace } from "@/components/console/ligne";
import { T } from "@/lib/textes";

/** Une application proposée au client, telle que l'atelier la rend (GET /clients/{id}/outils). */
export type ApplicationVue = { id: string; titre: string; description: string; branche: boolean };

/** Les applications du client : connectée, ou le bouton qui ouvre la page du service. L'état se relit à son retour. */
export function ListeApplications({ client, applications }: { client: string; applications: ApplicationVue[] }) {
  const { branches, occupe, souci, brancher, debrancher } = useBranchements({ outils: applications, client, active: true, ecran: "applications" });
  return (
    <div className="flex flex-col gap-2">
      {applications.map((x) => (
        <LigneEspace key={x.id} nom={x.titre} sous={x.description}>
          {branches[x.id] ? (
            <>
              <span className="flex-none text-[14px] font-bold text-muted-ink">{T.branche}</span>
              <Confirmation titre={T.debrancherTitre(x.titre)} effet={T.debrancherEffet} bouton={T.debrancher} nom={T.debrancherNommee(x.titre)} onConfirmer={() => debrancher(x.id)}>
                {T.debrancher}
              </Confirmation>
            </>
          ) : (
            <button type="button" aria-label={T.brancherNommee(x.titre)} onClick={() => void brancher(x.id)} disabled={occupe !== null} className={BOUTON_LIGNE}>
              {T.brancher}
            </button>
          )}
        </LigneEspace>
      ))}
      <ErreursChamps erreur={souci} />
    </div>
  );
}
