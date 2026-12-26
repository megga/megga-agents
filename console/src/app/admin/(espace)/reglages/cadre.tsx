"use client";

import { useSelectedLayoutSegment } from "next/navigation";
import { useDemande } from "@/components/admin/demande";
import { CaseIcone, EcranDossiers, LigneDossier, ListeDossiers, PlaceDossier, Visage } from "@/components/admin/dossiers";
import { Icone } from "@/components/admin/icones";
import { NotesDossier } from "@/components/admin/note";
import { TA } from "@/lib/admin/textes";
import { T } from "@/lib/textes";

// Le client d'authentification ne se charge qu'au premier geste qui en a besoin : rien de plus au premier affichage.
const auth = () => import("@/lib/auth-client").then((m) => m.authClient);

// La liste des Réglages (toile Console MEGGA, Reglages.dc.html) : Mon compte, Apparence, Alertes, Destinations, Voix et
// applications, chacun s'ouvrant en dossier, sans sous-titre (Julien, 06.12.2026) ; Se déconnecter tout en bas. Sur un grand cadre, Mon compte
// s'ouvre d'office à côté (page.tsx). Les gestes des dossiers se disent dans un toast (NotesDossier).

/**
 * Rien à l'écran : layout.tsx le rend avant la garde, pour que le préchargement de la barre connaisse ce module et en fasse venir le
 * code au repos. Ni propriété ni donnée : la garde et tout ce qui est propre au membre restent dans la partie rendue à la requête.
 */
export function PrechargeReglages() {
  return null;
}

export function CadreReglages({ compte, alertes, propositions, children }: {
  compte: { nom: string; image: string | null };
  /** Les alertes et leurs destinations : seul un périmètre complet les voit. */
  alertes: boolean;
  /** Les voix et les applications proposées à tous les clients : seul un périmètre complet les voit. */
  propositions: boolean;
  children: React.ReactNode;
}) {
  const segment = useSelectedLayoutSegment();
  const ouvert = segment !== null;
  const lien = (s: string) => `/admin/reglages/${s}`;
  return (
    <NotesDossier>
      <EcranDossiers titre={TA.reglages} ouvert={ouvert}>
        <ListeDossiers titre={TA.reglages} niveau="h2" ouvert={ouvert} carte bas={<SeDeconnecter />}>
          <LigneDossier href={lien("compte")} actif={segment === "compte"} parDefaut={!ouvert} gauche={<Visage nom={compte.nom} image={compte.image} />} nom={T.monCompte} />
          <LigneDossier href={lien("apparence")} actif={segment === "apparence"} gauche={<CaseIcone nom="palette" />} nom={TA.apparence} />
          {alertes && <LigneDossier href={lien("alertes")} actif={segment === "alertes"} gauche={<CaseIcone nom="alerte" />} nom={TA.alertes} />}
          {alertes && <LigneDossier href={lien("destinations")} actif={segment === "destinations"} gauche={<CaseIcone nom="envoyer" />} nom={TA.destinations} />}
          {propositions && <LigneDossier href={lien("propositions")} actif={segment === "propositions"} gauche={<CaseIcone nom="vue" />} nom={TA.propositions} />}
        </ListeDossiers>
        <PlaceDossier ouvert={ouvert} carte>
          {children}
        </PlaceDossier>
      </EcranDossiers>
    </NotesDossier>
  );
}

/** Se déconnecter (toile, .kr-bas) : une ligne comme les autres, la question, puis l'entrée de l'équipe, la page rechargée en entier. */
function SeDeconnecter() {
  const { demander, fenetre } = useDemande();
  async function sortir() {
    await (await auth()).signOut();
    // Un rechargement complet : rien de la session ne reste dans la page.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/admin/connexion");
  }
  return (
    <>
      <button
        type="button"
        onClick={() => demander(T.confirmerDeconnexion, T.seDeconnecter, () => void sortir())}
        className="group flex min-h-11 flex-none items-center gap-3 rounded-2xl px-3 py-1.5 text-left text-ink transition-colors hover:bg-(--k-sur)"
      >
        <span aria-hidden className="grid size-10 flex-none place-items-center rounded-full bg-(--k-sur) text-muted-ink group-hover:bg-[color-mix(in_srgb,var(--k-sur)_88%,var(--ink))]">
          <Icone nom="sortir" />
        </span>
        <b className="text-[15px] leading-[22px] font-[500]">{T.seDeconnecter}</b>
      </button>
      {fenetre}
    </>
  );
}
