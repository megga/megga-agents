"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { CarteMoi, MOI } from "@/components/clone/coquille";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { Facteurs } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";
import { FenetreDeconnexion } from "./deconnexion";
import { FenetresDonnees, type GesteDonnees } from "./donnees";

/**
 * Le titulaire en bas de la barre (toile, Rail, .b-moi) et ce qu'il ouvre : le portrait, les comptes (lot C2.4), les sources,
 * les brouillons, les questions (lot C3.4) et l'autonomie ; l'utilisation (les crédits du mois, docs/clone-agent/25), la
 * sécurité (clés d'accès, double authentification), Mes données, l'aide (écrire à MEGGA, l'identifiant de support), puis se
 * déconnecter ; chaque geste ouvre sa fenêtre de confirmation. À valider, le Journal et Apprendre sont dans la barre.
 */
export function MenuClone({ prenom, facteurs }: { prenom: string; facteurs: Facteurs }) {
  const [donnees, setDonnees] = useState<GesteDonnees | null>(null);
  const [sortie, setSortie] = useState(false);
  const router = useRouter();
  const ELEMENT = "h-[42px] rounded-[10px] px-3 text-[14px] font-medium text-c-texte focus:bg-c-champ-5";
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger aria-label={`${prenom}, ${TC.reglages}`} className={MOI}>
          <CarteMoi prenom={prenom} />
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="start" sideOffset={8} className="w-[252px] gap-0.5 rounded-[14px] border-0 bg-c-eleve p-1.5 shadow-[0_18px_40px_var(--c-ombre-2)]">
          <DropdownMenuItem className={ELEMENT} onClick={() => router.push("/clone/portrait")}>{TC.monPortrait}</DropdownMenuItem>
          <DropdownMenuItem className={ELEMENT} onClick={() => router.push("/clone/comptes")}>{TC.mesComptes}</DropdownMenuItem>
          <DropdownMenuItem className={ELEMENT} onClick={() => router.push("/clone/sources")}>{TC.mesSources}</DropdownMenuItem>
          <DropdownMenuItem className={ELEMENT} onClick={() => router.push("/clone/brouillons")}>{TC.brouillons}</DropdownMenuItem>
          <DropdownMenuItem className={ELEMENT} onClick={() => router.push("/clone/questions")}>{TC.questions}</DropdownMenuItem>
          <DropdownMenuItem className={ELEMENT} onClick={() => router.push("/clone/autonomie")}>{TC.autonomie}</DropdownMenuItem>
          <DropdownMenuSeparator className="mx-3 my-1 bg-c-trait" />
          <DropdownMenuItem className={ELEMENT} onClick={() => router.push("/clone/utilisation")}>{TC.utilisation.titre}</DropdownMenuItem>
          <DropdownMenuItem className={ELEMENT} onClick={() => router.push("/clone/securite")}>{TC.securite}</DropdownMenuItem>
          <DropdownMenuItem className={ELEMENT} onClick={() => setDonnees("telecharger")}>{TC.telecharger}</DropdownMenuItem>
          <DropdownMenuItem className={ELEMENT} onClick={() => setDonnees("effacer")}>{TC.supprimerCompte}</DropdownMenuItem>
          <DropdownMenuSeparator className="mx-3 my-1 bg-c-trait" />
          <DropdownMenuItem className={ELEMENT} onClick={() => router.push("/clone/aide")}>{TC.aide}</DropdownMenuItem>
          <DropdownMenuSeparator className="mx-3 my-1 bg-c-trait" />
          <DropdownMenuItem className={`${ELEMENT} text-c-rouge`} onClick={() => setSortie(true)}>{TC.seDeconnecter}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <FenetresDonnees geste={donnees} fermer={() => setDonnees(null)} facteurs={facteurs} />
      <FenetreDeconnexion ouvert={sortie} fermer={() => setSortie(false)} />
    </>
  );
}
