import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";

// Ce qui est derrière la fiche ouverte d'un agent (la toile, Main : gardeFiche) : tant que son voile est là, l'écran et les deux
// barres sont inertes. Le voile lui-même est dans fiche-agent.tsx.

/** Jamais dans un élément inerte : un lecteur d'écran ne les annoncerait plus. */
const ANNONCES = '[aria-live], [role="status"], [role="alert"]';
const COMMANDES = 'a, button, input, select, textarea, summary, [tabindex="0"]';
/** La fiche et son voile ; une fenêtre posée dans l'écran (les Réglages ouverts par leur adresse) a sa propre garde. */
const LIBRES = ".ag-zone, .ag-voile, [data-base-ui-portal]";
/** L'en-tête de la conversation du clone, au-dessus du voile quand c'est sa fiche (fil.tsx). */
const EN_TETE = "header:has([data-pastille-clone])";
/** La fermeture dure 0,42 s, l'ouverture 0,72 s (globals.css). */
const VITESSE = 0.72 / 0.42;

/**
 * Ce qui devient inerte dans `el` : lui en entier, ou, s'il porte une annonce, ce qui l'entoure et ses commandes. `ouverts` : les
 * cadres restés actifs autour d'une annonce.
 */
function inertesDans(el: Element, libres: string, ouverts: HTMLElement[]): HTMLElement[] {
  if (!(el instanceof HTMLElement) || el.matches(libres)) return [];
  if (el.matches(ANNONCES)) return [...el.querySelectorAll<HTMLElement>(COMMANDES)];
  if (el.matches(COMMANDES) || !el.querySelector(`${libres}, ${ANNONCES}`)) return [el];
  ouverts.push(el);
  return [...el.children].flatMap((x) => inertesDans(x, libres, ouverts));
}

/** Pose un attribut sur `l` et le retire de ce qui n'y est plus. Déjà là sans nous, il n'est ni posé, ni retiré. */
function poser(avant: HTMLElement[], l: HTMLElement[], nom: "inert" | "tabindex", valeur: string): HTMLElement[] {
  for (const el of avant) if (!l.includes(el)) el.removeAttribute(nom);
  const poses = l.filter((el) => avant.includes(el) || !el.hasAttribute(nom));
  for (const el of poses) if (!avant.includes(el)) el.setAttribute(nom, valeur);
  return poses;
}

/**
 * `voile` : le voile est là ; il part dès que la fermeture commence, et tout redevient actif avant que le focus ne revienne.
 * `sousEnTete` : la fiche est celle du clone, sous l'en-tête de sa conversation.
 */
export function useGardeFiche(fiche: RefObject<HTMLElement | null>, voile: boolean, sousEnTete: boolean, enSortie: RefObject<boolean>, fermer: () => void) {
  useLayoutEffect(() => {
    const zone = fiche.current?.closest("[data-zone-ecran]");
    if (!voile || !zone) return;
    const barres = [...(zone.closest("main")?.parentElement?.children ?? [])].filter((el) => el.matches("nav"));
    const libres = sousEnTete ? `${LIBRES}, ${EN_TETE}` : LIBRES;
    let inertes: HTMLElement[] = [];
    let cadres: HTMLElement[] = [];
    const garder = () => {
      const ouverts: HTMLElement[] = [];
      const l = [...barres, ...zone.children].flatMap((el) => inertesDans(el, libres, ouverts));
      inertes = poser(inertes, l, "inert", "");
      // Un fil qui défile, resté actif autour d'une annonce, se prendrait encore à la touche Tab.
      cadres = poser(cadres, ouverts, "tabindex", "-1");
      // Un écran qui arrive a pu prendre le focus (la saisie) : il revient à la fiche.
      if (l.some((el) => el.contains(document.activeElement))) fiche.current?.focus({ preventScroll: true });
    };
    garder();
    // L'écran change sous la fiche : le retour du navigateur, un chargement, une erreur, un avis.
    const suivre = new MutationObserver(garder);
    suivre.observe(zone, { childList: true, subtree: true });
    return () => {
      suivre.disconnect();
      poser(inertes, [], "inert", "");
      poser(cadres, [], "tabindex", "-1");
    };
  }, [fiche, voile, sousEnTete]);

  // La pastille du clone et, au téléphone, le retour vers la liste passent au-dessus du voile : un clic, ou Entrée, y referme la
  // fiche comme lui. Pendant la fermeture, une pastille ne fait plus rien : son clic couperait l'animation.
  const fermerAJour = useRef(fermer);
  useEffect(() => {
    fermerAJour.current = fermer;
  });
  useEffect(() => {
    const zone = fiche.current?.closest("[data-zone-ecran]");
    if (!zone) return;
    const prendre = (e: MouseEvent) => {
      const vise = e.target instanceof Element ? e.target.closest(enSortie.current ? "[data-pastille-clone], [data-pastille-agent]" : EN_TETE) : null;
      if (!vise || !zone.contains(vise)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.type === "click") fermerAJour.current();
    };
    // Sur le document : un écouteur de clic posé sur l'écran le rendrait cliquable tout entier, avec l'éclair gris de Safari.
    document.addEventListener("mousedown", prendre, true);
    document.addEventListener("click", prendre, true);
    return () => {
      document.removeEventListener("mousedown", prendre, true);
      document.removeEventListener("click", prendre, true);
    };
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
