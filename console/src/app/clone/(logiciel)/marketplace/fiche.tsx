"use client";

import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { useEffect, useRef, useState } from "react";
import { ICONES_FICHE } from "@/components/clone/icones-fiche";
import { Dialog, DialogClose, DialogOverlay, DialogPortal } from "@/components/ui/dialog";
import { auSens, type FicheMarketplace, nomFamille } from "@/lib/clone-marketplace";
import { TC } from "@/lib/textes-clone";
import { type Equipe, Geste, Icone } from "./metier";

// La fiche d'un métier (la toile, .mpl-voile et .mpl-fiche) : une fenêtre à la hauteur de son contenu sur le voile du logiciel ;
// au téléphone, une feuille posée sur la barre du bas.

const T = TC.marketplace;

/** La dernière valeur montrée, pour qu'une fenêtre ne se vide pas pendant qu'elle se referme. */
export function useDerniere<V>(valeur: V | null): V | null {
  const [derniere, setDerniere] = useState(valeur);
  if (valeur && valeur !== derniere) setDerniere(valeur);
  return valeur ?? derniere;
}

/** L'entrée de la toile : elle grandit un peu ; la feuille monte du bas. Une transition, qu'une fermeture peut interrompre. */
const ENTREE =
  "transition-[opacity,scale,translate] duration-200 ease-[cubic-bezier(.23,1,.32,1)] data-starting-style:opacity-0 motion-safe:data-starting-style:scale-[.97] motion-reduce:ease-out max-[700px]:duration-[220ms] max-[700px]:motion-safe:data-starting-style:translate-y-full max-[700px]:motion-safe:data-starting-style:scale-100 max-[700px]:motion-safe:data-starting-style:opacity-100";
const SUR_LA_BARRE = "max-[700px]:bottom-[68px]";
const TITRE = "m-0 mb-2.5 text-[13px] leading-[18px] font-medium text-c-texte-2";

