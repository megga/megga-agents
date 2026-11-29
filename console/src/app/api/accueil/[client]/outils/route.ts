import { accueil, DROIT_ACCUEIL, exigerEspace } from "@/lib/accueil";
import { garde } from "@/lib/admin/garde";

// Les outils que MEGGA propose, et ceux que ce client a déjà branchés (lot E3), lus au nom du client.
type P = { client: string };

export const GET = garde({ droit: DROIT_ACCUEIL, client: (p: P) => p.client }, async ({ acces, params }) => {
  exigerEspace(acces);
  return accueil.outils(params.client);
});
