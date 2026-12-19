import { envoiDe } from "@/app/api/clone/messages/envoi";
import { origineAdmise } from "@/lib/admin/garde";
import { auClone } from "@/lib/clone";
import { creationDe } from "@/lib/clone-agents";
import { titulaireDe } from "@/lib/clone-session";
import { specialiste } from "@/lib/clone-specialistes";
import { TC } from "@/lib/textes-clone";
import { corpsBorne, refus, refusAvant, refusDeLaPorte, rendreAgent, rendreAgents } from "./reponses";
import { connection } from "next/server";

// Les agents du titulaire (lot A du multi-agents) : la liste (GET /agents de la porte, le clone d'abord) et la création
// (POST /agents) depuis la fenêtre « Nouvel agent ». La création part relue : un prénom, une spécialité du catalogue ou ses
// mots, une mascotte ou une image importée ; jamais d'outils ni de consigne (la porte lui donne la lecture seule). Un réglage
// d'apparence du logiciel : la session du titulaire suffit, sans preuve d'identité.

export async function GET(requete: Request): Promise<Response> {
  await connection(); // à la requête seulement, jamais pré-rendue à la construction
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  try {
    return rendreAgents(await auClone<unknown>(t.lien.titulaire, "/agents", undefined, process.env, 10_000));
  } catch (e) {
    return refusDeLaPorte(e);
  }
}

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  // L'identifiant d'envoi de l'écran (`?envoi=`, messages/envoi.ts) : la même création renvoyée ne fait pas un second agent.
  const envoi = envoiDe(requete);
  if (envoi === null) return refus(400, TC.erreurChamps);
  const lu = await corpsBorne(requete);
  if (lu instanceof Response) return lu;
  const c = creationDe(lu.corps, (id) => !!specialiste(id));
  if ("champ" in c) return refusAvant(c);
  try {
    return rendreAgent(await auClone<unknown>(t.lien.titulaire, envoi ? `/agents?envoi=${envoi}` : "/agents", c, process.env, 15_000), 201);
  } catch (e) {
    return refusDeLaPorte(e);
  }
}
