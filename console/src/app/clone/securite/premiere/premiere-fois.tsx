"use client";

import { Ecran, LienDiscret, Pied } from "@/components/clone/onboarding/coquille";
import { TC } from "@/lib/textes-clone";
import { Panne, Rang } from "./rang";

/**
 * « Sécurisez votre compte » : la clé d'accès d'abord, ou l'application. `gauche` : les sorties d'un clone ouvert depuis le
 * compte d'une entreprise, où l'étape est obligatoire ; `passer` : pour les autres. `note` : un code de parrainage non reconnu.
 */
export function PremiereFois({ attente, occupe, erreur, note = false, gauche, passer, cle, application }: {
  /** La clé d'accès est demandée. */
  attente: boolean;
  occupe: boolean;
  erreur: string | null;
  note?: boolean;
  gauche?: React.ReactNode;
  passer?: () => void;
  cle: () => void;
  application: () => void;
}) {
  return (
    <Ecran titre={TC.premiereTitre} pied={<Pied gauche={gauche} passer={passer && <LienDiscret onClick={passer}>{TC.passer}</LienDiscret>} />}>
      {note && (
        <p role="status" className="ob-lib">
          {TC.parrainageIgnore}
        </p>
      )}
      <div className="sc-rangs">
        <Rang icone="cle" recommande attente={attente} occupe={occupe} agir={cle}>
          {TC.premiereCle}
        </Rang>
        <Rang icone="mobile" occupe={occupe} agir={application}>
          {TC.premiereAppli}
        </Rang>
      </div>
      <Panne texte={erreur} />
    </Ecran>
  );
}
