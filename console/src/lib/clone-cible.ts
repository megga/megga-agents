"use client";

import { useEffect, useRef } from "react";

// Ce que la recherche vise dans un autre écran (la planche Recherche : « clone-cible ») : l'écran ouvert le reçoit par un
// évènement ; pas encore ouvert, il le lit dans la session de l'onglet à son arrivée. Une cible ne sert qu'une fois, et pas
// au-delà de quelques secondes : un écran rouvert plus tard ne rejoue pas une recherche ancienne.

const CLE = "clone-cible";
const EVENEMENT = "clone-cible";
const DUREE = 10_000;

export type Cible = { ecran: string; id: string };

export function viser(c: Cible): void {
  try {
    sessionStorage.setItem(CLE, JSON.stringify({ ...c, t: Date.now() }));
  } catch {
    // la session refusée : seul l'écran déjà ouvert la reçoit
  }
  window.dispatchEvent(new CustomEvent<Cible>(EVENEMENT, { detail: c }));
}

/** Lire (et retirer) la cible gardée pour cet écran, si elle est récente. */
function prendre(ecran: string): string | null {
  try {
    const v: unknown = JSON.parse(sessionStorage.getItem(CLE) ?? "null");
    if (!v || typeof v !== "object") return null;
    const { ecran: e, id, t } = v as Record<string, unknown>;
    if (e !== ecran) return null;
    sessionStorage.removeItem(CLE);
    return typeof id === "string" && typeof t === "number" && Date.now() - t >= 0 && Date.now() - t < DUREE ? id : null;
  } catch {
    return null;
  }
}

/** Recevoir ce que la recherche vise dans cet écran : à son arrivée, puis tant qu'il est ouvert. */
export function useCible(ecran: string, recevoir: (id: string) => void): void {
  const f = useRef(recevoir);
  useEffect(() => {
    f.current = recevoir;
  });
  useEffect(() => {
    const id = prendre(ecran);
    if (id) f.current(id);
    const ecouter = (e: Event) => {
      const d = (e as CustomEvent<Cible>).detail;
      if (d?.ecran !== ecran) return;
      prendre(ecran);
      f.current(d.id);
    };
    window.addEventListener(EVENEMENT, ecouter);
    return () => window.removeEventListener(EVENEMENT, ecouter);
  }, [ecran]);
}
