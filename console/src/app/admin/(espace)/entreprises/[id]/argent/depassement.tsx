"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Confirmation } from "@/components/admin/confirmation";
import { envoyer, refusDe } from "@/components/admin/envoyer";
import { useNote } from "@/components/admin/note";
import { CHAMP } from "@/components/admin/gestes-dossier";
import { TE } from "@/lib/admin/textes-entreprises";
import { plafondSaisi, type ChoixDepassement } from "@/lib/depassement";

/**
 * Noter le choix de l'entreprise pour ses conversations épuisées : l'autre que le sien, ou les deux tant qu'elle n'a pas
 * choisi. Le paiement à l'usage se note avec son plafond, et le plafond se change ensuite de la même façon.
 */
export function ChoisirDepassement({ id, choix, plafond, devise }: { id: string; choix: ChoixDepassement | null; plafond: number | null; devise: string }) {
  const router = useRouter();
  const dire = useNote();
  const [saisie, setSaisie] = useState(plafond === null ? "" : String(plafond).replace(".", ","));
  return (["usage", "arret"] as const).filter((c) => c === "usage" || c !== choix).map((c) => {
    const change = c === choix;
    return (
      <Confirmation key={c} titre={change ? TE.changerPlafondTitre : TE.depassementTitres[c]} effet={change ? TE.changerPlafondEffet : TE.depassementEffets[c]}
        bouton={change ? TE.changerPlafond : TE.depassementBoutons[c]}
        champ={c === "usage" && (
          <label className="flex flex-col gap-1.5 text-[14px]">
            {TE.plafondChamp(devise)}
            <input className={CHAMP} inputMode="decimal" autoComplete="off" value={saisie} onChange={(e) => setSaisie(e.target.value)} />
          </label>
        )}
        onConfirmer={async () => {
          const montant = plafondSaisi(saisie);
          if (c === "usage" && montant === undefined) throw new Error(TE.plafondInvalide);
          try {
            await envoyer(`/api/admin/clients/${encodeURIComponent(id)}/depassement`, "PUT", c === "usage" ? { choix: c, plafond: montant } : { choix: c });
          } catch (e) {
            throw new Error(refusDe(e).erreur);
          }
          dire(TE.depassementNote);
          router.refresh();
        }}>
        {change ? TE.changerPlafond : TE.depassementBoutons[c]}
      </Confirmation>
    );
  });
}
