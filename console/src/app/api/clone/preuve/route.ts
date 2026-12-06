import { origineAdmise } from "@/lib/admin/garde";
import { facteursDe } from "@/lib/auth";
import { pret } from "@/lib/base";
import { cloneDe, revoquerClone, themeCourrielDuCompte } from "@/lib/clone";
import { contexteDe, noterActivite } from "@/lib/clone-activite";
import { sessionDuCompte } from "@/lib/clone-session";
import { preuveParCourriel, refusPreuve, reponsePreuve } from "@/lib/preuve-courriel";
import { TC } from "@/lib/textes-clone";

// La preuve d'identité d'un compte de clone sans clé d'accès ni application (docs/clone-agent/24, décision de Julien du
// 26.11.2026) : un code reçu à l'adresse du compte.
// - GET : ce que le compte peut donner comme preuve, lu à l'instant (une clé posée ou retirée dans un autre onglet compte) ;
//   la fenêtre de la preuve s'ouvre sur eux.
// - « envoyer » : le code part. Un code qui vaut encore (la fenêtre rouverte, un autre onglet) n'est pas renvoyé : la
//   réponse le dit (deja) et rien ne part ; « renvoyer » en envoie toujours un neuf, qui remplace l'autre. 5 envois par
//   heure et par adresse IP, et par courriel. Un courriel qui ne part pas emporte son code : le prochain envoi en crée un.
// - « verifier » : le bon code marque la session prouvée (preuveLe), pour 10 minutes : les modifications du compte s'ouvrent ;
//   et prouvée par courriel (courrielLe), la seule marque que le plancher accepte d'un tel compte. Un mauvais code le dit ;
//   expiré, ou après ses 5 essais, la réponse le dit aussi (mort) : la fenêtre en demande un neuf. Comme pour le code de
//   l'application (lib/auth.ts), 5 mauvais codes d'affilée dans la session la ferment, avec les sessions de la porte.
// Dès qu'un compte a une clé ou l'application, c'est elle qui prouve : ce code n'est plus proposé. Il ne pose jamais
// l'authentification forte (forteLe) ; au plancher, faute d'autre preuve, il vaut pour supprimer le compte (décision de
// Julien du 27.11.2026, api/clone/effacer) et pour valider un engagement (décision du 29.11.2026, Q6 de l'audit ;
// lib/clone-session.ts, preuvePlancher), par sa marque à lui (courrielLe), jamais par preuveLe.

export async function GET(requete: Request): Promise<Response> {
  const s = await sessionDuCompte(requete);
  const b = await pret();
  if (!s || !(await cloneDe(b, s.user.id))) return refusPreuve(401, TC.erreurGenerale);
  return reponsePreuve(200, { facteurs: await facteursDe(b, s.user.id) });
}

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refusPreuve(403, TC.erreurGenerale);
  const s = await sessionDuCompte(requete);
  const b = await pret();
  if (!s || !(await cloneDe(b, s.user.id))) return refusPreuve(401, TC.erreurGenerale);
  const f = await facteursDe(b, s.user.id);
  if (f.cle || f.code) return refusPreuve(409, TC.erreurGenerale);
  return preuveParCourriel({
    b,
    requete,
    session: s as Parameters<typeof preuveParCourriel>[0]["session"],
    corps: await requete.json().catch(() => null),
    // Dans le thème du compte.
    theme: () => themeCourrielDuCompte(b, s.user.id),
    // Prouvée (preuveLe) et prouvée par courriel (courrielLe), la seule marque que le plancher accepte d'un tel compte.
    marques: (maintenant) => ({ preuveLe: maintenant, courrielLe: maintenant }),
    // Les sessions de la porte du clone se ferment avec elle ; l'activité le note.
    fermer: async () => {
      await revoquerClone(b, s.user.id);
      await noterActivite(b, s.user.id, "codes_faux", contexteDe(requete.headers));
    },
  });
}
