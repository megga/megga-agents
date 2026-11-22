import { notFound } from "next/navigation";
import { TableauAlertes } from "@/components/admin/alertes";
import { Bandeau } from "@/components/admin/erreurs";
import { ChoixPeriode } from "@/components/admin/periode";
import { accueil, DROIT_ACCUEIL, ficheDuRendu } from "@/lib/accueil";
import { atelierBranche, ouRefus, RefusChamps } from "@/lib/admin/atelier";
import { gardePage } from "@/lib/admin/garde";
import { joursDe, trierAlertes } from "@/lib/admin/suivi";
import { cheminEspace } from "@/lib/espace";
import { T } from "@/lib/textes";

// Les alertes du client (lot E4.1), comme l'onglet Alertes de sa fiche dans l'admin : celles de la période, les soucis en
// cours d'abord, puis la plus récente ; lues au nom du client. Jamais mis en service, il n'en a pas : l'atelier dirait
// « conteneur injoignable » d'un conteneur qui n'existe pas encore.
export default async function AlertesEspace({ params, searchParams }: PageProps<"/accueil/[client]/alertes">) {
  const { client } = await params;
  await gardePage(DROIT_ACCUEIL, client);
  if (!atelierBranche()) notFound();
  const jours = joursDe((await searchParams).jours);
  const titre = <h1 className="m-0 text-[26px] font-extrabold tracking-[-0.02em]">{T.menuAlertes}</h1>;
  const c = await ouRefus(ficheDuRendu(client));
  if (c instanceof RefusChamps && c.statut === 404) notFound();
  if (!(c instanceof RefusChamps) && c.version_en_service == null) {
    return (
      <>
        {titre}
        <Bandeau etat="faint">{T.alertesAvantService}</Bandeau>
      </>
    );
  }
  const r = await ouRefus(accueil.alertes(client, jours));
  if (r instanceof RefusChamps) {
    if (r.statut === 404) notFound();
    return (
      <>
        {titre}
        <Bandeau>{r.message}</Bandeau>
      </>
    );
  }
  return (
    <>
      {titre}
      <ChoixPeriode jours={jours} chemin={cheminEspace(client, "alertes")} />
      <TableauAlertes alertes={trierAlertes(r.alertes.map((a) => ({ ...a, client })), "quand")} jours={jours} />
    </>
  );
}

export const instant = false;
