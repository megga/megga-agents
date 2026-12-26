import Link from "next/link";
import { notFound } from "next/navigation";
import { Bandeau } from "@/components/admin/erreurs";
import { accueil, gardeEspace } from "@/lib/accueil";
import { atelierBranche, ouRefus, RefusChamps } from "@/lib/admin/atelier";
import { cheminEspace } from "@/lib/espace";
import { T } from "@/lib/textes";
import { ListeApplications } from "./applications";

// Les applications que MEGGA propose au client, et celles où il a connecté son compte. Au client seul : le compte qui se connecte
// est le sien ; l'équipe de MEGGA a les siennes dans l'admin (Entreprises, Applications). Connecter ne suffit pas à l'agent : le
// client demande ensuite l'application, ou son retrait, dans l'Accueil (atelier/accueil.py, choisir_outil et retirer_outil).
export default async function ApplicationsEspace({ params }: PageProps<"/accueil/[client]/applications">) {
  const { client } = await params;
  const a = await gardeEspace(client);
  if (!a.externe) notFound();
  if (!atelierBranche()) notFound();
  const r = await ouRefus(accueil.outils(client));
  return (
    <>
      <h1 className="m-0 text-[26px] font-extrabold tracking-[-0.02em]">{T.menuApplications}</h1>
      {r instanceof RefusChamps ? (
        <Bandeau>{T.serviceIndisponible}</Bandeau>
      ) : r.outils.length ? (
        <>
          <p className="m-0 text-[14.5px] text-muted-ink">
            {T.applicationsUsage}{" "}
            <Link href={cheminEspace(client)} className="font-semibold text-ink underline underline-offset-2">{T.ouvrirAccueil}</Link>
          </p>
          <ListeApplications client={client} applications={r.outils} />
        </>
      ) : (
        <p className="m-0 text-[14.5px] text-muted-ink">{T.aucuneApplicationProposee}</p>
      )}
    </>
  );
}

export const instant = false;
