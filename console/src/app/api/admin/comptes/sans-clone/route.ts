import { exigerPerimetreComplet } from "@/lib/admin/acces";
import { supprimerCompteSansClone } from "@/lib/admin/comptes";
import { estObjet } from "@/lib/admin/champs";
import { garde } from "@/lib/admin/garde";
import { TCA } from "@/lib/admin/textes-clones";
import { Refus } from "@/lib/agents";
import { courrielCherche, empreinteCourriel, recherchePermise } from "@/lib/clone-support";

// Supprimer un compte sans clone (une inscription qui n'a pas abouti), pour que l'adresse redevienne libre. Corps :
// { courriel }, jamais dans l'adresse de la requête ; le journal n'en garde que l'empreinte (empreinteCourriel), comme la
// recherche d'un titulaire. Compté avec les recherches du membre (30 par heure) : une liste d'adresses ne se teste pas en
// série. Un compte de client seulement (compteSansClone) : ni lié à un clone, ni de l'équipe, ni d'une entreprise ; sur un
// périmètre complet, comme la suppression d'un titulaire.
export const POST = garde({ droit: "comptes.gerer", action: "comptes.supprime", detail: () => null }, async ({ acces, corps, db, preciser }) => {
  exigerPerimetreComplet(acces);
  const courriel = courrielCherche(estObjet(corps) ? corps.courriel : null);
  if (!courriel) throw new Refus(400, TCA.rechercheInvalide);
  preciser({ par: TCA.voies.courriel, empreinte: empreinteCourriel(courriel) });
  if (!(await recherchePermise(db, acces.utilisateur))) throw new Refus(429, TCA.tropDeRecherches);
  await supprimerCompteSansClone(db, acces, courriel);
  return { supprime: true };
});
