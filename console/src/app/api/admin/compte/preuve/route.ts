import { gardeMembre } from "@/lib/admin/garde";
import { facteursDe, sessionDe } from "@/lib/auth";
import { preuveParCourriel, refusPreuve, reponsePreuve } from "@/lib/preuve-courriel";
import { TC } from "@/lib/textes-clone";

// La preuve d'identité d'un membre sans clé d'accès ni application (décision de Julien du 26.11.2026) : un code reçu à
// l'adresse de son compte, au même contrat que celle d'un clone (api/clone/preuve, lib/preuve-courriel.ts), que lit la fenêtre
// « Confirmez votre identité » (components/compte/preuve.tsx).
// - GET : { facteurs: { cle, code } }, lus à l'instant ; la fenêtre s'ouvre sur eux.
// - POST { geste: "envoyer", renvoyer? } : 200 { courriel } (deja: true si un code vaut encore et que rien n'est reparti) ;
//   429, 503 { erreur }.
// - POST { geste: "verifier", code } : 204, la session prouvée (preuveLe) pour 10 minutes ; 400 { erreur } (mort: true si plus
//   aucun code ne vaut) ; au cinquième mauvais code d'affilée, la session se ferme : 401 { erreur }.
// 409 pour un compte qui a une clé ou l'application : c'est elle qui prouve. La garde de l'admin d'abord (gardeMembre) : sans
// session 401, une session qui attend le code de connexion 401, pas membre 404, une autre origine 403. Rien au journal, sauf
// la fermeture de la session (compte.preuveFermee), une fois, avec les sessions de la porte d'un clone (lib/auth.ts,
// fermerSiEpuisee).

export const GET = gardeMembre({}, async ({ acces, db }) => reponsePreuve(200, { facteurs: await facteursDe(db, acces.utilisateur) }));

export const POST = gardeMembre({}, async ({ acces, corps, requete, db }) => {
  const s = await sessionDe(requete);
  if (!s) return refusPreuve(401, TC.erreurGenerale);
  const f = await facteursDe(db, acces.utilisateur);
  if (f.cle || f.code) return refusPreuve(409, TC.erreurGenerale);
  return preuveParCourriel({
    b: db,
    requete,
    session: s as Parameters<typeof preuveParCourriel>[0]["session"],
    corps,
    // L'équipe n'a pas de thème d'e-mail : le clair.
    theme: async () => "clair",
    // Prouvée seulement : jamais forte, et rien pour le plancher d'un clone.
    marques: (maintenant) => ({ preuveLe: maintenant }),
  });
});
