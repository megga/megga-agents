import { detailNom, lireNom } from "@/lib/admin/compte";
import { changerNom } from "@/lib/admin/compte-clone";
import { gardeMembre } from "@/lib/admin/garde";
import { externeAvecClone, refusSiSansPreuve } from "@/lib/admin/preuve-equipe";
import { auth } from "@/lib/auth";

// Son propre nom affiché. PATCH { nom } : 1 à 80 caractères, sans les espaces autour ; noté au journal. Pour un membre de
// l'équipe, ou un externe qui a aussi un clone, la preuve d'identité de moins de 10 minutes d'abord (403 { erreur, preuve: true }).
// Le nom d'un tel externe ne touche pas au prénom de son clone (lib/admin/compte-clone.ts). L'adresse change à part
// (api/admin/compte/courriel).
export const PATCH = gardeMembre({ action: "compte.nom", detail: detailNom }, async ({ acces, corps, requete, db }) => {
  const refus = await refusSiSansPreuve(db, acces, requete);
  if (refus) return refus;
  const nom = lireNom(corps);
  if (await externeAvecClone(db, acces)) await changerNom(db, acces.utilisateur, nom);
  else await auth().api.updateUser({ body: { name: nom }, headers: requete.headers });
  return { nom };
});
