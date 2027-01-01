import { BORNES_PHOTOS } from "@/lib/clone-photos";
import { octetsDePhoto } from "../../octets";

// La petite image d'une photo (octets.ts) : celle du message et de la carte d'« À valider ».

export async function GET(requete: Request, { params }: RouteContext<"/api/clone/photos/[id]/vignette">): Promise<Response> {
  return octetsDePhoto(requete, (await params).id, "/vignette", BORNES_PHOTOS.vignette);
}
