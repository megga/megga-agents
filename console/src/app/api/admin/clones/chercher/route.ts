import { chercherTitulaire } from "@/lib/admin/clones";
import { garde } from "@/lib/admin/garde";
import { TCA } from "@/lib/admin/textes-clones";
import { Refus } from "@/lib/agents";
import { recherchePermise } from "@/lib/clone-support";

// Retrouver un titulaire pour le support (lot 4 de l'audit, B7) : par son identifiant opaque, son identifiant de support
// (Réglages › Aide de son logiciel) ou son adresse e-mail, toujours entiers, jamais par morceaux, jamais une liste ; une
// lecture sensible, à clones.voir, notée au journal. Le corps n'y est jamais : seulement la voie, l'empreinte d'une adresse
// et le titulaire trouvé. La recherche passe par ce POST : une adresse ne s'écrit jamais dans l'adresse d'une page. 30
// recherches par heure et par membre : une liste d'adresses ne se teste pas en série.
export const POST = garde({ droit: "clones.voir", action: "clones.cherche", detail: () => null }, async ({ acces, corps, db, preciser }) => {
  if (!(await recherchePermise(db, acces.utilisateur))) throw new Refus(429, TCA.tropDeRecherches);
  const r = await chercherTitulaire(db, (corps as { q?: unknown } | null)?.q);
  preciser({ ...r, par: TCA.voies[r.par] });
  if (!r.titulaire) throw new Refus(404, TCA.aucunTitulaire);
  return { titulaire: r.titulaire };
});
