import { origineAdmise } from "@/lib/admin/garde";
import { auClone, RefusPorte } from "@/lib/clone";
import { nouvelleRegleDe } from "@/lib/clone-regles";
import { titulaireDe } from "@/lib/clone-session";
import { jsonBorne } from "@/lib/corps-borne";
import { TC } from "@/lib/textes-clone";
import { oui, refus, refusDeLaPorte } from "./reponses";

// Une règle ajoutée à la main depuis le Portrait. Avec ses mots, elle vaut tout de suite ; sans, le clone en cherche, et le
// titulaire les confirme (./[id]). Les règles se lisent avec le portrait, et s'y corrigent ou s'y retirent (/api/clone/portrait).

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  const c = nouvelleRegleDe(await jsonBorne(requete));
  if (!c) return refus(400, TC.erreurChamps);
  try {
    await auClone<unknown>(t.lien.titulaire, "/regles", c);
    return oui(201);
  } catch (e) {
    console.error("règle ajoutée :", e instanceof RefusPorte ? e.statut : "panne");
    return refusDeLaPorte(e);
  }
}
