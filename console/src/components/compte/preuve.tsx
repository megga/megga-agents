"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TS } from "@/lib/admin/textes-securite";
import { authClient } from "@/lib/auth-client";
import type { Facteurs } from "@/lib/preuve";

// La preuve d'identité (décision de Thomas du 26.11.2026, docs/clone-agent/05) : la clé d'accès, ou le code de la double
// authentification, dans une session déjà ouverte. Better Auth marque alors la session (lib/auth.ts) : une clé d'accès s'ajoute
// ou se retire. La clé ou le code de l'application la marquent forte aussi : un engagement au plancher du clone se valide. Un
// code de secours, jamais : au plancher (`secours` à false), la fenêtre ne le propose pas et dit à quoi il sert. Une clé
// d'accès ouvre une session neuve ; un code marque la session en cours. `fait` suit une preuve réussie (refaire le geste,
// relire la page).

export function FenetrePreuve({ facteurs, ouvert, fermer, fait, sansFacteur = TS.sansFacteur, secours: secoursPermis = true }: {
  facteurs: Facteurs;
  ouvert: boolean;
  fermer: () => void;
  fait: () => void | Promise<void>;
  /** Ce qui se dit à un compte sans clé ni code. */
  sansFacteur?: React.ReactNode;
  /** Un code de secours vaut-il ici ? Pas au plancher : il ne pose jamais l'authentification forte. */
  secours?: boolean;
}) {
  const [secours, setSecours] = useState(false);
  const [code, setCode] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);

  const reussie = async () => {
    setCode("");
    setSecours(false);
    fermer();
    await fait();
  };

  async function avecCle() {
    setErreur(null);
    setEnvoi(true);
    const { error } = await authClient.signIn.passkey();
    setEnvoi(false);
    if (error) return setErreur(TS.erreurCle);
    await reussie();
  }

  async function avecCode(e: React.FormEvent) {
    e.preventDefault();
    setErreur(null);
    setEnvoi(true);
    const { error } = secours
      ? await authClient.twoFactor.verifyBackupCode({ code: code.trim() })
      : await authClient.twoFactor.verifyTotp({ code: code.replace(/\s/g, "") });
    setEnvoi(false);
    if (error) return setErreur(TS.erreurCode);
    await reussie();
  }

  return (
    <Dialog open={ouvert} onOpenChange={(o) => !o && !envoi && fermer()}>
      <DialogContent className="max-w-[380px] rounded-[24px]">
        <DialogTitle className="pr-6 text-[17px] font-bold">{TS.preuveTitre}</DialogTitle>
        <div className="mt-2 flex flex-col gap-3">
          {facteurs.cle && (
            <Button type="button" className="h-11 rounded-full text-[15px] font-bold" disabled={envoi} onClick={avecCle}>
              {TS.avecCle}
            </Button>
          )}
          {facteurs.code && (
            <form onSubmit={avecCode} className="flex flex-col gap-2.5">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="preuve-code" className="text-[13px] font-semibold text-muted-ink">{secours ? TS.codeSecoursChamp : TS.codeAppli}</Label>
                <Input
                  id="preuve-code"
                  required
                  inputMode={secours ? "text" : "numeric"}
                  autoComplete="one-time-code"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  className="h-11 rounded-xl bg-bg px-3.5 text-[15px] text-ink"
                />
              </div>
              <Button type="submit" variant={facteurs.cle ? "outline" : "default"} className="h-11 rounded-full text-[15px] font-bold" disabled={envoi || !code.trim()}>
                {TS.confirmer}
              </Button>
              {!secoursPermis && <p className="m-0 text-center text-[13px] text-muted-ink">{TS.secoursHorsPlancher}</p>}
              {secoursPermis && !secours && (
                <button type="button" className="text-center text-[13.5px] font-bold text-ink hover:underline" onClick={() => (setSecours(true), setCode(""), setErreur(null))}>
                  {TS.codeSecours}
                </button>
              )}
            </form>
          )}
          {!facteurs.cle && !facteurs.code && <p className="m-0 text-[14px] text-muted-ink">{sansFacteur}</p>}
          {erreur && (
            <p role="alert" className="m-0 text-[13.5px] font-semibold text-marque">
              {erreur}
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
