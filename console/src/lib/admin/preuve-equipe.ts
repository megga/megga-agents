import "server-only";
import { sessionDe } from "@/lib/auth";
import { recente } from "@/lib/preuve";
import { T } from "@/lib/textes";
import type { Acces } from "./acces";

// La preuve d'identité de l'équipe dans les routes de Mon compte (/api/admin/compte/...) : un membre interne ne modifie son
// compte (nom, photo, mot de passe, adresse) qu'avec une preuve de moins de 10 minutes, donnée dans cette session par sa clé
// d'accès, le code de son application, un code de secours, ou, sans clé ni application, le code reçu par e-mail
// (api/admin/compte/preuve). Jamais celle de la connexion (lib/auth.ts ne la marque pas pour l'équipe). Les mêmes gestes
// appelés directement chez Better Auth rencontrent la même règle (lib/auth.ts, CHEMINS_PREUVE_EQUIPE).

/** Les marques d'une session qui disent une preuve (lib/preuve.ts). */
export type SessionPreuve = { session: { preuveLe?: unknown; forteLe?: unknown } };

/** Une preuve de moins de 10 minutes dans cette session. */
export const sessionProuvee = (s: SessionPreuve | null | undefined, maintenant = Date.now()): boolean =>
  !!s && (recente(s.session.preuveLe, maintenant) || recente(s.session.forteLe, maintenant));

/** Le refus d'un geste sans preuve récente : la fenêtre « Confirmez votre identité » s'ouvre sur lui (preuve: true). */
export const refusSansPreuve = () => Response.json({ erreur: T.preuveAttendue, preuve: true }, { status: 403, headers: { "cache-control": "no-store" } });

/**
 * Pour un membre interne sans preuve récente, le refus à rendre ; sinon null. Un externe de l'admin garde la règle des autres
 * comptes (lib/auth.ts, exigerPreuve).
 */
export async function refusSiSansPreuve(acces: Acces, requete: Request): Promise<Response | null> {
  if (acces.externe) return null;
  return sessionProuvee((await sessionDe(requete)) as SessionPreuve | null) ? null : refusSansPreuve();
}
