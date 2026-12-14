"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

// D'où partent les Réglages (la toile, Logiciel : --depart) : ils grandissent depuis le lien cliqué et se resserrent vers lui
// en se fermant. La coquille écoute les clics sur un lien des Réglages hors de leur fenêtre et garde l'écart entre le milieu
// du lien et le milieu de l'écran ; la fenêtre le lit en s'ouvrant. Un changement de section, dans la fenêtre, refait la page
// (route interceptée) : la nouvelle fenêtre reprend alors l'écart d'avant, sans rejouer son entrée. Ce qui le dit est
// l'adresse, et non une durée : la coquille note, après chaque navigation, si l'on est dans les Réglages. La fenêtre lit ce
// drapeau dans un effet de mise en page, qui passe avant l'effet de la coquille : à une ouverture, il dit encore « dehors » ;
// à un changement de section, ou après un état d'attente, il dit déjà « dedans ».

/** Un clic plus vieux que cela n'a pas ouvert les Réglages (un lien sans suite, une navigation coupée). */
const VALIDITE_MS = 2_000;
const RACINE = "/clone/reglages";
const dans = (chemin: string) => chemin === RACINE || chemin.startsWith(`${RACINE}/`);

let clic: { depart: string; t: number } | null = null;
let courant: string | null = null;
let dedans = false;

function noterClic(ev: MouseEvent) {
  // Un clic qui ouvre un autre onglet n'ouvre pas la fenêtre ici.
  if (ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
  const cible = ev.target instanceof Element ? ev.target : null;
  const lien = cible?.closest<HTMLAnchorElement>(`a[href^="${RACINE}"]`);
  if (!lien || lien.closest("[data-reglages]")) return;
  const r = lien.getBoundingClientRect();
  const dx = Math.round(r.left + r.width / 2 - window.innerWidth / 2);
  const dy = Math.round(r.top + r.height / 2 - window.innerHeight / 2);
  clic = { depart: `translate(${dx}px, ${dy}px)`, t: Date.now() };
}

/** Dans la coquille : écoute les clics qui ouvrent les Réglages, et note après chaque navigation si l'on y est. */
export function useEcouterDepartReglages() {
  const chemin = usePathname();
  useEffect(() => {
    document.addEventListener("click", noterClic, true);
    return () => document.removeEventListener("click", noterClic, true);
  }, []);
  useEffect(() => {
    dedans = dans(chemin);
    if (!dedans) courant = null;
  }, [chemin]);
}

export type Ouverture = { depart: string | null; reprise: boolean };

/**
 * La fenêtre posée (ou montrée de nouveau) : l'écart du lien cliqué (null : sans lien, la fenêtre monte d'un peu plus bas),
 * et si elle reprend une fenêtre déjà ouverte, passée à une autre section (son entrée ne se rejoue pas). Ouverts par leur
 * adresse, les Réglages rechargent la page à chaque section : la page d'avant, dans les Réglages, dit la reprise.
 */
export function ouvrirReglages(pleinePage: boolean): Ouverture {
  // Ouverts par leur adresse, la page se charge en entier : seule la page d'avant compte (le drapeau de la coquille peut
  // déjà dire « dedans » quand la fenêtre arrive après elle).
  let reprise = !pleinePage && dedans;
  if (pleinePage) {
    try {
      const avant = document.referrer ? new URL(document.referrer) : null;
      reprise = !!avant && avant.origin === window.location.origin && dans(avant.pathname);
    } catch {
      reprise = false;
    }
  }
  if (!reprise) courant = clic && Date.now() - clic.t < VALIDITE_MS ? clic.depart : null;
  return { depart: courant, reprise };
}
