import { codeParrainageClone, identifiant } from "@/lib/admin/clones";
import { estObjet } from "@/lib/admin/champs";
import { garde } from "@/lib/admin/garde";
import { TCA } from "@/lib/admin/textes-clones";
import { TP } from "@/lib/admin/textes-parrainage";
import { Refus } from "@/lib/agents";

// Suspendre ou rétablir le code de parrainage d'un titulaire ({ titulaire, suspendu }, docs/parrainage.md) : suspendu, il ne
// vaut plus et le titulaire ne peut pas en créer un autre. Un identifiant opaque seulement part à la porte. Noté au journal.

const titulaire = (c: unknown) => (estObjet(c) ? identifiant(c.titulaire) : null);
const suspendu = (c: unknown) => (estObjet(c) && typeof c.suspendu === "boolean" ? c.suspendu : null);

export const POST = garde(
  {
    droit: "clones.gerer",
    action: "clones.parrainage_code",
    cible: (_, c) => (titulaire(c) ? `clone:${titulaire(c)}` : null),
    detail: (c) => ({ suspendu: suspendu(c) }),
  },
  async ({ corps }) => {
    const id = titulaire(corps);
    if (!id) throw new Refus(400, TCA.identifiantInvalide);
    const s = suspendu(corps);
    if (s === null) throw new Refus(400, TP.suspenduInvalide);
    await codeParrainageClone(id, s);
    return { titulaire: id, suspendu: s };
  },
);
