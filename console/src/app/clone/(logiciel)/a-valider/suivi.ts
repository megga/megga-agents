import { enteteCompte } from "@/components/clone/compte-onglet";
import { envoiDe, type EnvoiPhotos } from "@/lib/clone-photos";
import { direSessionExpiree } from "@/lib/preuve";

// L'envoi des photos d'une ou plusieurs cartes, relu tant qu'il dure : le compte avance d'une photo à chaque réponse du service,
// jamais au temps.

/** D'une lecture à la suivante ; après un échec, l'attente double jusqu'à sa borne, et reprend ce rythme au premier succès. */
const SUIVI_MS = 3000;
const SUIVI_MAX_MS = 30_000;

/**
 * `avance` : un envoi encore en route ; `fini` : un envoi terminé ou arrêté, ou null pour une carte qui n'est plus là. La file
 * relue par `fini` retire la carte, et l'écran arrête alors ce suivi ; s'il continue, elle n'a pas pu se relire. La session
 * expirée l'arrête pour de bon. Rien n'est lu dans un onglet caché. Rend l'arrêt.
 */
export function suivreEnvois(ids: readonly number[], { avance, fini }: { avance: (id: number, envoi: EnvoiPhotos) => void; fini: (id: number, envoi: EnvoiPhotos | null) => Promise<unknown> }): () => void {
  let vivant = true;
  let attente = SUIVI_MS;
  let minuterie: ReturnType<typeof setTimeout> | undefined;
  const tour = async () => {
    const cache = document.hidden;
    let echec = false;
    for (const id of cache ? [] : ids) {
      const r = await fetch(`/api/clone/a-valider/${id}/photos`, { cache: "no-store", headers: enteteCompte() }).catch(() => null);
      const envoi = r?.ok ? envoiDe(((await r.json().catch(() => null)) as { envoi?: unknown } | null)?.envoi) : null;
      if (!vivant) return;
      if (r?.status === 401) return direSessionExpiree(401);
      if (envoi?.etat === "en_route") avance(id, envoi);
      else {
        if (envoi || r?.status === 404) await fini(id, envoi);
        if (!vivant) return;
        echec = true;
      }
    }
    if (!cache) attente = echec ? Math.min(attente * 2, SUIVI_MAX_MS) : SUIVI_MS;
    minuterie = setTimeout(() => void tour(), attente);
  };
  minuterie = setTimeout(() => void tour(), attente);
  return () => {
    vivant = false;
    clearTimeout(minuterie);
  };
}
