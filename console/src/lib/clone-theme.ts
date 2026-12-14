// Le thème du logiciel du clone (Réglages, Général) : clair, sombre (Graphite) ou celui de l'appareil. Gardé sur l'appareil
// (components/clone/preferences.ts) et au compte, dans le clone (PUT /reglages/theme de la porte) : les e-mails le suivent.

export const THEMES = ["clair", "sombre", "systeme"] as const;
export type Theme = (typeof THEMES)[number];

export const estTheme = (v: unknown): v is Theme => typeof v === "string" && (THEMES as readonly string[]).includes(v);

/** Le thème d'un e-mail, celui de l'app : « systeme » suit l'appareil qui l'ouvre (prefers-color-scheme), clair ailleurs. */
export type ThemeCourriel = (typeof THEMES)[number];
