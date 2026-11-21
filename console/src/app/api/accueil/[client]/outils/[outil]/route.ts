import { Refus } from "@/lib/agents";
import { accueil, DROIT_ACCUEIL } from "@/lib/accueil";
import { garde } from "@/lib/admin/garde";
import { TA } from "@/lib/admin/textes";

// Le lien où le client branche lui-même un compte (lot E3) : seulement pour un outil que MEGGA propose (l'atelier le
// vérifie). Au retour, Composio ramène sur son accueil, quand la console est servie en https.
type P = { client: string; outil: string };

export const POST = garde(
  { droit: DROIT_ACCUEIL, client: (p: P) => p.client, action: "accueil.brancher", detail: (_c, p: P) => ({ outil: p.outil }) },
  async ({ params, requete }) => {
    if (!/^[a-z0-9][a-z0-9-]{1,30}$/.test(params.outil)) throw new Refus(404, TA.introuvable);
    const origine = new URL(requete.url).origin;
    const retour = origine.startsWith("https://") ? `${origine}/accueil/${encodeURIComponent(params.client)}` : null;
    return accueil.lienOutil(params.client, params.outil, retour);
  },
);
