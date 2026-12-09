"use client";

import { useEffect, useRef, useState } from "react";
import { R_CARTE, R_LIGNE, R_PETIT, R_TXT, R_VAL } from "@/components/clone/styles";
import { LIENS_LEGAUX } from "@/lib/liens-legaux";
import { TC } from "@/lib/textes-clone";

// Réglages, Aide, comme la toile : une ligne par geste, son nom à gauche, son petit bouton à droite. Les textes légaux vivent
// sur le site (lot 1 de l'audit) : « Lire » les ouvre sur megga.ai, dans un nouvel onglet, avec le signe de sortie de la toile.

/** Le signe d'un lien qui quitte le logiciel (la toile, Reglages, .ar-ext) : le carré et sa flèche qui en sort. */
function Externe() {
  return (
    <svg width="14" height="14" viewBox="-64 -64 640 640" aria-hidden="true" className="-mr-0.5 flex-none">
      <path
        fill="currentColor"
        d="M320 0c-17.7 0-32 14.3-32 32s14.3 32 32 32h82.7L201.4 265.4c-12.5 12.5-12.5 32.8 0 45.3s32.8 12.5 45.3 0L448 109.3V192c0 17.7 14.3 32 32 32s32-14.3 32-32V32c0-17.7-14.3-32-32-32zM80 32C35.8 32 0 67.8 0 112v320c0 44.2 35.8 80 80 80h320c44.2 0 80-35.8 80-80V320c0-17.7-14.3-32-32-32s-32 14.3-32 32v112c0 8.8-7.2 16-16 16H80c-8.8 0-16-7.2-16-16V112c0-8.8 7.2-16 16-16h112c17.7 0 32-14.3 32-32s-14.3-32-32-32z"
      />
    </svg>
  );
}

function Ligne({ texte, valeur, children }: { texte: string; valeur?: string; children: React.ReactNode }) {
  return (
    <div className={R_LIGNE}>
      <span className={R_TXT}>
        {texte}
        {valeur && <span className={`${R_VAL} select-all`}>{valeur}</span>}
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
        <section className={R_CARTE} data-testid="aide-ecrire">
          <Ligne texte={TC.aideEcrireAMegga}>
            <a href={`mailto:${contact}`} className={R_PETIT}>
              {TC.aideEcrire}
            </a>
          </Ligne>
        </section>
      )}
      <section className={R_CARTE} data-testid="aide-support">
        <Ligne texte={TC.identifiantSupport} valeur={identifiant}>
          <button type="button" className={R_PETIT} onClick={() => void copier()}>
            {copie ? TC.copie : TC.copier}
          </button>
          <span role="status" className="sr-only">{copie ? TC.copie : ""}</span>
        </Ligne>
      </section>
      <section className={R_CARTE} data-testid="aide-textes">
        {(
          [
            [TC.conditionsUtilisation, LIENS_LEGAUX.conditions],
            [TC.politiqueConfidentialite, LIENS_LEGAUX.confidentialite],
          ] as const
        ).map(([texte, href]) => (
          <Ligne key={href} texte={texte}>
            <a href={href} target="_blank" rel="noopener noreferrer" className={R_PETIT} aria-label={`${TC.lire}, ${texte}`}>
              {TC.lire}
              <Externe />
            </a>
          </Ligne>
        ))}
      </section>
    </>
  );
}
