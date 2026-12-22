// Le retour d'une instance à un instant donné (plan F2, docs/clone-agent/28-restauration.md), pour MEGGA seule :
// POST /interne/admin/restaurer { titulaire, quand } ou { titulaire, signet }, derrière la clé d'administration.
//
// Fermé par défaut (RESTAURATION « fermee ») ; en « essai », seuls les titulaires de RESTAURATION_TITULAIRES. Il n'y a pas de
// mode ouvert à tous : une restauration de vrai titulaire se décide une à une, en mettant son identifiant dans la liste. Tant
// qu'il y est, son instance se tient pour coupée (magasin.ts, enRestauration), même rendue à un état d'avant la coupure.
//
// Ce que fait la route, dans l'ordre : le titulaire doit être actif dans l'annuaire et déjà coupé (POST /interne/admin/couper) ;
// l'instance arme le retour (le signet de l'instant, ou le signet d'annulation qu'elle a gardé) et rend le signet d'annulation ;
// elle redémarre ; la porte la recoupe, y laisse la trace du retour et y repose le temps que le titulaire garde ses
// conversations, celui d'avant le retour. Elle ne relance pas le clone : MEGGA vérifie d'abord (la procédure), relance par
// /interne/admin/relancer, puis retire le titulaire de la liste.
//
// L'annuaire (D1) n'est jamais rembobiné : il porte tous les titulaires. Les sessions, la génération, la coupure et l'offre
// restent celles d'aujourd'hui.

import type { Env } from "../env";
import type { Titulaire } from "../titulaire/instance";
import { enRestauration } from "../titulaire/magasin";
import { instanceDe } from "./instances";

/** La fenêtre de Cloudflare est de 30 jours ; un jour de marge, pour qu'un instant accepté ici ne sorte pas de la fenêtre. */
export const FENETRE_MS = 29 * 86_400_000;
/** Un instant trop proche de maintenant ne retire rien d'utile, et une horloge en avance le ferait tomber dans l'avenir. */
export const RECENT_MS = 60_000;
/** La forme d'un signet de Durable Object : quatre groupes hexadécimaux. */
const FORME_SIGNET = /^[0-9a-f]{8}-[0-9a-f]{8}-[0-9a-f]{8}-[0-9a-f]{32}$/;

export type Reponse = { statut: number; corps: Record<string, unknown> };
const refus = (statut: number, erreur: string): Reponse => ({ statut, corps: { erreur } });

/** La restauration est-elle permise pour ce titulaire ? « fermee » par défaut, toute autre valeur que « essai » aussi. */
export const permise = (env: Env, titulaire: string): boolean => enRestauration(env, titulaire);

