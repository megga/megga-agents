import { origineAdmise } from "@/lib/admin/garde";
import { sessionDe } from "@/lib/auth";
import { pret } from "@/lib/base";
import { revoquerClone } from "@/lib/clone";
import { COOKIE_OFFRE } from "@/lib/clone-paiement";

// À la déconnexion : toutes les sessions de la porte de ce clone sont révoquées (POST /interne/revoquer). Sans session, rien.
// L'offre venue du site, gardée pour « Votre essai », part aussi : un autre compte de ce navigateur n'en hérite pas.
export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return new Response(null, { status: 403 });
  const s = await sessionDe(requete);
  if (s) await revoquerClone(await pret(), s.user.id);
  return new Response(null, { status: 204, headers: { "set-cookie": `${COOKIE_OFFRE}=; path=/; max-age=0; samesite=lax` } });
}
