import { gardeMembre } from "@/lib/admin/garde";
import { noter } from "@/lib/admin/journal";
import { sessionProuvee, type SessionPreuve } from "@/lib/admin/preuve-equipe";
import { parcoursAdresse } from "@/lib/adresse-parcours";
import { sessionDe } from "@/lib/auth";
import { cloneDe } from "@/lib/clone";
import { masquer } from "@/lib/clone-adresse";
import { origines } from "@/lib/hotes";
import { TC } from "@/lib/textes-clone";

// Changer l'adresse e-mail de son compte, pour un membre (décisions de Julien du 26.11.2026) : les cinq gestes du parcours
// commun (lib/adresse-parcours.ts), au même contrat que celui d'un clone (api/clone/adresse), sans la porte.
// POST { geste: "actuelle" } : la preuve d'identité de moins de 10 minutes d'abord (403 { erreur, preuve: true }), toujours,
//   même sans clé ni application (la preuve vient alors du code reçu par e-mail, api/admin/compte/preuve) ; puis un code à
//   l'adresse actuelle : 204.
// POST { geste: "verifier-actuelle", code } : 204.
// POST { geste: "nouvelle", courriel } : un code à la nouvelle adresse : 204.
// POST { geste: "verifier-nouvelle", code } : 200 { actuelle, nouvelle }.
// POST { geste: "confirmer" } : la preuve encore valable (sinon 403 { erreur, preuve: true }) ; l'adresse prise 409 ; puis
//   l'adresse changée, les autres sessions fermées, le journal (compte.courriel), un e-mail à l'ancienne adresse et un à la
//   nouvelle : 200 { courriel }.
// Ailleurs : 400 (geste ou adresse), 409 (parcours expiré ou hors de cette session), 429, 503, toujours { erreur }.
// Ce qui suit l'adresse d'un membre la lit dans la table user à chaque fois (son accès et son rôle tiennent à son identifiant,
// la liste Équipe, le code de connexion par e-mail) : rien d'autre à reprendre. Un compte qui a aussi un clone change son
// adresse par son clone (api/clone/adresse) : l'annuaire de la porte la garde aussi.

export const POST = gardeMembre({}, async ({ acces, corps, requete, db }) => {
  const s = await sessionDe(requete);
  if (!s) return Response.json({ erreur: TC.erreurGenerale }, { status: 401, headers: { "cache-control": "no-store" } });
  if (await cloneDe(db, acces.utilisateur)) return Response.json({ erreur: TC.erreurGenerale }, { status: 409, headers: { "cache-control": "no-store" } });
  return parcoursAdresse({
    b: db,
    requete,
    session: s,
    corps,
    prouve: async () => sessionProuvee(s as SessionPreuve),
    // L'équipe n'a pas de thème d'e-mail : le clair.
    theme: async () => "clair",
    // Au journal : qui l'a fait (son adresse d'avant, comme ses autres lignes) et la nouvelle, à demi cachée.
    apres: async (actuelle, nouvelle) => {
      try {
        await noter(db, { qui: acces.utilisateur, courriel: actuelle, action: "compte.courriel", cible: null, resultat: "ok", detail: { nouvelle: masquer(nouvelle) } });
      } catch (e) {
        console.error("journal de l'admin :", e);
      }
    },
    // Le bouton de l'e-mail à la nouvelle adresse : la console de l'équipe.
    lien: `${origines().console ?? "https://console.megga.ai"}/admin`,
  });
});
