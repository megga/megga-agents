import { inviterSuperadmin, lireInvitation } from "@/lib/admin/invitations";
import { noter } from "@/lib/admin/journal";
import type { Base } from "@/lib/donnees/base";

/**
 * L'invitation d'un superadmin par la commande (npm run admin:inviter) : sur un poste, la commande ouvre la base nommée ;
 * en ligne, la console la crée elle-même à sa route interne (/interne/inviter, phase 6, lot 3), la base étant dans son
 * conteneur. Rend le lien (valable 7 jours, une fois) ; le geste entre au journal, sans le jeton.
 */
export async function inviterParLaCommande(b: Base, courriel: string, origine: string): Promise<string> {
  const lien = await inviterSuperadmin(b, courriel, origine);
  const invitation = (await lireInvitation(b, lien.slice(lien.lastIndexOf("/") + 1)))!;
  await noter(b, { qui: null, courriel: null, action: "invitations.commande", cible: `invitation:${invitation.id}`, resultat: "ok",
    detail: { courriel: invitation.courriel } });
  return lien;
}
