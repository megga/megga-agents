"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { type LigneMenu, placer, sansTraitsVides } from "@/lib/clone-menu";
import { IconeClone } from "./icones";

// Le menu du clic droit, comme la toile le pose sur un message (Main : .menu-ctx, ouvrirMenu, placerMenu, toucheMenu, appui) ;
// décision de Julien du 13.12.2026 (issue 457) : le même menu pour le Rail, Main, le Journal et À valider. Il s'ouvre au point
// du clic, retourné vers la gauche ou le haut s'il déborde, toujours dans l'écran ; au clavier, sur sa première ligne. Les
// flèches, Début et Fin s'y promènent, une lettre va à la ligne qui commence par elle ; Échap et Tab le ferment et rendent le
// focus. Un clic ailleurs, la molette, la fenêtre qui change de taille ou perd le focus le ferment aussi. Au téléphone, l'appui
// long l'ouvre (480 ms sans bouger, au doigt ou au stylet), et le clic qui suit le lâcher ne compte pas, sauf si rien ne s'est
// ouvert (rien à offrir à cet instant).

/** Ce qui ouvre le menu : un clic droit, ou l'appui long (de genre « appui »), avec l'élément qui l'a demandé. */
export type Ouverture = { type: string; clientX: number; clientY: number; currentTarget: Element | null; preventDefault?: () => void; stopPropagation?: () => void };

/** Ce que le clic droit ou l'appui long sur une ligne demande : l'ouvrir, ou l'ouvrir à l'appui long. */
export type MenuLigne = { onContextMenu: (e: React.MouseEvent<HTMLElement>) => void; onPointerDown: (e: React.PointerEvent<HTMLElement>) => void };

/**
 * Au téléphone, l'appui long sur une ligne qui a un menu ne sélectionne plus son texte et n'ouvre plus le menu du système (la
 * toile, app.css : `.fait-ligne` et `.valider .ligne` sous 700 px) ; posé avec le menu seulement, jamais avant.
 */
export const SANS_MENU_SYSTEME_TEL = "@max-[700px]:select-none @max-[700px]:[-webkit-touch-callout:none]";

type Ouvert = { n: number; x: number; y: number; titre: string; lignes: LigneMenu[]; clavier: boolean };

