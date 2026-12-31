import { Refus } from "@/lib/agents";
import { accueil, DROIT_ACCUEIL, exigerClientSeul } from "@/lib/accueil";
import { garde } from "@/lib/admin/garde";
import { TA } from "@/lib/admin/textes";
import { IDENTIFIANT_CLE } from "@/lib/cles-client";

// Retirer une clé du client, tout de suite, par son identifiant : au client seul, comme la créer.
type P = { client: string; cle: string };

export const DELETE = garde(
  { droit: DROIT_ACCUEIL, client: (p: P) => p.client, action: "accueil.cle_retiree", detail: (_c, p: P) => ({ id: IDENTIFIANT_CLE.test(p.cle) ? p.cle : null }) },
  async ({ acces, params }) => {
    exigerClientSeul(acces);
    if (!IDENTIFIANT_CLE.test(params.cle)) throw new Refus(400, TA.cleInvalide);
    if ((await accueil.retirerCle(params.client, params.cle)).retiree === false) throw new Refus(404, TA.cleHorsService);
  },
);
