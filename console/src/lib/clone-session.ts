import "server-only";
import { sessionDe } from "./auth";
import { pret } from "./base";
import { cloneDe, type Lien } from "./clone";

/**
 * Le titulaire d'une requête de l'espace du clone : une session et un clone (la double authentification est facultative). Sinon null
 * (la route répond 401, sans rien dire de plus).
 */
export async function titulaireDe(requete: Request): Promise<{ utilisateur: string; lien: Lien } | null> {
  const s = await sessionDe(requete);
  if (!s) return null;
  const lien = await cloneDe(await pret(), s.user.id);
  return lien ? { utilisateur: s.user.id, lien } : null;
}
