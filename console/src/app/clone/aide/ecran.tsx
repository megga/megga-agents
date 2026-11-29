"use client";

import { useEffect, useRef, useState } from "react";
import { cadre } from "@/components/admin/formulaire";
import { TC } from "@/lib/textes-clone";
import { CONTOUR } from "../gestes";

// L'écran Aide, comme la toile : une ligne par geste, son nom à gauche, le bouton à droite.

function Ligne({ texte, valeur, children }: { texte: string; valeur?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <span className="flex min-w-0 flex-col gap-0.5">
        <b className="text-[14.5px] font-bold">{texte}</b>
        {valeur && <span className="font-mono text-[14px] tracking-wide text-muted-ink select-all">{valeur}</span>}
      </span>
      {children}
    </div>
  );
}

export function EcranAide({ identifiant, contact }: { identifiant: string; contact: string | null }) {
  const [copie, setCopie] = useState(false);
  const minuteur = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (minuteur.current && clearTimeout(minuteur.current)), []);

  async function copier() {
    if (!(await navigator.clipboard.writeText(identifiant).then(() => true, () => false))) return;
    setCopie(true);
    if (minuteur.current) clearTimeout(minuteur.current);
    minuteur.current = setTimeout(() => setCopie(false), 1500);
  }

  return (
    <>
      {contact && (
        <section className={cadre} data-testid="aide-ecrire">
          <Ligne texte={TC.aideEcrireAMegga}>
            <a href={`mailto:${contact}`} className={CONTOUR + " inline-flex items-center"}>
              {TC.aideEcrire}
            </a>
          </Ligne>
        </section>
      )}
      <section className={cadre} data-testid="aide-support">
        <Ligne texte={TC.identifiantSupport} valeur={identifiant}>
          <button type="button" className={CONTOUR} onClick={() => void copier()}>
            {copie ? TC.copie : TC.copier}
          </button>
          <span role="status" className="sr-only">{copie ? TC.copie : ""}</span>
        </Ligne>
      </section>
    </>
  );
}
