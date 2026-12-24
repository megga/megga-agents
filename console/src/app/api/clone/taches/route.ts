import { origineAdmise } from "@/lib/admin/garde";
import { auClone, auCloneOuRien, RefusPorte } from "@/lib/clone";
import { titulaireDe } from "@/lib/clone-session";
import { estTache, tacheRelue } from "@/lib/clone-taches";
import { jsonBorne } from "@/lib/corps-borne";
import { refus } from "../routines/reponses";
import { connection } from "next/server";

// La tâche qui tourne chez le clone, pour la ligne du fil quand il attend un agent, et pour « Fait » du Journal (la toile : « on l'arrête sans confirmation, rien
// n'est supprimé ni payé »). GET : elle, relue champ par champ, ou null. POST { tache } : l'arrêter (le clone l'arrête au
// prochain point de contrôle, ou abandonne la reprise qu'elle attend, et annule ses mails encore dans leur fenêtre) ; « finie »
// quand le clone n'a plus rien à arrêter sous cet identifiant.

const SANS_CACHE = { "cache-control": "no-store" };

export async function GET(requete: Request): Promise<Response> {
  await connection(); // à la requête seulement, jamais pré-rendue à la construction
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  try {
    return Response.json(tacheRelue(await auCloneOuRien<unknown>(t.lien.titulaire, "/taches/en-cours")), { headers: SANS_CACHE });
  } catch (e) {
    console.error("tâche en cours :", e instanceof RefusPorte ? e.statut : "panne");
    return refus(503);
  }
}

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  const c = (await jsonBorne(requete)) as { tache?: unknown } | null;
  if (!estTache(c?.tache)) return refus(400);
  try {
    await auClone<unknown>(t.lien.titulaire, "/taches/arreter", { tache: c.tache });
    return Response.json({ etat: "arretee" }, { headers: SANS_CACHE });
  } catch (e) {
    if (e instanceof RefusPorte && e.statut === 404) return Response.json({ etat: "finie" }, { headers: SANS_CACHE });
    console.error("tâche arrêtée :", e instanceof RefusPorte ? e.statut : "panne");
    return refus(503);
  }
}
