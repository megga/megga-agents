"use client";

import { useId, useMemo } from "react";
import { renderSVG } from "uqr";
import { ChampMotDePasse } from "@/components/clone/champ-mot-de-passe";
import { Bouton, Ecran, LienDiscret, Pied } from "@/components/clone/onboarding/coquille";
import { cleDe } from "@/lib/cle-totp";
import { TC } from "@/lib/textes-clone";

// L'application d'authentification, en deux temps : le mot de passe (Better Auth le redemande ; un compte né de Google,
// Microsoft ou Apple n'en a pas, ce temps n'existe pas pour lui), puis le code QR et le premier code à 6 chiffres.

type Refus = { texte: string; champ: boolean } | null;
type Temps = { valeur: string; saisir: (v: string) => void; refus: Refus; occupe: boolean; envoyer: () => void; passer?: () => void };
const lienPasser = (passer?: () => void) => passer && <LienDiscret onClick={passer}>{TC.passer}</LienDiscret>;

export function MotDePasseAppli({ valeur, saisir, refus, occupe, envoyer, passer }: Temps) {
  const id = `${useId()}-err`;
  return (
    <Ecran
      titre={TC.premiereAppli}
      focus="mot-de-passe"
      envoyer={(e) => {
        e.preventDefault();
        if (valeur && !occupe) envoyer();
      }}
      pied={
        <Pied passer={lienPasser(passer)}>
          <Bouton type="submit" occupe={occupe} eteint={!valeur}>
            {TC.continuer}
          </Bouton>
        </Pied>
      }
    >
      <div className="ob-ch">
        <label htmlFor="mot-de-passe" className="ob-lib">
          {TC.confirmerMotDePasse}
        </label>
        <ChampMotDePasse
          id="mot-de-passe"
          autoComplete="current-password"
          readOnly={occupe}
          value={valeur}
          onChange={(e) => saisir(e.target.value)}
          aria-invalid={refus?.champ || undefined}
          aria-describedby={refus ? id : undefined}
          className={`ob-in${refus?.champ ? " ob-err" : ""}`}
          // La place de l'œil, à droite du champ (le cadre .ob-in fixe son propre retrait).
          style={{ paddingRight: 52 }}
        />
        {refus && (
          <p id={id} role="alert" className="ob-msg-err">
            {refus.texte}
          </p>
        )}
      </div>
    </Ecran>
  );
}

export function CodeQr({ uri, valeur, saisir, refus, occupe, envoyer, passer }: Temps & { uri: string }) {
  const id = `${useId()}-err`;
  const qr = useMemo(() => renderSVG(uri, { border: 1 }), [uri]);
  return (
    <Ecran
      titre={TC.premiereAppli}
      focus="code"
      envoyer={(e) => {
        e.preventDefault();
        if (!occupe) envoyer();
      }}
      pied={
        <Pied passer={lienPasser(passer)}>
          <Bouton type="submit" occupe={occupe}>
            {TC.verifier}
          </Bouton>
        </Pied>
      }
    >
      <div className="sc-qr">
        <div className="sc-qr-img" role="img" aria-label={TC.codeQr} dangerouslySetInnerHTML={{ __html: qr }} />
        <div className="ob-ch">
          <span className="ob-lib">{TC.cle}</span>
          <code className="sc-cle">{cleDe(uri)}</code>
        </div>
      </div>
      <div className="ob-ch">
        <label htmlFor="code" className="ob-lib">
          {TC.code}
        </label>
        <input
          id="code"
          required
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={7}
          value={valeur}
          onChange={(e) => saisir(e.target.value)}
          aria-invalid={refus?.champ || undefined}
          aria-describedby={refus ? id : undefined}
          className={`ob-in ob-code${refus?.champ ? " ob-err" : ""}`}
        />
        {refus && (
          <p id={id} role="alert" className="ob-msg-err">
            {refus.texte}
          </p>
        )}
      </div>
    </Ecran>
  );
}
