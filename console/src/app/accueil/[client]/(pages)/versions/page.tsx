import { notFound } from "next/navigation";
import { Bandeau } from "@/components/admin/erreurs";
import { DetailVersion, Historique } from "@/components/admin/versions";
import { accueil, ficheDuRendu, gardeEspace } from "@/lib/accueil";
import { peut } from "@/lib/admin/acces";
import { atelierBranche, ouRefus, RefusChamps } from "@/lib/admin/atelier";
import { TA } from "@/lib/admin/textes";
import { numeroVersion } from "@/lib/admin/versions";
import { cheminEspace, revenirPossible } from "@/lib/espace";
import { T } from "@/lib/textes";
import { Revenir } from "./revenir";

// Les versions du client (lot E4.1), avec les pièces de l'onglet Versions de sa fiche dans l'admin : l'historique ; ?v= ouvre
// une version (ce qui change par rapport à celle en service, sa configuration) ; une version publiée autre que celle en
// service se remet en service (revenir à une version d'avant) : le client lui-même, ou un membre de MEGGA avec clients.piloter,
// comme la route. Préparer et essayer passent par la conversation de l'Accueil. Tout est lu au nom du client ; une lecture
// refusée est dite simplement, une version inconnue n'ouvre rien.
export default async function VersionsEspace({ params, searchParams }: PageProps<"/accueil/[client]/versions">) {
  const { client } = await params;
  const a = await gardeEspace(client);
  if (!atelierBranche()) notFound();
  const v = (await searchParams).v;
  const choisie = numeroVersion(Array.isArray(v) ? v[0] : v);
  const titre = <h1 className="m-0 text-[26px] font-extrabold tracking-[-0.02em]">{T.menuVersions}</h1>;
  const [c, h, vue] = await Promise.all([
    ouRefus(ficheDuRendu(client)),
    ouRefus(accueil.versions(client)),
    choisie !== null ? ouRefus(accueil.version(client, choisie)) : null,
  ]);
  if (c instanceof RefusChamps && c.statut === 404) notFound();
  if (c instanceof RefusChamps || h instanceof RefusChamps) {
    return (
      <>
        {titre}
        <Bandeau>{T.serviceIndisponible}</Bandeau>
      </>
    );
  }
  const enService = c.version_en_service;
  const ouverte = vue && !(vue instanceof RefusChamps) ? vue : null;
  const aRevenir = ouverte !== null && revenirPossible(ouverte, enService) && (a.externe || peut(a, "clients.piloter"));
  const gestes = ouverte && (
    <>
      <Revenir key={`revenir-${ouverte.version}`} client={client} numero={ouverte.version} possible={aRevenir && !c.gere_par_megga}
        enService={enService} />
      {aRevenir && c.gere_par_megga && <p className="m-0 text-[13.5px] text-muted-ink">{T.revenirParMegga}</p>}
    </>
  );
  return (
    <>
      {titre}
      {vue instanceof RefusChamps && vue.statut !== 404 && <Bandeau>{T.serviceIndisponible}</Bandeau>}
      {ouverte && <DetailVersion v={ouverte} enService={enService} configEnService={c.config} gestes={gestes} />}
      <Historique versions={h.versions} enService={enService} choisie={choisie} lien={(n) => `${cheminEspace(client, "versions")}?v=${n}`}
        parLeClient={a.externe ? T.parVous : TA.parLeClient} />
    </>
  );
}

export const instant = false;
