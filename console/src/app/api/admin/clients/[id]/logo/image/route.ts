import { atelier } from "@/lib/admin/atelier";
import { garde } from "@/lib/admin/garde";

// Le logo de l'entreprise, pour qui voit ce client. Avec ?v= (la version que GET /clients/{id} donne), l'adresse change avec
// l'image : elle se garde en cache, privée ; sans, elle est relue à chaque fois. Ni devinée par le navigateur, ni capable de rien
// charger ou exécuter.
export const GET = garde({ droit: "clients.voir", client: (p: { id: string }) => p.id }, async ({ params, requete }) => {
  const { type, octets } = await atelier.logo(params.id);
  const versionnee = new URL(requete.url).searchParams.has("v");
  return new Response(Buffer.from(octets), {
    headers: {
      "Content-Type": type,
      "Cache-Control": versionnee ? "private, max-age=31536000, immutable" : "private, no-cache",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
});
