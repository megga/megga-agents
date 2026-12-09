// L'arrêt doux d'un conteneur (plan, docs/base-cloudflare/README.md, section 5.6), à la place de destroy() :
// /interne/vider (le noyau finit ses tours), puis SIGTERM, puis l'attente de l'arrêt, bornée au-dessus du délai d'arrêt
// de Litestream (noyau/amorce.py, SHUTDOWN_TIMEOUT : 45 s). Sous Litestream, la dernière recopie se fait dans ce délai :
// un arrêt doux ne perd aucune écriture. destroy() ne sert plus qu'en dernier recours, avec une alerte.

// Avant SIGTERM, le conteneur a ce temps pour finir les tours en cours (/interne/vider).
export const VIDER_MS = 120_000;
// Après SIGTERM : le noyau s'arrête (20 s au plus sous Litestream), puis Litestream fait sa dernière recopie (15 s au
// plus), le tout borné à 45 s par son shutdown-timeout : 15 s de marge.
export const ARRET_DOUX_MS = 60_000;
// La panne notée quand l'arrêt n'a pas été doux. Une personne l'acquitte (agent.js, ALERTES_A_ACQUITTER) ; tant qu'elle est
// en cours, le client n'est pas rangé « endormi » (releves.js, signalerSommeil).
export const PANNE_ARRET = "arret";

/**
 * Arrête un conteneur en douceur. `vider` : une fonction qui demande /interne/vider (ou rien, pour l'atelier, qui n'a pas
 * de tours). Rend { tournait, doux, vide_ms, arret_ms }.
 */
export async function arreterEnDouceur(c, { vider = null, attenteMs = ARRET_DOUX_MS, attendre = (ms) => scheduler.wait(ms), maintenant = () => Date.now(), alerter = async () => {} } = {}) {
  if (!c?.running) return { tournait: false };
  const debut = maintenant();
  if (vider) {
    try {
      await vider();
    } catch {
      // un conteneur qui ne répond plus reçoit quand même SIGTERM
    }
  }
  const vide_ms = maintenant() - debut;
  let signale = true;
  try {
    await c.signal(15);
  } catch {
    signale = false;
  }
  const t = maintenant();
  while (signale && c.running && maintenant() - t < attenteMs) await attendre(250);
  if (!c.running) return { tournait: true, doux: true, vide_ms, arret_ms: maintenant() - t };
  await alerter(PANNE_ARRET, signale ? `pas arrêté ${Math.round(attenteMs / 1000)} s après SIGTERM : destroy() de dernier recours` : "SIGTERM refusé : destroy() de dernier recours");
  await c.destroy().catch(() => {});
  return { tournait: true, doux: false, vide_ms, arret_ms: maintenant() - t };
}
