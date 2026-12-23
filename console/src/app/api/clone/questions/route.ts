import { origineAdmise } from "@/lib/admin/garde";
import { auClone, RefusPorte } from "@/lib/clone";
import type { Question } from "@/lib/clone-accueil";
import { titulaireDe } from "@/lib/clone-session";
import { jsonBorne } from "@/lib/corps-borne";
import { TC } from "@/lib/textes-clone";
import { connection } from "next/server";

// Les questions du clone (lot C3.4) : une personne lue souvent, un fait lu qui contredit ce que le titulaire a dit. Oui ou
// non, au clic, à l'écran.

const refus = (statut: number, erreur: string = TC.erreurGenerale) => Response.json({ erreur }, { status: statut, headers: { "cache-control": "no-store" } });

export async function GET(requete: Request): Promise<Response> {
  await connection(); // à la requête seulement, jamais pré-rendue à la construction
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  try {
    return Response.json(await auClone<Question[]>(t.lien.titulaire, "/questions"), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("questions du clone :", e instanceof RefusPorte ? e.statut : "panne");
    return refus(503);
  }
}

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  const c = (await jsonBorne(requete)) as { id?: unknown; oui?: unknown } | null;
  const id = Number(c?.id);
  if (!c || !Number.isInteger(id) || id <= 0 || typeof c.oui !== "boolean") return refus(400, TC.erreurChamps);
  try {
    await auClone(t.lien.titulaire, "/questions/repondre", { id, oui: c.oui });
    return Response.json({ ok: true }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return refus(e instanceof RefusPorte && e.statut === 400 ? 400 : 503);
  }
}
