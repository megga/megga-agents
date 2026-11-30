"use client";

import { useSyncExternalStore } from "react";

// Les préférences du logiciel gardées sur l'appareil, comme la toile (localStorage) : le thème (clone-theme), la couleur de
// vos bulles (clone-bulle-moi) et la vérification de l'orthographe (clone-orthographe). Le script de démarrage (app/layout.tsx)
// pose le thème et les bulles avant le premier affichage ; ici, on les lit et on les change, aussitôt appliqués partout.

const ABONNES = new Set<() => void>();
const MEMOIRE = new Map<string, string>();

function lire(cle: string): string | null {
  if (MEMOIRE.has(cle)) return MEMOIRE.get(cle) ?? null;
  try {
    return localStorage.getItem(cle);
  } catch {
    return null;
  }
}

function suivre(f: () => void) {
  ABONNES.add(f);
  window.addEventListener("storage", f);
  return () => {
    ABONNES.delete(f);
    window.removeEventListener("storage", f);
  };
}

/** Une préférence parmi ses valeurs permises ; la valeur par défaut tant que rien n'est gardé (et au rendu du serveur). */
export function usePreference<T extends string>(cle: string, valeurs: readonly T[], defaut: T): T {
  return useSyncExternalStore(
    suivre,
    () => {
      const v = lire(cle);
      return v !== null && (valeurs as readonly string[]).includes(v) ? (v as T) : defaut;
    },
    () => defaut,
  );
}

function ecrire(cle: string, valeur: string) {
  MEMOIRE.set(cle, valeur);
  try {
    localStorage.setItem(cle, valeur);
  } catch {
    // le choix vaut jusqu'à la fermeture de la page
  }
  ABONNES.forEach((f) => f());
}

export const THEMES = ["clair", "sombre", "systeme"] as const;
export type Theme = (typeof THEMES)[number];

/** Le thème : clair par défaut (Julien, 29.11.2026), sombre Graphite, ou celui de l'appareil. */
export function changerTheme(t: Theme) {
  ecrire("clone-theme", t);
  document.documentElement.setAttribute("data-theme-clone", t);
}

/** Les couleurs de vos bulles (la toile, Réglages, Général) : neutres (le gris des champs) ou d'une couleur. */
export const BULLES = [
  ["neutre", ""],
  ["bleu", "#3B82F6"],
  ["violet", "#8B5CF6"],
  ["rose", "#EC4899"],
  ["rouge", "#EF4444"],
  ["orange", "#F97316"],
  ["ambre", "#F59E0B"],
  ["vert", "#22C55E"],
  ["turquoise", "#14B8A6"],
] as const;
export type Bulle = (typeof BULLES)[number][0];
export const NOMS_BULLES = BULLES.map(([n]) => n);

export function changerBulles(b: Bulle) {
  ecrire("clone-bulle-moi", b);
  const couleur = BULLES.find(([n]) => n === b)?.[1] ?? "";
  const racine = document.documentElement;
  racine.setAttribute("data-bulle-moi", b);
  if (couleur) racine.style.setProperty("--couleur-moi", couleur);
  else racine.style.removeProperty("--couleur-moi");
}

/** Vérifier l'orthographe pendant la saisie : oui par défaut, comme le navigateur. */
export const useOrthographe = () => usePreference("clone-orthographe", ["oui", "non"] as const, "oui") === "oui";
export const changerOrthographe = (oui: boolean) => ecrire("clone-orthographe", oui ? "oui" : "non");