export async function restaurer(env: Env, c: Record<string, unknown>, maintenant = Date.now()): Promise<Reponse> {
  const titulaire = typeof c.titulaire === "string" ? c.titulaire.slice(0, 64) : "";
  // Fermée, la route n'existe pas, comme les routes des essais en ligne.
  if (!titulaire || !permise(env, titulaire)) return refus(404, "introuvable");
  const aQuand = c.quand !== undefined;
  const aSignet = c.signet !== undefined;
  if (aQuand === aSignet) return refus(400, "quand ou signet, l'un des deux");
  if (aQuand) {
    if (typeof c.quand !== "number" || !Number.isSafeInteger(c.quand)) return refus(400, "quand : un instant en millisecondes");
    if (c.quand > maintenant - RECENT_MS) return refus(400, "quand : au moins une minute avant maintenant");
    if (c.quand < maintenant - FENETRE_MS) return refus(400, "quand : 29 jours au plus avant maintenant");
  } else if (typeof c.signet !== "string" || !FORME_SIGNET.test(c.signet)) return refus(400, "signet : la forme d'un signet de Durable Object");

  const ligne = await env.ANNUAIRE.prepare("SELECT id, zone, cree_le, coupe FROM titulaires WHERE id = ? AND etat = 'actif'")
    .bind(titulaire)
    .first<{ id: string; zone: string; cree_le: number; coupe: number }>();
  if (!ligne) return refus(404, "titulaire introuvable");
  if (aQuand && (c.quand as number) < ligne.cree_le) return refus(400, "quand : avant la naissance du titulaire");
  if (ligne.coupe !== 1) return refus(409, "couper le clone d'abord (/interne/admin/couper)");

  const vers = aQuand ? new Date(c.quand as number).toISOString() : "annulation";
  const debut = Date.now();
  let arme: Awaited<ReturnType<Titulaire["armerRestauration"]>>;
  try {
    arme = await (await instanceDe(env, ligne.id, ligne.zone)).armerRestauration(aQuand ? { quand: c.quand as number } : { signet: c.signet as string });
  } catch (e) {
    const local = /does not implement point-in-time recovery/.test(String((e as Error)?.message ?? e));
    console.log(JSON.stringify({ porte: "restauration-refusee", titulaire: ligne.id, vers, local }));
    // Le moteur local refuse avant tout armement. Ailleurs, la réponse a pu se perdre après l'armement : le retour s'appliquerait
    // au prochain redémarrage de l'instance, qui reste coupée tant que le titulaire est dans la liste.
    if (local) return refus(501, "retour à un instant donné indisponible sur ce moteur");
    return refus(502, "état incertain : le retour peut être armé ; garder le titulaire dans la liste et le clone coupé, puis rejouer avec quand à l'heure de la coupure, ce qui remplace tout retour armé");
  }
  if ("refus" in arme) return refus(400, arme.refus);
  // Les signets au journal dès l'armement : si la suite échoue, l'annulation reste possible. Le temps que le titulaire garde ses
  // conversations aussi : si l'instance n'a pas pu le reposer (apresRestauration), il se repose d'ici.
  console.log(JSON.stringify({ porte: "restauration-armee", titulaire: ligne.id, vers, signet: arme.signet, annuler: arme.annuler, argent_avant: arme.argent, perdus: arme.perdus, garde: arme.garde }));
  const arme_ms = Date.now() - debut;
  // Le redémarrage coupe l'instance en plein appel : une erreur est attendue, et le témoin dira si le retour a eu lieu.
  await (await instanceDe(env, ligne.id, ligne.zone)).redemarrer().catch(() => undefined);
  const avantRecoupe = Date.now();
  let applique: boolean;
  let argent_apres: Record<string, number | string>;
  let fermes: Record<string, number> | undefined;
  try {
    ({ applique, argent: argent_apres, fermes } = await (await instanceDe(env, ligne.id, ligne.zone)).apresRestauration({ temoin: arme.temoin, vers, annuler: arme.annuler, garde: arme.garde }));
  } catch {
    console.log(JSON.stringify({ porte: "restauration-sans-recoupure", titulaire: ligne.id }));
    return { statut: 500, corps: { erreur: "retour fait ou armé, recoupure en échec : garder le titulaire dans la liste ; annuler peut être refusé, la sortie est un retour à l'heure de la coupure", signet: arme.signet, annuler: arme.annuler } };
  }
  const fin = Date.now();
  console.log(JSON.stringify({ porte: "restauration-faite", titulaire: ligne.id, vers, applique, arme_ms, redemarre_ms: fin - avantRecoupe, argent_apres, ...(fermes ? { fermes } : {}) }));
  const argent = { avant: arme.argent, apres: argent_apres, perdus: arme.perdus };
  if (!applique)
    return { statut: 502, corps: { erreur: "retour armé mais pas encore appliqué : garder le titulaire dans la liste et le clone coupé ; le signet annuler le désarme", signet: arme.signet, annuler: arme.annuler } };
  return { statut: 200, corps: { signet: arme.signet, annuler: arme.annuler, argent, arme_ms, redemarre_ms: fin - avantRecoupe, total_ms: fin - debut } };
}
