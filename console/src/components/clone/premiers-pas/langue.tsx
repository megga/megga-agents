"use client";

import { useEffect, useRef, useState } from "react";
import { IconeClone } from "@/components/clone/icones";
import { TC } from "@/lib/textes-clone";
import { CODES_LANGUES, retenirLangue } from "./langues";

/**
 * Le bouton de langue de l'en-tête de l'onboarding (la toile, Outils : .o-outils, .o-bt, .o-langues, .o-l) : le globe, et la
 * liste des langues sous lui, qui défile dedans. À l'ouverture, le focus va sur la première langue ; les flèches passent de
 * l'une à l'autre. Un clic ou le focus hors de la pièce, ou Échap, la ferme. Choisir une langue la retient dans le cookie
 * « langue » (langues.ts) et pose `<html lang>` ; aucun texte n'est encore traduit.
 */
export function Langue() {
  const [ouvert, setOuvert] = useState(false);
  // La langue retenue : celle que le script de démarrage a posée sur <html> depuis le cookie.
  const [choisie, setChoisie] = useState<string | null>(null);
  const piece = useRef<HTMLDivElement>(null);
  const bouton = useRef<HTMLButtonElement>(null);
  const liste = useRef<HTMLDivElement>(null);

  const options = () => Array.from(liste.current?.querySelectorAll<HTMLButtonElement>("[role=option]") ?? []);

  useEffect(() => {
    if (!ouvert) return;
    options()[0]?.focus();
    const dehors = (e: PointerEvent) => {
      if (!piece.current?.contains(e.target as Node)) setOuvert(false);
    };
    document.addEventListener("pointerdown", dehors);
    return () => document.removeEventListener("pointerdown", dehors);
  }, [ouvert]);

  const choisir = (nom: string) => {
    setChoisie(retenirLangue(CODES_LANGUES[nom]));
    fermer();
  };

  const fermer = () => {
    setOuvert(false);
    bouton.current?.focus();
  };

  const clavier = (e: React.KeyboardEvent) => {
    if (!ouvert) return;
    if (e.key === "Escape") {
      e.stopPropagation();
      fermer();
      return;
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const o = options();
    const i = o.indexOf(document.activeElement as HTMLButtonElement);
    const pas = e.key === "ArrowDown" ? 1 : -1;
    o[(i + pas + o.length) % o.length]?.focus();
  };

  return (
    <div
      ref={piece}
      onKeyDown={clavier}
      onBlur={(e) => {
        if (ouvert && !piece.current?.contains(e.relatedTarget as Node | null)) setOuvert(false);
      }}
      className="relative ml-auto flex items-center gap-1"
    >
      <button
        ref={bouton}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={ouvert}
        aria-label={TC.premiersPas.langue}
        onClick={() => {
          setChoisie(document.documentElement.lang);
          setOuvert((o) => !o);
        }}
        className="grid size-9 flex-none cursor-pointer place-items-center rounded-full p-0 text-ink [transition:background-color_.2s,transform_.3s_cubic-bezier(.34,1.56,.64,1)] outline-none hover:bg-champ focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-current active:scale-90 aria-expanded:bg-champ"
      >
        <IconeClone nom="langue" className="size-[18px]" />
      </button>
      {ouvert && (
        <div
          ref={liste}
          role="listbox"
          aria-label={TC.premiersPas.langue}
          className="absolute top-[calc(100%+8px)] -right-1 z-20 flex max-h-[210px] w-[156px] flex-col gap-px overflow-y-auto rounded-[12px] bg-popover p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {TC.premiersPas.langues.map((nom) => (
            <button
              key={nom}
              type="button"
              role="option"
              aria-selected={CODES_LANGUES[nom] === choisie}
              tabIndex={-1}
              onClick={() => choisir(nom)}
              className="flex h-7 flex-none cursor-pointer items-center rounded-[7px] border-0 bg-transparent px-2.5 text-left text-[13px] font-normal whitespace-nowrap text-ink outline-none hover:bg-hover focus-visible:bg-hover"
            >
              <span lang={CODES_LANGUES[nom]} dir="auto">
                {nom}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
