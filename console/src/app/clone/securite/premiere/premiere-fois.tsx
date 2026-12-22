"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useAvecPreuve } from "@/components/clone/avec-preuve";
import { Actions, BOUTON2, CONTOUR, CONTOUR_BOUTON, Erreur, TITRE } from "@/components/clone/entree-styles";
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
 * Le titre de la carte est rendu ici et dans MiseEnPlace, pas par la page : il change avec le temps. note : la ligne que la
 * page pose sous le titre (un parrainage ignoré), à tous les temps.
 * La carte est aux mesures de la toile (E. Double authentification, les états : « Clé d'accès sans réponse ») : le titre au
 * milieu, 20 px entre les blocs, les deux choix à 16 px de rayon, l'erreur avant « Passer », le contour clair au clavier.
 * obligatoire : la carte n'a pas « Passer » (un clone ouvert depuis le compte d'une entreprise : lib/clone-facteur.ts).
 */
const SANS_FACTEUR = { cle: false, code: false };

export function PremiereFois({ motDePasse = true, note = null, obligatoire = false }: { motDePasse?: boolean; note?: React.ReactNode; obligatoire?: boolean }) {
  const { demanderPreuve, fenetre } = useAvecPreuve(SANS_FACTEUR);
  const [appli, setAppli] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const router = useRouter();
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
    // Obligatoire : la page relue montre les codes de secours qui viennent avec la clé (codes.tsx).
    if (!error) return obligatoire ? router.refresh() : allerAuClone();
    const code = "code" in error ? error.code : undefined;
    if (code === PREUVE_ATTENDUE) return demanderPreuve(ajouter);
    setErreur(TS.erreurCle);
  }

  if (appli) return <MiseEnPlace motDePasse={motDePasse} note={note} obligatoire={obligatoire} />;
  // Deux choix en lignes (la clé d'abord, recommandée), puis « Passer » : la toile, « Sécurisez votre compte ».
  const choix = `flex w-full items-center justify-between gap-3 rounded-[16px] bg-champ p-4 text-left text-[15px] leading-5 font-medium text-ink hover:bg-hover disabled:bg-eteint-fond disabled:text-eteint-texte ${CONTOUR}`;
  return (
    <>
      <h1 className={`${TITRE} text-center`}>{TC.premiereTitre}</h1>
      {note}
      <div className="flex flex-col gap-5">
        {fenetre}
        <button type="button" disabled={envoi} className={choix} onClick={() => void ajouter()}>
          {TC.premiereCle}
          <span className="flex-none rounded-full bg-bleu px-2.5 py-1 text-[12px] leading-4 font-medium text-on-bleu">{TC.recommande}</span>
        </button>
        <button type="button" disabled={envoi} className={choix} onClick={() => setAppli(true)}>
          {TC.premiereAppli}
        </button>
        <Erreur texte={erreur} />
        {!obligatoire && (
          <Actions>
            <Button type="button" className={`${BOUTON2} ${CONTOUR_BOUTON} border-0!`} onClick={allerAuClone}>
              {TC.passer}
            </Button>
          </Actions>
        )}
      </div>
    </>
  );
}
