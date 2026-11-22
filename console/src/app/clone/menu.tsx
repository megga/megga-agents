"use client";

import { Settings } from "lucide-react";
import { useState } from "react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { TC } from "@/lib/textes-clone";
import { FenetreDeconnexion } from "./deconnexion";
import { FenetresDonnees, type GesteDonnees } from "./donnees";

/** Le menu de l'espace (l'engrenage) : Mes données, puis se déconnecter ; chaque geste ouvre sa fenêtre de confirmation. */
export function MenuClone() {
  const [donnees, setDonnees] = useState<GesteDonnees | null>(null);
  const [sortie, setSortie] = useState(false);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger aria-label={TC.reglages} title={TC.reglages} className="grid size-10 place-items-center rounded-full text-muted-ink hover:bg-hover hover:text-ink">
          <Settings className="size-[19px]" strokeWidth={1.8} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-56">
          <DropdownMenuItem onClick={() => setDonnees("telecharger")}>{TC.telecharger}</DropdownMenuItem>
          <DropdownMenuItem onClick={() => setDonnees("effacer")}>{TC.effacer}</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => setSortie(true)}>{TC.seDeconnecter}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <FenetresDonnees geste={donnees} fermer={() => setDonnees(null)} />
      <FenetreDeconnexion ouvert={sortie} fermer={() => setSortie(false)} />
    </>
  );
}
