import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/lib/auth";
import { pret } from "@/lib/base";
import { retourApple } from "@/lib/fournisseurs";

async function traiter(requete: Request) {
  // Apple revient par un POST : renvoyé en GET sur l'espace client, où vit le témoin de l'état (lib/fournisseurs.ts).
  const apple = await retourApple(requete);
  if (apple) return apple;
  await pret(); // Better Auth migré, et les tables de la console : une session créée note sa connexion (compte_connexion)
  const h = toNextJsHandler(auth());
  return requete.method === "GET" ? h.GET(requete) : h.POST(requete);
}

export { traiter as GET, traiter as POST };
