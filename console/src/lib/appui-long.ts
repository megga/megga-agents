// L'appui long qui confirme (Julien, 23.12.2026) : « J'ai noté mes codes » se tient 3 secondes, à la souris, au doigt ou au
// clavier, et la suite part d'elle-même, une seule fois. Relâché avant, sorti du bouton, le focus perdu ou la page cachée : rien.
// Un lecteur d'écran ou une commande vocale ne peut pas tenir : son clic pose la question de confirmation à la place.
// Le bouton : components/ui/appui-long.tsx ; son dessin suit data-appui (app/appui.css).

export const DUREE_APPUI = 3000;

export type Gestes = {
  /** Le bouton répond (ni éteint, ni occupé). */
  pret: boolean;
  /** L'appui tenu jusqu'au bout. */
  faire: () => void;
  /** Un clic qui ne peut pas être tenu. */
  demander: () => void;
};

const TOUCHES = [" ", "Enter"];

/** Firefox dit 0 pour un clic venu d'une aide technique. */
const sansAppareil = (e: MouseEvent) => e.isTrusted && (e as { mozInputSource?: number }).mozInputSource === 0;
/** L'appui simulé d'un lecteur d'écran : un contact sans taille (iOS, NVDA), ou une souris sans pression (Android). */
const appuiSimule = (e: PointerEvent) =>
  sansAppareil(e) || (e.width === 0 && e.height === 0) || (e.width === 1 && e.height === 1 && e.pressure === 0 && e.detail === 0 && e.pointerType === "mouse");
/** Le clic simulé : aucun clic compté, aucun appareil. */
const clicSimule = (e: MouseEvent) => sansAppareil(e) || (e.detail === 0 && !(e as PointerEvent).pointerType);

/** Une touche encore tenue après la suite ne presse pas le bouton qui prend le focus. */
function oublierTouche(touche: string) {
  const avant = { capture: true };
  const avaler = (e: KeyboardEvent) => {
    if (e.key !== touche) return;
    if (e.type === "keyup" || !e.repeat) {
      window.removeEventListener("keydown", avaler, avant);
      window.removeEventListener("keyup", avaler, avant);
      if (e.type === "keydown") return;
    }
    e.preventDefault();
    e.stopPropagation();
  };
  window.addEventListener("keydown", avaler, avant);
  window.addEventListener("keyup", avaler, avant);
}

/** Branche la conduite sur un bouton ; `gestes` est relu à chaque fois. Rend de quoi la débrancher. */
export function brancherAppui(bouton: HTMLElement, gestes: () => Gestes): () => void {
  const fin = new AbortController();
  /** L'appui en cours : le pointeur ou la touche qui le tient. */
  let tenu: number | string | null = null;
  let minuterie: ReturnType<typeof setTimeout> | undefined;
  let fait = false;
  let simule = false;

  const arreter = () => {
    if (tenu === null) return;
    clearTimeout(minuterie);
    tenu = null;
    delete bouton.dataset.appui;
  };
  const commencer = (source: number | string) => {
    if (tenu !== null || fait || !gestes().pret) return;
    tenu = source;
    // Repartir de zéro, même quand l'appui d'avant se vide encore : le dessin vide est posé avant de se remplir.
    bouton.dataset.appui = "vide";
    void bouton.offsetWidth;
    bouton.dataset.appui = "plein";
    minuterie = setTimeout(() => {
      if (!gestes().pret) return arreter();
      tenu = null;
      fait = true;
      bouton.dataset.appui = "fait";
      if (typeof source === "string") oublierTouche(source);
      gestes().faire();
    }, DUREE_APPUI);
  };
  const lacher = (source: number | string) => source === tenu && arreter();

  const ecouter = <K extends keyof HTMLElementEventMap>(nom: K, f: (e: HTMLElementEventMap[K]) => void) => bouton.addEventListener(nom, f, { signal: fin.signal });
  ecouter("pointerdown", (e) => {
    simule = appuiSimule(e);
    if (simule || !e.isPrimary || e.button !== 0 || e.ctrlKey) return;
    commencer(e.pointerId);
  });
  // Au doigt, le bouton garde le pointeur, et pointerleave ne vient qu'au relâchement : la sortie se mesure.
  ecouter("pointermove", (e) => {
    if (e.pointerId !== tenu) return;
    const r = bouton.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) arreter();
  });
  for (const nom of ["pointerup", "pointercancel", "pointerleave"] as const) ecouter(nom, (e) => lacher(e.pointerId));
  ecouter("keydown", (e) => {
    if (!TOUCHES.includes(e.key) || e.ctrlKey || e.metaKey || e.altKey) return;
    // Jamais le clic du navigateur : une touche brève ne fait rien.
    e.preventDefault();
    if (!e.repeat) commencer(e.key);
  });
  ecouter("keyup", (e) => {
    if (!TOUCHES.includes(e.key)) return;
    e.preventDefault();
    lacher(e.key);
  });
  ecouter("blur", arreter);
  ecouter("contextmenu", (e) => e.preventDefault());
  ecouter("click", (e) => {
    e.preventDefault();
    const seul = simule || clicSimule(e);
    simule = false;
    if (seul && !fait && gestes().pret) {
      arreter();
      gestes().demander();
    }
  });
  window.addEventListener("blur", arreter, { signal: fin.signal });
  document.addEventListener("visibilitychange", () => document.hidden && arreter(), { signal: fin.signal });

  return () => {
    arreter();
    fin.abort();
  };
}
