import { deciderRemboursement, exigerArgent } from "@/lib/admin/argent-clones";
import { estObjet } from "@/lib/admin/champs";
import { identifiant } from "@/lib/admin/clones";
import { garde } from "@/lib/admin/garde";
import { TAC } from "@/lib/admin/textes-argent-clones";
import { TCA } from "@/lib/admin/textes-clones";
import { Refus } from "@/lib/agents";

// Un remboursement ouvert d'un titulaire (lot 3 de l'audit, 3.6 ; Q2) : { geste: "accorder" } une demande au-delà de 50, par
// un superadmin autre que celui qui l'a demandée ; { geste: "reprendre" } un remboursement en cours dont la réponse s'est
// perdue (la même clé : jamais un second avoir) ; { geste: "refuser" } une demande, par un superadmin ou par qui l'a demandée ;
// { geste: "clore" } une ligne en cours qui ne se reprendra plus, par un superadmin, après avoir regardé chez Stripe.
// Chacun au journal. Les gestes de l'argent : tarifs.regler sur un périmètre complet, pour qui voit les clones.
export const POST = garde(
  {
    droit: "tarifs.regler",
    action: "clones.remboursement.accord",
    cible: (p: { id: string; demande: string }) => `clone:${p.id}`,
    detail: (c, p) => ({ demande: p.demande, geste: estObjet(c) ? c.geste : null }),
  },
  async ({ acces, params, corps, db }) => {
    exigerArgent(acces);
    const id = identifiant(params.id);
    if (!id) throw new Refus(400, TCA.identifiantInvalide);
    const geste = estObjet(corps) && ["accorder", "reprendre", "refuser", "clore"].includes(String(corps.geste)) ? (corps.geste as "accorder" | "reprendre" | "refuser" | "clore") : null;
    if (!geste) throw new Refus(400, TCA.gesteInconnu);
    if (!/^[\w-]{16,80}$/.test(params.demande)) throw new Refus(409, TAC.demandeIntrouvable);
    await deciderRemboursement(db, acces, id, params.demande, geste);
    return { geste };
  },
);
