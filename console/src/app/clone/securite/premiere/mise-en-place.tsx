"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { renderSVG } from "uqr";
import { useAvecPreuve } from "@/components/clone/avec-preuve";
import { Actions, BOUTON, BOUTON2_FEN, CHAMP, CODE, ETIQUETTE, Erreur, LIEN } from "@/components/clone/entree-styles";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";
import { cleDe } from "@/lib/cle-totp";
import { PREUVE_ATTENDUE } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";

/**
 * Trois temps : le mot de passe (Better Auth le redemande pour poser la double authentification ; un compte né de Google,
 * Microsoft ou Apple n'en a pas, motDePasse à false : ce temps saute), le code QR à scanner puis le premier code à 6 chiffres,
 * enfin les codes de secours, notés avant d'entrer dans l'espace. Avant les codes de secours, on peut passer : la double
 * authentification est facultative.
 */
export function MiseEnPlace({ motDePasse: avecMotDePasse = true }: { motDePasse?: boolean }) {
  const { demanderPreuve, fenetre } = useAvecPreuve({ cle: false, code: false });
  const [motDePasse, setMotDePasse] = useState("");
  const [uri, setUri] = useState<string | null>(null);
  const [secours, setSecours] = useState<string[]>([]);
  const [code, setCode] = useState("");
  const [verifie, setVerifie] = useState(false);
  const [confirmer, setConfirmer] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const router = useRouter();
  const qr = useMemo(() => (uri ? renderSVG(uri, { border: 1 }) : ""), [uri]);
  const passer = (
    <button type="button" className={LIEN} onClick={() => { router.replace("/clone/premiers-pas"); router.refresh(); }}>
      {TC.passer}
    </button>
  );

  async function commencer(): Promise<void> {
    setErreur(null);
    setEnvoi(true);
    const { data, error } = await authClient.twoFactor.enable(avecMotDePasse ? { password: motDePasse } : {});
    setEnvoi(false);
    // Plus de 10 minutes après l'inscription : la preuve d'identité d'abord, par un code reçu au courriel.
    if (error?.code === PREUVE_ATTENDUE) return demanderPreuve(commencer);
    if (error || !data || !("totpURI" in data)) return setErreur(TC.erreurMotDePasse);
    setUri(data.totpURI);
    setSecours(data.backupCodes);
  }

  async function verifier(e: React.FormEvent) {
    e.preventDefault();
    setErreur(null);
    setEnvoi(true);
    const { error } = await authClient.twoFactor.verifyTotp({ code: code.replace(/\s/g, "") });
    setEnvoi(false);
    if (error) return setErreur(TC.erreurCode);
    setVerifie(true);
  }

  // Sans mot de passe, le premier temps se fait de lui-même, une fois.
  const lance = useRef(false);
  useEffect(() => {
    if (avecMotDePasse || lance.current) return;
    lance.current = true;
    void commencer();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- une seule fois, à l'ouverture
  }, [avecMotDePasse]);

  if (!uri && !avecMotDePasse)
    return (
      <>
        {fenetre}
        <Erreur texte={erreur} />
        <Actions lien={passer}>
          <Button type="button" disabled={envoi} className={BOUTON} onClick={() => void commencer()}>{TC.continuer}</Button>
        </Actions>
      </>
    );

  if (!uri)
    return (
      // La fenêtre de la preuve hors du formulaire : un submit dans un portail remonterait jusqu'à lui.
      <>
        {fenetre}
        <form onSubmit={(e) => (e.preventDefault(), void commencer())} className="flex flex-col gap-3.5">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="mot-de-passe" className={ETIQUETTE}>{TC.confirmerMotDePasse}</Label>
            <Input id="mot-de-passe" type="password" required autoComplete="current-password" value={motDePasse} onChange={(e) => setMotDePasse(e.target.value)} className={CHAMP} />
          </div>
          <Erreur texte={erreur} />
          <Actions lien={passer}>
            <Button type="submit" disabled={envoi} className={BOUTON}>{TC.continuer}</Button>
          </Actions>
        </form>
      </>
    );

  if (!verifie)
    return (
      <form onSubmit={verifier} className="flex flex-col gap-3.5">
        <div className="mx-auto w-[180px] rounded-2xl bg-white p-2" dangerouslySetInnerHTML={{ __html: qr }} />
        <p className="m-0 text-center text-[12.5px] text-muted-ink">
          {TC.cle}
          <br />
          <code className="text-[13px] font-semibold tracking-wide text-ink select-all">{cleDe(uri)}</code>
        </p>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="code" className={ETIQUETTE}>{TC.code}</Label>
          <Input id="code" required inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={code} onChange={(e) => setCode(e.target.value)} className={CODE} />
        </div>
        <Erreur texte={erreur} />
        <Actions lien={passer}>
          <Button type="submit" disabled={envoi} className={BOUTON}>{TC.verifier}</Button>
        </Actions>
      </form>
    );

  return (
    <div className="flex flex-col gap-3.5">
      <p className={ETIQUETTE}>{TC.codesSecours}</p>
      <ul className="m-0 grid list-none grid-cols-2 gap-2 p-0 text-[14px] font-medium tracking-[.5px] text-ink select-all">
        {secours.map((c) => (
          <li key={c} className="rounded-xl bg-champ py-2 text-center">{c}</li>
        ))}
      </ul>
      <Actions>
        <Button type="button" className={BOUTON} onClick={() => setConfirmer(true)}>{TC.codesNotes}</Button>
      </Actions>
      <Dialog open={confirmer} onOpenChange={setConfirmer}>
        <DialogContent className="max-w-[420px] rounded-2xl border-0 p-8">
          <DialogTitle className="text-[22px] leading-[27.5px] font-medium tracking-[-0.66px]">{TC.codesNotesConfirmer}</DialogTitle>
          <Actions>
            <Button type="button" className={BOUTON2_FEN} onClick={() => setConfirmer(false)}>{TC.annuler}</Button>
            <Button type="button" className={BOUTON} onClick={() => { router.replace("/clone/premiers-pas"); router.refresh(); }}>{TC.codesNotes}</Button>
          </Actions>
        </DialogContent>
      </Dialog>
    </div>
  );
}
