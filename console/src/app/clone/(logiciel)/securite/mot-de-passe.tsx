"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useAvecPreuve } from "@/components/clone/avec-preuve";
import { useDemande } from "@/components/admin/demande";
import { ErreursChamps, Fait } from "@/components/admin/erreurs";
import { CARTE as cadre, CHAMP as champ, ETIQUETTE as etiquette, TITRE_BLOC as titreBloc } from "@/components/clone/styles";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TA } from "@/lib/admin/textes";
import type { Facteurs } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";

// Changer le mot de passe d'un clone (docs/clone-agent/24, étape 1, et « Ce n'était pas moi ») : l'actuel, le nouveau deux
// fois, et « Déconnecter les autres appareils », coché d'abord. Le geste se confirme, puis attend la preuve d'identité
// (api/clone/mot-de-passe). Un compte né de Google, Microsoft ou Apple, sans mot de passe (existe à false), en crée un : le
// nouveau deux fois, « Déconnecter les autres appareils » aussi, la confirmation et la même preuve.

const bouton = "inline-flex h-9 items-center justify-center rounded-full bg-c-accent px-3 text-[14px] font-medium text-white disabled:opacity-60";

export function ChangerMotDePasse({ facteurs, intro, id = "mot-de-passe", existe = true }: { facteurs: Facteurs; intro?: string; id?: string; existe?: boolean }) {
  const router = useRouter();
  const { avant, fenetre: confirmation } = useDemande();
  const { poster, fenetre } = useAvecPreuve(facteurs);
  const [actuel, setActuel] = useState("");
  const [nouveau, setNouveau] = useState("");
  const [deuxieme, setDeuxieme] = useState("");
  const [autres, setAutres] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [fait, setFait] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);

  const changer = async (): Promise<void> => {
    setEnvoi(true);
    setErreur(null);
    setFait(null);
    try {
      if (!(await poster("/api/clone/mot-de-passe", existe ? { actuel, nouveau, autres } : { creer: true, nouveau, autres }, changer))) return;
      setActuel("");
      setNouveau("");
      setDeuxieme("");
      setFait(existe ? (autres ? TC.motDePasseChangeAutres : TC.motDePasseChange) : autres ? TC.motDePasseCreeAutres : TC.motDePasseCree);
      router.refresh();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : TC.erreurGenerale);
    } finally {
      setEnvoi(false);
    }
  };

  const soumettre = existe ? avant(TC.motDePasseConfirmer, TA.changerMotDePasse, changer) : avant(TC.motDePasseCreerConfirmer, TC.motDePasseCreer, changer);
  const champMotDePasse = (cle: string, titre: string, valeur: string, changerValeur: (v: string) => void, auto: string) => (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={`${id}-${cle}`} className={etiquette}>{titre}</Label>
      <Input id={`${id}-${cle}`} type="password" required value={valeur} autoComplete={auto} onChange={(e) => changerValeur(e.target.value)} className={champ} />
    </div>
  );

  // Les fenêtres hors du formulaire : un submit dans un portail remonterait jusqu'à lui.
  return (
    <>
      {confirmation}
      {fenetre}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setErreur(null);
          if (nouveau !== deuxieme) return setErreur(TA.confirmationDifferente);
          soumettre(e);
        }}
        className={cadre}
        data-testid={id}
      >
        <h2 className={titreBloc}>{TC.motDePasseTitre}</h2>
        {intro && <p role="status" className="m-0 text-[14px] text-muted-ink">{intro}</p>}
        <div className={`grid gap-3 ${existe ? "min-[700px]:grid-cols-3" : "min-[700px]:grid-cols-2"}`}>
          {existe && champMotDePasse("actuel", TA.motDePasseActuel, actuel, setActuel, "current-password")}
          {champMotDePasse("nouveau", TA.nouveauMotDePasse, nouveau, setNouveau, "new-password")}
          {champMotDePasse("deuxieme", TA.confirmerMotDePasse, deuxieme, setDeuxieme, "new-password")}
        </div>
        <label htmlFor={`${id}-autres`} className="flex items-center gap-2.5 text-[14px] text-ink">
          <input id={`${id}-autres`} type="checkbox" checked={autres} onChange={(e) => setAutres(e.target.checked)} className="size-4 shrink-0 accent-bleu" />
          {TC.motDePasseAutres}
        </label>
        <ErreursChamps erreur={erreur} />
        <Fait texte={fait} />
        <div>
          <button type="submit" disabled={envoi || (existe && !actuel) || !nouveau || !deuxieme} className={bouton}>
            {existe ? TA.changerMotDePasse : TC.motDePasseCreer}
          </button>
        </div>
      </form>
    </>
  );
}
