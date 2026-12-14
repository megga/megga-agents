import { exigerArgent, portailClone } from "@/lib/admin/argent-clones";
import { identifiant } from "@/lib/admin/clones";
import { garde } from "@/lib/admin/garde";
import { TCA } from "@/lib/admin/textes-clones";
import { Refus } from "@/lib/agents";

// Le portail de Stripe d'un titulaire (lot 3 de l'audit, 3.6 ; toile v282, « Ouvrir le portail ») : une session créée derrière
// une confirmation, que le membre ouvre tout de suite (elle est courte : elle ne s'envoie pas). Les gestes de l'argent :
// tarifs.regler sur un périmètre complet, pour qui voit les clones ; noté au journal, sans l'adresse.
export const POST = garde(
  { droit: "tarifs.regler", action: "clones.portail", cible: (p: { id: string }) => `clone:${p.id}`, detail: () => null },
  async ({ acces, params }) => {
    exigerArgent(acces);
    const id = identifiant(params.id);
    if (!id) throw new Refus(400, TCA.identifiantInvalide);
    return { url: await portailClone(id) };
  },
);
