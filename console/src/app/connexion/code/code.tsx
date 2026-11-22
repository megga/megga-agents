"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { BOUTON, CHAMP, ETIQUETTE, Erreur } from "@/components/clone/carte";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";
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
      ? await authClient.twoFactor.verifyBackupCode({ code: code.trim() })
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
          autoComplete="one-time-code"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          className={CHAMP}
        />
      </div>
      <Erreur texte={erreur} />
      <Button type="submit" disabled={envoi} className={BOUTON}>{TC.verifier}</Button>
      {!secours && (
        <button type="button" className="mt-1 text-center text-[13.5px] font-bold text-ink hover:underline" onClick={() => { setSecours(true); setCode(""); setErreur(null); }}>
          {TC.codeSecours}
        </button>
      )}
    </form>
  );
}
