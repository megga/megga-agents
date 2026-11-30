import { createHash } from "node:crypto";
import { imageDuClone, RefusPorte } from "@/lib/clone";
import { titulaireDe } from "@/lib/clone-session";
import { connection } from "next/server";

// L'avatar du clone (lot 6, l'onboarding) : l'image choisie par le titulaire, gardée à la porte (GET /profil/avatar), servie
// au seul titulaire. Toujours revalidée (no-cache et son empreinte) : la même adresse ne montre jamais l'avatar d'un autre
// compte connecté avant sur ce navigateur ; une image inchangée revient en 304, sans être renvoyée.

export async function GET(requete: Request): Promise<Response> {
  await connection(); // à la requête seulement, jamais pré-rendue à la construction
  const t = await titulaireDe(requete);
  if (!t) return new Response(null, { status: 401, headers: { "cache-control": "no-store" } });
  try {
    const image = await imageDuClone(t.lien.titulaire, "/profil/avatar");
    if (!image) return new Response(null, { status: 404, headers: { "cache-control": "no-store" } });
    const empreinte = `"${createHash("sha256").update(Buffer.from(image.octets)).update(t.lien.titulaire).digest("base64url").slice(0, 27)}"`;
    const entetes = {
      "cache-control": "private, no-cache",
      etag: empreinte,
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
    };
    if (requete.headers.get("if-none-match") === empreinte) return new Response(null, { status: 304, headers: entetes });
    return new Response(image.octets, { headers: { ...entetes, "content-type": image.type } });
  } catch (e) {
    console.error("avatar du clone :", e instanceof RefusPorte ? e.statut : "panne");
    return new Response(null, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
