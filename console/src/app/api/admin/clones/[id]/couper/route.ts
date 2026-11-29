import { couperClone, identifiant } from "@/lib/admin/clones";
import { garde } from "@/lib/admin/garde";
import { TCA } from "@/lib/admin/textes-clones";
import { Refus } from "@/lib/agents";

// Couper un clone (lot C1.6) : une seule personne de MEGGA, tout de suite (décision de Julien du 21.11.2026). Le clone passe
// en pause, le titulaire ne peut pas le relancer et il est prévenu. Noté au journal.
export const POST = garde(
  { droit: "clones.gerer", action: "clones.coupe", cible: (p: { id: string }) => `clone:${p.id}`, detail: () => null },
  async ({ params, db }) => {
    const id = identifiant(params.id);
    if (!id) throw new Refus(400, TCA.identifiantInvalide);
    await couperClone(db, id);
    return { coupe: true };
  },
);
