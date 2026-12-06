import { origineAdmise } from "@/lib/admin/garde";
import { titulaireDe } from "@/lib/clone-session";
import { envoyerAuClone, messageDe, refus } from "./envoi";

// Un message du titulaire à son clone (lot C1.5b) : remis à la porte, au nom du titulaire seul ; avec ses pièces jointes
// depuis le lot H (envoi.ts). Seule la réponse revient, avec ses cartes d'applications à connecter. La console n'en garde rien.

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  const m = await messageDe(requete);
  if (m instanceof Response) return m;
  return envoyerAuClone(t.lien.titulaire, "/messages", m);
}
