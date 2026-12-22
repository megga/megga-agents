"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { pousser, useChemin } from "@/components/clone/onboarding/chemin";
import { Bouton, Coquille, Ecran, LienDiscret, Pied, titreLie } from "@/components/clone/onboarding/coquille";
import { authClient } from "@/lib/auth-client";
import { codeSecours } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";

// Le code de connexion, dans la coquille de l'onboarding (maquette validée par Julien le 22.12.2026) : celui de l'application
// (/connexion/code) ou un code de secours (/connexion/code/secours), chacun à son adresse : le bouton Précédent du navigateur
// revient du second au premier.

const SECOURS = "/connexion/code/secours";

export function Code() {
  const [code, setCode] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const router = useRouter();
  const ids = useId();
  const secours = useChemin() === SECOURS;
  // Un code et son erreur ne valent que pour leur écran.
  const [vu, setVu] = useState(secours);
  if (secours !== vu) {
    setVu(secours);
    setCode("");
    setErreur(null);
  }

  async function valider(e: React.FormEvent) {
    e.preventDefault();
    if (envoi) return;
    setErreur(null);
    setEnvoi(true);
    const { error } = secours
      ? await authClient.twoFactor.verifyBackupCode({ code: codeSecours(code) })
      : await authClient.twoFactor.verifyTotp({ code: code.replace(/\s/g, "") });
    if (error) {
      setEnvoi(false);
      setErreur(TC.erreurCode);
      // Un code refusé : le curseur revient au champ, qui porte la phrase.
      requestAnimationFrame(() => document.getElementById("code")?.focus());
      return;
    }
    // « / » mène chacun où il doit aller : son clone, l'espace de son entreprise, ou l'admin.
    router.replace("/");
    router.refresh();
  }

  return (
    <Coquille onglet={TC.codeTitre} panneau="eau">
      <Ecran
        key={secours ? "secours" : "application"}
        titre={titreLie(TC.codeTitre)}
        focus="code"
        envoyer={valider}
        pied={
          <Pied
            renvoi={!secours}
            long={!secours}
            gauche={<LienDiscret href="/connexion">{TC.oubliRetour}</LienDiscret>}
            passer={
              !secours && (
                <LienDiscret disabled={envoi} onClick={() => pousser(SECOURS)}>
                  {TC.codeSecours}
                </LienDiscret>
              )
            }
          >
            <Bouton type="submit" occupe={envoi}>
              {TC.verifier}
            </Bouton>
          </Pied>
        }
      >
        <div className="ob-ch">
          <label htmlFor="code" className="ob-lib">
            {secours ? TC.codeSecoursChamp : TC.codeAppli}
          </label>
          <input
            id="code"
            required
            inputMode={secours ? "text" : "numeric"}
            autoComplete={secours ? "off" : "one-time-code"}
            // Un code de secours distingue majuscules et minuscules : ni majuscule ni correction du téléphone.
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            aria-invalid={erreur !== null || undefined}
            aria-describedby={erreur ? `${ids}-err` : undefined}
            className={`ob-in ob-code${erreur ? " ob-err" : ""}`}
          />
          {erreur && (
            <p id={`${ids}-err`} role="alert" className="ob-msg-err">
              {erreur}
            </p>
          )}
        </div>
      </Ecran>
    </Coquille>
  );
}
