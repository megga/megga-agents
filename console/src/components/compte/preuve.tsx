"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TS } from "@/lib/admin/textes-securite";
import { authClient } from "@/lib/auth-client";
import type { Facteurs } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";
import { useHabitsCompte } from "./habits";

// La preuve d'identité (décision de Thomas du 26.11.2026, docs/clone-agent/05) : la clé d'accès, ou le code de la double
// authentification, dans une session déjà ouverte. Better Auth marque alors la session (lib/auth.ts) : une clé d'accès s'ajoute
// ou se retire. La clé ou le code de l'application la marquent forte aussi : un engagement au plancher du clone se valide. Un
// code de secours, jamais : au plancher (`secours` à false), la fenêtre ne le propose pas et dit à quoi il sert. Une clé
// d'accès ouvre une session neuve ; un code marque la session en cours. `fait` suit une preuve réussie (refaire le geste,
// relire la page). Un compte de clone sans clé ni application (`parCourriel`) la donne par un code reçu à son courriel
// (api/clone/preuve, docs/clone-agent/24) : au plancher aussi, sa seule preuve (décision de Julien du 29.11.2026, Q6 de
// l'audit ; lib/clone-session.ts, preuvePlancher).

/** L'habit de la console ; le logiciel du clone donne le sien (habits.tsx). */
const CONSOLE = {
  fenetre: "max-w-[380px] rounded-[24px]",
  titreFenetre: "pr-6 text-[17px] font-bold",
  etiquette: "text-[13px] font-semibold text-muted-ink",
  champ: "h-11 rounded-xl bg-bg px-3.5 text-[15px] text-ink",
  /** Le bouton plein : le bleu de la toile, jamais le rouge d'avant (règle de Julien du 29.11.2026). */
  bouton: "h-11 rounded-full bg-bleu text-[15px] font-bold text-on-bleu hover:bg-[color-mix(in_srgb,var(--bleu)_86%,#000)]",
  bouton2: "h-11 rounded-full text-[15px] font-bold",
  lien: "font-bold text-ink hover:underline",
};

export function FenetrePreuve({ facteurs, ouvert, fermer, fait, sansFacteur = TS.sansFacteur, secours: secoursPermis = true, parCourriel = false }: {
  facteurs: Facteurs;
  ouvert: boolean;
  fermer: () => void;
  fait: () => void | Promise<void>;
  /** Ce qui se dit à un compte sans clé ni code. */
  sansFacteur?: React.ReactNode;
  /** Un code de secours vaut-il ici ? Pas au plancher : il ne pose jamais l'authentification forte. */
  secours?: boolean;
  /** Un compte de clone sans clé ni application : un code reçu à son courriel. */
  parCourriel?: boolean;
}) {
  const h = useHabitsCompte(CONSOLE);
  const [secours, setSecours] = useState(false);
  const [code, setCode] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  // Le courriel où le code de la preuve vient de partir (parCourriel).
  const [parti, setParti] = useState<string | null>(null);

  const reussie = async () => {
    setCode("");
    setSecours(false);
    setParti(null);
    fermer();
    await fait();
  };

  /** Le code de la preuve par courriel : l'envoyer, ou le vérifier. */
  async function courriel(corps: Record<string, unknown>): Promise<Response | null> {
    setErreur(null);
    setEnvoi(true);
    try {
      const r = await fetch("/api/clone/preuve", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corps) });
      if (r.ok) return r;
      setErreur(((await r.json().catch(() => ({}))) as { erreur?: string }).erreur ?? TS.erreurCode);
      return null;
    } catch {
      setErreur(TS.erreurCode);
      return null;
    } finally {
      setEnvoi(false);
    }
  }

  async function envoyerCode() {
    const r = await courriel({ geste: "envoyer" });
    if (r) setParti(((await r.json()) as { courriel: string }).courriel);
  }

  async function avecCodeCourriel(e: React.FormEvent) {
    e.preventDefault();
    if (await courriel({ geste: "verifier", code })) await reussie();
  }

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
      <DialogContent className={h.fenetre}>
        <DialogTitle className={h.titreFenetre}>{TS.preuveTitre}</DialogTitle>
        <div className="mt-2 flex flex-col gap-3">
          {facteurs.cle && (
            <Button type="button" className={h.bouton} disabled={envoi} onClick={avecCle}>
              {TS.avecCle}
            </Button>
          )}
          {facteurs.code && (
            <form onSubmit={avecCode} className="flex flex-col gap-2.5">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="preuve-code" className={h.etiquette}>{secours ? TS.codeSecoursChamp : TS.codeAppli}</Label>
                <Input
                  id="preuve-code"
                  required
                  inputMode={secours ? "text" : "numeric"}
                  autoComplete="one-time-code"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  className={h.champ}
                />
              </div>
              <Button type="submit" variant={facteurs.cle ? "outline" : "default"} className={facteurs.cle ? h.bouton2 : h.bouton} disabled={envoi || !code.trim()}>
                {TS.confirmer}
              </Button>
              {!secoursPermis && <p className="m-0 text-center text-[13px] text-muted-ink">{TS.secoursHorsPlancher}</p>}
              {secoursPermis && !secours && (
                <button type="button" className={`text-center text-[13.5px] ${h.lien}`} onClick={() => (setSecours(true), setCode(""), setErreur(null))}>
                  {TS.codeSecours}
                </button>
              )}
            </form>
          )}
          {!facteurs.cle && !facteurs.code && parCourriel && !parti && (
            <Button type="button" className={h.bouton} disabled={envoi} onClick={envoyerCode}>
              {TC.preuveParCourriel}
            </Button>
          )}
          {!facteurs.cle && !facteurs.code && parCourriel && parti && (
            <form onSubmit={avecCodeCourriel} className="flex flex-col gap-2.5">
              <p role="status" className="m-0 text-[14px] text-muted-ink">{TC.preuveCodeParti(parti)}</p>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="preuve-code-courriel" className={h.etiquette}>{TC.codeCourrielTitre}</Label>
                <Input
                  id="preuve-code-courriel"
                  required
                  autoFocus
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={7}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  className={h.champ}
                />
              </div>
              <Button type="submit" className={h.bouton} disabled={envoi || !code.trim()}>
                {TS.confirmer}
              </Button>
              <button type="button" disabled={envoi} className={`text-center text-[13.5px] ${h.lien}`} onClick={envoyerCode}>
                {TC.renvoyer}
              </button>
            </form>
          )}
          {!facteurs.cle && !facteurs.code && !parCourriel && <p className="m-0 text-[14px] text-muted-ink">{sansFacteur}</p>}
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
