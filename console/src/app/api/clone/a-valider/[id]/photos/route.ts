import { refus } from "@/app/api/clone/messages/envoi";
import { auClone, RefusPorte } from "@/lib/clone";
import { envoiDe } from "@/lib/clone-photos";
import { titulaireDe } from "@/lib/clone-session";
import { connection } from "next/server";

// Où en est l'envoi des photos d'une proposition (GET /a-valider/:id/photos de la porte) : lu pendant qu'il avance, et une fois
// fini, quand la carte a quitté la file. 404 pour une proposition sans photos, écartée ou expirée.

export async function GET(requete: Request, { params }: RouteContext<"/api/clone/a-valider/[id]/photos">): Promise<Response> {
  await connection();
  const brut = (await params).id;
  const id = /^[1-9]\d{0,14}$/.test(brut) ? Number(brut) : null;
  if (!id) return refus(404);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  try {
    const r = await auClone<{ envoi?: unknown }>(t.lien.titulaire, `/a-valider/${id}/photos`);
    return Response.json({ envoi: envoiDe(r.envoi) }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    const statut = e instanceof RefusPorte ? e.statut : 503;
    if (statut === 404) return refus(404);
    console.error("envoi des photos :", statut);
    return refus(503);
  }
}
