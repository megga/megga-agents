"use client";

import { useSyncExternalStore } from "react";
import { choisirTheme, type Theme } from "@/app/admin/(espace)/reglages/theme";

// La bascule du thème en vague (toile Console MEGGA, K-Rail.dc.html, reprise telle quelle) : la nouvelle page s'ouvre depuis
// le bouton, un cercle (clip-path) que mène un ressort (raideur 14, amortissement 7,5, masse 1 : la physique des ressorts de
// Framer Motion), par une transition de vue. Un clic pendant la vague la renvoie en arrière avec sa vitesse ; un autre la
// relance. L'icône du bouton pivote, menée par un ressort plus vif (170, 15). Pendant la vague, aucune transition CSS ne joue
// (html.k-bascule, admin.css). Sans transitions de vue, ou mouvements réduits : le thème change d'un coup.
// Piège connu : ne jamais attendre requestAnimationFrame dans le rappel de startViewTransition (la page y est figée) ; un
// setTimeout 0 laisse React et le navigateur poser le nouveau thème.

/** Une courbe linear() échantillonnée d'un ressort (k : raideur, c : amortissement, m : masse), et sa durée en ms. */
export function ressort(k: number, c: number, m: number): { duree: number; courbe: string } {
  let x = 0;
  let v = 0;
  const dt = 1 / 240;
  const xs = [0];
  for (let i = 0; i < 2400; i++) {
    const a = (-k * (x - 1) - c * v) / m;
    v += a * dt;
    x += v * dt;
    if (i % 4 === 3) xs.push(x);
    if (i > 60 && Math.abs(x - 1) < 0.003 && Math.abs(v) < 0.02) break;
  }
  xs[xs.length - 1] = 1;
  const pas = Math.max(1, Math.floor(xs.length / 64));
  const e = xs.filter((_, i) => i % pas === 0 || i === xs.length - 1).map((y) => +y.toFixed(4));
  return { duree: Math.round((xs.length * 1000) / 60), courbe: "linear(" + e.join(", ") + ")" };
}

const K = 14;
const C = 7.5;
let icone: { duree: number; courbe: string } | null = null;

const EVENEMENT = "megga-theme-vise";
/** Le thème que vise la vague en cours (il se retourne au clic) ; null hors d'une vague. */
let vise: Theme | null = null;
type Jeu = { v: Theme; avant: Theme; cible: 0 | 1; p: number; vit: number; pret: boolean; garde: Animation | null };
let jeu: Jeu | null = null;

const reduit = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
export const sombreDe = (t: Theme | null | undefined) => t === "sombre" || (t === "appareil" && matchMedia("(prefers-color-scheme: dark)").matches);

function viser(t: Theme | null) {
  vise = t;
  window.dispatchEvent(new Event(EVENEMENT));
}

/** Le thème que l'icône de la bascule doit montrer pendant une vague (celui qu'elle vise), sinon null. */
export function useThemeVise(): Theme | null {
  return useSyncExternalStore(
    (rappel) => {
      window.addEventListener(EVENEMENT, rappel);
      return () => window.removeEventListener(EVENEMENT, rappel);
    },
    () => vise,
    () => null,
  );
}

/** L'icône de la bascule pivote et grandit, menée par son ressort. */
export function pivoterIcone(bouton: Element | null) {
  try {
    const s = bouton?.querySelector("svg");
    if (!s || !s.animate || reduit()) return;
    icone ??= ressort(170, 15, 1);
    const t = getComputedStyle(s).transform;
    const base = t && t !== "none" ? t + " " : "";
    s.animate(
      [
        { transform: base + "rotate(-120deg) scale(.55)", opacity: 0 },
        { transform: base + "rotate(0deg) scale(1)", opacity: 1 },
      ],
      { duration: icone.duree, easing: icone.courbe },
    );
  } catch {}
}

function lireChoix(): Theme {
  try {
    const t = localStorage.getItem("theme");
    return t === "sombre" || t === "appareil" ? t : "clair";
  } catch {
    return "clair";
  }
}

function retourner() {
  if (!jeu || !jeu.pret) return;
  jeu.cible = jeu.cible ? 0 : 1;
  viser(jeu.cible ? jeu.v : jeu.avant);
}

/**
 * Choisir le thème v en vague depuis l'élément el (le bouton cliqué). Pendant une vague, un nouvel appel la retourne. Le thème
 * est gardé et posé par choisirTheme (reglages/theme.ts), comme sans vague.
 */
export function basculerTheme(v: Theme, el: Element | null): void {
  const r = document.documentElement;
  if (jeu) {
    retourner();
    return;
  }
  const avant = lireChoix();
  const vu = r.getAttribute("data-theme") === "douce";
  if (vu === sombreDe(v) || !document.startViewTransition || reduit()) {
    choisirTheme(v);
    return;
  }
  const b = el?.getBoundingClientRect() ?? null;
  const x = b ? b.left + b.width / 2 : innerWidth / 2;
  const y = b ? b.top + b.height / 2 : innerHeight / 2;
  const R = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)) + 2;
  r.style.setProperty("--k-vx", x + "px");
  r.style.setProperty("--k-vy", y + "px");
  r.style.setProperty("--k-vr", "0px");
  r.classList.add("k-bascule");
  const j: Jeu = (jeu = { v, avant, cible: 1, p: 0, vit: 0, pret: false, garde: null });
  const zone = b ? { g: b.left - 10, d: b.right + 10, h: b.top - 10, bas: b.bottom + 10 } : null;
  // Pendant la vague, la page est une image : un clic sur le bouton (ou tout près) la retourne.
  const clic = (e: PointerEvent) => {
    if (zone && e.clientX >= zone.g && e.clientX <= zone.d && e.clientY >= zone.h && e.clientY <= zone.bas) {
      e.preventDefault();
      retourner();
    }
  };
  const vt = document.startViewTransition(() => {
    choisirTheme(v);
    return new Promise<void>((ok) => setTimeout(ok, 0));
  });
  const fin = () => {
    document.removeEventListener("pointerdown", clic, true);
    if (jeu === j) jeu = null;
    viser(null);
    requestAnimationFrame(() => {
      r.classList.remove("k-bascule");
      r.style.removeProperty("--k-vr");
    });
  };
  vt.finished.then(fin, fin);
  vt.ready
    .then(() => {
      // La transition reste ouverte tant que le ressort n'a pas fini (une animation qui tient la nouvelle vue).
      j.garde = r.animate({ opacity: [1, 1] }, { duration: 60000, pseudoElement: "::view-transition-new(root)" });
      j.pret = true;
      document.addEventListener("pointerdown", clic, true);
      let t0 = performance.now();
      const pas = (maintenant: number) => {
        const dt = Math.min(1 / 30, (maintenant - t0) / 1000);
        t0 = maintenant;
        for (let k = 0; k < 4; k++) {
          const h = dt / 4;
          const a = -K * (j.p - j.cible) - C * j.vit;
          j.vit += a * h;
          j.p += j.vit * h;
        }
        r.style.setProperty("--k-vr", Math.max(0, j.p * R).toFixed(1) + "px");
        if (Math.abs(j.p - j.cible) < 0.003 && Math.abs(j.vit) < 0.02) {
          if (j.cible === 0) choisirTheme(j.avant);
          j.garde?.finish();
          return;
        }
        requestAnimationFrame(pas);
      };
      requestAnimationFrame(pas);
    })
    .catch(fin);
}
