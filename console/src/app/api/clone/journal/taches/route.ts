import { auClone, RefusPorte } from "@/lib/clone";
import { bornePage, pageJournalDe } from "@/lib/clone-journal";
import { titulaireDe } from "@/lib/clone-session";
import { TC } from "@/lib/textes-clone";
import { connection } from "next/server";

// Le Journal par tâche (lot J3) : une page de « Fait », lue chez le clone (GET /journal/taches) et relue champ par champ.
// `avant` : l'instant d'où lire la page suivante (le `suite` de la précédente) ; `agent` : les lignes d'un seul agent.

const refus = (statut: number, erreur: string = TC.erreurGenerale) => Response.json({ erreur }, { status: statut, headers: { "cache-control": "no-store" } });

export async function GET(requete: Request): Promise<Response> {
  await connection(); // à la requête seulement, jamais pré-rendue à la construction
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  const q = new URL(requete.url).searchParams;
  const avant = bornePage(q.get("avant"), Number.MAX_SAFE_INTEGER);
  const agent = bornePage(q.get("agent"), 1e9);
  if (avant === false || agent === false) return refus(400, TC.erreurChamps);
  const filtres = new URLSearchParams();
  if (avant !== null) filtres.set("avant", String(avant));
  if (agent !== null) filtres.set("agent", String(agent));
  try {
    const page = pageJournalDe(await auClone<unknown>(t.lien.titulaire, `/journal/taches${filtres.size ? `?${filtres}` : ""}`));
    if (!page) throw new Error("page illisible");
    return Response.json(page, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("journal par tâche du clone :", e instanceof RefusPorte ? e.statut : "panne");
    return refus(503);
  }
}
