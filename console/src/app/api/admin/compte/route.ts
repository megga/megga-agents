import { detailNom, lireNom } from "@/lib/admin/compte";
import { gardeMembre } from "@/lib/admin/garde";
import { refusSiSansPreuve } from "@/lib/admin/preuve-equipe";
import { auth } from "@/lib/auth";
import { refusSiClone } from "@/lib/deux-espaces";

// Son propre nom affiché. PATCH { nom } : 1 à 80 caractères, sans les espaces autour ; noté au journal. Pour un membre de
// l'équipe, la preuve d'identité de moins de 10 minutes d'abord (403 { erreur, preuve: true }). L'adresse change à part
// (api/admin/compte/courriel).
export const PATCH = gardeMembre({ action: "compte.nom", detail: detailNom }, async ({ acces, corps, requete, db }) => {
  // Un compte qui a son clone : son prénom se change dans son clone (lib/deux-espaces.ts).
  const ailleurs = await refusSiClone(db, acces.utilisateur);
  if (ailleurs) return ailleurs;
  const refus = await refusSiSansPreuve(acces, requete);
  if (refus) return refus;
  const nom = lireNom(corps);
  await auth().api.updateUser({ body: { name: nom }, headers: requete.headers });
  return { nom };
});
