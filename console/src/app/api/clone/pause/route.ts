import { auClone, RefusPorte } from "@/lib/clone";
import { pauseDe } from "@/lib/clone-pause";
import { titulaireDe } from "@/lib/clone-session";
import { TC } from "@/lib/textes-clone";
import { connection } from "next/server";

// L'état du clone : en marche, en pause, ou arrêté par MEGGA. La pause s'écrit par la route de l'état d'un agent
// (/api/clone/agents/1/etat) : le clone est le premier agent.

const SANS_CACHE = { "cache-control": "no-store" };
const refus = (statut: number) => Response.json({ erreur: TC.erreurGenerale }, { status: statut, headers: SANS_CACHE });

export async function GET(requete: Request): Promise<Response> {
  await connection(); // à la requête seulement, jamais pré-rendue à la construction
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  try {
    const etat = pauseDe(await auClone<unknown>(t.lien.titulaire, "/moi", undefined, process.env, 10_000));
    return etat ? Response.json({ etat }, { headers: SANS_CACHE }) : refus(502);
  } catch (e) {
    console.error("état du clone :", e instanceof RefusPorte ? e.statut : "panne");
    return refus(503);
  }
}
