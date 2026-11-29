import { identifiant, refuserParrainageClone } from "@/lib/admin/clones";
import { estObjet } from "@/lib/admin/champs";
import { garde } from "@/lib/admin/garde";
import { TCA } from "@/lib/admin/textes-clones";
import { Refus } from "@/lib/agents";

// Refuser le parrainage d'un titulaire filleul encore inscrit ({ filleul }, docs/parrainage.md) : personne ne sera crédité.
// Un identifiant opaque seulement part à la porte. Noté au journal.

const filleul = (c: unknown) => (estObjet(c) ? identifiant(c.filleul) : null);

export const POST = garde(
  { droit: "clones.gerer", action: "clones.parrainage_refuse", cible: (_, c) => (filleul(c) ? `clone:${filleul(c)}` : null), detail: () => null },
  async ({ corps }) => {
    const id = filleul(corps);
    if (!id) throw new Refus(400, TCA.identifiantInvalide);
    await refuserParrainageClone(id);
    return { filleul: id, etat: "refuse" };
  },
);
