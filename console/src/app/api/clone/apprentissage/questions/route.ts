import { origineAdmise } from "@/lib/admin/garde";
import { auClone, RefusPorte } from "@/lib/clone";
import { questionsSeance } from "@/lib/clone-apprentissage";
import { titulaireDe } from "@/lib/clone-session";
import { jsonBorne } from "@/lib/corps-borne";
import { TC } from "@/lib/textes-clone";
import { connection } from "next/server";

// Les questions d'une séance d'Apprendre : les cinq prochaines, puis une réponse, un « Passer » ou, pour un rappel, « Toujours
// vrai ». La réponse est écrite telle que le titulaire l'a dite ; un mot de passe, un code ou une clé est refusé par le clone.

const refus = (statut: number, erreur: string = TC.erreurGenerale) => Response.json({ erreur }, { status: statut, headers: { "cache-control": "no-store" } });
const ok = (corps: unknown) => Response.json(corps, { headers: { "cache-control": "no-store" } });
const nombre = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

export async function GET(requete: Request): Promise<Response> {
  await connection(); // à la requête seulement, jamais pré-rendue à la construction
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  try {
    return ok({ questions: questionsSeance(await auClone<unknown>(t.lien.titulaire, "/apprentissage/questions")) });
  } catch (e) {
    console.error("séance du clone :", e instanceof RefusPorte ? e.statut : "panne");
    return refus(503);
  }
}

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  const c = (await jsonBorne(requete)) as { id?: unknown; reponse?: unknown; passer?: unknown; garder?: unknown } | null;
  if (!c || typeof c.id !== "string" || !c.id || c.id.length > 40) return refus(400, TC.erreurChamps);
  const geste = c.passer === true ? { passer: true } : c.garder === true ? { garder: true } : typeof c.reponse === "string" && c.reponse.trim() && c.reponse.length <= 1000 ? { reponse: c.reponse.trim() } : null;
  if (!geste) return refus(400, TC.erreurChamps);
  try {
    const r = await auClone<{ avant?: unknown; apres?: unknown }>(t.lien.titulaire, "/apprentissage/questions", { id: c.id, ...geste });
    return ok({ avant: nombre(r.avant), apres: nombre(r.apres) });
  } catch (e) {
    if (e instanceof RefusPorte && e.statut === 400) {
      if (/refusée|secret/.test(e.message)) return refus(400, TC.apprendre.refusSecret);
      if (/plafond/.test(e.message)) return refus(400, TC.apprendre.plafondJour);
      // Une question déjà répondue ailleurs, ou qui n'est plus ouverte : l'écran passe à la suivante.
      if (/question inconnue/.test(e.message)) return refus(409);
      return refus(400, TC.erreurChamps);
    }
    return refus(503);
  }
}
