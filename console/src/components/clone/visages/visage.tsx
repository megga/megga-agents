"use client";

import { useLayoutEffect, useRef } from "react";
import type { Mascotte } from "@/lib/clone-premiers-pas";
import { type HumeurPosee, type Place, poser } from "./regie";

/** Ce qu'un écran dit d'un visage : où il est, s'il y vit, et son humeur. Endormi, il a les yeux fermés même là où il ne vit pas. */
export type Vie = { place: Place; vit?: boolean; humeur?: HumeurPosee };

/**
 * Le visage d'une mascotte là où il vit : l'image fixe, dans une boîte à sa taille où la régie pose le dessin. Le serveur ne rend
 * que l'image, et elle reste seule partout où le dessin n'est pas possible.
 */
export function VisageVivant({ nom, image, place, vit = true, humeur, className }: Vie & {
  nom: Mascotte;
  image: { src: string; width: number; height: number };
  className: string;
}) {
  const img = useRef<HTMLImageElement>(null);
  const avant = useRef(humeur);
  // Avant que la page ne s'affiche : la bulle d'une réponse continue le mouvement de celle qui écrivait.
  useLayoutEffect(() => {
    // La pause vient d'arriver : l'image qu'on voyait avait les yeux ouverts.
    const eveille = humeur !== avant.current;
    avant.current = humeur;
    if ((vit || humeur === "dort") && img.current) return poser(img.current, { nom, place, humeur, eveille });
  }, [nom, place, vit, humeur]);
  return (
    <span data-visage="" className={`relative block flex-none select-none ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- une image fixe, petite, déjà à sa taille */}
      <img ref={img} src={image.src} alt="" aria-hidden width={image.width} height={image.height} draggable={false} className="block size-full object-contain" />
    </span>
  );
}
