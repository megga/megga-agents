import { imageDuClone, RefusPorte } from "@/lib/clone";
import { titulaireDe } from "@/lib/clone-session";

// L'avatar du clone (lot 6, l'onboarding) : l'image choisie par le titulaire, gardée à la porte (GET /profil/avatar), servie
// au seul titulaire, jamais mise en cache ailleurs que dans son navigateur.

export async function GET(requete: Request): Promise<Response> {
  const t = await titulaireDe(requete);
  if (!t) return new Response(null, { status: 401, headers: { "cache-control": "no-store" } });
  try {
    const image = await imageDuClone(t.lien.titulaire, "/profil/avatar");
    if (!image) return new Response(null, { status: 404, headers: { "cache-control": "no-store" } });
    return new Response(image.octets, {
      headers: {
        "content-type": image.type,
        "cache-control": "private, max-age=300",
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; sandbox",
      },
    });
  } catch (e) {
    console.error("avatar du clone :", e instanceof RefusPorte ? e.statut : "panne");
    return new Response(null, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
