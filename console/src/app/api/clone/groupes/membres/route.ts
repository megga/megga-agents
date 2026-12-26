import { origineAdmise } from "@/lib/admin/garde";
import { auClone } from "@/lib/clone";
import { rangementDe } from "@/lib/clone-groupes";
import { titulaireDe } from "@/lib/clone-session";
import { corpsBorne, refus } from "../../agents/reponses";
import { refusAvant, refusDeLaPorte, rendreGroupes } from "../reponses";

// Ranger un agent ou une sélection (PUT /groupes/membres) : dans un groupe, hors des groupes, ou à une autre place du sien.

export async function PUT(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  return corpsBorne(requete, t.lien.titulaire, async (corps) => {
    const r = rangementDe(corps);
    if ("champ" in r) return refusAvant(r);
    try {
      return rendreGroupes(await auClone<unknown>(t.lien.titulaire, "/groupes/membres", r, process.env, 15_000, "PUT"));
    } catch (e) {
      return refusDeLaPorte(e);
    }
  });
}
