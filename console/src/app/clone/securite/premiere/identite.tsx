"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Bouton, Ecran, LienDiscret, Pied } from "@/components/clone/onboarding/coquille";
import { usePreuve } from "@/components/compte/preuve";
import { TS } from "@/lib/admin/textes-securite";
import { type Facteurs, masquerAdresse } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";
import { Panne, Rang } from "./rang";

/**
 * « Confirmez votre identité » dans la carte, avec la logique de la fenêtre (components/compte/preuve.tsx) : les moyens du
 * compte, le code de l'application, un code de secours, ou, sans clé ni application, un code reçu par e-mail. Chaque temps a son
 * adresse, donc son écran. `secours` à false : au plancher (la suppression). `reussie` : la suite, l'écran reste pris
 * jusqu'à elle ; `encoreLa` y dit si la personne n'a pas quitté cet écran pendant la vérification.
 */
export function Identite({ temps, facteurs, secours = true, gauche, vers, reussie }: {
  temps: "choix" | "appli" | "secours" | "mail";
  facteurs: Facteurs;
  secours?: boolean;
  gauche?: React.ReactNode;
  /** L'adresse d'un code. */
  vers?: (temps: "appli" | "secours") => void;
  reussie: (encoreLa: () => boolean) => Promise<void>;
}) {
  const la = useRef(true);
  useEffect(() => {
    la.current = true;
    return () => {
      la.current = false;
    };
  }, []);
  const [verifie, setVerifie] = useState(false);
  const [suite, setSuite] = useState(false);
  const occupe = verifie || suite;
  const id = useId();
  const { methodes, etape, code, setCode, raison, setRaison, erreur, envoi, envoiEnRoute, champ, liste, envoyerCode, avecCle, valider } = usePreuve({
    facteurs,
    secoursPermis: secours,
    parCourriel: temps === "mail",
    occupe,
    setOccupe: setVerifie,
    premiere: temps,
    secousse: false,
    reussie: async () => {
      setSuite(true);
      try {
        await reussie(() => la.current);
      } finally {
        setSuite(false);
      }
    },
  });

  if (temps === "choix")
    return (
      <Ecran titre={TS.preuveTitre} pied={<Pied gauche={gauche} />}>
        <div ref={liste} className="sc-rangs">
          {methodes.includes("cle") && (
            <Rang icone="cle" attente={etape === "cle"} occupe={occupe} agir={() => void avecCle()}>
              {TS.cleSansNom}
            </Rang>
          )}
          {methodes.includes("appli") && (
            <Rang icone="mobile" occupe={occupe} agir={() => vers?.("appli")}>
              {TS.methodeAppli}
            </Rang>
          )}
          {methodes.includes("secours") && (
            <Rang icone="page" occupe={occupe} agir={() => vers?.("secours")}>
              {TS.codeSecoursChamp}
            </Rang>
          )}
        </div>
        <Panne texte={erreur} />
      </Ecran>
    );

  const mail = temps === "mail";
  const phrase = raison ?? erreur;
  return (
    <Ecran
      titre={TS.preuveTitre}
      focus="preuve-code"
      envoyer={valider}
      pied={
        <Pied
          renvoi={mail}
          gauche={gauche}
          passer={
            mail && (
              <LienDiscret disabled={envoiEnRoute || occupe} onClick={() => void envoyerCode("renvoi")}>
                {TC.renvoyer}
              </LienDiscret>
            )
          }
        >
          <Bouton type="submit" occupe={occupe}>
            {TC.valider}
          </Bouton>
        </Pied>
      }
    >
      {mail && (
        <p id={`${id}-envoye`} role="status" className="ob-lib sc-envoye">
          {envoi && (
            <>
              {envoi.renvoye ? TC.nouveauCodeEnvoyeA : TC.codeEnvoyeA} <span className="sc-encre">{masquerAdresse(envoi.courriel)}</span>
            </>
          )}
        </p>
      )}
      <div className="ob-ch">
        <label htmlFor="preuve-code" className="ob-lib">
          {mail ? TS.codeRecu : temps === "appli" ? TS.sousAppli : TS.codeSecoursChamp}
        </label>
        <input
          ref={champ}
          id="preuve-code"
          required
          inputMode={temps === "secours" ? "text" : "numeric"}
          autoComplete={temps === "secours" ? "off" : "one-time-code"}
          // Un code de secours distingue majuscules et minuscules : ni majuscule ni correction du téléphone.
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          maxLength={temps === "secours" ? 20 : 14}
          value={code}
          onChange={(e) => {
            setCode(e.target.value);
            setRaison(null);
          }}
          aria-invalid={raison !== null || undefined}
          aria-describedby={[mail && `${id}-envoye`, phrase && `${id}-err`].filter(Boolean).join(" ") || undefined}
          className={`ob-in ob-code${raison !== null ? " ob-err" : ""}`}
        />
        {phrase && (
          <p id={`${id}-err`} role="alert" className="ob-msg-err">
            {phrase}
          </p>
        )}
      </div>
    </Ecran>
  );
}
