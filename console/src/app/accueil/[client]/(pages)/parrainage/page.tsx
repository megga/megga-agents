import { notFound } from "next/navigation";
import { Bandeau } from "@/components/admin/erreurs";
import { accueil, gardeEspace } from "@/lib/accueil";
import { atelierBranche, ouRefus, RefusChamps } from "@/lib/admin/atelier";
import { vueAtelier } from "@/lib/parrainage";
import { T } from "@/lib/textes";
import { EcranParrainage } from "./parrainage";

// Le parrainage du client (docs/parrainage.md) : ce que chacun gagne, son code et un message prêt à envoyer, ses nombres
// (jamais qui), et tant qu'il n'a rien payé ni de parrain, le code de l'entreprise qui lui a recommandé MEGGA. Au client
// seul, comme l'abonnement : l'équipe de MEGGA a ses gestes dans l'admin (Payants, Parrainage).

export default async function ParrainageEspace({ params }: PageProps<"/accueil/[client]/parrainage">) {
  const { client } = await params;
  const a = await gardeEspace(client);
  if (!a.externe) notFound();
  if (!atelierBranche()) notFound();
  const titre = <h1 className="m-0 text-[26px] font-extrabold tracking-[-0.02em]">{T.menuParrainage}</h1>;
  const r = await ouRefus(accueil.parrainage(client));
  if (r instanceof RefusChamps) {
    return (
      <>
        {titre}
        <Bandeau>{T.serviceIndisponible}</Bandeau>
      </>
    );
  }
  return (
    <>
      {titre}
      <EcranParrainage client={client} initial={vueAtelier(r)} />
    </>
  );
}

export const instant = false;
