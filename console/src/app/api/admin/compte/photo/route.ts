import { detailPhoto, lirePhotoEnvoyee } from "@/lib/admin/compte";
import { gardeMembre } from "@/lib/admin/garde";
import { poserPhoto, retirerPhoto } from "@/lib/admin/photo";
import { refusSiSansPreuve } from "@/lib/admin/preuve-equipe";
import { auth } from "@/lib/auth";
import { refusSiClone } from "@/lib/deux-espaces";

// Sa propre photo de profil. PUT { donnees (base64), type } : vérifiée et rangée (photo.ts), puis le champ image du compte
// (Better Auth) pointe vers elle. DELETE : retirée, le compte revient à son initiale. Le journal garde le type et la taille,
// jamais les données. Pour un membre de l'équipe, l'un et l'autre attendent la preuve d'identité de moins de 10 minutes
// (403 { erreur, preuve: true }).
export const PUT = gardeMembre({ action: "compte.photo", detail: detailPhoto }, async ({ acces, corps, requete, db }) => {
  // Un compte qui a son clone : avant de ranger quoi que ce soit (lib/deux-espaces.ts).
  const ailleurs = await refusSiClone(db, acces.utilisateur);
  if (ailleurs) return ailleurs;
  const refus = await refusSiSansPreuve(acces, requete);
  if (refus) return refus;
  const { donnees, type } = lirePhotoEnvoyee(corps);
  const image = await poserPhoto(db, acces.utilisateur, donnees, type);
  await auth().api.updateUser({ body: { image }, headers: requete.headers });
  return { image };
});

export const DELETE = gardeMembre({ action: "compte.photoRetiree", detail: () => null }, async ({ acces, requete, db }) => {
  const ailleurs = await refusSiClone(db, acces.utilisateur);
  if (ailleurs) return ailleurs;
  const refus = await refusSiSansPreuve(acces, requete);
  if (refus) return refus;
  await retirerPhoto(db, acces.utilisateur);
  await auth().api.updateUser({ body: { image: null }, headers: requete.headers });
});
