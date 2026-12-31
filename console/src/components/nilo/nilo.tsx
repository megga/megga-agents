"use client";

import { useLayoutEffect, useRef } from "react";
import type { NomScene } from "./scenes";
import { entrer, poser } from "./vivant";

/** Nilo dans le panneau de l'onboarding, à la scène de l'écran. Décoratif : rien pour les lecteurs d'écran. */
export function Nilo({ scene }: { scene: NomScene }) {
  const toile = useRef<HTMLCanvasElement | null>(null);
  useLayoutEffect(() => (toile.current ? poser(toile.current) : undefined), []);
  useLayoutEffect(() => entrer(scene), [scene]);
  return <canvas ref={toile} aria-hidden="true" className="ob-nilo" />;
}
