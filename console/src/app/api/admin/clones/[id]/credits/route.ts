import { exigerArgent, lireCle, offrirCreditsClone } from "@/lib/admin/argent-clones";
import { estObjet } from "@/lib/admin/champs";
import { identifiant } from "@/lib/admin/clones";
import { garde } from "@/lib/admin/garde";
import { TAC } from "@/lib/admin/textes-argent-clones";
import { TCA } from "@/lib/admin/textes-clones";
import { Refus } from "@/lib/agents";

// Offrir des crédits à un titulaire (lot 3 de l'audit, 3.6 ; toile v282, onglet Argent) : 50, 100 ou 500, avec un motif, que
// le journal garde. Le geste commercial de l'équipe, comme les autres gestes de l'argent : tarifs.regler sur un périmètre
// complet, pour qui voit les clones. La clé de la fenêtre, gardée tant que le geste n'a pas abouti : un double clic ou une
// réponse perdue ne donnent qu'une fois.
export const POST = garde(
  {
    droit: "tarifs.regler",
    action: "clones.credits",
    cible: (p: { id: string }) => `clone:${p.id}`,
    detail: (c) => (estObjet(c) ? { credits: c.credits, motif: typeof c.motif === "string" ? c.motif.trim() : null } : null),
  },
  async ({ acces, params, corps }) => {
    exigerArgent(acces);
    const id = identifiant(params.id);
    if (!id) throw new Refus(400, TCA.identifiantInvalide);
    const c = estObjet(corps) ? corps : {};
    const motif = typeof c.motif === "string" ? c.motif.trim() : "";
    if (!motif || [...motif].length > 200) throw new Refus(400, TAC.motifManquant);
    const cle = lireCle(c.cle);
    if (!cle) throw new Refus(400, TCA.gesteInconnu);
    return { credits: await offrirCreditsClone(id, c.credits, cle) };
  },
);
