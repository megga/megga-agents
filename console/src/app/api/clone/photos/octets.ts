import { documentDuClone, RefusPorte } from "@/lib/clone";
import { idPhoto } from "@/lib/clone-photos";
import { titulaireDe } from "@/lib/clone-session";
import { connection } from "next/server";

// Les octets d'une photo d'une annonce, ou de sa petite image (GET /photos/:id et /photos/:id/vignette de la porte), relayés au
// seul titulaire, en flux : la console ne les garde pas et ne les lit jamais en entier. Jamais mis en cache, jamais devinés,
// jamais exécutables, et seulement un JPEG ou un PNG.

const SANS_CACHE = { "cache-control": "no-store" };
const rien = (statut: number) => new Response(null, { status: statut, headers: SANS_CACHE });

/** Le flux coupé, en erreur, au-delà de `max` octets. */
function borne(flux: ReadableStream<Uint8Array>, max: number): ReadableStream<Uint8Array> {
  let n = 0;
  return flux.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(morceau, c) {
        n += morceau.byteLength;
        if (n > max) c.error(new Error("photo trop lourde"));
        else c.enqueue(morceau);
      },
    }),
  );
}

export async function octetsDePhoto(requete: Request, brut: string, suite: "" | "/vignette", max: number): Promise<Response> {
  await connection();
  const id = idPhoto(brut);
  if (!id) return rien(404);
  const t = await titulaireDe(requete);
  if (!t) return rien(401);
  try {
    const d = await documentDuClone(t.lien.titulaire, `/photos/${id}${suite}`);
    if (!d) return rien(404);
    if (!["image/jpeg", "image/png"].includes(d.type) || (d.taille !== null && d.taille > max)) {
      await d.flux.cancel();
      console.error("photo du clone : refusée");
      return rien(503);
    }
    return new Response(borne(d.flux, max), {
      headers: {
        "content-type": d.type,
        ...(d.taille === null ? {} : { "content-length": String(d.taille) }),
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; sandbox",
      },
    });
  } catch (e) {
    console.error("photo du clone :", e instanceof RefusPorte ? e.statut : "panne");
    return rien(503);
  }
}
