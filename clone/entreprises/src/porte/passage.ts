// Le passage planifié (plan 26.E, « Le filet ») : le second étage du filet. Une alarme perdue se rattrape à la requête suivante ; sans
// requête, ici. Il réveille chaque entreprise en service, l'une n'arrêtant pas les autres. Une fois par jour, il purge la base de
// routage. Les heures sont celles de `triggers` dans wrangler.jsonc, un essai compare les deux.

import { purgerRoutage } from "../entreprise/purges";
import type { Env } from "../env";
import { instanceDe } from "./routage";

export const CRON_FILET = "*/5 * * * *";
export const CRON_NUIT = "23 3 * * *";
/** Les réveils faits ensemble : une valeur de départ, à revoir à la mesure. */
const ENSEMBLE = 20;

const noter = (quoi: string, plus: Record<string, string | number>) => console.log(JSON.stringify({ porte: quoi, ...plus }));
const nom = (e: unknown) => (e instanceof Error ? e.name : "inconnue");

export async function passer(env: Env, cron: string, maintenant: number): Promise<void> {
  if (cron === CRON_NUIT) {
    for (const purge of (await purgerRoutage(env.ROUTAGE, maintenant)).pannes) noter("purge-en-panne", { purge });
    return;
  }
  // Une entreprise coupée aussi : sa purge de la nuit continue.
  const { results } = await env.ROUTAGE.prepare("SELECT id, zone FROM entreprises WHERE etat <> 'efface'").all<{ id: string; zone: string }>();
  let pannes = 0;
  let genre = "";
  for (let n = 0; n < results.length; n += ENSEMBLE) {
    const faits = await Promise.allSettled(results.slice(n, n + ENSEMBLE).map(async ({ id, zone }) => (await instanceDe(env, id, zone)).reveiller()));
    for (const f of faits)
      if (f.status === "rejected") {
        pannes++;
        genre ||= nom(f.reason);
      }
  }
  if (pannes) noter("filet-en-panne", { pannes, sur: results.length, erreur: genre });
}

/** Ce que le moteur appelle : une panne se note, elle ne sort pas. */
export const planifie = (env: Env, cron: string, maintenant: number): Promise<void> => passer(env, cron, maintenant).catch((e) => noter("passage-en-panne", { cron, erreur: nom(e) }));
