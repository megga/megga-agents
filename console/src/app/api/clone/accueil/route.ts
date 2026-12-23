import { auClone, RefusPorte } from "@/lib/clone";
import type { EtatAccueil } from "@/lib/clone-accueil";
import { titulaireDe } from "@/lib/clone-session";
import { TC } from "@/lib/textes-clone";
import { connection } from "next/server";

// Où en est le clone (lot C2.3, puis lot 6) : l'onboarding fini, les comptes branchés, les curseurs. Lu à la porte, au nom du
// titulaire.

const refus = (statut: number) => Response.json({ erreur: TC.erreurGenerale }, { status: statut, headers: { "cache-control": "no-store" } });

export async function GET(requete: Request): Promise<Response> {
  await connection(); // à la requête seulement, jamais pré-rendue à la construction
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  try {
    return Response.json(await auClone<EtatAccueil>(t.lien.titulaire, "/accueil"), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("accueil du clone :", e instanceof RefusPorte ? e.statut : "panne");
    return refus(503);
  }
}
