// Le retour d'une instance à un instant donné (plan F2, docs/clone-agent/28-restauration.md), pour MEGGA seule :
// POST /interne/admin/restaurer { titulaire, quand } ou { titulaire, signet }, derrière la clé d'administration.
//
// Fermé par défaut (RESTAURATION « fermee ») ; en « essai », seuls les titulaires de RESTAURATION_TITULAIRES. Il n'y a pas de
// mode ouvert à tous : une restauration de vrai titulaire se décide une à une, en mettant son identifiant dans la liste.
//
// Ce que fait la route, dans l'ordre : le titulaire doit être actif dans l'annuaire et déjà coupé (POST /interne/admin/couper),
// pour qu'aucun tour ne tourne pendant le retour ; l'instance arme le retour (le signet de l'instant, ou celui donné) et rend
// le signet d'annulation, l'état d'avant ; elle redémarre ; la porte la recoupe aussitôt, car l'état rendu peut dater d'avant
// la coupure. Elle ne relance pas le clone : MEGGA vérifie d'abord (la procédure), puis relance par /interne/admin/relancer.
//
// L'annuaire (D1) n'est jamais rembobiné : il porte tous les titulaires. Les sessions, la génération, la coupure et l'offre
// restent celles d'aujourd'hui.

import type { Env } from "../env";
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
export function permise(env: Env, titulaire: string): boolean {
  if (env.RESTAURATION !== "essai") return false;
  return (env.RESTAURATION_TITULAIRES ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean)
    .includes(titulaire);
}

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
  // Avant sa naissance, l'instance serait vide alors que l'annuaire la dit active.
  if (aQuand && (c.quand as number) < ligne.cree_le) return refus(400, "quand : avant la naissance du titulaire");
  if (ligne.coupe !== 1) return refus(409, "couper le clone d'abord (/interne/admin/couper)");

  const debut = Date.now();
  let arme: { signet: string; annuler: string };
  try {
    arme = await (await instanceDe(env, ligne.id, ligne.zone)).armerRestauration(aQuand ? { quand: c.quand as number } : { signet: c.signet as string });
  } catch (e) {
    // Rien n'est armé : l'instance garde son état. Le moteur local des Workers n'a pas de retour à un instant donné.
    const message = String((e as Error)?.message ?? e);
    console.log(JSON.stringify({ porte: "restauration-refusee", local: /does not implement point-in-time recovery/.test(message) }));
    if (/does not implement point-in-time recovery/.test(message)) return refus(501, "retour à un instant donné indisponible sur ce moteur");
    return refus(502, "le stockage a refusé le retour");
  }
  const arme_ms = Date.now() - debut;
  // Le redémarrage coupe l'instance en plein appel : l'erreur est attendue.
  await (await instanceDe(env, ligne.id, ligne.zone)).redemarrer().catch(() => undefined);
  // Le premier appel après le redémarrage : l'instance rendue est recoupée (rejouable si elle l'était déjà à l'instant).
  const avantRecoupe = Date.now();
  await (await instanceDe(env, ligne.id, ligne.zone)).couperParMegga(true);
  const fin = Date.now();
  console.log(JSON.stringify({ porte: "restauration-faite", arme_ms, redemarre_ms: fin - avantRecoupe }));
  return { statut: 200, corps: { signet: arme.signet, annuler: arme.annuler, arme_ms, redemarre_ms: fin - avantRecoupe, total_ms: fin - debut } };
}
