import "server-only";
import { espaceDArrivee } from "./admin/garde";
import { accesDe } from "./admin/membres";
import { session } from "./auth";
import { pret } from "./base";
import { cloneDe } from "./clone";
import type { Base } from "./donnees/base";
import { T } from "./textes";

// Un compte, deux espaces (docs/clones-et-agents.md, règle 7 ; décision de Julien du 21.11.2026, docs/clone-agent/11) : la
// personne qui a son clone et l'agent de son entreprise passe de l'un à l'autre sans se reconnecter. Ce fichier dit seulement
// où mène le lien : chaque espace garde sa propre règle d'entrée (gardeClone, gardeEspace), relue à l'arrivée. Un lien montré
// à tort ne donnerait donc rien de plus qu'une page introuvable.

/**
 * L'espace de l'entreprise du compte connecté : celui où sa connexion le mènerait s'il n'avait pas de clone (espaceDArrivee :
 * un client, une seule entreprise, l'atelier branché). Sinon null : ni membre de l'équipe de MEGGA, ni compte sans entreprise.
 */
export async function espaceDuCompte(): Promise<string | null> {
  const s = await session();
  if (!s) return null;
  const a = await accesDe(await pret(), s.user);
  return a ? espaceDArrivee(a) : null;
}

/**
 * Le compte est-il celui d'un client d'une entreprise : un membre en cours, externe (jamais l'équipe de MEGGA) ? Lui seul peut
 * ouvrir son clone depuis son compte (api/clone/inscription/compte). L'accès est relu à l'instant, comme partout (accesDe) :
 * un accès terminé, ou un rôle disparu, ne compte pas.
 */
export async function clientDEntreprise(b: Base, compte: { id: string; email: string; name: string }): Promise<boolean> {
  const a = await accesDe(b, compte);
  return !!a && a.externe;
}

/** Le compte a-t-il son clone ? */
export async function aSonClone(utilisateur: string): Promise<boolean> {
  return !!(await cloneDe(await pret(), utilisateur));
}

/** Où un compte qui a son clone règle son compte : les Réglages de son clone. */
export const REGLAGES_DU_CLONE = "/clone/reglages";

/**
 * « Mon compte » de l'espace d'une entreprise, pour un compte qui a son clone : son nom, sa photo et son mot de passe se
 * règlent dans son clone, comme son adresse (api/admin/compte/courriel). Le prénom d'un clone change aussi dans son instance,
 * et la preuve qu'il demande n'est pas celle de l'espace : ces routes le refusent ici, d'un 409 qui dit où aller, avant
 * d'avoir rien écrit. Rend le refus, ou null pour un compte sans clone.
 */
export async function refusSiClone(b: Base, utilisateur: string): Promise<Response | null> {
  if (!(await cloneDe(b, utilisateur))) return null;
  return Response.json({ erreur: T.compteDansLeClone }, { status: 409, headers: { "cache-control": "no-store" } });
}
