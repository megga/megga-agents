import { Refus } from "@/lib/agents";
import { accueil, DROIT_ACCUEIL } from "@/lib/accueil";
import { estObjet } from "@/lib/admin/champs";
import { garde } from "@/lib/admin/garde";
import { TA } from "@/lib/admin/textes";

// Mettre en service l'agent que l'accueil a préparé : { version }. L'appel part au nom du client (X-Megga-Client), pas de
// MEGGA : l'atelier exige un essai d'abord et refuse une version qui changerait ce que MEGGA règle (atelier/regles.py).
// D'où le droit de préparer, et non clients.piloter : c'est le client qui met son propre agent en service.
type P = { client: string };

export const POST = garde(
  {
    droit: DROIT_ACCUEIL,
    client: (p: P) => p.client,
    action: "accueil.activer",
    detail: (corps) => ({ version: estObjet(corps) && Number.isInteger(corps.version) ? corps.version : null }),
  },
  async ({ params, corps }) => {
    if (!estObjet(corps) || !Number.isInteger(corps.version) || (corps.version as number) < 1) throw new Refus(400, TA.numeroInvalide);
    return accueil.activer(params.client, corps.version as number);
  },
);
