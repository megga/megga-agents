import { origineAdmise } from "@/lib/admin/garde";
import { auClone, RefusPorte } from "@/lib/clone";
import type { LigneJournal } from "@/lib/clone-validation";
import { titulaireDe } from "@/lib/clone-session";
import { jsonBorne } from "@/lib/corps-borne";
import { TC } from "@/lib/textes-clone";
import { connection } from "next/server";

// Le journal du clone (lots C4.1 et C4.2) : le relire, et annuler un mail encore dans sa fenêtre d'annulation. Le titulaire
// confirme chaque geste à l'écran avant cet appel.

const refus = (statut: number, erreur: string = TC.erreurGenerale) => Response.json({ erreur }, { status: statut, headers: { "cache-control": "no-store" } });

export async function GET(requete: Request): Promise<Response> {
  await connection(); // à la requête seulement, jamais pré-rendue à la construction
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  try {
    return Response.json(await auClone<LigneJournal[]>(t.lien.titulaire, "/journal"), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("journal du clone :", e instanceof RefusPorte ? e.statut : "panne");
    return refus(503);
  }
}

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  const c = (await jsonBorne(requete)) as { geste?: unknown; id?: unknown } | null;
  const id = c?.id;
  if (c?.geste !== "annuler" || !Number.isInteger(id) || (id as number) <= 0 || (id as number) > 2 ** 31) return refus(400, TC.erreurChamps);
  try {
    await auClone(t.lien.titulaire, `/journal/${id}/annuler`, {});
    return Response.json({ annule: true }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    const statut = e instanceof RefusPorte ? e.statut : 503;
    return statut === 400 ? refus(409, TC.dejaParti) : refus(503);
  }
}
