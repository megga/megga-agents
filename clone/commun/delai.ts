/** La promesse, ou un échec si elle n'a pas abouti après `ms`. Ce qu'elle attendait n'est pas interrompu : sa suite est ignorée. */
export async function avant<T>(promesse: Promise<T>, ms: number): Promise<T> {
  let minuteur: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promesse,
      new Promise<never>((_, non) => {
        minuteur = setTimeout(() => non(new Error("delai")), ms);
      }),
    ]);
  } finally {
    clearTimeout(minuteur);
  }
}
