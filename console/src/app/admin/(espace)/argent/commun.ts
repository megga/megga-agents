import { notFound, redirect } from "next/navigation";
import { bascule, quiDe, routeArgent, vuesOuvertes, type Qui, type VueArgent } from "@/lib/admin/argent-ecran";
import { clonesBranches } from "@/lib/admin/clones";
import { gardePage } from "@/lib/admin/garde";

// L'entrée commune des pages d'Argent : le membre (gardePage), ce que ses droits ouvrent de chaque côté (vuesOuvertes), le
// côté demandé par ?qui=. Une vue fermée de ce côté mène à celle qui l'est (routeArgent) ; rien d'ouvert : la page n'existe
// pas (404), comme pour toute page de la console sans son droit. Lecture n'a ni couts.voir ni clones.voir.

export async function entreeArgent(vue: VueArgent, recherche: Promise<Record<string, string | string[] | undefined>>) {
  const a = await gardePage();
  const ouvertes = vuesOuvertes(a, clonesBranches());
  // Sans côté dans l'adresse, un membre qui n'a que les clones (clones.voir seul, la barre le mène au parrainage) y arrive
  // tout droit, sans détour par une redirection.
  const demande = (await recherche).qui;
  const r = routeArgent(ouvertes, vue, demande === undefined && !ouvertes.entreprises.length ? "clones" : quiDe(demande));
  if (!r) notFound();
  if ("vers" in r) redirect(r.vers);
  const qui: Qui = r.qui;
  return { a, qui, vues: ouvertes[qui], bascule: bascule(ouvertes, vue) };
}
