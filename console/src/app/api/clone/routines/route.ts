import { origineAdmise } from "@/lib/admin/garde";
import { auClone, RefusPorte } from "@/lib/clone";
import { ecritureRoutineDe } from "@/lib/clone-routines";
import { titulaireDe } from "@/lib/clone-session";
import { jsonBorne } from "@/lib/corps-borne";
import { TC } from "@/lib/textes-clone";
import { refus, refusDeLaPorte, rendreRoutine, rendreRoutines } from "./reponses";
import { connection } from "next/server";

// Les routines du titulaire (le Journal, « Prévu », toile « Logiciel du clone ») : les lire, en créer une. Comme la porte
// (POST /routines), sans preuve récente : une routine ne fait rien d'autre qu'une lecture sans passer par « À valider ».
// Seuls l'agent, la consigne et la fréquence partent (lib/clone-routines.ts, ecritureRoutineDe).

export async function GET(requete: Request): Promise<Response> {
  await connection(); // à la requête seulement, jamais pré-rendue à la construction
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  try {
    return rendreRoutines(await auClone<unknown>(t.lien.titulaire, "/routines"));
  } catch (e) {
    console.error("routines :", e instanceof RefusPorte ? e.statut : "panne");
    return refus(503);
  }
}

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  const c = ecritureRoutineDe(await jsonBorne(requete), true);
  if (!c) return refus(400, TC.erreurChamps);
  try {
    return rendreRoutine(await auClone<unknown>(t.lien.titulaire, "/routines", c), 201);
  } catch (e) {
    console.error("routine créée :", e instanceof RefusPorte ? e.statut : "panne");
    return refusDeLaPorte(e);
  }
}
