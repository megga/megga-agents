import { notFound, redirect } from "next/navigation";
import { estDevise } from "@/lib/admin/argent-devises";
import { bascule, quiDe, routeArgent, vuesOuvertes, type Qui, type VueArgent } from "@/lib/admin/argent-ecran";
import { clonesBranches } from "@/lib/admin/clones";
import { gardePage } from "@/lib/admin/garde";

// L'entrée commune des pages d'Argent : le membre (gardePage), ce que ses droits ouvrent de chaque côté (vuesOuvertes), le
// côté demandé par ?qui=. Une vue fermée de ce côté mène à celle qui l'est (routeArgent) ; rien d'ouvert : la page n'existe
// pas (404), comme pour toute page de la console sans son droit. Lecture n'a ni couts.voir ni clones.voir. La devise de
// lecture (?devise=) suit chaque lien d'une vue à l'autre.

export async function entreeArgent(vue: VueArgent, recherche: Promise<Record<string, string | string[] | undefined>>) {
  const a = await gardePage();
  const ouvertes = vuesOuvertes(a, clonesBranches());
  // Sans côté dans l'adresse, un membre qui n'a que les clones (clones.voir seul, la barre le mène au parrainage) y arrive
  // tout droit, sans détour par une redirection.
  const { qui: demande, devise: d } = await recherche;
  // La devise de lecture (?devise=), gardée d'une vue à l'autre comme dans la bascule ; seul le mois la lit.
  const devise = estDevise(d) ? d : null;
  const r = routeArgent(ouvertes, vue, demande === undefined && !ouvertes.entreprises.length ? "clones" : quiDe(demande), devise);
  if (!r) notFound();
  if ("vers" in r) redirect(r.vers);
  const qui: Qui = r.qui;
  return { a, qui, vues: ouvertes[qui], bascule: bascule(ouvertes, vue, devise), devise };
}
