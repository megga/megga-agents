import { origineAdmise } from "@/lib/admin/garde";
import { auClone, RefusPorte } from "@/lib/clone";
import type { Brouillon } from "@/lib/clone-accueil";
import { titulaireDe } from "@/lib/clone-session";
import { jsonBorne } from "@/lib/corps-borne";
import { TC } from "@/lib/textes-clone";
import { connection } from "next/server";

// Les brouillons du premier service (lot C3.4) : les préparer, les lire, en garder un (corrigé ou non) ou l'écarter. Rien
// n'est jamais envoyé : le titulaire répond lui-même, depuis Gmail. Ses gestes partent au clic, à l'écran.

const refus = (statut: number, erreur: string = TC.erreurGenerale) => Response.json({ erreur }, { status: statut, headers: { "cache-control": "no-store" } });

export async function GET(requete: Request): Promise<Response> {
  await connection(); // à la requête seulement, jamais pré-rendue à la construction
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  try {
    return Response.json(await auClone<Brouillon[]>(t.lien.titulaire, "/brouillons"), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("brouillons du clone :", e instanceof RefusPorte ? e.statut : "panne");
    return refus(503);
  }
}

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  const c = (await jsonBorne(requete)) as { geste?: unknown; id?: unknown; texte?: unknown } | null;
  try {
    if (c?.geste === "preparer") {
      // Trois brouillons écrits par le clone : jusqu'à 80 secondes, sous la limite des relais devant la console. Une
      // préparation coupée ici continue à la porte ; la relancer ne refait que ce qui manque (un mail, un brouillon).
      const r = await auClone<{ prepares?: unknown; raison?: unknown }>(t.lien.titulaire, "/brouillons", {}, process.env, 80_000);
      const raison = ["compte", "aucun", "panne", "pause", "plafond"].includes(String(r.raison)) ? { raison: String(r.raison) } : {};
      return Response.json({ prepares: Number(r.prepares) || 0, ...raison }, { headers: { "cache-control": "no-store" } });
    }
    const id = Number(c?.id);
    if (!c || !Number.isInteger(id) || id <= 0 || (c.geste !== "garde" && c.geste !== "ecarte")) return refus(400, TC.erreurChamps);
    const texte = c.geste === "garde" && typeof c.texte === "string" && c.texte.trim() ? { texte: c.texte.trim().slice(0, 8000) } : {};
    await auClone(t.lien.titulaire, `/brouillons/${id}`, { etat: c.geste, ...texte });
    return Response.json({ ok: true }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    const statut = e instanceof RefusPorte ? e.statut : 503;
    if (statut === 400 && e instanceof RefusPorte && /secret/.test(e.message)) return refus(400, TC.erreurSecret);
    return refus(statut === 400 ? 400 : 503);
  }
}
