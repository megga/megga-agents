import { type RefObject, useEffect, useRef } from "react";

// Toucher à côté de la fiche d'un agent la referme. Sans voile : il arrêterait la molette et le doigt qui font défiler la
// conversation derrière. Dans l'écran (main), ce toucher ne fait rien d'autre ; dans les deux barres, il garde son action ;
// ailleurs (une fenêtre, les Réglages), il ne compte pas. Les écouteurs sont sur le document : un écouteur de clic posé sur
// l'écran le rendrait cliquable tout entier, avec l'éclair gris de Safari au toucher.

/** Le doigt qui a bougé d'autant ne touche plus : il glisse. Jusqu'à 15 px, Chrome compte encore un toucher. */
const GLISSE = 16;
/** La fermeture dure 0,42 s, l'ouverture 0,72 s (globals.css). */
const VITESSE = 0.72 / 0.42;

export function useToucherACote(fiche: RefObject<HTMLElement | null>, enSortie: RefObject<boolean>, fermer: () => void) {
  const fermerAJour = useRef(fermer);
  useEffect(() => {
    fermerAJour.current = fermer;
  });
  useEffect(() => {
    const ecran = fiche.current?.closest("main");
    if (!ecran) return;
    // Seul l'appui décide : une jauge de la fiche relâchée dehors donne un clic hors d'elle.
    let geste: { x: number; y: number; dansEcran: boolean } | null = null;
    const poser = (e: PointerEvent) => {
      geste = null;
      const cible = e.target;
      if (!e.isPrimary || e.button !== 0 || !(cible instanceof Element) || cible.closest(".ag-fiche, .menu-ctx")) return;
      const dansEcran = ecran.contains(cible);
      if (!dansEcran && cible.closest("nav")?.parentElement !== ecran.parentElement) return;
      // La barre de défilement prise à la souris : elle est au-delà de ce que son élément montre.
      if (cible.clientWidth && e.offsetX >= cible.clientWidth) return;
      // La fiche qui se referme laisse passer le toucher, sauf vers une pastille, dont le clic couperait l'animation.
      if (enSortie.current && !cible.closest("[data-pastille-clone], [data-pastille-agent]")) return;
      geste = { x: e.clientX, y: e.clientY, dansEcran };
      if (dansEcran) e.stopPropagation();
    };
    // Safari n'envoie pas de clic pour ce qui n'est pas cliquable : la fiche se referme dès le relâchement.
    const relacher = (e: PointerEvent) => {
      if (!geste) return;
      if (e.target instanceof Element && e.target.closest(".ag-fiche")) geste = null;
      else if (e.pointerType === "mouse" || Math.hypot(e.clientX - geste.x, e.clientY - geste.y) < GLISSE) fermerAJour.current();
    };
    // Le doigt fait défiler ce qui est derrière.
    const oublier = () => {
      geste = null;
    };
    // Ni survol, ni focus, ni sélection, ni menu, ni clic derrière. Le clic vient une fois la fermeture commencée ; celui du
    // clavier (detail à 0) n'est pas du geste.
    const avaler = (e: Event) => {
      if (!geste?.dansEcran || (e.type === "click" && !(e as MouseEvent).detail)) return;
      e.preventDefault();
      e.stopPropagation();
    };
    const arret = new AbortController();
    const o = { capture: true, passive: false, signal: arret.signal };
    document.addEventListener("pointerdown", poser, o);
    document.addEventListener("pointerup", relacher, o);
    document.addEventListener("pointercancel", oublier, o);
    for (const type of ["mousedown", "touchend", "contextmenu", "click"]) document.addEventListener(type, avaler, o);
    return () => arret.abort();
  }, [fiche, enSortie]);
}

/**
 * Une fiche refermée pendant qu'elle s'ouvre repart d'où elle en est : la fermeture, elle, partirait de la fiche entière. Son
 * ouverture se rejoue à l'envers. Rend la durée du retour, ou null si la fiche est déjà ouverte, ou sans animation.
 */
export function rebrousser(fiche: HTMLElement | null): number | null {
  const l = (fiche?.getAnimations({ subtree: true }) ?? []).filter((a): a is CSSAnimation => a instanceof CSSAnimation && ["ag-fiche-ouvre", "ag-contenu"].includes(a.animationName));
  const ouverture = l.find((a) => a.animationName === "ag-fiche-ouvre" && a.playState === "running");
  if (!ouverture) return null;
  for (const a of l) a.playbackRate = -VITESSE;
  return Number(ouverture.currentTime) / VITESSE;
}
