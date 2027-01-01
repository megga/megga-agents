import { connection } from "next/server";
import { auClone } from "@/lib/clone";
import { voixDe } from "@/lib/clone-agents";
import { titulaireDe } from "@/lib/clone-session";
import { refus, refusDeLaPorte } from "../agents/reponses";

// Les voix qu'un agent peut prendre, leurs langues et les bornes de la vitesse (GET /voix de la porte), pour la ligne Voix de
// sa fiche ; 404 tant que la porte n'a pas ouvert la fonction. Le choix, lui, s'écrit avec l'agent (../agents/[id]).

export async function GET(requete: Request): Promise<Response> {
  await connection(); // à la requête seulement, jamais pré-rendue à la construction
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  try {
    const l = voixDe(await auClone<unknown>(t.lien.titulaire, "/voix", undefined, process.env, 10_000));
    return l ? Response.json(l, { headers: { "cache-control": "no-store" } }) : refus(502);
  } catch (e) {
    return refusDeLaPorte(e);
  }
}
