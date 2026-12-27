import { lireMotsDePasse, refusMotDePasse } from "@/lib/admin/compte";
import { gardeMembre } from "@/lib/admin/garde";
import { refusSiSansPreuve } from "@/lib/admin/preuve-equipe";
import { auth } from "@/lib/auth";

// Son propre mot de passe. POST { actuel, nouveau } : l'actuel est exigé, le nouveau fait 8 caractères au moins. Les autres
// sessions restent ouvertes (Déconnecter les autres appareils est un geste à part). Rien du corps au journal. Pour un membre
// de l'équipe, ou un externe qui a aussi un clone, la preuve d'identité de moins de 10 minutes d'abord, en plus de l'actuel
// (403 { erreur, preuve: true }).
export const POST = gardeMembre({ action: "compte.motDePasse", detail: () => null }, async ({ acces, corps, requete, db }) => {
  const refus = await refusSiSansPreuve(db, acces, requete);
  if (refus) return refus;
  const { actuel, nouveau } = lireMotsDePasse(corps);
  await auth()
    .api.changePassword({ body: { currentPassword: actuel, newPassword: nouveau, revokeOtherSessions: false }, headers: requete.headers })
    .catch(refusMotDePasse);
  return { ok: true };
});
