import { origineAdmise } from "@/lib/admin/garde";
import { pret } from "@/lib/base";
import { prenomAPart } from "@/lib/clone";
import { titulaireDe } from "@/lib/clone-session";
import { identifiantSupportDe } from "@/lib/clone-support";
import { accesSupport, supportBranche } from "@/lib/support-en-ligne";
import { TC } from "@/lib/textes-clone";

// Ouvrir le support depuis Réglages, Aide : l'espace et le jeton du titulaire de la session (lib/support-en-ligne.ts), pour
// lui seul, jamais gardés par un cache. Un jeton ne se demande qu'au clic, puis tant que la page le renouvelle.

const SANS_CACHE = { "cache-control": "no-store" };
const refus = (statut: number) => Response.json({ erreur: TC.erreurGenerale }, { status: statut, headers: SANS_CACHE });

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  if (!supportBranche()) return refus(404);
  const db = await pret();
  const u = await db.un<{ email: string; name: string }>('SELECT email, name FROM "user" WHERE id = ?', t.utilisateur);
  if (!u) return refus(401);
  const prenom = (await prenomAPart(db, t.utilisateur)) ?? u.name;
  return Response.json(accesSupport({ identifiant: await identifiantSupportDe(db, t.utilisateur), courriel: u.email, prenom }), { headers: SANS_CACHE });
}