export function Fiche({ f, equipe, cachee, fermer, partir, retour, children }: {
  /** Le métier montré ; null : la fiche est fermée. */
  f: FicheMarketplace | null;
  equipe: Equipe;
  /** La question de l'ajout a pris sa place. */
  cachee: boolean;
  fermer: () => void;
  /** La fermer sans toucher à l'historique : un retour en arrière annulerait la navigation qui part. */
  partir: () => void;
  /** Ce qui reprend le focus à la fermeture. */
  retour: (id: string) => HTMLElement | null;
  /** La question de l'ajout, imbriquée : elle se pose sur le voile de la fiche. */
  children: React.ReactNode;
}) {
  const fenetre = useRef<HTMLDivElement>(null);
  const montree = useDerniere(f);
  // Au téléphone, la barre du bas reste à portée sous la feuille : y aller la referme.
  useEffect(() => {
    if (!f) return;
    const clic = (e: MouseEvent) => {
      // Avec ⌘, Ctrl ou Maj, le lien s'ouvre ailleurs : la fiche reste.
      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
      if (e.target instanceof Element && e.target.closest("nav a, nav button")) partir();
    };
    document.addEventListener("click", clic);
    return () => document.removeEventListener("click", clic);
  }, [f, partir]);

  return (
    <Dialog open={!!f} onOpenChange={(o) => !o && fermer()} modal="trap-focus">
      <DialogPortal>
        {/* Sous la question, le voile couvre aussi la barre, et un clic à côté d'elle lui revient. */}
        <DialogOverlay className={cachee ? "pointer-events-none" : SUR_LA_BARRE} />
        <DialogPrimitive.Viewport
          className={`fixed inset-0 z-50 flex items-center justify-center px-4 py-12 max-[700px]:items-end max-[700px]:overflow-hidden max-[700px]:p-0 ${SUR_LA_BARRE} ${cachee ? "pointer-events-none" : ""}`}
        >
          <DialogPrimitive.Popup
            ref={fenetre}
            data-slot="dialog-content"
            initialFocus={fenetre}
            finalFocus={(geste) => {
              const ici = document.activeElement;
              // Le focus déjà parti ailleurs y reste : « Tout voir » retrouvé, « Nouvel agent », la barre du bas.
              if (ici && ici !== document.body && !fenetre.current?.contains(ici)) return false;
              const el = montree && retour(montree.id);
              // Au toucher, le champ ouvrirait le clavier ; le retour du navigateur ne dit pas son geste.
              const tactile = geste === "touch" || (!geste && matchMedia("(pointer: coarse)").matches);
              return el && !(tactile && el instanceof HTMLInputElement) ? el : false;
            }}
            className={`relative flex max-h-full w-[540px] max-w-full flex-col overflow-hidden rounded-[24px] outline-none max-[700px]:max-h-[90%] max-[700px]:w-full max-[700px]:rounded-b-none ${ENTREE} ${cachee ? "invisible" : ""}`}
          >
            {montree && (
              <>
                {/* La croix sur la rangée du bouton : à la même hauteur, même quand le nom prend deux lignes. Un écran étroit n'a pas la
                    place d'un long nom (« Approvisionnement ») entre l'icône et le bouton : il passe dessous, comme dans une carte. */}
                <div className="flex flex-none items-center gap-4 pt-6 pr-4 pl-6 max-[700px]:gap-3 max-[700px]:px-4 max-[700px]:pt-5 max-[700px]:pr-3 max-[480px]:flex-wrap">
                  <Icone id={montree.id} className="size-14 max-[700px]:size-12" />
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5 max-[480px]:order-last max-[480px]:basis-full">
                    <DialogPrimitive.Title className="m-0 text-[20px] leading-[26px] font-medium tracking-[-0.4px] text-balance text-c-texte [overflow-wrap:anywhere]">{auSens(montree.nom, "nom")}</DialogPrimitive.Title>
                    <DialogPrimitive.Description className="m-0 text-[13px] leading-[18px] text-c-texte-2">{auSens(nomFamille(montree.id))}</DialogPrimitive.Description>
                  </div>
                  <Geste f={montree} equipe={equipe} className="max-[480px]:ml-auto" />
                  <DialogClose
                    aria-label={T.fermer}
                    className="-ml-2 grid size-10 flex-none place-items-center rounded-full border-0 bg-transparent text-c-texte-2 hover:bg-c-creux hover:text-c-texte max-[700px]:-ml-1"
                  >
                    <svg width="18" height="18" viewBox="-128 -64 640 640" aria-hidden="true" className="block flex-none">
                      <path
                        fill="currentColor"
                        d="M342.6 150.6c12.5-12.5 12.5-32.8 0-45.3s-32.8-12.5-45.3 0L192 210.7L86.6 105.4c-12.5-12.5-32.8-12.5-45.3 0s-12.5 32.8 0 45.3L146.7 256L41.4 361.4c-12.5 12.5-12.5 32.8 0 45.3s32.8 12.5 45.3 0L192 301.3l105.4 105.3c12.5 12.5 32.8 12.5 45.3 0s12.5-32.8 0-45.3L237.3 256z"
                      />
                    </svg>
                  </DialogClose>
                </div>
                <div className="flex min-h-0 flex-col gap-6 overflow-y-auto overscroll-contain p-6 text-balance [scrollbar-color:var(--c-trait)_transparent] [scrollbar-width:thin] max-[700px]:px-4">
                  <section>
                    <h3 className={TITRE}>{T.fait}</h3>
                    <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
                      {montree.fait.map((a) => {
                        const ico = a.icone ? ICONES_FICHE[a.icone] : undefined;
                        return (
                          <li key={a.texte} className="flex items-start gap-3 text-[14px] leading-5 text-c-texte">
                            {ico && (
                              <svg viewBox={ico.vb} aria-hidden="true" className="block size-5 flex-none text-c-texte-2">
                                <path fill="currentColor" d={ico.d} />
                              </svg>
                            )}
                            <span>{auSens(a.texte)}</span>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                  <section>
                    <h3 className={TITRE}>{T.quand}</h3>
                    <ul className="m-0 list-none overflow-hidden rounded-[16px] bg-c-creux p-0">
                      {montree.quand.map((t) => (
                        <li key={t} className="px-4 py-3 text-[14px] leading-5 text-c-texte not-first:shadow-[inset_0_var(--fin)_0_var(--c-trait)]">
                          {auSens(t)}
                        </li>
                      ))}
                    </ul>
                  </section>
                </div>
              </>
            )}
          </DialogPrimitive.Popup>
        </DialogPrimitive.Viewport>
      </DialogPortal>
      {children}
    </Dialog>
  );
}
