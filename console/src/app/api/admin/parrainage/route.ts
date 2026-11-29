import { Refus } from "@/lib/agents";
import { peutReglerForfaits } from "@/lib/admin/acces";
import { atelier } from "@/lib/admin/atelier";
import { garde } from "@/lib/admin/garde";
import { TA } from "@/lib/admin/textes";
import { TP } from "@/lib/admin/textes-parrainage";
import { reglageValable } from "@/lib/parrainage";

// Le réglage du parrainage des entreprises (docs/parrainage.md) : ouvert ou fermé, les conversations du parrain et du
// filleul, le plafond annuel. Il vaut pour tous les clients : réservé à un périmètre complet, comme les forfaits. Le réglage
// entier part à l'atelier, qui le valide encore (422, champ par champ) ; le journal le garde, ce ne sont que des nombres.

export const PUT = garde({ droit: "tarifs.regler", action: "parrainage.regler" }, async ({ acces, corps }) => {
  if (!peutReglerForfaits(acces)) throw new Refus(403, TA.sansDroit);
  if (!reglageValable(corps)) throw new Refus(400, TP.reglageInvalide);
  return atelier.reglerParrainage(corps);
});
