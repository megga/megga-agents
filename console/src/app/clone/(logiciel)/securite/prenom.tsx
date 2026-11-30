"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useAvecPreuve } from "@/components/clone/avec-preuve";
import { useDemande } from "@/components/admin/demande";
import { ErreursChamps, Fait } from "@/components/admin/erreurs";
import { CARTE as cadre, CHAMP as champ, ETIQUETTE as etiquette, TITRE_BLOC as titreBloc } from "@/components/clone/styles";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Facteurs } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";

// Le prénom d'un clone (docs/clone-agent/24, étape 1) : celui du compte et celui que le clone emploie (api/clone/nom). Il se
// confirme, puis attend la preuve d'identité.

const bouton = "inline-flex h-9 items-center justify-center rounded-full bg-c-accent px-3 text-[14px] font-medium text-white disabled:opacity-60";

export function Prenom({ prenom: actuel, facteurs }: { prenom: string; facteurs: Facteurs }) {
  const router = useRouter();
  const { avant, fenetre: confirmation } = useDemande();
  const { poster, fenetre } = useAvecPreuve(facteurs);
  const [prenom, setPrenom] = useState(actuel);
  const [erreur, setErreur] = useState<string | null>(null);
  const [fait, setFait] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);

  const enregistrer = async (): Promise<void> => {
    setEnvoi(true);
    setErreur(null);
    setFait(null);
    try {
      if (!(await poster("/api/clone/nom", { prenom }, enregistrer))) return;
      setFait(TC.nomChange);
      router.refresh();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : TC.erreurGenerale);
    } finally {
      setEnvoi(false);
    }
  };

  const nouveau = prenom.trim();
  // Les fenêtres hors du formulaire : un submit dans un portail remonterait jusqu'à lui.
  return (
    <>
      {confirmation}
      {fenetre}
      <form onSubmit={avant(TC.nomConfirmer(nouveau), TC.nomEnregistrer, enregistrer)} className={cadre} data-testid="prenom">
        <h2 className={titreBloc}>{TC.nomTitre}</h2>
        <div className="flex max-w-[360px] flex-col gap-1.5">
          <Label htmlFor="prenom" className={etiquette}>{TC.nomChamp}</Label>
          <Input id="prenom" required maxLength={40} autoComplete="given-name" value={prenom} onChange={(e) => setPrenom(e.target.value)} className={champ} />
        </div>
        <ErreursChamps erreur={erreur} />
        <Fait texte={fait} />
        <div>
          <button type="submit" disabled={envoi || !nouveau || nouveau === actuel} className={bouton}>{TC.nomEnregistrer}</button>
        </div>
      </form>
    </>
  );
}
