import { garde } from "@/lib/admin/garde";
import { renouvelerInvitation, retirerInvitation } from "@/lib/admin/invitations";

// Renvoyer une invitation (expirée ou non) : un jeton neuf, sept jours de plus ; le lien n'est rendu qu'ici, une fois, et le
// journal n'en garde rien (le corps est vide). Aucun e-mail ne part.
export const POST = garde(
  { droit: "equipe.gerer", action: "invitations.renvoyer", cible: (p: { id: string }) => `invitation:${p.id}`, detail: () => null },
  async ({ acces, params, db }) => {
    const { invitation, lien } = await renouvelerInvitation(db, acces, params.id);
    return Response.json({ invitation, lien });
  },
);

// Retirer une invitation, en attente ou expirée (204) : son lien ne vaut plus rien.
export const DELETE = garde(
  { droit: "equipe.gerer", action: "invitations.retirer", cible: (p: { id: string }) => `invitation:${p.id}` },
  async ({ acces, params, db }) => {
    await retirerInvitation(db, acces, params.id);
  },
);
