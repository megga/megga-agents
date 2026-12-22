"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { FenetresDonnees } from "@/app/clone/(logiciel)/donnees";
import { ceQuiSArrete } from "@/app/clone/(logiciel)/reglages/confidentialite";
import { Actions, BOUTON, CONTOUR, CONTOUR_BOUTON, LIEN } from "@/components/clone/entree-styles";
import { Button } from "@/components/ui/button";
import { FenetrePreuve } from "@/components/compte/preuve";
import type { Facteurs } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";

// L'étape de sécurité d'un clone ouvert depuis le compte d'une entreprise, où elle est obligatoire (lib/clone-facteur.ts) :
// ce que la carte facultative (premiere-fois.tsx) n'a pas.

/** Le compte a une clé d'accès ou l'application, que cette session n'a pas donnée : elle ou un code de secours, puis le clone. */
export function ConfirmerIdentite({ facteurs }: { facteurs: Facteurs }) {
  const router = useRouter();
  const [ouvert, setOuvert] = useState(false);
  return (
    <>
      <Actions>
        <Button type="button" className={`${BOUTON} ${CONTOUR_BOUTON} border-0!`} onClick={() => setOuvert(true)}>
          {TC.continuer}
        </Button>
      </Actions>
      <FenetrePreuve
        facteurs={facteurs}
        ouvert={ouvert}
        fermer={() => setOuvert(false)}
        fait={() => {
          router.replace("/clone");
          router.refresh();
        }}
      />
    </>
  );
}

const lien = `${LIEN} ${CONTOUR}`;
const SANS_FACTEUR: Facteurs = { cle: false, code: false };

/**
 * Sous la carte : l'espace de l'entreprise, qui reste ouvert, et la suppression du clone (`supprimer` : ce qui s'arrête avec
 * lui, et s'il part seul). La suppression se prouve par un code reçu par e-mail, tant que le compte n'a pas de facteur.
 */
export function SortiesDuClone({ espace, supprimer }: { espace: string | null; supprimer: { abonnement: Parameters<typeof ceQuiSArrete>[0]; cloneSeul: boolean } | null }) {
  const [ouvert, setOuvert] = useState(false);
  return (
    <span className="flex flex-wrap items-center justify-center gap-x-5">
      {espace && (
        <a href={espace} className={lien}>
          {TC.votreEntreprise}
        </a>
      )}
      {supprimer && (
        <>
          <button type="button" className={lien} onClick={() => setOuvert(true)}>
            {supprimer.cloneSeul ? TC.supprimerLeClone : TC.supprimerLeCompte}
          </button>
          <FenetresDonnees geste={ouvert ? "effacer" : null} fermer={() => setOuvert(false)} facteurs={SANS_FACTEUR} arrete={ceQuiSArrete(supprimer.abonnement)} cloneSeul={supprimer.cloneSeul} />
        </>
      )}
    </span>
  );
}
