import { createHash } from "node:crypto";
import { connection } from "next/server";
import { imageDuClone, RefusPorte } from "@/lib/clone";
import { idAgent } from "@/lib/clone-agents";
import { titulaireDe } from "@/lib/clone-session";

// L'image importée d'un agent (GET /agents/:id/image de la porte), servie au seul titulaire, comme l'avatar du clone :
// WebP, PNG ou JPEG de 400 Ko au plus, toujours revalidée (no-cache et son empreinte), jamais exécutable (sandbox).

export async function GET(requete: Request, { params }: RouteContext<"/api/clone/agents/[id]/image">): Promise<Response> {
  await connection();
  const id = idAgent((await params).id);
  if (!id) return new Response(null, { status: 404, headers: { "cache-control": "no-store" } });
  const t = await titulaireDe(requete);
  if (!t) return new Response(null, { status: 401, headers: { "cache-control": "no-store" } });
  try {
    const image = await imageDuClone(t.lien.titulaire, `/agents/${id}/image`);
    if (!image) return new Response(null, { status: 404, headers: { "cache-control": "no-store" } });
    const empreinte = `"${createHash("sha256").update(Buffer.from(image.octets)).update(`${t.lien.titulaire}:${id}`).digest("base64url").slice(0, 27)}"`;
    const entetes = {
      "cache-control": "private, no-cache",
      etag: empreinte,
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
    };
    if (requete.headers.get("if-none-match") === empreinte) return new Response(null, { status: 304, headers: entetes });
    return new Response(image.octets, { headers: { ...entetes, "content-type": image.type } });
  } catch (e) {
    console.error("image d'un agent :", e instanceof RefusPorte ? e.statut : "panne");
    return new Response(null, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
