"use client";

import { Bouton, Ecran, LienDiscret, Pied, titreLie } from "@/components/clone/onboarding/coquille";
import { AppuiLong } from "@/components/ui/appui-long";
import { TC } from "@/lib/textes-clone";
import { lier, Question } from "./question";
import { Panne } from "./rang";

const PLACES = Array.from({ length: 10 }, (_, i) => i);

/**
 * Les codes de secours à noter avant d'entrer dans le clone : après l'application, ou la première clé d'accès d'un clone
 * ouvert depuis le compte d'une entreprise. Attendus, leurs dix places sont déjà là ; refusés, ou la preuve annulée,
 * « Continuer » les redemande. Notés : le bouton se tient, et la suite part ; un clic qui ne peut pas être tenu mène à la
 * question. `occupe` : la page s'en va, les codes déjà oubliés.
 */
export function Codes({ codes, enRoute, erreur, gauche, occupe, redemander, noter, demander }: { codes: readonly string[] | null; enRoute: boolean; erreur: string | null; gauche?: React.ReactNode; occupe: boolean; redemander: () => void; noter: () => void; demander: () => void }) {
  const panne = !codes && !enRoute && !occupe;
  const eteint = !codes && !occupe;
  return (
    <Ecran
      titre={titreLie(TC.codesSecours)}
      pied={
        <Pied gauche={panne && gauche}>
          {panne ? (
            <Bouton onClick={redemander}>{TC.continuer}</Bouton>
          ) : (
            <AppuiLong eteint={eteint} occupe={occupe} faire={noter} demander={demander} className={`ob-btn${eteint ? " ob-off" : ""}`}>
              {TC.codesNotes}
            </AppuiLong>
          )}
        </Pied>
      }
    >
      {panne ? (
        <Panne texte={erreur} />
      ) : (
        <ul className="sc-codes" aria-busy={!codes || undefined}>
          {(codes ?? PLACES).map((c) => (
            <li key={c}>{codes ? c : null}</li>
          ))}
        </ul>
      )}
    </Ecran>
  );
}

/** « Avez-vous noté vos codes de secours ? » : pour un clic qui ne peut pas être tenu ; le dernier moment où ils se revoient ici. */
export const CodesNotes = ({ occupe, annuler, partir }: { occupe: boolean; annuler: () => void; partir: () => void }) => (
  <Question
    titre={lier(TC.codesNotesConfirmer)}
    envoyer={() => !occupe && partir()}
    pied={
      <Pied gauche={<LienDiscret disabled={occupe} onClick={annuler}>{TC.annuler}</LienDiscret>}>
        <Bouton type="submit" occupe={occupe}>
          {TC.codesNotes}
        </Bouton>
      </Pied>
    }
  />
);
