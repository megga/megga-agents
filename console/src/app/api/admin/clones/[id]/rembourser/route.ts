import { exigerArgent, lireCle, rembourserClone } from "@/lib/admin/argent-clones";
import { lireMotif } from "@/lib/admin/argent-clones-vue";
import { estObjet } from "@/lib/admin/champs";
import { identifiant } from "@/lib/admin/clones";
import { garde } from "@/lib/admin/garde";
import { TAC } from "@/lib/admin/textes-argent-clones";
import { TCA } from "@/lib/admin/textes-clones";
import { Refus } from "@/lib/agents";

// Rembourser une facture d'un titulaire (lot 3 de l'audit, 3.6 ; Q2 : toujours un avoir de Stripe, motif obligatoire) : jusqu'à
// 50 rendus sur la facture, tout de suite ; au-delà, une demande qui attend l'accord de Thomas. Les gestes de l'argent :
// tarifs.regler sur un périmètre complet, pour qui voit les clones. Le montant, la facture et le motif au journal.
export const POST = garde(
  {
    droit: "tarifs.regler",
    action: "clones.remboursement",
    cible: (p: { id: string }) => `clone:${p.id}`,
    detail: (c) => (estObjet(c) ? { facture: c.facture, montant: c.montant, motif: c.motif, autre: c.autre } : null),
  },
  async ({ acces, params, corps, db, preciser }) => {
    exigerArgent(acces);
    const id = identifiant(params.id);
    if (!id) throw new Refus(400, TCA.identifiantInvalide);
    const c = estObjet(corps) ? corps : {};
    const motif = lireMotif(c.motif, c.autre);
    if (!motif) throw new Refus(400, TAC.motifManquant);
    const cle = lireCle(c.cle);
    if (!cle) throw new Refus(400, TCA.gesteInconnu);
    const r = await rembourserClone(db, acces, id, { facture: c.facture, montant: c.montant, motif, cle });
    preciser({ facture: c.facture, montant: r.montant, devise: r.devise, motif, fait: r.fait });
    return r;
  },
);
