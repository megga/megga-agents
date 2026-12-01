"use client";

import { useEffect, useRef, useState } from "react";
import { R_CARTE, R_LIGNE, R_PETIT, R_TXT, R_VAL } from "@/components/clone/styles";
import { LIENS_LEGAUX } from "@/lib/liens-legaux";
import { TC } from "@/lib/textes-clone";

// Réglages, Aide, comme la toile : une ligne par geste, son nom à gauche, son petit bouton à droite. Les textes légaux vivent
// sur le site (lot 1 de l'audit) : « Lire » les ouvre sur megga.ai, dans un nouvel onglet, avec la flèche fine de la toile.

/** La flèche fine d'un lien qui quitte le logiciel (la toile, .ar-ext). */
function Externe() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" className="-mr-0.5 flex-none">
      <path d="M8 16L16 8M9.5 8H16v6.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Ligne({ texte, valeur, children }: { texte: string; valeur?: string; children: React.ReactNode }) {
  return (
    <div className={R_LIGNE}>
      <span className={R_TXT}>
        {texte}
        {valeur && <span className={`${R_VAL} font-mono tracking-wide select-all`}>{valeur}</span>}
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
