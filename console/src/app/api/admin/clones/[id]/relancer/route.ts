import { identifiant, relancerClone } from "@/lib/admin/clones";
import { garde } from "@/lib/admin/garde";
import { TCA } from "@/lib/admin/textes-clones";
import { Refus } from "@/lib/agents";

// Relancer un clone coupé (lot C1.6), à deux : la première personne demande, une autre confirme dans les 24 heures. Chaque
// geste est noté au journal, sous son propre nom (demande, puis relance).
export const POST = garde(
  { action: "clones.relance", droit: "clones.gerer", cible: (p: { id: string }) => `clone:${p.id}`, detail: () => null },
  async ({ acces, params, db, preciser }) => {
    const id = identifiant(params.id);
    if (!id) throw new Refus(400, TCA.identifiantInvalide);
    const etape = await relancerClone(db, acces, id);
    preciser({ etape });
    return { etape };
  },
);
