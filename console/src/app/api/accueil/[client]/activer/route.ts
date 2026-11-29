import { Refus } from "@/lib/agents";
import { accueil, DROIT_ACCUEIL, exigerEspace } from "@/lib/accueil";
import { exiger } from "@/lib/admin/acces";
import { estObjet } from "@/lib/admin/champs";
import { garde } from "@/lib/admin/garde";
import { TA } from "@/lib/admin/textes";
import { T } from "@/lib/textes";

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
  async ({ acces, params, corps }) => {
    exigerEspace(acces);
    if (!estObjet(corps) || !Number.isInteger(corps.version) || (corps.version as number) < 1) throw new Refus(400, TA.numeroInvalide);
    // Un membre de MEGGA met en service avec clients.piloter, comme dans l'admin ; le client (externe), à travers les
    // règles du client dans l'atelier.
    if (!acces.externe) exiger(acces, "clients.piloter");
    // Seulement la dernière version que l'accueil a préparée : ni une autre version du client, ni une carte périmée
    // (deux onglets, ou MEGGA entre-temps).
    if ((await accueil.etat(params.client)).version !== corps.version) throw new Refus(409, T.versionPerimee);
    return accueil.activer(params.client, corps.version as number);
  },
);
