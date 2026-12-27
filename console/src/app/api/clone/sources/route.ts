import { origineAdmise } from "@/lib/admin/garde";
import { auClone, RefusPorte } from "@/lib/clone";
import { GENRES_SOURCE, type GenreSource, type Ingestion, PERIODES } from "@/lib/clone-accueil";
import { titulaireDe } from "@/lib/clone-session";
import { jsonBorne } from "@/lib/corps-borne";
import { TC } from "@/lib/textes-clone";
import { connection } from "next/server";

// Mes sources (lot C3.4) : ce que le clone lit chez Google, où il en est, et ce qu'il en a appris ; lire une source sur une
// période, l'arrêter (au clic, à l'écran), ou l'arrêter et tout effacer (confirmé à l'écran avant cet appel).

const refus = (statut: number, erreur: string = TC.erreurGenerale) => Response.json({ erreur }, { status: statut, headers: { "cache-control": "no-store" } });

export async function GET(requete: Request): Promise<Response> {
  await connection(); // à la requête seulement, jamais pré-rendue à la construction
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  try {
    return Response.json(await auClone<Ingestion>(t.lien.titulaire, "/ingestion"), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("sources du clone :", e instanceof RefusPorte ? e.statut : "panne");
    return refus(503);
  }
}

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  const c = (await jsonBorne(requete)) as { geste?: unknown; genre?: unknown; mois?: unknown } | null;
  const genre = c?.genre as GenreSource;
  if (!c || !GENRES_SOURCE.includes(genre) || !["lire", "arreter", "effacer"].includes(String(c.geste))) return refus(400, TC.erreurChamps);
  if (c.geste === "lire" && !PERIODES.includes(Number(c.mois) as (typeof PERIODES)[number])) return refus(400, TC.erreurChamps);
  try {
    if (c.geste === "lire") await auClone(t.lien.titulaire, "/sources", { genre, mois: Number(c.mois) }, process.env, 20_000, "PUT");
    else await auClone(t.lien.titulaire, "/sources/arreter", { genre, effacer: c.geste === "effacer" });
  } catch (e) {
    return refus(e instanceof RefusPorte && e.statut === 400 ? 400 : 503);
  }
  // Le geste est fait : une relecture en panne ne le fait pas passer pour un échec (l'écran relira).
  const etat = await auClone<Ingestion>(t.lien.titulaire, "/ingestion").catch(() => null);
  return Response.json(etat ?? { ok: true }, { headers: { "cache-control": "no-store" } });
}
