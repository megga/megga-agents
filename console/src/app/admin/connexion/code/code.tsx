"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { BasEquipe, BOUTON_EQUIPE, CODE_EQUIPE, EnAttente, ErreurEquipe, LIEN_EQUIPE, TITRE_EQUIPE } from "@/components/admin/cadre-equipe";
import { Label } from "@/components/ui/label";
import { authEquipe } from "@/lib/admin/auth-equipe";
import { codeSecours } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";
import { cn } from "@/lib/utils";

/**
 * Les refus qui ferment l'étape du code : la connexion est à refaire depuis l'entrée (le cookie de l'étape a expiré, ou trop
 * d'essais). Leur code suit dans ?error=, pour que l'entrée dise pourquoi (lib/admin/entree.ts).
 */
const ETAPE_FERMEE = ["INVALID_TWO_FACTOR_COOKIE", "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE"];

/** retour : déjà passé par retourSur (page.tsx), /admin ou la page d'une invitation. */
export function CodeEquipe({ retour }: { retour: string }) {
  const [secours, setSecours] = useState(false);
  const [code, setCode] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const router = useRouter();
  // Next garde la page quittée, cachée, avec son état : revenue à l'écran, elle repart de zéro, sans « Vérifier » pris.
  useEffect(
    () => () => {
      setEnvoi(false);
      setCode("");
      setSecours(false);
      setErreur(null);
    },
    [],
  );

  async function valider(e: React.FormEvent) {
    e.preventDefault();
    setErreur(null);
    setEnvoi(true);
    const { error } = secours
      ? await authEquipe.twoFactor.verifyBackupCode({ code: codeSecours(code) })
      : await authEquipe.twoFactor.verifyTotp({ code: code.replace(/\s/g, "") });
    if (error) {
      if (error.code && ETAPE_FERMEE.includes(error.code)) {
        const invitation = retour === "/admin/invitation" ? "retour=/admin/invitation&" : "";
        router.replace(`/admin/connexion?${invitation}error=${error.code}`);
        return;
      }
      setEnvoi(false);
      return setErreur(TC.erreurCode);
    }
    router.replace(retour);
    router.refresh();
  }

  // Le code de secours (dix caractères) : moins d'espace entre les signes, comme dans le logiciel ; cn garde la plus petite
  // taille (sans lui, text-[26px] de CODE_EQUIPE l'emportait), et leading-none redit (cn le retire avant une taille).
  const champ = secours ? cn(CODE_EQUIPE, "pl-[.16em] text-[20px] leading-none tracking-[.16em]") : CODE_EQUIPE;
  return (
    <>
      <h1 className={TITRE_EQUIPE}>{TC.codeTitre}</h1>
      <form onSubmit={valider} className="flex flex-col gap-[18px]">
        <Label htmlFor="entree-code" className="sr-only">{secours ? TC.codeSecoursChamp : TC.codeAppli}</Label>
        <input
          id="entree-code"
          required
          autoFocus
          inputMode={secours ? "text" : "numeric"}
          autoComplete={secours ? "off" : "one-time-code"}
          // Un code de secours distingue majuscules et minuscules : ni majuscule ni correction du téléphone.
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          className={champ}
        />
        <ErreurEquipe texte={erreur} />
        <BasEquipe
          gauche={
            !secours && (
              <button
                type="button"
                className={LIEN_EQUIPE}
                onClick={() => {
                  setSecours(true);
                  setCode("");
                  setErreur(null);
                }}
              >
                {TC.codeSecours}
              </button>
            )
          }
        >
          <button type="submit" disabled={envoi} className={BOUTON_EQUIPE}><EnAttente occupe={envoi}>{TC.verifier}</EnAttente></button>
        </BasEquipe>
      </form>
    </>
  );
}
