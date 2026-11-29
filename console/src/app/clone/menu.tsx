"use client";

import { Settings } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { Facteurs } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";
import { FenetreDeconnexion } from "./deconnexion";
import { FenetresDonnees, type GesteDonnees } from "./donnees";

/**
 * Le menu de l'espace (l'engrenage) : la file « À valider » et le journal (lot C4.1), Apprendre (le mode Learning, où se
 * joue « Qui a écrit ça ? »), le portrait, les comptes (lot C2.4), les sources, les brouillons, les questions
 * (lot C3.4) et l'autonomie ; l'utilisation (les crédits du mois, docs/clone-agent/25), la sécurité (clés d'accès, double
 * authentification), Mes données, l'aide (écrire à MEGGA, l'identifiant de support), puis se déconnecter ;
 * chaque geste ouvre sa fenêtre de confirmation.
 */
export function MenuClone({ facteurs }: { facteurs: Facteurs }) {
  const [donnees, setDonnees] = useState<GesteDonnees | null>(null);
  const [sortie, setSortie] = useState(false);
  const router = useRouter();
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger aria-label={TC.reglages} title={TC.reglages} className="grid size-10 place-items-center rounded-full text-muted-ink hover:bg-hover hover:text-ink">
          <Settings className="size-[19px]" strokeWidth={1.8} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-56">
          <DropdownMenuItem onClick={() => router.push("/clone/a-valider")}>{TC.aValider}</DropdownMenuItem>
          <DropdownMenuItem onClick={() => router.push("/clone/journal")}>{TC.journal}</DropdownMenuItem>
          <DropdownMenuItem onClick={() => router.push("/clone/apprendre")}>{TC.apprendre.titre}</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => router.push("/clone/portrait")}>{TC.monPortrait}</DropdownMenuItem>
          <DropdownMenuItem onClick={() => router.push("/clone/comptes")}>{TC.mesComptes}</DropdownMenuItem>
          <DropdownMenuItem onClick={() => router.push("/clone/sources")}>{TC.mesSources}</DropdownMenuItem>
          <DropdownMenuItem onClick={() => router.push("/clone/brouillons")}>{TC.brouillons}</DropdownMenuItem>
          <DropdownMenuItem onClick={() => router.push("/clone/questions")}>{TC.questions}</DropdownMenuItem>
          <DropdownMenuItem onClick={() => router.push("/clone/autonomie")}>{TC.autonomie}</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => router.push("/clone/utilisation")}>{TC.utilisation.titre}</DropdownMenuItem>
          <DropdownMenuItem onClick={() => router.push("/clone/securite")}>{TC.securite}</DropdownMenuItem>
          <DropdownMenuItem onClick={() => setDonnees("telecharger")}>{TC.telecharger}</DropdownMenuItem>
          <DropdownMenuItem onClick={() => setDonnees("effacer")}>{TC.supprimerCompte}</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => router.push("/clone/aide")}>{TC.aide}</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => setSortie(true)}>{TC.seDeconnecter}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <FenetresDonnees geste={donnees} fermer={() => setDonnees(null)} facteurs={facteurs} />
      <FenetreDeconnexion ouvert={sortie} fermer={() => setSortie(false)} />
    </>
  );
}
