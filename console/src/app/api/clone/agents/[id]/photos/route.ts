import { avecUnEnvoi, formulaireDe, refus } from "@/app/api/clone/messages/envoi";
import { origineAdmise } from "@/lib/admin/garde";
import { auCloneFormulaire, RefusPorte } from "@/lib/clone";
import { idAgent } from "@/lib/clone-agents";
import { CODES_PIECES, type CodePiece, estCodePiece, statutDuRefus } from "@/lib/clone-pieces";
import { BORNES_PHOTOS, photoDe, refusDePhoto, texteDuRefusPhoto } from "@/lib/clone-photos";
import { titulaireDe } from "@/lib/clone-session";
import { TC } from "@/lib/textes-clone";

// Une photo d'une annonce, déposée seule chez l'un des agents du titulaire dès qu'elle est jointe (POST /agents/:id/photos de la
// porte ; l'agent du premier rang est le clone), avec sa petite image faite par le navigateur : le message qui la portera n'a
// plus que son identifiant. Bornée ici avant de partir, remise telle quelle sans son nom ; la console n'en garde rien. Elle
// compte parmi les envois simultanés du titulaire, comme un message avec ses pièces.

const SANS_CACHE = { "cache-control": "no-store" };
const DELAI_MS = 120_000;

const refusPhoto = (code: CodePiece) => Response.json({ erreur: texteDuRefusPhoto(code), code }, { status: statutDuRefus(code), headers: SANS_CACHE });

async function deposer(requete: Request, titulaire: string, agent: number, lecture: Parameters<typeof formulaireDe>[1]): Promise<Response> {
  // Deux parties, la photo et sa petite image ; un corps plus lourd qu'elles n'est pas lu.
  const lu = await formulaireDe(requete, { ...lecture, max: Math.min(lecture.max, BORNES_PHOTOS.corps) }, 2);
  if (lu === "trop") return refusPhoto(CODES_PIECES.tropLourde);
  if (!lu || lu === "parties") return refus(400, TC.erreurChamps);
  const photo = lu.get("photo");
  const vignette = lu.get("vignette");
  if (!(photo instanceof File) || !(vignette instanceof File)) return refus(400, TC.erreurChamps);
  const code = refusDePhoto(photo);
  if (code) return refusPhoto(code);
  if (!vignette.size || vignette.size > BORNES_PHOTOS.vignette || vignette.type !== "image/jpeg") return refus(400, TC.erreurChamps);
  const formulaire = new FormData();
  formulaire.set("photo", new File([photo], "photo", { type: photo.type }));
  formulaire.set("vignette", new File([vignette], "vignette", { type: vignette.type }));
  try {
    const r = await auCloneFormulaire<{ photo?: unknown }>(titulaire, `/agents/${agent}/photos`, formulaire, process.env, DELAI_MS);
    const p = photoDe(r.photo);
    return p ? Response.json({ photo: p }, { status: 201, headers: SANS_CACHE }) : refus(503);
  } catch (e) {
    const statut = e instanceof RefusPorte ? e.statut : 503;
    console.error("photo au clone :", statut);
    if (e instanceof RefusPorte && estCodePiece(e.code)) return refusPhoto(e.code);
    if (statut === 429) return refus(429, TC.erreurTropVite);
    if (statut === 404) return refus(404, TC.agents.introuvable);
    return statut === 400 || statut === 409 ? refus(statut) : refus(503);
  }
}

export async function POST(requete: Request, { params }: RouteContext<"/api/clone/agents/[id]/photos">): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const agent = idAgent((await params).id);
  if (!agent) return refus(404);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  return avecUnEnvoi(t.lien.titulaire, requete, (lecture) => deposer(requete, t.lien.titulaire, agent, lecture));
}
