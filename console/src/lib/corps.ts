import "server-only";

// Le corps d'une requête, lu sans jamais dépasser une borne (audit du 21.12.2026). `requete.json()` lit tout ce qu'on lui
// envoie avant de rendre la main : sur une route ouverte à un inconnu, ou lue avant la garde, quelques corps de dizaines de Mo
// suffisaient à remplir la mémoire du seul conteneur de la console. Le Worker d'hébergement borne déjà ce qui lui arrive
// (hebergement/src/index.js, borner) ; cette borne-ci vaut partout où la console tourne, et de plus près.

/** Le corps JSON d'une écriture ordinaire : 1 Mio, comme le Worker d'hébergement. */
export const CORPS_JSON_MAX = 1024 * 1024;
/** Le corps d'une route sans session (un courriel, un code, un mot de passe, une notification signée) : 64 Kio. */
export const CORPS_ANONYME_MAX = 64 * 1024;

export type CorpsLu = { corps: unknown; tropGrand: false } | { corps: null; tropGrand: true };

/**
 * Le texte du corps, `max` octets au plus : un poids annoncé au-delà est refusé sans rien lire ; sinon le flux est lu
 * morceau par morceau et abandonné dès qu'il dépasse, même si l'annonce mentait ou manquait. null au-delà de la borne.
 */
export async function lireTexteBorne(requete: Request, max: number): Promise<string | null> {
  const annonce = requete.headers.get("content-length");
  if (annonce !== null && (!/^\d{1,15}$/.test(annonce) || Number(annonce) > max)) return null;
  if (!requete.body) return "";
  const lecteur = requete.body.getReader();
  const morceaux: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await lecteur.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await lecteur.cancel().catch(() => undefined);
      return null;
    }
    morceaux.push(value);
  }
  const octets = new Uint8Array(total);
  let i = 0;
  for (const m of morceaux) {
    octets.set(m, i);
    i += m.byteLength;
  }
  return new TextDecoder().decode(octets);
}

/** Le corps JSON, borné : { corps } (null s'il est illisible, comme `requete.json().catch(() => null)`), ou tropGrand. */
export async function lireJsonBorne(requete: Request, max: number = CORPS_JSON_MAX): Promise<CorpsLu> {
  let texte: string | null;
  try {
    texte = await lireTexteBorne(requete, max);
  } catch {
    return { corps: null, tropGrand: false }; // un flux coupé : illisible, comme avant
  }
  if (texte === null) return { corps: null, tropGrand: true };
  try {
    return { corps: JSON.parse(texte) as unknown, tropGrand: false };
  } catch {
    return { corps: null, tropGrand: false };
  }
}
