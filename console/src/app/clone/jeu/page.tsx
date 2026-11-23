import { CorpsEcran, EnTeteEcran } from "@/components/clone/en-tete";
import { auClone } from "@/lib/clone";
import { etatJeu } from "@/lib/clone-accueil";
import { gardeClone } from "@/lib/clone-garde";
import { TC } from "@/lib/textes-clone";
import { EcranJeu } from "./ecran";

// Le jeu « Qui a écrit ça ? » (lot C3.5).
export default async function PageJeu() {
  const e = await gardeClone();
  const etat = await auClone<unknown>(e.lien.titulaire, "/jeu")
    .then(etatJeu)
    .catch(() => null);
  return (
    <main className="flex h-dvh flex-col bg-side">
      <EnTeteEcran titre={TC.jeu} />
      <CorpsEcran>{etat ? <EcranJeu initial={etat} /> : <p role="alert" className="text-[14px] text-muted-ink">{TC.erreurGenerale}</p>}</CorpsEcran>
    </main>
  );
}

export const instant = false;
