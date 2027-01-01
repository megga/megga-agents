// Attendre un appel vers l'extérieur de l'instance, pas plus longtemps que dit ; et revenir de plus en plus tard sur ce qui échoue.

/** Ce qui a échoué revient après ce délai, doublé à chaque essai, une heure au plus. */
export const REPLI_MS = 30_000;
export const REPLI_MAX_MS = 60 * 60_000;

export const DELAI = Symbol("délai");

export async function avantDelai<T>(appel: Promise<T>, delai: number): Promise<T | typeof DELAI> {
  let minuteur: ReturnType<typeof setTimeout> | undefined;
  // La réponse qui arrive après son délai n'est lue par personne ; son échec non plus.
  appel.catch(() => undefined);
  try {
    return await Promise.race([appel, new Promise<typeof DELAI>((r) => (minuteur = setTimeout(() => r(DELAI), delai)))]);
  } finally {
    clearTimeout(minuteur);
  }
}
