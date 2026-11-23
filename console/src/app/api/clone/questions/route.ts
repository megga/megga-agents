import { origineAdmise } from "@/lib/admin/garde";
import { auClone, RefusPorte } from "@/lib/clone";
import type { Question } from "@/lib/clone-accueil";
import { titulaireDe } from "@/lib/clone-session";
import { TC } from "@/lib/textes-clone";

// Les questions du clone (lot C3.4) : une personne lue souvent, un fait lu qui contredit ce que le titulaire a dit. Oui ou
// non, confirmé à l'écran avant cet appel.

const refus = (statut: number, erreur: string = TC.erreurGenerale) => Response.json({ erreur }, { status: statut, headers: { "cache-control": "no-store" } });

export async function GET(requete: Request): Promise<Response> {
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
  const c = (await requete.json().catch(() => null)) as { id?: unknown; oui?: unknown } | null;
  const id = Number(c?.id);
  if (!c || !Number.isInteger(id) || id <= 0 || typeof c.oui !== "boolean") return refus(400, TC.erreurChamps);
  try {
    await auClone(t.lien.titulaire, "/questions/repondre", { id, oui: c.oui });
    return Response.json({ ok: true }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return refus(e instanceof RefusPorte && e.statut === 400 ? 400 : 503);
  }
}
