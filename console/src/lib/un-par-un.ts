import "server-only";

/**
 * Les gestes d'un même compte sur son clone (l'ouvrir, changer son prénom, le supprimer, ou recevoir la place qui décide de ce qui se supprime), l'un après l'autre : la console tient dans un seul
 * processus (hebergement/). Le suivant lit donc ce que le précédent a fini d'écrire, à la porte comme dans la base ; l'échec de
 * l'un ne retient pas l'autre.
 */
const enCours = new Map<string, Promise<unknown>>();
export function unParUn<T>(utilisateur: string, f: () => Promise<T>): Promise<T> {
  const r = (enCours.get(utilisateur) ?? Promise.resolve()).then(f);
  const fin = r.catch(() => undefined).finally(() => {
    if (enCours.get(utilisateur) === fin) enCours.delete(utilisateur);
  });
  enCours.set(utilisateur, fin);
  return r;
}
