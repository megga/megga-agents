import { AvisHorsLigne } from "@/components/clone/etats";
import type { Avis, Paiement } from "@/lib/clone-paiement";
import { bandeauDe, type EtatPause } from "@/lib/clone-pause";
import { AvisArgent } from "./avis-argent";
import { AvisPause, DireEtatClone } from "./pause";

/** Le seul bandeau sous l'en-tête d'une conversation, celle du clone ou d'un agent (l'ordre : lib/clone-pause.ts, bandeauDe). */
export function Bandeau({ avis, paiement, nom, pause }: { avis: Avis | null; paiement: Paiement | null; nom: string; pause: EtatPause | null }) {
  const genre = bandeauDe(pause, paiement ? avis : null);
  return (
    <>
      <DireEtatClone etat={pause} />
      {genre === "megga" || genre === "pause" ? (
        <AvisPause key={genre} etat={genre} />
      ) : genre === "argent" && avis && paiement ? (
        <AvisArgent key={`${avis.genre}-${paiement.etat}`} avis={avis} paiement={paiement} nom={nom} />
      ) : (
        <AvisHorsLigne />
      )}
    </>
  );
}
