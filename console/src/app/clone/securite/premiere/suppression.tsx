"use client";

import { Bouton, LienDiscret, Pied, usePouce } from "@/components/clone/onboarding/coquille";
import { flechesRadio } from "@/components/clone/glisse";
import { RAISONS, type useSuppression } from "@/components/clone/suppression";
import { TC } from "@/lib/textes-clone";
import { lier, Question } from "./question";
import { Panne } from "./rang";

// Supprimer depuis l'étape de sécurité : pourquoi, la confirmation, puis l'identité (identite.tsx). La logique est celle des
// Réglages (components/clone/suppression.ts).

type Suppression = ReturnType<typeof useSuppression>;
const annulerLien = (annuler: () => void, occupe = false) => (
  <LienDiscret disabled={occupe} onClick={annuler}>
    {TC.annuler}
  </LienDiscret>
);

export function RaisonDepart({ suppression: s, cloneSeul, annuler, continuer }: { suppression: Suppression; cloneSeul: boolean; annuler: () => void; continuer: () => void }) {
  const question = cloneSeul ? TC.pourquoiSupprimerClone : TC.pourquoiPartir;
  const { zone, pouce } = usePouce(false);
  return (
    <Question
      titre={lier(question)}
      envoyer={() => s.raison && continuer()}
      pied={
        <Pied gauche={annulerLien(annuler)}>
          <Bouton type="submit" eteint={!s.raison}>
            {TC.continuer}
          </Bouton>
        </Pied>
      }
    >
      <div className="sc-liste">
        <div
          ref={zone}
          role="radiogroup"
          aria-label={question}
          className="sc-raisons"
          onKeyDown={(e) => flechesRadio(e, RAISONS.map(([id]) => id), RAISONS.findIndex(([id]) => id === s.raison), s.setRaison)}
        >
          {RAISONS.map(([id, texte]) => (
            <button key={id} type="button" role="radio" aria-checked={s.raison === id} tabIndex={id === (s.raison ?? RAISONS[0][0]) ? 0 : -1} onClick={() => s.setRaison(id)}>
              {texte}
            </button>
          ))}
        </div>
        <span ref={pouce} className="ob-pouce" aria-hidden="true" />
      </div>
      <div className="ob-ch">
        <label htmlFor="precisions" className="ob-lib">
          {TC.precisions}
        </label>
        <textarea id="precisions" maxLength={2000} value={s.precisions} onChange={(e) => s.setPrecisions(e.target.value)} className="ob-in sc-prec" />
      </div>
    </Question>
  );
}

/** `arrete` : l'essai ou l'abonnement qui s'arrête aussi. */
export function ConfirmerSuppression({ suppression: s, cloneSeul, arrete, occupe, annuler }: { suppression: Suppression; cloneSeul: boolean; arrete: string | null; occupe: boolean; annuler: () => void }) {
  return (
    <Question
      titre={lier(cloneSeul ? TC.supprimerCloneConfirmer : TC.supprimerConfirmer)}
      envoyer={() => !occupe && void s.supprimer()}
      pied={
        <Pied gauche={annulerLien(annuler, occupe)}>
          <Bouton type="submit" occupe={occupe}>
            {TC.supprimerBouton}
          </Bouton>
        </Pied>
      }
    >
      {(arrete || s.erreur) && (
        <>
          {arrete && <p className="ob-dit">{arrete}</p>}
          <Panne texte={s.erreur} />
        </>
      )}
    </Question>
  );
}
