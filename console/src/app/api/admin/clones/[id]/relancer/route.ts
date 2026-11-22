import { type GesteRelance, identifiant, relancerClone } from "@/lib/admin/clones";
import { estObjet } from "@/lib/admin/champs";
import { garde } from "@/lib/admin/garde";
import { TCA } from "@/lib/admin/textes-clones";
import { Refus } from "@/lib/agents";

// Relancer un clone coupé (lot C1.6), à deux : { geste: "demander" } par la première personne, puis { geste: "confirmer" }
// par une autre, dans les 24 heures. Le geste voulu est dit : un geste qui ne correspond plus à l'état est refusé (409).
// Chacun est noté au journal, avec son geste.
export const POST = garde(
  { action: "clones.relance", droit: "clones.gerer", cible: (p: { id: string }) => `clone:${p.id}`, detail: () => null },
  async ({ acces, params, corps, db, preciser }) => {
    const id = identifiant(params.id);
    if (!id) throw new Refus(400, TCA.identifiantInvalide);
    const geste = estObjet(corps) && (corps.geste === "demander" || corps.geste === "confirmer") ? (corps.geste as GesteRelance) : null;
    if (!geste) throw new Refus(400, TCA.gesteInconnu);
    preciser({ geste });
    await relancerClone(db, acces, id, geste);
    return { geste };
  },
);
