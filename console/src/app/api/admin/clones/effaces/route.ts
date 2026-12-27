import { exigerPerimetreComplet } from "@/lib/admin/acces";
import { fermerComptesEffaces } from "@/lib/admin/comptes";
import { garde } from "@/lib/admin/garde";

// La fermeture des comptes effacés (E9, troisième pièce ; lib/admin/comptes.ts) : ce qu'un passage fermerait maintenant,
// TOUJOURS à vide (rien n'est fermé ni écrit), quel que soit FERMETURE_EFFACES, sur TOUS les effacements finis (le passage ne
// regarde que les derniers jours). Les titulaires (identifiants opaques) dont le compte serait fermé, et ceux laissés avec
// leur raison : à lire avant toute ouverture. Le journal du conteneur n'arrive pas chez Cloudflare : c'est la seule lecture
// de ce passage en production. À comptes.gerer, le droit de la suppression, sur un périmètre complet.
export const GET = garde({ droit: "comptes.gerer" }, async ({ acces, db }) => {
  exigerPerimetreComplet(acces);
  return fermerComptesEffaces(db, "a-vide", process.env, 0);
});
