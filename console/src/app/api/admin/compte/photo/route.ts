import { detailPhoto, lirePhotoEnvoyee } from "@/lib/admin/compte";
import { changerPhoto, oterPhoto } from "@/lib/admin/compte-clone";
import { gardeMembre } from "@/lib/admin/garde";
import { poserPhoto, retirerPhoto } from "@/lib/admin/photo";
import { externeAvecClone, refusSiSansPreuve } from "@/lib/admin/preuve-equipe";
import { TA } from "@/lib/admin/textes";
import { auth } from "@/lib/auth";

// Sa propre photo de profil. PUT { donnees (base64), type } : vérifiée et rangée (photo.ts), puis le champ image du compte
// (Better Auth) pointe vers elle. DELETE : retirée, le compte revient à son initiale. Le journal garde le type et la taille,
// jamais les données. Pour un membre de l'équipe, ou un externe qui a aussi un clone, l'un et l'autre attendent la preuve
// d'identité de moins de 10 minutes (403 { erreur, preuve: true }). Une photo de 200 Ko fait 273 068 signes
// en base64.
export const PUT = gardeMembre({ action: "compte.photo", detail: detailPhoto, corpsMax: { octets: 300_000, refus: TA.photoTropLourde } }, async ({ acces, corps, requete, db }) => {
  const refus = await refusSiSansPreuve(db, acces, requete);
  if (refus) return refus;
  const { donnees, type } = lirePhotoEnvoyee(corps);
  if (await externeAvecClone(db, acces)) return { image: await changerPhoto(db, acces.utilisateur, donnees, type) };
  const image = await poserPhoto(db, acces.utilisateur, donnees, type);
  await auth().api.updateUser({ body: { image }, headers: requete.headers });
  return { image };
});

export const DELETE = gardeMembre({ action: "compte.photoRetiree", detail: () => null }, async ({ acces, requete, db }) => {
  const refus = await refusSiSansPreuve(db, acces, requete);
  if (refus) return refus;
  if (await externeAvecClone(db, acces)) return oterPhoto(db, acces.utilisateur);
  await retirerPhoto(db, acces.utilisateur);
  await auth().api.updateUser({ body: { image: null }, headers: requete.headers });
});
