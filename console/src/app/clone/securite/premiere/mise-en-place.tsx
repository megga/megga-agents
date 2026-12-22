"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { renderSVG } from "uqr";
import { useAvecPreuve } from "@/components/clone/avec-preuve";
import { Actions, BOUTON, BOUTON2_FEN, CHAMP_15, CODE_TOILE, CONTOUR, CONTOUR_BOUTON, ETIQUETTE, ETIQUETTE_TOILE, Erreur, LIEN, TITRE } from "@/components/clone/entree-styles";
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
 * Le premier temps est aux mesures de la toile (E ter. Application, le mot de passe) : le titre « Application
 * d'authentification » au milieu, 20 px entre les blocs, le champ à 15 px sans liseré, le bleu du bouton sur ses 36 px, le
 * contour clair au clavier. Le code QR garde ce titre (le sien dans la toile, E quater) et sa forme ; son champ du code et ses
 * deux actions sont aux mesures de la toile (E. Double authentification, les états : « Code incorrect »). Les codes de secours
 * gardent le titre et la forme d'avant. note : la ligne de la page sous le titre, à tous les temps. obligatoire : pas de
 * « Passer » (un clone ouvert depuis le compte d'une entreprise).
 */
export function MiseEnPlace({ motDePasse: avecMotDePasse = true, note = null, obligatoire = false }: { motDePasse?: boolean; note?: React.ReactNode; obligatoire?: boolean }) {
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
  const allerAuClone = () => { router.replace("/clone/premiers-pas"); router.refresh(); };
  // Comme la toile (.lien) : rien ne change au survol, le contour clair au clavier.
  const passerToile = !obligatoire && (
    <button type="button" className={`${LIEN} ${CONTOUR} hover:no-underline!`} onClick={allerAuClone}>
      {TC.passer}
    </button>
  );
  const titreAppli = (
    <>
      <h1 className={`${TITRE} text-center`}>{TC.premiereAppli}</h1>
      {note}
    </>
  );
  const continuer = `${BOUTON} ${CONTOUR_BOUTON} border-0!`;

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
        {titreAppli}
        {fenetre}
        <Erreur texte={erreur} />
        <Actions lien={passerToile}>
          <Button type="button" disabled={envoi} className={continuer} onClick={() => void commencer()}>{TC.continuer}</Button>
        </Actions>
      </>
    );

  if (!uri)
    return (
      // La fenêtre de la preuve hors du formulaire : un submit dans un portail remonterait jusqu'à lui.
      <>
        {titreAppli}
        {fenetre}
        <form onSubmit={(e) => (e.preventDefault(), void commencer())} className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <Label htmlFor="mot-de-passe" className={ETIQUETTE_TOILE}>{TC.confirmerMotDePasse}</Label>
            {/* Les huit points de la toile. */}
            <Input id="mot-de-passe" type="password" required autoComplete="current-password" placeholder="••••••••" value={motDePasse} onChange={(e) => setMotDePasse(e.target.value)} className={CHAMP_15} />
          </div>
          <Erreur texte={erreur} />
          <Actions lien={passerToile}>
            <Button type="submit" disabled={envoi} className={continuer}>{TC.continuer}</Button>
          </Actions>
        </form>
      </>
    );

  if (!verifie)
    return (
      <>
        {titreAppli}
        <form onSubmit={verifier} className="flex flex-col gap-3.5">
          <div className="mx-auto w-[180px] rounded-2xl bg-white p-2" dangerouslySetInnerHTML={{ __html: qr }} />
          <p className="m-0 text-center text-[12.5px] text-muted-ink">
            {TC.cle}
            <br />
            <code className="text-[13px] font-semibold tracking-wide text-ink select-all">{cleDe(uri)}</code>
          </p>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="code" className={ETIQUETTE}>{TC.code}</Label>
            <Input id="code" required inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={code} onChange={(e) => setCode(e.target.value)} className={`${CODE_TOILE} pr-0`} />
          </div>
          {/* La toile : 20 px du champ à l'erreur et de l'erreur aux actions (le reste du temps garde ses 14 px). Le champ sans marge à
              droite : avec elle, l'espace qui suit le dernier chiffre décalait les chiffres de 5 px vers la gauche. */}
          <div className="mt-1.5 flex flex-col gap-5">
            <Erreur texte={erreur} />
            <Actions lien={passerToile}>
              <Button type="submit" disabled={envoi} className={continuer}>{TC.verifier}</Button>
            </Actions>
          </div>
        </form>
      </>
    );

  return (
    <>
      <h1 className={TITRE}>{TC.premiereTitre}</h1>
      {note}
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
    </>
  );
}
