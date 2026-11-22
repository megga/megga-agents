import { accueil, DROIT_ACCUEIL, exigerEspace } from "@/lib/accueil";
import { garde } from "@/lib/admin/garde";

// Ce que l'agent d'accueil a noté pour ce client (notes, modèle, prénom, dernier brouillon), lu au nom du client.
type P = { client: string };

export const GET = garde({ droit: DROIT_ACCUEIL, client: (p: P) => p.client }, async ({ acces, params }) => {
  exigerEspace(acces);
  return accueil.etat(params.client);
});
