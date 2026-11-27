"use client";

import { useSelectedLayoutSegments } from "next/navigation";
import { CaseIcone, GROUPE, LigneDossier, ListeDossiers, PlaceDossier, Visage } from "@/components/admin/dossiers";
import { TA } from "@/lib/admin/textes";
import { FenetreRole, Inviter } from "./gestes";
import { MarquePagePleine } from "@/components/admin/rail-dossiers";

// La liste de l'Équipe (toile Console MEGGA, C-Equipe) : Membres, Invitations en attente, Rôles, chacun s'ouvrant en dossier.
// « Inviter » en tête ; le « + » des Rôles en crée un. Sur un grand cadre, son propre dossier s'ouvre d'office à côté.

export type LigneEquipe = { id: string; nom: string; sous: string; image?: string | null };

export function CadreEquipe({ membres, invitations, roles, soi, inviter, peutCreerRole, children }: {
  membres: LigneEquipe[];
  invitations: LigneEquipe[];
  roles: LigneEquipe[];
  /** L'identifiant du membre connecté : son dossier s'ouvre d'office. */
  soi: string;
  inviter: React.ComponentProps<typeof Inviter> | null;
  peutCreerRole: boolean;
  children: React.ReactNode;
}) {
  const [genre, id] = useSelectedLayoutSegments();
  const choisi = genre && id ? `${genre}/${decodeURIComponent(id)}` : null;
  const ouvert = choisi !== null;
  const lien = (g: string, x: string) => `/admin/equipe/${g}/${encodeURIComponent(x)}`;
  return (
    <div className="flex h-full min-h-0 w-full">
      <ListeDossiers titre={TA.equipe} niveau={ouvert ? "h2" : "h1"} ouvert={ouvert} actions={inviter && inviter.roles.length > 0 ? <Inviter {...inviter} /> : undefined}>
        <span className={GROUPE}>{TA.membres}</span>
        {membres.map((m) => (
          <LigneDossier key={m.id} href={lien("membres", m.id)} actif={choisi === `membres/${m.id}`} parDefaut={!ouvert && m.id === soi} gauche={<Visage nom={m.nom} image={m.image} />} nom={m.nom} sous={m.sous} />
        ))}
        {invitations.length > 0 && <span className={GROUPE}>{TA.invitations}</span>}
        {invitations.map((i) => (
          <LigneDossier key={i.id} href={lien("invitations", i.id)} actif={choisi === `invitations/${i.id}`} gauche={<CaseIcone nom="envoyer" />} nom={i.nom} sous={i.sous} />
        ))}
        <span className={GROUPE + " flex items-center justify-between"}>
          {TA.roles}
          {peutCreerRole && <FenetreRole role={null} />}
        </span>
        {roles.map((r) => (
          <LigneDossier key={r.id} href={lien("roles", r.id)} actif={choisi === `roles/${r.id}`} gauche={<CaseIcone nom="bouclier" />} nom={r.nom} sous={r.sous} />
        ))}
      </ListeDossiers>
      <PlaceDossier ouvert={ouvert}>{children}</PlaceDossier>
      <MarquePagePleine />
    </div>
  );
}
