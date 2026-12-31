"use client";

import { useLayoutEffect, useRef } from "react";
import type { Mascotte } from "@/lib/clone-premiers-pas";
import type { NomScene } from "./scenes";
import { choisir, entrer, poser } from "./vivant";

/**
 * Nilo dans le panneau de l'onboarding, à la scène de l'écran ; dès le choix du clone, la mascotte choisie prend sa place
 * (`mascotte` : aucune, null ; pas encore lue, undefined). Décoratif : rien pour les lecteurs d'écran.
 */
export function Nilo({ scene, mascotte }: { scene: NomScene; mascotte?: Mascotte | null }) {
  const toile = useRef<HTMLCanvasElement | null>(null);
  useLayoutEffect(() => (toile.current ? poser(toile.current) : undefined), []);
  // Le choix d'abord : l'écran se joue par celle qui l'accompagne.
  useLayoutEffect(() => choisir(mascotte), [mascotte]);
  useLayoutEffect(() => entrer(scene), [scene]);
  return <canvas ref={toile} aria-hidden="true" className="ob-nilo" />;
}
