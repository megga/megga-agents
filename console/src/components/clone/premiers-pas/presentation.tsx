"use client";

import { TC } from "@/lib/textes-clone";
import { Bouton, Ecran, Pied } from "../onboarding/coquille";

const P = TC.premiersPas.presentation;

/**
 * La présentation du clone, premier écran après l'inscription : ce qu'il est, avant la première question. Il apprend de la
 * personne, attend son accord, et confie aux agents, qui ont appris un métier (docs/clones-et-agents.md). Aucune réponse.
 */
export function Presentation({ commencer }: { commencer: () => void }) {
  return (
    <Ecran
      titre={P.titre}
      pied={
        <Pied>
          <Bouton onClick={commencer}>{P.commencer}</Bouton>
        </Pied>
      }
    >
      <dl className="ob-lignes ob-presentation">
        {P.points.map(({ nom, texte }) => (
          <div key={nom}>
            <dt>{nom}</dt>
            <dd>{texte}</dd>
          </div>
        ))}
      </dl>
    </Ecran>
  );
}
