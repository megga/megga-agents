import { Refus } from "@/lib/agents";
import { DROIT_ACCUEIL, exigerClientSeul } from "@/lib/accueil";
import { garde } from "@/lib/admin/garde";
import { TA } from "@/lib/admin/textes";
import { autreCompte } from "@/lib/clone-premiers-pas";
import { supportDuCompte } from "@/lib/support-du-compte";

// Ouvrir le support depuis l'Aide de l'espace d'une entreprise : l'espace et le jeton du membre de la session, comme pour le
// titulaire d'un clone (api/clone/support). Au client seul ; l'écran dit son compte, et un autre connecté depuis n'y passe pas.
type P = { client: string };

export const POST = garde({ droit: DROIT_ACCUEIL, client: (p: P) => p.client }, async ({ acces, requete, db }) => {
  exigerClientSeul(acces);
  if (autreCompte(requete.headers, acces.utilisateur)) throw new Refus(401, TA.connectezVous);
  const s = await supportDuCompte(db, acces);
  if (!s) throw new Refus(404, TA.introuvable);
  return Response.json(s, { headers: { "cache-control": "no-store" } });
});
