import { refus } from "@/app/api/clone/messages/envoi";
import { origineAdmise } from "@/lib/admin/garde";
import { auClone, RefusPorte } from "@/lib/clone";
import { BORNES_PHOTOS, idPhoto } from "@/lib/clone-photos";
import { titulaireDe } from "@/lib/clone-session";
import { octetsDePhoto } from "../octets";

// Une photo d'une annonce : la lire en entier tant que le clone garde l'original (octets.ts), et la retirer avant qu'un message
// ne la porte (409 ensuite).

export async function GET(requete: Request, { params }: RouteContext<"/api/clone/photos/[id]">): Promise<Response> {
  return octetsDePhoto(requete, (await params).id, "", BORNES_PHOTOS.octets);
}

export async function DELETE(requete: Request, { params }: RouteContext<"/api/clone/photos/[id]">): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const id = idPhoto((await params).id);
  if (!id) return refus(404);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  try {
    await auClone(t.lien.titulaire, `/photos/${id}`, undefined, process.env, 20_000, "DELETE");
    return Response.json({ ok: true }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    const statut = e instanceof RefusPorte ? e.statut : 503;
    if (statut !== 404 && statut !== 409) console.error("photo retirée :", statut);
    return refus(statut === 404 || statut === 409 ? statut : 503);
  }
}
