import { origineAdmise } from "@/lib/admin/garde";
import { auClone, RefusPorte } from "@/lib/clone";
import type { Portrait } from "@/lib/clone-accueil";
import { titulaireDe, titulaireDuCompte } from "@/lib/clone-session";
import { jsonBorne } from "@/lib/corps-borne";
import { TC } from "@/lib/textes-clone";
import { connection } from "next/server";

// Le portrait du clone (lot C2.3) : le lire, et le corriger d'un geste (une ligne retirée, une mission acceptée ou refusée).
// Une correction, une mission acceptée ou refusée partent au clic, à l'écran ; retirer une ligne s'y confirme d'abord, sauf
// le retrait d'une mission proposée à l'écran 8 de l'onboarding (une croix, comme la toile O8, avant que rien n'ait
// commencé).

const refus = (statut: number, erreur: string = TC.erreurGenerale) => Response.json({ erreur }, { status: statut, headers: { "cache-control": "no-store" } });
const GENRES = ["fait", "personne", "regle", "mission"];

export async function GET(requete: Request): Promise<Response> {
  await connection(); // à la requête seulement, jamais pré-rendue à la construction
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  try {
    return Response.json(await auClone<Portrait>(t.lien.titulaire, "/portrait"), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("portrait du clone :", e instanceof RefusPorte ? e.statut : "panne");
    return refus(503);
  }
}

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  // Depuis l'onboarding (une mission retirée à l'écran 8), l'onglet dit son compte.
  const t = await titulaireDuCompte(requete);
  if (!t) return refus(401);
  const c = (await jsonBorne(requete)) as { genre?: unknown; id?: unknown; valeur?: unknown; supprimer?: unknown } | null;
  const id = Number(c?.id);
  if (!c || !GENRES.includes(String(c.genre)) || !Number.isInteger(id) || id <= 0) return refus(400, TC.erreurChamps);
  const corps = c.supprimer === true ? { genre: c.genre, id, supprimer: true } : typeof c.valeur === "string" && c.valeur.trim() ? { genre: c.genre, id, valeur: c.valeur.trim().slice(0, 2000) } : null;
  if (!corps) return refus(400, TC.erreurChamps);
  try {
    await auClone(t.lien.titulaire, "/portrait/corriger", corps);
    return Response.json({ ok: true }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    const statut = e instanceof RefusPorte ? e.statut : 503;
    // Un secret refusé par la porte se dit comme tel ; un autre refus, comme un champ à revoir.
    if (statut === 400 && e instanceof RefusPorte && /secret/.test(e.message)) return refus(400, TC.erreurSecret);
    return statut === 400 ? refus(400, TC.erreurChamps) : refus(503);
  }
}
