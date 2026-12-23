"use client";

import { useEffect, useRef } from "react";
import { compteOnglet, useCompteOnglet } from "@/components/clone/compte-onglet";

// Ce que la recherche vise dans un autre écran (la planche Recherche : « clone-cible ») : l'écran ouvert le reçoit par un
// évènement ; pas encore ouvert, il le lit dans la session de l'onglet à son arrivée. Une cible ne sert qu'une fois, et pas
// au-delà de quelques secondes : un écran rouvert plus tard ne rejoue pas une recherche ancienne. Elle porte le compte qui l'a
// visée (elle peut être la réponse entière d'un agent, remise au clone) : un autre compte, arrivé dans le même onglet, ne la
// reçoit jamais.

export const CLE_CIBLE = "clone-cible";
const CLE = CLE_CIBLE;
const EVENEMENT = "clone-cible";
const DUREE = 10_000;

export type Cible = { ecran: string; id: string };

export function viser(c: Cible): void {
  try {
    sessionStorage.setItem(CLE, JSON.stringify({ ...c, t: Date.now(), compte: compteOnglet() }));
  } catch {
    // la session refusée : seul l'écran déjà ouvert la reçoit
  }
  window.dispatchEvent(new CustomEvent<Cible>(EVENEMENT, { detail: c }));
}

/** Le compte qui a visé la cible gardée ; null pour une cible sans compte (l'ancien format) ou illisible. */
export function compteDeLaCible(brut: string | null): string | null {
  try {
    const v: unknown = JSON.parse(brut ?? "null");
    const c = v && typeof v === "object" ? (v as Record<string, unknown>).compte : null;
    return typeof c === "string" ? c : null;
  } catch {
    return null;
  }
}

/**
 * Lire (et retirer) la cible gardée pour cet écran, si elle est récente et visée par ce compte. Celle d'un autre compte, ou
 * sans compte, est retirée sans être remise.
 */
export function prendre(ecran: string, compte: string | null): string | null {
  try {
    const brut = sessionStorage.getItem(CLE);
    const v: unknown = JSON.parse(brut ?? "null");
    if (!v || typeof v !== "object") return null;
    if (!compte || compteDeLaCible(brut) !== compte) {
      sessionStorage.removeItem(CLE);
      return null;
    }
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
  // Le compte de la coquille, lu au rendu : à l'arrivée d'un écran, celui de l'onglet (compte-onglet.ts) est encore l'ancien.
  const compte = useCompteOnglet();
  useEffect(() => {
    f.current = recevoir;
  });
  useEffect(() => {
    const id = prendre(ecran, compte);
    if (id) f.current(id);
    const ecouter = (e: Event) => {
      const d = (e as CustomEvent<Cible>).detail;
      if (d?.ecran !== ecran) return;
      prendre(ecran, compte);
      f.current(d.id);
    };
    window.addEventListener(EVENEMENT, ecouter);
    return () => window.removeEventListener(EVENEMENT, ecouter);
  }, [ecran, compte]);
}

/** Une couleur calculée sans rien à l'écran : « transparent », ou une transparence nulle (rgba(…, 0), color(… / 0)). */
function vide(c: string): boolean {
  const v = c.trim().replace(/\s+/g, " ");
  return v === "" || v === "transparent" || /^rgba\((?:[^,]+,){3} ?0(\.0+)?\)$/.test(v) || /\/ ?0(\.0+)?\)$/.test(v);
}

/**
 * Le fond plein qu'on voit sous l'élément : le sien, ou celui du premier parent qui en a un ; à défaut, le fond du logiciel
 * (`--c-fond`).
 */
function fondPlein(el: HTMLElement): string {
  for (let n: HTMLElement | null = el; n; n = n.parentElement) {
    const c = getComputedStyle(n).backgroundColor;
    if (c && !vide(c)) return c;
  }
  return getComputedStyle(el).getPropertyValue("--c-fond").trim() || "#F7FAFE";
}

/**
 * Le résultat choisi ressort un instant à l'écran où il mène (la planche Recherche, `eclater`) : la ligne vient au milieu de la
 * vue, puis prend une teinte de l'accent qui s'efface. L'élément est cherché par `trouver` toutes les 60 ms, `essais` fois au
 * plus (l'écran peut l'afficher un peu après la cible) ; `trouve` est appelé quand il l'est. Rend de quoi l'arrêter, animation
 * comprise.
 */
export function eclater(trouver: () => HTMLElement | null | undefined, attente = 80, trouve?: (el: HTMLElement) => void, essais = 40): () => void {
  let t: ReturnType<typeof setTimeout> | undefined;
  let anim: Animation | undefined;
  let n = 0;
  const essai = () => {
    const el = trouver();
    if (!el) {
      if (n++ < essais) t = setTimeout(essai, 60);
      return;
    }
    // L'élément est là : l'écran l'a affiché (le focus s'y pose, par exemple).
    trouve?.(el);
    const calme = matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ block: "center", behavior: calme ? "auto" : "smooth" });
    t = setTimeout(() => {
      const accent = getComputedStyle(el).getPropertyValue("--c-accent").trim() || getComputedStyle(document.documentElement).getPropertyValue("--c-accent").trim() || "#05379A";
      // Une bulle de la conversation (la planche, `.bulle, .msg-moi`) se soulève un instant dans un halo de l'accent : une
      // teinte de fond s'y verrait à peine, la bulle ayant déjà le sien. Sans mouvement, le halo seul.
      if (el.matches(".bulle, .msg-moi")) {
        const halo = `color-mix(in srgb, ${accent} 34%, transparent)`;
        const rien = `color-mix(in srgb, ${accent} 0%, transparent)`;
        anim = el.animate?.(
          calme
            ? [{ boxShadow: `0 0 0 0 ${rien}` }, { boxShadow: `0 8px 30px 2px ${halo}`, offset: 0.3 }, { boxShadow: `0 0 0 0 ${rien}` }]
            : [
                { transform: "scale(1)", boxShadow: `0 0 0 0 ${rien}` },
                { transform: "scale(1.035)", boxShadow: `0 8px 30px 2px ${halo}`, offset: 0.22 },
                { transform: "scale(1)", boxShadow: `0 4px 22px 0 ${halo}`, offset: 0.5 },
                { transform: "scale(1)", boxShadow: `0 0 0 0 ${rien}` },
              ],
          { duration: 1500, easing: "cubic-bezier(.22,1,.36,1)" },
        );
        return;
      }
      // Des couleurs pleines d'un bout à l'autre (règle n° 1 de Julien) : le fond de l'élément, ou celui du premier parent qui
      // en a un quand le sien est vide, et l'accent mêlé à ce fond.
      const fond = fondPlein(el);
      const teinte = `color-mix(in srgb, ${accent} 18%, ${fond})`;
      anim = el.animate?.(
        [{ backgroundColor: fond }, { backgroundColor: teinte, offset: 0.18 }, { backgroundColor: teinte, offset: 0.6 }, { backgroundColor: fond }],
        { duration: 1800, easing: "ease-in-out" },
      );
    }, calme ? 60 : 340);
  };
  t = setTimeout(essai, attente);
  return () => {
    clearTimeout(t);
    anim?.cancel();
  };
}
