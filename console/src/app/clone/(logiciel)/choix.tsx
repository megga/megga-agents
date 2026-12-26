"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import { IconeClone } from "@/components/clone/icones";
import { PASTILLE } from "@/components/clone/styles";
import type { CarteChoix } from "@/lib/clone-choix";
import { TC } from "@/lib/textes-clone";

// La question à choix du clone, ou d'un agent, dans sa bulle : la question, puis ses options, chacune un bouton. Un choix part au
// clic (la règle des choix du logiciel), à la souris comme au clavier (Tab, puis Entrée ou Espace). Répondue, l'option choisie
// porte la coche et les autres pâlissent ; échue, ou remplacée par un message écrit à la place, la question se dit fermée et rien
// ne se choisit plus. La carte a l'aplat et les mesures de celle d'une routine (routine.tsx), sans leur largeur minimale : une
// question courte garde une carte courte.

const OPTION = "flex min-h-11 w-full items-center gap-2.5 rounded-[10px] border-0 px-3 py-2 text-left text-[14px] leading-5 text-c-texte [overflow-wrap:anywhere]";
const FOND = "bg-[color-mix(in_srgb,var(--c-texte)_7%,var(--c-pastille-pleine))]";

/**
 * choisir : envoie l'option (dès 1) et rend le souci à dire, ou null quand la carte a changé (répondue, ou fermée). occupe : un
 * message part ou attend sa réponse, la question se ferme avec lui. rendreFocus : les boutons s'en vont avec le focus du clavier.
 */
export function CarteQuestion({ carte, choisir, occupe, rendreFocus }: { carte: CarteChoix; choisir: (option: number) => Promise<string | null>; occupe: boolean; rendreFocus: () => void }) {
  const [envoi, setEnvoi] = useState<number | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const enVol = useRef(false);
  const titre = useId();
  const attend = carte.etat === "attend";
  // Répondu au clavier : les boutons partent avec la réponse, et le focus ne retombe pas au début de la page.
  const auClavier = useRef(false);
  useLayoutEffect(() => {
    if (attend || !auClavier.current) return;
    auClavier.current = false;
    if (!document.activeElement || document.activeElement === document.body) rendreFocus();
  }, [attend, rendreFocus]);

  async function prendre(n: number) {
    if (enVol.current || occupe) return;
    enVol.current = true;
    auClavier.current = !!document.activeElement?.matches(":focus-visible");
    setEnvoi(n);
    setErreur(null);
    const souci = await choisir(n);
    enVol.current = false;
    setEnvoi(null);
    setErreur(souci);
  }

  const etat = attend ? null : carte.etat === "choisie" ? TC.choix.repondu : TC.choix.fermee;
  return (
    <div
      className={`-mx-2.5 mt-2 -mb-1 first:-mt-1 box-border flex max-w-[calc(100%+20px)] min-w-[240px] flex-col gap-2 @max-[700px]:w-[calc(100%+20px)] @max-[700px]:min-w-0 rounded-[16px] ${PASTILLE} p-2.5 text-c-texte`}
      data-testid={`choix-${carte.tache}-${carte.rang}`}
      data-etat={carte.etat}
      {...(carte.question ? { role: "group", "aria-labelledby": titre } : {})}
    >
      {carte.question && (
        <p id={titre} className="m-0 px-1 pt-0.5 text-[14.5px] leading-[21px] font-medium whitespace-pre-wrap [overflow-wrap:anywhere]">
          {carte.question}
        </p>
      )}
      {carte.options.length > 0 && (
        <div className="flex flex-col gap-1">
          {carte.options.map((o, i) => {
            const n = i + 1;
            const prise = carte.etat === "choisie" && carte.choisie === n;
            return attend ? (
              <button
                key={n}
                type="button"
                aria-disabled={occupe || envoi !== null}
                onClick={() => void prendre(n)}
                className={`${OPTION} ${FOND} cursor-pointer transition-colors duration-200 hover:bg-c-trait aria-disabled:cursor-default ${envoi !== null && envoi !== n ? "opacity-50" : ""} motion-reduce:transition-none`}
              >
                <span className="min-w-0 flex-1">{o}</span>
              </button>
            ) : (
              <div key={n} className={`${OPTION} ${prise ? `${FOND} font-medium` : "opacity-50"}`}>
                <span className="min-w-0 flex-1">
                  {prise && <span className="sr-only">{TC.choix.votreChoix}</span>}
                  {o}
                </span>
                {prise && <IconeClone nom="valide" className="size-4 flex-none text-c-texte" />}
              </div>
            );
          })}
        </div>
      )}
      <p role="status" className={etat || erreur ? "m-0 px-1 pb-0.5 text-[13px] leading-[19px] text-c-texte-2" : "sr-only"}>
        {erreur ? <span className="text-marque">{erreur}</span> : etat}
      </p>
    </div>
  );
}
