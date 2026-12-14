"use client";

import { useEffect } from "react";

// D'où partent les Réglages (la toile, Logiciel : --depart) : ils grandissent depuis le lien cliqué et se resserrent vers lui
// en se fermant. La coquille écoute les clics sur un lien des Réglages hors de leur fenêtre et garde l'écart entre le milieu
// du lien et le milieu de l'écran ; la fenêtre le lit en s'ouvrant. Un changement de section, dans la fenêtre, refait la page
// (route interceptée) : l'ancienne fenêtre est retirée, puis la nouvelle posée, dans le même passage de React ; la nouvelle
// reprend alors l'écart d'avant, sans rejouer son entrée. D'où la lecture dans un effet de mise en page, après le retrait de
// l'ancienne, et non pendant le rendu, qui la précède.

/** Un clic plus vieux que cela n'a pas ouvert les Réglages (un lien sans suite, une navigation coupée). */
const VALIDITE_MS = 2_000;
/** Une fenêtre refaite aussi vite après la précédente est un changement de section, pas une nouvelle ouverture. */
const REPRISE_MS = 400;

let clic: { depart: string; t: number } | null = null;
let courant: string | null = null;
let quittee = 0;

function noterClic(ev: MouseEvent) {
  const cible = ev.target instanceof Element ? ev.target : null;
  const lien = cible?.closest<HTMLAnchorElement>('a[href^="/clone/reglages"]');
  if (!lien || lien.closest("[data-reglages]")) return;
  const r = lien.getBoundingClientRect();
  const dx = Math.round(r.left + r.width / 2 - window.innerWidth / 2);
  const dy = Math.round(r.top + r.height / 2 - window.innerHeight / 2);
  clic = { depart: `translate(${dx}px, ${dy}px)`, t: Date.now() };
}

/** Dans la coquille : écoute les clics qui ouvrent les Réglages, avant que la navigation ne parte. */
export function useEcouterDepartReglages() {
  useEffect(() => {
    document.addEventListener("click", noterClic, true);
    return () => document.removeEventListener("click", noterClic, true);
  }, []);
}

export type Ouverture = { depart: string | null; reprise: boolean };

/**
 * La fenêtre posée (ou montrée de nouveau) : l'écart du lien cliqué (null : sans lien, la fenêtre monte d'un peu plus bas),
 * et si elle reprend une fenêtre qu'on vient de quitter pour une autre section (son entrée ne se rejoue pas).
 */
export function ouvrirReglages(): Ouverture {
  const reprise = Date.now() - quittee < REPRISE_MS;
  if (!reprise) courant = clic && Date.now() - clic.t < VALIDITE_MS ? clic.depart : null;
  return { depart: courant, reprise };
}

/** La fenêtre quittée : refermée par le titulaire (fermee), ou remplacée par une autre section. */
export function quitterReglages(fermee: boolean) {
  quittee = fermee ? 0 : Date.now();
  if (fermee) courant = null;
}
