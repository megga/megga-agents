import "server-only";
import { enMs, PREUVE_MS, recente } from "@/lib/preuve";

/**
 * La preuve d'identité que la session porte déjà (components/admin/preuve-compte.tsx) : jusqu'à quand elle ouvre les gestes
 * sur le compte sans la redemander, ou null. Lue côté serveur, pour les Réglages de l'admin et Mon compte de l'espace.
 */
export function prouveJusquaDe(session: object | null | undefined, maintenant = Date.now()): number | null {
  const marques = session as { preuveLe?: unknown; forteLe?: unknown } | null | undefined;
  const preuveLe = [marques?.preuveLe, marques?.forteLe].filter((v) => recente(v, maintenant)).map((v) => enMs(v) ?? 0);
  return preuveLe.length ? Math.max(...preuveLe) + PREUVE_MS : null;
}
