import { connection } from "next/server";
import { documentDuClone, RefusPorte } from "@/lib/clone";
import { BORNES_PIECES, idDocument, typeLu } from "@/lib/clone-pieces";
import { titulaireDe } from "@/lib/clone-session";

// Un document que le clone garde pour son titulaire (une pièce jointe d'un message, lot H : GET /documents/:id de la porte),
// relayé au seul titulaire, en flux : la console ne le garde pas et ne le lit jamais en entier. Ses en-têtes sont ceux de la
// porte : jamais mis en cache, jamais deviné (nosniff), jamais exécutable (sandbox), téléchargé plutôt qu'ouvert. La vignette
// d'une image du fil et son aperçu le lisent ici.

const SANS_CACHE = { "cache-control": "no-store" };

/** Le nom du fichier, tel que la porte l'écrit (RFC 8187 : 200 caractères de 4 octets au plus, 12 signes chacun) ; un autre en-tête n'est pas relayé. */
const DISPOSITION = /^attachment; filename\*=UTF-8''[A-Za-z0-9%!'()*._~-]{1,2400}$/;

/** Le flux coupé, en erreur, au-delà de `max` octets. */
function borne(flux: ReadableStream<Uint8Array>, max: number): ReadableStream<Uint8Array> {
  let n = 0;
  return flux.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(morceau, c) {
        n += morceau.byteLength;
        if (n > max) c.error(new Error("document trop lourd"));
        else c.enqueue(morceau);
      },
    }),
  );
}

export async function GET(requete: Request, { params }: RouteContext<"/api/clone/documents/[id]">): Promise<Response> {
  await connection();
  const id = idDocument((await params).id);
  if (id === null) return new Response(null, { status: 404, headers: SANS_CACHE });
  const t = await titulaireDe(requete);
  if (!t) return new Response(null, { status: 401, headers: SANS_CACHE });
  try {
    const d = await documentDuClone(t.lien.titulaire, `/documents/${id}`);
    if (!d) return new Response(null, { status: 404, headers: SANS_CACHE });
    // Annoncé plus lourd qu'une pièce, il n'est pas relayé.
    if (d.taille !== null && d.taille > BORNES_PIECES.piece) {
      await d.flux.cancel();
      console.error("document du clone : trop lourd");
      return new Response(null, { status: 503, headers: SANS_CACHE });
    }
    return new Response(borne(d.flux, BORNES_PIECES.piece), {
      headers: {
        "content-type": typeLu(d.type),
        ...(d.taille === null ? {} : { "content-length": String(d.taille) }),
        "content-disposition": d.disposition && DISPOSITION.test(d.disposition) ? d.disposition : "attachment",
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; sandbox",
      },
    });
  } catch (e) {
    console.error("document du clone :", e instanceof RefusPorte ? e.statut : "panne");
    return new Response(null, { status: 503, headers: SANS_CACHE });
  }
}
