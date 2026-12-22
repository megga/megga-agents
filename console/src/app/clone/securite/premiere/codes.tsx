"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useAvecPreuve } from "@/components/clone/avec-preuve";
import { Actions, BOUTON, BOUTON2_FEN, CONTOUR_BOUTON, ETIQUETTE, Erreur, TITRE } from "@/components/clone/entree-styles";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import type { Facteurs } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";

/** Les codes de secours à noter avant d'entrer dans le clone : après l'application (mise-en-place.tsx) ou la première clé. */
export function CodesANoter({ codes, note = null }: { codes: string[]; note?: React.ReactNode }) {
  const [confirmer, setConfirmer] = useState(false);
  const router = useRouter();
  return (
    <>
      <h1 className={TITRE}>{TC.premiereTitre}</h1>
      {note}
      <div className="flex flex-col gap-3.5">
        <p className={ETIQUETTE}>{TC.codesSecours}</p>
        <ul className="m-0 grid list-none grid-cols-2 gap-2 p-0 text-[14px] font-medium tracking-[.5px] text-ink select-all">
          {codes.map((c) => (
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

/**
 * Un clone ouvert depuis le compte d'une entreprise, avec une clé d'accès sans l'application (la clé vient d'être posée, ou le
 * compte l'avait déjà) : ses codes de secours, créés à l'ouverture de la page (api/clone/codes-secours). La page fermée avant
 * de les noter, ils se revoient dans Sécurité.
 */
export function CodesDeLaCle({ facteurs }: { facteurs: Facteurs }) {
  const { poster, fenetre } = useAvecPreuve(facteurs);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);

  async function demander(): Promise<void> {
    setErreur(null);
    setEnvoi(true);
    try {
      const r = await poster("/api/clone/codes-secours", { geste: "creer" }, demander);
      if (r) setCodes(((await r.json()) as { codes: string[] }).codes);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : TC.erreurGenerale);
    } finally {
      setEnvoi(false);
    }
  }

  // Une seule fois, à l'ouverture.
  const lance = useRef(false);
  useEffect(() => {
    if (lance.current) return;
    lance.current = true;
    void demander();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- une seule fois, à l'ouverture
  }, []);

  if (codes) return <CodesANoter codes={codes} />;
  return (
    <>
      {fenetre}
      <h1 className={TITRE}>{TC.premiereTitre}</h1>
      <div className="flex flex-col gap-3.5">
        <p className={ETIQUETTE}>{TC.codesSecours}</p>
        <Erreur texte={erreur} />
        <Actions>
          <Button type="button" disabled={envoi} className={`${BOUTON} ${CONTOUR_BOUTON} border-0!`} onClick={() => void demander()}>{TC.continuer}</Button>
        </Actions>
      </div>
    </>
  );
}
