import { notFound } from "next/navigation";
import { Bandeau } from "@/components/admin/erreurs";
import { accueil, ficheDuRendu, gardeEspace } from "@/lib/accueil";
import { atelierBranche, ouRefus, RefusChamps } from "@/lib/admin/atelier";
import { TA } from "@/lib/admin/textes";
import { adresseApi, clesEnService } from "@/lib/cles-client";
import { T } from "@/lib/textes";
import { EcranCles } from "./cles";

// Les clés d'API du client (docs/api.md) : une par logiciel qui écrit à son agent. Au client seul ; l'équipe de MEGGA a les
// siennes dans l'admin (Entreprises, Accès). Les clés vivent dans la base de l'agent : sans version en service, ou pour un agent
// installé chez le client, aucune ne se crée ici, et l'écran dit pourquoi.
export default async function ClesEspace({ params }: PageProps<"/accueil/[client]/cles">) {
  const { client } = await params;
  const a = await gardeEspace(client);
  if (!a.externe) notFound();
  if (!atelierBranche()) notFound();
  const fiche = await ouRefus(ficheDuRendu(client));
  if (fiche instanceof RefusChamps && fiche.statut === 404) notFound();
  const enService = !(fiche instanceof RefusChamps) && fiche.version_en_service !== null;
  const r = enService ? await ouRefus(accueil.cles(client)) : null;
  return (
    <>
      <h1 className="m-0 text-[26px] font-extrabold tracking-[-0.02em]">{T.menuCles}</h1>
      {fiche instanceof RefusChamps || (r instanceof RefusChamps && r.statut !== 409) ? (
        <Bandeau>{T.serviceIndisponible}</Bandeau>
      ) : r === null ? (
        <p className="m-0 text-[14.5px] text-muted-ink">{T.clesSansAgent}</p>
      ) : r instanceof RefusChamps ? (
        <p className="m-0 text-[14.5px] text-muted-ink">{T.clesChezVous}</p>
      ) : (
        <EcranCles client={client} adresse={adresseApi(client)} cles={clesEnService(r).map((c) => ({ id: c.id, logiciel: c.logiciel, creeLe: c.cree === null ? null : TA.moment(c.cree).slice(0, 10) }))} />
      )}
    </>
  );
}

export const instant = false;
