"use client";

import { useEffect, useRef, useState } from "react";
import { IconeClone } from "@/components/clone/icones";
import { TC } from "@/lib/textes-clone";

/**
 * Le bouton de langue de l'en-tête de l'onboarding (la toile, Outils : .o-outils, .o-bt, .o-langues, .o-l) : le globe, et la
 * liste des langues sous lui, qui défile dedans. Un clic hors de la pièce ou Échap la ferme. Choisir une langue ferme la liste,
 * comme la toile : aucune langue n'est encore servie par la console ni par le clone.
 */
export function Langue() {
  const [ouvert, setOuvert] = useState(false);
  const piece = useRef<HTMLDivElement>(null);
  const bouton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!ouvert) return;
    const dehors = (e: PointerEvent) => {
      if (!piece.current?.contains(e.target as Node)) setOuvert(false);
    };
    const echap = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOuvert(false);
        bouton.current?.focus();
      }
    };
    document.addEventListener("pointerdown", dehors);
    document.addEventListener("keydown", echap);
    return () => {
      document.removeEventListener("pointerdown", dehors);
      document.removeEventListener("keydown", echap);
    };
  }, [ouvert]);

  return (
    <div ref={piece} className="relative ml-auto flex items-center gap-1">
      <button
        ref={bouton}
        type="button"
        aria-haspopup="true"
        aria-expanded={ouvert}
        aria-label={TC.premiersPas.langue}
        onClick={() => setOuvert((o) => !o)}
        className="grid size-9 flex-none cursor-pointer place-items-center rounded-full p-0 text-ink transition-[background-color,transform] duration-200 ease-[cubic-bezier(.34,1.56,.64,1)] outline-none hover:bg-champ focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-current active:scale-90 aria-expanded:bg-champ"
      >
        <IconeClone nom="langue" className="size-[18px]" />
      </button>
      {ouvert && (
        <div
          aria-label={TC.premiersPas.langue}
          className="absolute top-[calc(100%+8px)] -right-1 z-20 flex max-h-[210px] w-[148px] flex-col gap-px overflow-y-auto rounded-[12px] bg-popover p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {TC.premiersPas.langues.map((nom) => (
            <button
              key={nom}
              type="button"
              onClick={() => setOuvert(false)}
              className="flex h-7 flex-none cursor-pointer items-center rounded-[7px] border-0 bg-transparent px-2.5 text-left text-[13px] font-normal whitespace-nowrap text-ink outline-none hover:bg-hover focus-visible:bg-hover"
            >
              {nom}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
