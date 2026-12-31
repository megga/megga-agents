// Attendre un appel vers l'extérieur de l'instance, pas plus longtemps que dit.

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
