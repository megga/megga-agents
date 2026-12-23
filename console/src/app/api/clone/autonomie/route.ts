import { origineAdmise } from "@/lib/admin/garde";
import { auClone, RefusPorte } from "@/lib/clone";
import { DOMAINES, type Domaine, NIVEAUX, type Niveau } from "@/lib/clone-accueil";
import { titulaireDe } from "@/lib/clone-session";
import { jsonBorne } from "@/lib/corps-borne";
import { TC } from "@/lib/textes-clone";

// Le curseur d'autonomie d'un domaine (lot C2.3) : observer, proposer, agir. Le titulaire le règle lui-même, au clic, à
// l'écran ; la réponse dit les curseurs gardés.

const refus = (statut: number, erreur: string = TC.erreurGenerale) => Response.json({ erreur }, { status: statut, headers: { "cache-control": "no-store" } });

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  const c = (await jsonBorne(requete)) as { domaine?: unknown; niveau?: unknown } | null;
  if (!DOMAINES.includes(c?.domaine as Domaine) || !NIVEAUX.includes(c?.niveau as Niveau)) return refus(400, TC.erreurChamps);
  try {
    const autonomie = await auClone(t.lien.titulaire, "/autonomie/domaine", { domaine: c!.domaine, niveau: c!.niveau }, process.env, 20_000, "PUT");
    return Response.json({ autonomie }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return refus(e instanceof RefusPorte && e.statut === 400 ? 400 : 503);
  }
}
