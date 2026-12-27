import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/lib/auth";
import { pret } from "@/lib/base";
import { requeteBornee } from "@/lib/corps-borne";
import { retourApple } from "@/lib/fournisseurs";
import { TC } from "@/lib/textes-clone";

async function traiter(recue: Request) {
  // Le corps lu une fois, 64 Kio au plus : tout ce qui suit reçoit la même requête, son corps déjà borné.
  const requete = await requeteBornee(recue);
  if (requete === "trop") return Response.json({ erreur: TC.erreurChamps }, { status: 413, headers: { "cache-control": "no-store" } });
  // Apple revient par un POST : renvoyé en GET sur l'espace client, où vit le témoin de l'état (lib/fournisseurs.ts).
  const apple = await retourApple(requete);
  if (apple) return apple;
  await pret(); // Better Auth migré, et les tables de la console : une session créée note sa connexion (compte_connexion)
  const h = toNextJsHandler(auth());
  return requete.method === "GET" ? h.GET(requete) : h.POST(requete);
}

export { traiter as GET, traiter as POST };
