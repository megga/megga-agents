import { Tete } from "@/components/console/tete";
import { gardeClone } from "@/lib/clone-garde";
import { TC } from "@/lib/textes-clone";
import { Deconnexion } from "./deconnexion";

// L'espace du clone (lot C1.4b) : la porte d'entrée. La conversation avec le clone arrive au lot C1.5, « Mes données » au C1.4c.
export default async function EspaceClone() {
  const e = await gardeClone();
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-side px-4 py-10">
      <Tete couleur={0} yeux={0} className="flotte w-[140px]" />
      <h1 className="m-0 text-[26px] font-extrabold tracking-[-0.02em]">{TC.espaceTitre}</h1>
      <p className="m-0 text-[15px] text-muted-ink">{e.prenom}</p>
      <Deconnexion />
    </main>
  );
}

export const instant = false;
