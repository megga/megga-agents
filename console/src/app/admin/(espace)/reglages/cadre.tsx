"use client";

import { useSelectedLayoutSegment } from "next/navigation";
import { useDemande } from "@/components/admin/demande";
import { CaseIcone, LigneDossier, ListeDossiers, PlaceDossier, Visage } from "@/components/admin/dossiers";
import { Icone } from "@/components/admin/icones";
import { TA } from "@/lib/admin/textes";
import { authClient } from "@/lib/auth-client";
import { T } from "@/lib/textes";
import { nomTheme, useTheme } from "./theme";
import { MarquePagePleine } from "@/components/admin/rail-dossiers";

// La liste des Réglages (toile Console MEGGA, C-Reglages, lot D5) : Mon compte, Apparence, Alertes, Destinations, chacun
// s'ouvrant en dossier ; Se déconnecter tout en bas. Sur un grand cadre, Mon compte s'ouvre d'office à côté (page.tsx).

/** Une ligne de la liste des alertes ou des destinations : sa précision (le nombre de règles, les genres), ou rien si l'atelier se tait. */
export type LigneReglage = { sous: string } | null;

export function CadreReglages({ compte, alertes, destinations, children }: {
  compte: { nom: string; sous: string; image: string | null };
  alertes: LigneReglage;
  destinations: LigneReglage;
  children: React.ReactNode;
}) {
  const segment = useSelectedLayoutSegment();
  const ouvert = segment !== null;
  const theme = useTheme();
  const lien = (s: string) => `/admin/reglages/${s}`;
  return (
    <div className="flex h-full min-h-0 w-full">
      <ListeDossiers titre={TA.reglages} niveau={ouvert ? "h2" : "h1"} ouvert={ouvert} bas={<SeDeconnecter />}>
        <LigneDossier href={lien("compte")} actif={segment === "compte"} parDefaut={!ouvert} gauche={<Visage nom={compte.nom} image={compte.image} />} nom={T.monCompte} sous={compte.sous} />
        <LigneDossier href={lien("apparence")} actif={segment === "apparence"} gauche={<CaseIcone nom="palette" />} nom={TA.apparence} sous={nomTheme(theme)} />
        {alertes && <LigneDossier href={lien("alertes")} actif={segment === "alertes"} gauche={<CaseIcone nom="alerte" />} nom={TA.alertes} sous={alertes.sous} />}
        {destinations && <LigneDossier href={lien("destinations")} actif={segment === "destinations"} gauche={<CaseIcone nom="envoyer" />} nom={TA.destinations} sous={destinations.sous} />}
      </ListeDossiers>
      <PlaceDossier ouvert={ouvert}>{children}</PlaceDossier>
      <MarquePagePleine />
    </div>
  );
}

/** Se déconnecter (toile, .cr-sortir) : en rouge, la question, puis l'entrée de l'équipe, la page rechargée en entier. */
function SeDeconnecter() {
  const { demander, fenetre } = useDemande();
  async function sortir() {
    await authClient.signOut();
    // Un rechargement complet : rien de la session ne reste dans la page.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/admin/connexion");
  }
  return (
    <>
      <button
        type="button"
        onClick={() => demander(T.confirmerDeconnexion, T.seDeconnecter, () => void sortir())}
        className="group flex flex-none items-center gap-3.5 rounded-[14px] px-3 py-[11px] text-left text-rouge transition-colors hover:bg-carte"
      >
        <span aria-hidden className="grid size-10 flex-none place-items-center rounded-xl bg-carte group-hover:bg-eleve">
          <Icone nom="sortir" />
        </span>
        <b className="text-[15px] leading-[22px] font-[500]">{T.seDeconnecter}</b>
      </button>
      {fenetre}
    </>
  );
}
