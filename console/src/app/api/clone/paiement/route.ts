import { auClone, RefusPorte } from "@/lib/clone";
import { paiementDe } from "@/lib/clone-paiement";
import { titulaireDe } from "@/lib/clone-session";
import { TC } from "@/lib/textes-clone";
import { connection } from "next/server";

// L'abonnement du titulaire (lot 3 de l'audit ; docs/clone-agent/26-paiement.md) : GET /paiement de la porte, relu champ par
// champ (lib/clone-paiement.ts). Les gestes sont dans [geste]/route.ts.

const refus = (statut: number) => Response.json({ erreur: TC.erreurGenerale }, { status: statut, headers: { "cache-control": "no-store" } });

export async function GET(requete: Request): Promise<Response> {
  await connection(); // à la requête seulement, jamais pré-rendue à la construction
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  try {
    const p = paiementDe(await auClone<unknown>(t.lien.titulaire, "/paiement"));
    return p ? Response.json(p, { headers: { "cache-control": "no-store" } }) : refus(503);
  } catch (e) {
    console.error("paiement du clone :", e instanceof RefusPorte ? e.statut : "panne");
    return refus(503);
  }
}
