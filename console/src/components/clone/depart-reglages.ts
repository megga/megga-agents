"use client";

import { useEffect } from "react";

// D'où partent les Réglages (la toile, Logiciel : --depart) : ils grandissent depuis le lien cliqué et se resserrent vers lui
// en se fermant. La coquille écoute les clics sur un lien des Réglages hors de leur fenêtre et garde l'écart entre le milieu
// du lien et le milieu de l'écran ; la fenêtre le prend en s'ouvrant. Un changement de section, dans la fenêtre, refait la page
// (route interceptée) : l'ancienne fenêtre est retirée (ou cachée par Next) dans le même passage de React que la nouvelle est
// posée. C'est ce qui dit la reprise, et non l'adresse : celle-ci change déjà pendant l'état d'attente d'une ouverture. La
// nouvelle fenêtre garde alors l'écart d'avant, sans rejouer son entrée.

export const RACINE_REGLAGES = "/clone/reglages";
export const dansReglages = (chemin: string) => chemin === RACINE_REGLAGES || chemin.startsWith(`${RACINE_REGLAGES}/`);

/** Un clic resté sans fenêtre (un lien sans suite, une navigation coupée) ne sert plus après ce délai. */
const VALIDITE_MS = 15_000;

export type Ouverture = { depart: string | null; reprise: boolean };

let clic: { depart: string; t: number } | null = null;
let courant: string | null = null;
/** La fenêtre retirée dans le passage de React en cours : effacée dès la fin de ce passage. */
let retiree: object | null = null;
/** La dernière fenêtre ouverte : le mode strict de React la retire et la repose aussitôt, sans nouveau clic. */
let ouverte: object | null = null;
/** Ce que chaque fenêtre a reçu à sa dernière ouverture. */
const rendues = new WeakMap<object, Ouverture>();

function noterClic(ev: MouseEvent) {
  // Un clic qui ouvre un autre onglet n'ouvre pas la fenêtre ici.
  if (ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
  const cible = ev.target instanceof Element ? ev.target : null;
  const lien = cible?.closest<HTMLAnchorElement>(`a[href^="${RACINE_REGLAGES}"]`);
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

/**
 * La fenêtre posée ou montrée de nouveau (dans un effet de mise en page : il passe après le retrait de l'ancienne) : l'écart du
 * lien cliqué (null : sans lien, elle monte d'un peu plus bas), et si elle reprend une fenêtre retirée à l'instant pour une
 * autre section. Ouverts par leur adresse, les Réglages rechargent la page à chaque section : la page d'avant dit la reprise.
 */
export function ouvrirReglages(fenetre: object, pleinePage: boolean): Ouverture {
  // Retirée puis reposée dans le même passage : le mode strict de React, rien n'a changé.
  const deja = rendues.get(fenetre);
  if (retiree === fenetre && deja) return deja;
  let reprise = !pleinePage && retiree !== null && retiree !== fenetre;
  if (pleinePage) {
    try {
      const avant = document.referrer ? new URL(document.referrer) : null;
      reprise = !!avant && avant.origin === window.location.origin && dansReglages(avant.pathname);
    } catch {
      reprise = false;
    }
  }
  if (!reprise) {
    if (clic && Date.now() - clic.t < VALIDITE_MS) courant = clic.depart;
    else if (fenetre !== ouverte) courant = null;
    clic = null;
  }
  ouverte = fenetre;
  const o = { depart: courant, reprise };
  rendues.set(fenetre, o);
  return o;
}

/** La fenêtre montrée, retirée ou cachée : une autre, posée dans le même passage, la reprend. */
export function retirerReglages(fenetre: object) {
  retiree = fenetre;
  queueMicrotask(() => {
    if (retiree === fenetre) retiree = null;
  });
}
