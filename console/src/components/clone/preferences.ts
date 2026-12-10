"use client";

import { useSyncExternalStore } from "react";
import { estTheme, THEMES, type Theme } from "@/lib/clone-theme";
import { enteteCompte } from "./compte-onglet";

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

export { THEMES, type Theme };

/** Le compte auquel cet appareil a déjà dit son thème (son identifiant opaque) : la reprise ne se fait qu'une fois. */
const CLE_THEME_COMPTE = "clone-theme-compte";

/** Un délai, là où le navigateur sait en faire un (tous les courants) ; ailleurs la requête part sans. */
const delai = (ms: number) => (typeof AbortSignal !== "undefined" && "timeout" in AbortSignal ? AbortSignal.timeout(ms) : undefined);

/**
 * Le thème, dit au compte (api/clone/theme) pour que les e-mails le suivent. Sans attendre ni rien bloquer : une panne laisse
 * le choix de l'appareil tel quel, le compte garde le précédent.
 */
async function direAuCompte(t: Theme): Promise<boolean> {
  const r = await fetch("/api/clone/theme", {
    method: "POST",
    headers: { "content-type": "application/json", ...enteteCompte() },
    body: JSON.stringify({ theme: t }),
    // Sans délai, une requête qui ne revient jamais retiendrait indéfiniment celles d'après (la file, plus bas).
    signal: delai(10_000),
  }).catch(() => null);
  return !!r?.ok;
}

/** L'appareil réglé en sombre (prefers-color-scheme), que « systeme » suit. */
const REQUETE = () => (typeof window === "undefined" || !window.matchMedia ? null : window.matchMedia("(prefers-color-scheme: dark)"));
function suivreAppareil(f: () => void) {
  const m = REQUETE();
  m?.addEventListener("change", f);
  return () => m?.removeEventListener("change", f);
}

/**
 * Le logiciel rendu en Graphite en ce moment : « sombre », ou « systeme » quand l'appareil l'est, comme globals.css le
 * résout. Le bouton du thème de la barre s'en sert pour son icône et pour le thème qu'il pose (la toile, Rail : .b-theme).
 */
export function useSombreEffectif(): boolean {
  const theme = usePreference<Theme>("clone-theme", THEMES, "clair");
  const appareil = useSyncExternalStore(suivreAppareil, () => REQUETE()?.matches ?? false, () => false);
  return theme === "sombre" || (theme === "systeme" && appareil);
}

/**
 * Un envoi au compte à la fois, et seul le dernier thème voulu part : le raccourci de la barre rend deux bascules faciles,
 * et deux POST partis ensemble peuvent être traités en désordre, laissant le compte (donc les e-mails) sur l'autre thème que
 * l'appareil. Les thèmes traversés en route n'intéressent personne, donc ils ne sont pas envoyés. Comme avant, une panne
 * laisse le choix de l'appareil tel quel et le compte garde le précédent, sans reprise ni trace. Deux limites, les mêmes
 * qu'avant : deux onglets du même compte peuvent se croiser, et la reprise d'ouverture (reprendreThemeAuCompte, une fois par
 * compte et par appareil) envoie à part, car elle a besoin de la réponse.
 */
let envoiEnCours = false;
let voulu: Theme | null = null;
async function direAuCompteSansSeDoubler(t: Theme): Promise<void> {
  voulu = t;
  if (envoiEnCours) return;
  envoiEnCours = true;
  try {
    while (voulu !== null) {
      const v = voulu;
      voulu = null;
      await direAuCompte(v);
    }
  } finally {
    envoiEnCours = false;
  }
}

/** Le thème : clair par défaut (Julien, 29.11.2026), sombre Graphite, ou celui de l'appareil. */
export function changerTheme(t: Theme) {
  ecrire("clone-theme", t);
  document.documentElement.setAttribute("data-theme-clone", t);
  void direAuCompteSansSeDoubler(t);
}

/**
 * À l'ouverture du logiciel, une fois par compte et par appareil : le thème que l'appareil garde (choisi avant que le compte
 * le garde) passe au compte s'il en diffère. Un appareil qui n'a rien choisi ne change rien. Une panne : on réessaiera à la
 * prochaine ouverture.
 */
export async function reprendreThemeAuCompte(utilisateur: string): Promise<void> {
  if (lire(CLE_THEME_COMPTE) === utilisateur) return;
  const local = lire("clone-theme");
  if (!estTheme(local)) {
    ecrireDiscret(CLE_THEME_COMPTE, utilisateur);
    return;
  }
  const r = await fetch("/api/clone/theme", { cache: "no-store", headers: enteteCompte() }).catch(() => null);
  if (!r?.ok) return;
  const compte = ((await r.json().catch(() => null)) as { theme?: unknown } | null)?.theme;
  if (compte !== local && !(await direAuCompte(local))) return;
  ecrireDiscret(CLE_THEME_COMPTE, utilisateur);
}

/** Une marque gardée sur l'appareil, sans prévenir l'écran (rien ne l'affiche). */
function ecrireDiscret(cle: string, valeur: string) {
  try {
    localStorage.setItem(cle, valeur);
  } catch {
    // sans stockage, la reprise se refera à la prochaine ouverture
  }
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