/** Le menu d'un écran : `ouvrir` au clic droit, `appui` sur le pointeur posé (l'appui long), et `menu`, à monter dans l'écran. */
export function useMenuContexte() {
  const [ouvert, setOuvert] = useState<Ouvert | null>(null);
  const [pret, setPret] = useState(0);
  const panneau = useRef<HTMLDivElement>(null);
  const rang = useRef(0);
  const de = useRef<Element | null>(null);
  // Ce qui avait le focus avant l'ouverture (la saisie, souvent) : il lui revient à la fermeture.
  const avant = useRef<Element | null>(null);
  const dernierPointeur = useRef(0);
  const apresAppui = useRef(0);
  const appuiEnCours = useRef<{ t: ReturnType<typeof setTimeout>; bouge: (e: PointerEvent) => void; fin: () => void } | null>(null);
  // Le garde du clic qui suit le lâcher d'un appui long : retiré aussi si l'écran s'en va avant le lâcher.
  const garde = useRef<((e: Event) => void) | null>(null);

  // Le dernier pointeur posé : un menu ouvert juste après vient de la souris ou du doigt, pas du clavier (la toile).
  useEffect(() => {
    const suivre = () => {
      dernierPointeur.current = Date.now();
    };
    window.addEventListener("pointerdown", suivre, true);
    return () => window.removeEventListener("pointerdown", suivre, true);
  }, []);

  const finAppui = useCallback(() => {
    const a = appuiEnCours.current;
    if (!a) return;
    appuiEnCours.current = null;
    clearTimeout(a.t);
    window.removeEventListener("pointermove", a.bouge, true);
    window.removeEventListener("pointerup", a.fin, true);
    window.removeEventListener("pointercancel", a.fin, true);
  }, []);

  const fermer = useCallback((rendre: boolean) => {
    const el = avant.current instanceof HTMLElement && avant.current.isConnected && avant.current !== document.body ? avant.current : de.current;
    de.current = null;
    avant.current = null;
    setOuvert(null);
    setPret(0);
    if (rendre && el instanceof HTMLElement) el.focus({ preventScroll: true });
  }, []);

  const ouvrir = useCallback(
    (e: Ouverture | React.MouseEvent<Element>, titre: string, lignes: readonly LigneMenu[]): boolean => {
      // Rien à offrir : le menu du système reste.
      const liste = sansTraitsVides(lignes);
      if (!liste.length) return false;
      e.preventDefault?.();
      e.stopPropagation?.();
      // Le clic droit que le système envoie après un appui long ne rouvre pas le menu.
      if (e.type === "contextmenu" && Date.now() - apresAppui.current < 900) return false;
      if (e.type !== "appui") finAppui();
      const el = e.currentTarget instanceof Element ? e.currentTarget : null;
      const clavier = e.type !== "appui" && Date.now() - dernierPointeur.current >= 1500;
      let x = e.clientX || 0;
      let y = e.clientY || 0;
      // Au clavier, ou sans point : sous l'élément, près de son bord gauche.
      if ((clavier || (!x && !y)) && el) {
        const r = el.getBoundingClientRect();
        x = r.left + Math.min(24, r.width / 2);
        y = r.bottom - 6;
      }
      de.current = el;
      // Pas le menu lui-même, s'il est déjà ouvert.
      if (!panneau.current?.contains(document.activeElement)) avant.current = document.activeElement;
      rang.current += 1;
      setPret(0);
      setOuvert({ n: rang.current, x, y, titre, lignes: liste, clavier });
      return true;
    },
    [finAppui],
  );

  /** L'appui long, au doigt ou au stylet : 480 ms sans bouger de plus de 8 px ouvrent le menu ; le clic qui suit ne compte pas, s'il s'est ouvert. */
  const appui = useCallback(
    (e: React.PointerEvent<Element>, ouvrirIci: (o: Ouverture) => boolean | void) => {
      if (e.button !== 0 || (e.pointerType !== "touch" && e.pointerType !== "pen")) return;
      finAppui();
      const el = e.currentTarget;
      const x0 = e.clientX;
      const y0 = e.clientY;
      let fait = false;
      const bloque = (ev: Event) => {
        ev.preventDefault();
        ev.stopPropagation();
        window.removeEventListener("click", bloque, true);
        if (garde.current === bloque) garde.current = null;
      };
      const fin = () => {
        finAppui();
        if (fait) setTimeout(() => window.removeEventListener("click", bloque, true), 80);
      };
      const bouge = (ev: PointerEvent) => {
        if (!fait && (Math.abs(ev.clientX - x0) > 8 || Math.abs(ev.clientY - y0) > 8)) finAppui();
      };
      const t = setTimeout(() => {
        fait = true;
        const avantAppui = apresAppui.current;
        apresAppui.current = Date.now();
        window.addEventListener("click", bloque, true);
        garde.current = bloque;
        // Rien d'ouvert (rien à offrir à cet instant) : le toucher reste un toucher, son clic compte.
        if (ouvrirIci({ type: "appui", clientX: x0, clientY: y0, currentTarget: el }) === false) {
          fait = false;
          apresAppui.current = avantAppui;
          window.removeEventListener("click", bloque, true);
          if (garde.current === bloque) garde.current = null;
          return;
        }
        navigator.vibrate?.(10);
      }, 480);
      appuiEnCours.current = { t, bouge, fin };
      window.addEventListener("pointermove", bouge, true);
      window.addEventListener("pointerup", fin, true);
      window.addEventListener("pointercancel", fin, true);
    },
    [finAppui],
  );

  useEffect(
    () => () => {
      finAppui();
      if (garde.current) window.removeEventListener("click", garde.current, true);
      garde.current = null;
    },
    [finAppui],
  );

  // Placé une fois mesuré ; puis le focus : sur la première ligne au clavier, sur le menu sinon.
  useLayoutEffect(() => {
    const el = panneau.current;
    if (!ouvert || !el) return;
    el.style.left = "0px";
    el.style.top = "0px";
    // Le menu est fixe : un parent transformé déplace son origine, mesurée ici (la toile).
    const o = el.getBoundingClientRect();
    const p = placer(ouvert.x - o.left, ouvert.y - o.top, el.offsetWidth, el.offsetHeight, { gauche: -o.left, haut: -o.top, droite: window.innerWidth - o.left, bas: window.innerHeight - o.top });
    el.style.left = `${p.left}px`;
    el.style.top = `${p.top}px`;
    el.style.transformOrigin = p.origine;
    setPret(ouvert.n);
  }, [ouvert]);

  useEffect(() => {
    const el = panneau.current;
    if (!ouvert || pret !== ouvert.n || !el) return;
    if (ouvert.clavier) el.querySelector("button")?.focus();
    else el.focus({ preventScroll: true });
  }, [ouvert, pret]);

  // Ouvert, il se ferme au premier geste ailleurs.
  useEffect(() => {
    if (!ouvert) return;
    const f = (ev: Event) => {
      const t = ev.target;
      if (t instanceof Element && panneau.current?.contains(t)) return;
      fermer(false);
    };
    window.addEventListener("pointerdown", f, true);
    window.addEventListener("wheel", f, { capture: true, passive: true });
    window.addEventListener("resize", f);
    window.addEventListener("blur", f);
    return () => {
      window.removeEventListener("pointerdown", f, true);
      window.removeEventListener("wheel", f, true);
      window.removeEventListener("resize", f);
      window.removeEventListener("blur", f);
    };
  }, [ouvert, fermer]);

  function toucher(e: React.KeyboardEvent<HTMLDivElement>) {
    const btns = Array.from(e.currentTarget.querySelectorAll("button"));
    const act = document.activeElement;
    const i = btns.findIndex((b) => b === act);
    const k = e.key;
    const aller = (j: number) => btns[(j + btns.length) % btns.length]?.focus();
    const stop = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    if (k === "ArrowDown") {
      stop();
      aller(i < 0 ? 0 : i + 1);
    } else if (k === "ArrowUp") {
      stop();
      aller(i < 0 ? -1 : i - 1);
    } else if (k === "Home" || k === "PageUp") {
      stop();
      aller(0);
    } else if (k === "End" || k === "PageDown") {
      stop();
      aller(-1);
    } else if (k === "Escape" || k === "Tab") {
      stop();
      fermer(true);
    } else if (k.length === 1 && k !== " " && !e.ctrlKey && !e.metaKey && !e.altKey) {
      // Sans les accents : « e » va aussi à « Écarter ».
      const plat = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
      const c = plat(k);
      for (let d = 1; d <= btns.length; d++) {
        const b = btns[(Math.max(i, -1) + d + btns.length) % btns.length];
        if (plat((b.textContent ?? "").trim()).startsWith(c)) {
          b.focus();
          break;
        }
      }
    }
  }

  const menu = ouvert ? (
    <div
      key={ouvert.n}
      ref={panneau}
      role="menu"
      aria-label={ouvert.titre}
      tabIndex={-1}
      onKeyDown={toucher}
      onContextMenu={(e) => e.preventDefault()}
      className={`menu-ctx fixed top-0 left-0 z-60 flex max-h-[calc(100%-16px)] w-[232px] flex-col gap-0.5 overflow-y-auto rounded-[16px] bg-c-flottant p-1.5 text-[14px] leading-5 font-normal shadow-[0_24px_60px_var(--c-ombre)] outline-none [scrollbar-color:var(--c-trait)_transparent] [scrollbar-width:thin] @max-[700px]:w-[248px] ${pret === ouvert.n ? "visible motion-safe:animate-[menu-ctx_.16s_cubic-bezier(.22,1,.36,1)_both]" : "invisible"}`}
    >
      {ouvert.lignes.map((l, i) =>
        "sep" in l ? (
          <hr key={i} role="separator" className="mx-3 my-1 h-(--fin) flex-none border-0 bg-c-trait" />
        ) : (
          <button
            key={i}
            type="button"
            role="menuitem"
            onClick={() => {
              // Choisie au pointeur, la ligne qui a ouvert le menu reprend le focus (sans le rendre à une saisie, qui
              // ouvrirait le clavier du téléphone) : une fenêtre ouverte par le geste le lui rendra en se fermant.
              const ligne = ouvert.clavier ? null : de.current;
              fermer(ouvert.clavier);
              if (ligne instanceof HTMLElement && ligne.isConnected) ligne.focus({ preventScroll: true });
              l.faire();
            }}
            className={`flex h-10 w-full flex-none cursor-pointer items-center gap-3 rounded-[10px] border-0 bg-transparent pr-2.5 pl-3 text-left outline-none [-webkit-tap-highlight-color:transparent] hover:bg-c-survol-menu focus-visible:bg-c-survol-menu focus-visible:outline-none @max-[700px]:h-[46px] @max-[700px]:text-[15px] ${l.rouge ? "text-c-rouge" : "text-c-texte"}`}
          >
            {l.ico && (
              <span className={l.rouge ? "text-c-rouge" : "text-c-texte-2"}>
                <IconeClone nom={l.ico} className="size-[18px]" />
              </span>
            )}
            <span className="min-w-0 flex-1 truncate">{l.lib}</span>
          </button>
        ),
      )}
    </div>
  ) : null;

  return { ouvrir, appui, menu, fermer };
}
