// Le thème des e-mails du titulaire : celui qu'il a choisi dans l'app (Réglages, Général), clair, sombre (Graphite) ou celui
// de l'appareil. Gardé dans les réglages de l'instance (clé « theme »), posé par la console à chaque changement ; les envois
// (abonnement, parrainage, et la console pour la sécurité) le lisent pour partir dans le même thème.

import type { Magasin } from "./magasin";

export const THEMES = ["clair", "sombre", "systeme"] as const;
export type Theme = (typeof THEMES)[number];

export const estTheme = (v: unknown): v is Theme => typeof v === "string" && (THEMES as readonly string[]).includes(v);

/** Le thème choisi dans l'app : clair tant que rien n'est posé (le défaut de l'app, Julien 29.11.2026). */
export function theme(m: Magasin): Theme {
  const v = m.brut("theme");
  return estTheme(v) ? v : "clair";
}

/** Poser le thème choisi dans l'app ; toute autre valeur est refusée. Rejouable. */
export function poserTheme(m: Magasin, t: unknown): Theme {
  if (!estTheme(t)) throw new Error("thème : clair, sombre ou systeme");
  m.poser("theme", t);
  return t;
}

/**
 * Le thème dans lequel un e-mail part : celui de l'app. « systeme » part tel quel : l'e-mail suit alors l'appareil qui
 * l'ouvre (prefers-color-scheme), en clair dans les messageries qui l'ignorent (décision de Julien, 01.12.2026).
 */
export function themeCourriel(m: Magasin): Theme {
  return theme(m);
}
