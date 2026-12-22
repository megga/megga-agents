import "server-only";
import { espaceDArrivee } from "./admin/garde";
import { accesDe } from "./admin/membres";
import { session } from "./auth";
import { pret } from "./base";
import { cloneDe } from "./clone";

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

/** Le compte a-t-il son clone ? */
export async function aSonClone(utilisateur: string): Promise<boolean> {
  return !!(await cloneDe(await pret(), utilisateur));
}
