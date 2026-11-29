import "server-only";
import { sessionDe } from "./auth";
import { pret } from "./base";
import { cloneDe, type Lien } from "./clone";
import { forteLe } from "./preuve";

/**
 * Le titulaire d'une requête de l'espace du clone : une session et un clone (la double authentification est facultative).
 * Sinon null (la route répond 401, sans rien dire de plus). `forte` : l'heure de la dernière authentification forte de cette
 * session (clé d'accès, code de l'application, jamais un code de secours), si elle a moins de 12 heures ; la porte en a besoin au plancher (auCloneFort).
 */
export async function titulaireDe(requete: Request): Promise<{ utilisateur: string; lien: Lien; forte?: number } | null> {
  const s = await sessionDe(requete);
  if (!s) return null;
  const lien = await cloneDe(await pret(), s.user.id);
  const forte = forteLe((s.session as { forteLe?: unknown }).forteLe);
  return lien ? { utilisateur: s.user.id, lien, ...(forte === undefined ? {} : { forte }) } : null;
}
