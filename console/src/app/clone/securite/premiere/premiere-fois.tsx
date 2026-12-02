"use client";

import { useRouter } from "next/navigation";
import { useLayoutEffect, useState } from "react";
import { useAvecPreuve } from "@/components/clone/avec-preuve";
import { retenirCompteOnglet } from "@/components/clone/compte-onglet";
import { Actions, BOUTON2, Erreur } from "@/components/clone/entree-styles";
import { Button } from "@/components/ui/button";
import { TS } from "@/lib/admin/textes-securite";
import { authClient } from "@/lib/auth-client";
import { navigateurDe } from "@/lib/navigateur";
import { PREUVE_ATTENDUE } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";
import { MiseEnPlace } from "./mise-en-place";

/**
 * La première fois, sans clé ni code : une clé d'accès d'abord (le navigateur la demande : empreinte, visage, code de
 * l'appareil), ou une application de codes (MiseEnPlace), ou passer. Juste après l'inscription, la session est déjà prouvée
 * (le code du courriel) : rien à redonner. Plus tard, un code reçu par courriel prouve l'identité (lib/auth.ts).
 */
const SANS_FACTEUR = { cle: false, code: false };

export function PremiereFois({ motDePasse = true, utilisateur }: { motDePasse?: boolean; utilisateur: string }) {
  const { demanderPreuve, fenetre } = useAvecPreuve(SANS_FACTEUR);
  const [appli, setAppli] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const router = useRouter();
  // Hors du logiciel, l'écran dit lui-même le compte de l'onglet : la clé, l'application et la preuve n'agissent que sur lui
  // (components/clone/compte-onglet.ts).
  useLayoutEffect(() => retenirCompteOnglet(utilisateur), [utilisateur]);
  // L'onboarding d'abord (lot 6) : il mène lui-même au logiciel quand il est déjà fini.
  const allerAuClone = () => {
    router.replace("/clone/premiers-pas");
    router.refresh();
  };

  async function ajouter(): Promise<void> {
    setErreur(null);
    setEnvoi(true);
    const { error } = await authClient.passkey.addPasskey({ name: navigateurDe(navigator.userAgent) });
    setEnvoi(false);
    if (!error) return allerAuClone();
    const code = "code" in error ? error.code : undefined;
    if (code === PREUVE_ATTENDUE) return demanderPreuve(ajouter);
    setErreur(TS.erreurCle);
  }

  if (appli) return <MiseEnPlace motDePasse={motDePasse} />;
  // Deux choix en lignes (la clé d'abord, recommandée), puis « Passer » : la toile, « Sécurisez votre compte ».
  const choix = "flex w-full items-center justify-between gap-3 rounded-2xl bg-champ p-4 text-left text-[15px] leading-5 font-medium text-ink hover:bg-hover disabled:opacity-60";
  return (
    <div className="flex flex-col gap-3.5">
      {fenetre}
      <button type="button" disabled={envoi} className={choix} onClick={() => void ajouter()}>
        {TC.premiereCle}
        <span className="flex-none rounded-full bg-bleu px-2.5 py-1 text-[12px] leading-4 font-medium text-on-bleu">{TC.recommande}</span>
      </button>
      <button type="button" disabled={envoi} className={choix} onClick={() => setAppli(true)}>
        {TC.premiereAppli}
      </button>
      <Erreur texte={erreur} />
      <Actions>
        <Button type="button" className={BOUTON2} onClick={allerAuClone}>
          {TC.passer}
        </Button>
      </Actions>
    </div>
  );
}
