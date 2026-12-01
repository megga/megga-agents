import { deciderRemboursement } from "@/lib/admin/argent-clones";
import { estObjet } from "@/lib/admin/champs";
import { identifiant } from "@/lib/admin/clones";
import { garde } from "@/lib/admin/garde";
import { exiger } from "@/lib/admin/acces";
import { TAC } from "@/lib/admin/textes-argent-clones";
import { TCA } from "@/lib/admin/textes-clones";
import { Refus } from "@/lib/agents";

// L'accord de Thomas sur un remboursement au-delà de 50 (lot 3 de l'audit, 3.6 ; Q2) : { geste: "accorder" } par un
// superadmin autre que celui qui l'a demandé ; { geste: "refuser" } par un superadmin ou par la personne qui l'a demandé.
// Chacun au journal.
export const POST = garde(
  {
    droit: "tarifs.regler",
    action: "clones.remboursement.accord",
    cible: (p: { id: string; demande: string }) => `clone:${p.id}`,
    detail: (c, p) => ({ demande: p.demande, geste: estObjet(c) ? c.geste : null }),
  },
  async ({ acces, params, corps, db }) => {
    exiger(acces, "clones.voir");
    const id = identifiant(params.id);
    if (!id) throw new Refus(400, TCA.identifiantInvalide);
    const geste = estObjet(corps) && (corps.geste === "accorder" || corps.geste === "refuser") ? corps.geste : null;
    if (!geste) throw new Refus(400, TCA.gesteInconnu);
    if (!/^[\w-]{16,80}$/.test(params.demande)) throw new Refus(409, TAC.demandeIntrouvable);
    await deciderRemboursement(db, acces, id, params.demande, geste);
    return { geste };
  },
);
