"use client";

import { useSyncExternalStore } from "react";
import { T } from "@/lib/textes";

// Le thème de l'admin, gardé dans ce navigateur (localStorage « theme », comme le menu du compte d'avant) : clair, sombre, ou
// comme l'appareil (« appareil »). Rien de choisi : clair (toile Console MEGGA, Reglages.dc.html ; app/layout.tsx). Le script
// du thème de la page (window.__theme) l'applique ; la liste des Réglages et le dossier Apparence le lisent ici, et se relisent
// à chaque choix.

export type Theme = "clair" | "sombre" | "appareil";

const EVENEMENT = "megga-theme";

function lire(): Theme {
  try {
    const t = localStorage.getItem("theme");
    return t === "sombre" || t === "appareil" ? t : "clair";
  } catch {
    return "clair";
  }
}

function suivre(rappel: () => void): () => void {
  window.addEventListener(EVENEMENT, rappel);
  window.addEventListener("storage", rappel);
  return () => {
    window.removeEventListener(EVENEMENT, rappel);
    window.removeEventListener("storage", rappel);
  };
}

/** Le thème choisi ; undefined tant que la page n'est pas dans le navigateur (rendu du serveur). */
export function useTheme(): Theme | undefined {
  return useSyncExternalStore<Theme | undefined>(suivre, lire, () => undefined);
}

/** Choisir un thème : gardé, appliqué tout de suite à la page. */
export function choisirTheme(t: Theme): void {
  try {
    localStorage.setItem("theme", t);
  } catch {}
  (window as unknown as { __theme?: () => void }).__theme?.();
  window.dispatchEvent(new Event(EVENEMENT));
}

export const THEMES: { id: Theme; texte: string }[] = [
  { id: "clair", texte: T.themeClair },
  { id: "sombre", texte: T.themeSombre },
  { id: "appareil", texte: T.themeAppareil },
];

/** Le nom d'un thème, tel que la liste des Réglages le dit. */
export const nomTheme = (t: Theme | undefined) => (t === undefined ? "" : (THEMES.find((x) => x.id === t)?.texte ?? T.themeClair));
