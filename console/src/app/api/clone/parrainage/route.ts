import { origineAdmise } from "@/lib/admin/garde";
import { auClone, RefusPorte } from "@/lib/clone";
import { titulaireDe } from "@/lib/clone-session";
import { jsonBorne } from "@/lib/corps-borne";
import { vueClone } from "@/lib/parrainage";
import { TC } from "@/lib/textes-clone";
import { connection } from "next/server";

// Le parrainage d'un titulaire (docs/parrainage.md) : le relire (GET /parrainage de la porte), et un nouveau code (POST
// /parrainage/code, qui rend la même vue), l'ancien cessant de valoir. Le titulaire confirme le geste à l'écran avant cet
// appel. La porte refuse un nouveau code (409) quand MEGGA a suspendu le sien ; suspendu, la vue n'a ni code ni lien.

const refus = (statut: number, erreur: string = TC.erreurGenerale) => Response.json({ erreur }, { status: statut, headers: { "cache-control": "no-store" } });
const lu = (corps: unknown) => Response.json(vueClone(corps), { headers: { "cache-control": "no-store" } });

export async function GET(requete: Request): Promise<Response> {
  await connection(); // à la requête seulement, jamais pré-rendue à la construction
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  try {
    return lu(await auClone<unknown>(t.lien.titulaire, "/parrainage"));
  } catch (e) {
    console.error("parrainage du clone :", e instanceof RefusPorte ? e.statut : "panne");
    return refus(503);
  }
}

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  const c = (await jsonBorne(requete)) as { geste?: unknown } | null;
  if (c?.geste !== "code") return refus(400, TC.erreurChamps);
  try {
    // La porte rend la vue entière, avec le nouveau code.
    return lu(await auClone<unknown>(t.lien.titulaire, "/parrainage/code", {}));
  } catch (e) {
    const statut = e instanceof RefusPorte ? e.statut : 503;
    console.error("nouveau code de parrainage :", statut);
    return statut === 403 || statut === 409 ? refus(409, TC.parrainageSuspendu) : refus(503);
  }
}
