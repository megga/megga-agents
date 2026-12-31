"use client";

import { createContext, useContext } from "react";
import { type Mascotte, PROFIL_DEFAUT, type Profil } from "@/lib/clone-premiers-pas";
import visageBrio from "./mascottes/visage-brio.webp";
import visageKumo from "./mascottes/visage-kumo.webp";
import visageLumo from "./mascottes/visage-lumo.webp";
import visageMimo from "./mascottes/visage-mimo.webp";
import visageNilo from "./mascottes/visage-nilo.webp";
import visageOuma from "./mascottes/visage-ouma.webp";
import visageTilo from "./mascottes/visage-tilo.webp";
import visageZephi from "./mascottes/visage-zephi.webp";
import { type Vie, VisageVivant } from "./visages/visage";

// Le clone du titulaire, tel que la toile le montre : sa mascotte, son nom et sa couleur. La mascotte (ou l'avatar et son
// prénom) est celle choisie à l'onboarding (lot 6), que la porte garde (GET /profil) ; Zephi à défaut, comme la toile. Sa
// couleur est celle de sa fiche (components/clone/agents.tsx, useCouleurClone). Le visage (192 px, détouré ; la toile, Rail,
// table des visages) remplace la tête GG de l'ancienne DA, dans la barre, l'en-tête de la conversation et chaque bulle du
// clone. Une image décorative : le nom est toujours écrit à côté.

const VISAGES: Record<Mascotte, { src: string; width: number; height: number }> = {
  Nilo: visageNilo,
  Mimo: visageMimo,
  Lumo: visageLumo,
  Brio: visageBrio,
  Kumo: visageKumo,
  Tilo: visageTilo,
  Ouma: visageOuma,
  Zephi: visageZephi,
};

/** Le visage d'une mascotte (192 px, détouré). */
export const visageMascotte = (m: Mascotte) => VISAGES[m];

const ProfilContexte = createContext<Profil>(PROFIL_DEFAUT);

/** Le clone du titulaire pour tout le logiciel (la coquille le reçoit de sa mise en page). La valeur doit rester stable. */
export const FournirProfil = ProfilContexte.Provider;

/** Le clone du titulaire : son nom, sa mascotte ou son avatar. */
export function useProfilClone(): Profil {
  return useContext(ProfilContexte);
}

const SommeilContexte = createContext(false);

/** Le clone est en pause : tous ses visages ont les yeux fermés, sans que chaque écran ait à le dire (agents.tsx). */
export const FournirSommeil = SommeilContexte.Provider;

/** Le visage d'une mascotte : une image fixe ; à une place où il vit (visages/regie.ts), la même image, animée. */
export function VisageMascotte({ nom, place, vit, humeur, className }: Partial<Vie> & { nom: Mascotte; className: string }) {
  const v = VISAGES[nom];
  if (place) return <VisageVivant nom={nom} image={v} place={place} vit={vit} humeur={humeur} className={className} />;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- une image fixe, petite, déjà à sa taille
    <img src={v.src} alt="" aria-hidden width={v.width} height={v.height} draggable={false} className={`block flex-none object-contain select-none ${className}`} />
  );
}

/** Le visage du clone, carré, à la taille donnée par sa classe : sa mascotte, ou son avatar dans un rond. */
export function VisageClone({ className = "size-8", humeur, ...vie }: Partial<Vie> & { className?: string }) {
  const p = useProfilClone();
  const endormi = useContext(SommeilContexte);
  if (p.avatar)
    return (
      // eslint-disable-next-line @next/next/no-img-element -- l'avatar du titulaire, servi par la console depuis la porte
      <img src="/api/clone/avatar" alt="" aria-hidden draggable={false} className={`block flex-none rounded-full bg-c-champ object-cover select-none ${className}`} />
    );
  return <VisageMascotte nom={p.mascotte ?? "Zephi"} className={className} humeur={humeur ?? (endormi ? "dort" : undefined)} {...vie} />;
}
