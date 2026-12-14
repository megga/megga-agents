import { peut } from "@/lib/admin/acces";
import { chercherTitulaire } from "@/lib/admin/clones";
import { compteSansClone } from "@/lib/admin/comptes";
import { garde } from "@/lib/admin/garde";
import { TA } from "@/lib/admin/textes";
import { TCA } from "@/lib/admin/textes-clones";
import { Refus } from "@/lib/agents";
import { courrielCherche, recherchePermise } from "@/lib/clone-support";

// Retrouver un titulaire pour le support (lot 4 de l'audit, B7) : par son identifiant opaque, son identifiant de support
// (Réglages › Aide de son logiciel) ou son adresse e-mail, toujours entiers, jamais par morceaux, jamais une liste ; une
// lecture sensible, à clones.voir, notée au journal. Le corps n'y est jamais : seulement la voie, l'empreinte d'une adresse
// et le titulaire trouvé. La recherche passe par ce POST : une adresse ne s'écrit jamais dans l'adresse d'une page. 30
// recherches par heure et par membre : une liste d'adresses ne se teste pas en série. Sans titulaire, un compte sans clone de
// cette adresse se dit à qui a comptes.gerer (sansClone), pour le supprimer.
export const POST = garde({ droit: "clones.voir", action: "clones.cherche", detail: () => null }, async ({ acces, corps, db, preciser }) => {
  if (!(await recherchePermise(db, acces.utilisateur))) throw new Refus(429, TCA.tropDeRecherches);
  const r = await chercherTitulaire(db, (corps as { q?: unknown } | null)?.q);
  preciser({ ...r, par: TCA.voies[r.par] });
  if (!r.titulaire) {
    // Une adresse sans titulaire mais avec un compte sans clone (une inscription inachevée) : dit à qui peut le supprimer
    // (comptes.gerer, api/admin/comptes/sans-clone), toujours en 404.
    const courriel = r.par === "courriel" && peut(acces, "comptes.gerer") ? courrielCherche((corps as { q?: unknown } | null)?.q) : null;
    if (courriel && (await compteSansClone(db, courriel))) {
      preciser({ ...r, par: TCA.voies[r.par], sansClone: true });
      return Response.json({ erreur: TA.compteSansClone, sansClone: true }, { status: 404 });
    }
    throw new Refus(404, TCA.aucunTitulaire);
  }
  return { titulaire: r.titulaire };
});
