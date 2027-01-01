"use client";

import { TC } from "@/lib/textes-clone";
import { Bouton, Ecran, Pied } from "../onboarding/coquille";

const P = TC.premiersPas.presentation;

/**
 * La présentation du clone, premier écran après l'inscription : ce qu'il est, avant la première question, en trois phrases
 * (docs/clones-et-agents.md). Aucune réponse. `bulle` : Nilo les dit, la carte a sa pointe vers lui ; la mascotte déjà choisie ne
 * dirait pas « il » d'elle-même.
 */
export function Presentation({ bulle, commencer }: { bulle: boolean; commencer?: () => void }) {
  return (
    <Ecran
      titre={P.titre}
      pied={
        <Pied>
          <Bouton onClick={commencer}>{P.commencer}</Bouton>
        </Pied>
      }
    >
      <div className={`ob-presentation${bulle ? " ob-bulle" : ""}`}>
        {P.phrases.map((phrase) => (
          <p key={phrase}>{phrase}</p>
        ))}
      </div>
    </Ecran>
  );
}
