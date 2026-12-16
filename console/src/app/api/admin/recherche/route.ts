import { gardeMembre } from "@/lib/admin/garde";
import { chercher } from "@/lib/admin/recherche";

// La recherche de la console (⌘K) : ouverte à tout membre ; chaque groupe se borne lui-même aux droits du membre et à son
// périmètre (lib/admin/recherche.ts). En POST, comme la recherche d'un clone : ce qu'on tape (un nom, une adresse) ne s'écrit
// jamais dans une adresse, ni dans les journaux du serveur. Rien au journal de l'admin : aucun geste n'est fait.
export const POST = gardeMembre({}, async ({ acces, db, corps }) => {
  const q = (corps as { q?: unknown } | null)?.q;
  return chercher(db, acces, typeof q === "string" ? q : "");
});
