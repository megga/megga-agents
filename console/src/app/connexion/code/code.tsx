"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Actions, BOUTON, CODE, ETIQUETTE, Erreur, LIEN } from "@/components/clone/entree-styles";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";
import { codeSecours } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";

export function Code() {
  const [secours, setSecours] = useState(false);
  const [code, setCode] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const router = useRouter();

  async function valider(e: React.FormEvent) {
    e.preventDefault();
    setErreur(null);
    setEnvoi(true);
    const { error } = secours
      ? await authClient.twoFactor.verifyBackupCode({ code: codeSecours(code) })
      : await authClient.twoFactor.verifyTotp({ code: code.replace(/\s/g, "") });
    if (error) {
      setEnvoi(false);
      return setErreur(TC.erreurCode);
    }
    // « / » mène chacun où il doit aller : son clone, l'espace de son entreprise, ou l'admin.
    router.replace("/");
    router.refresh();
  }

  return (
    <form onSubmit={valider} className="flex flex-col gap-3.5">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="code" className={ETIQUETTE}>{secours ? TC.codeSecoursChamp : TC.codeAppli}</Label>
        <Input
          id="code"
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
          className={CODE}
        />
      </div>
      <Erreur texte={erreur} />
      <Actions
        lien={
          !secours && (
            <button type="button" className={LIEN} onClick={() => { setSecours(true); setCode(""); setErreur(null); }}>
              {TC.codeSecours}
            </button>
          )
        }
      >
        <Button type="submit" disabled={envoi} className={BOUTON}>{TC.verifier}</Button>
      </Actions>
    </form>
  );
}
