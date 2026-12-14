import { pageClones } from "@/lib/admin/clones";
import { garde } from "@/lib/admin/garde";

// La grille des clones (décision de Julien du 06.12.2026) : 9 titulaires par page avec leur e-mail, filtrés par état,
// forfait et inscription, et par un morceau d'e-mail ; à clones.voir. En POST, comme la recherche (chercher) : un morceau
// d'adresse ne s'écrit jamais dans l'adresse d'une page. La limite (120 pages par heure et par membre) et le journal des
// recherches sont dans pageClones, pour qu'une page de l'admin qui l'appelle directement les garde aussi.
export const POST = garde({ droit: "clones.voir" }, async ({ acces, corps, db }) => pageClones(db, acces, corps));
