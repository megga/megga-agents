import { origineAdmise } from "@/lib/admin/garde";
import { auClone } from "@/lib/clone";
import { creationDe } from "@/lib/clone-groupes";
import { titulaireDe } from "@/lib/clone-session";
import { corpsBorne, refus } from "../agents/reponses";
import { refusAvant, refusDeLaPorte, rendreGroupes } from "./reponses";
import { connection } from "next/server";

// Les groupes d'agents du titulaire (lot M2 de la barre) : la liste (GET /groupes de la porte) et la création (POST /groupes).
// Chaque écriture rend la liste entière. Un rangement de la barre : la session du titulaire suffit, sans preuve d'identité.

export async function GET(requete: Request): Promise<Response> {
  await connection(); // à la requête seulement, jamais pré-rendue à la construction
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  try {
    return rendreGroupes(await auClone<unknown>(t.lien.titulaire, "/groupes", undefined, process.env, 10_000));
  } catch (e) {
    return refusDeLaPorte(e);
  }
}

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  return corpsBorne(requete, t.lien.titulaire, async (corps) => {
    const c = creationDe(corps);
    if ("champ" in c) return refusAvant(c);
    try {
      return rendreGroupes(await auClone<unknown>(t.lien.titulaire, "/groupes", c, process.env, 15_000), 201);
    } catch (e) {
      return refusDeLaPorte(e);
    }
  });
}
