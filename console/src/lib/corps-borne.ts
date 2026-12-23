// La lecture bornée des corps reçus : le seul endroit de la console qui lit le corps d'une requête entrante (vérifié par
// tests/corps-borne.test.ts). Un corps se lit en flux, et la lecture s'arrête dès qu'il dépasse sa limite, en octets, que sa
// taille soit annoncée ou non. Rien ne lève ici : un corps trop lourd rend « trop », une lecture qui échoue en route rend null.

/** La limite par défaut : celle de la porte du clone (clone/src/index.ts, CORPS_MAX). */
export const CORPS_MAX = 64 * 1024;

/** Un tour de conversation de la console, l'historique compris : la borne de l'atelier (routes_accueil.py, CORPS_MAX). */
export const TOUR_MAX = 5_000_000;

export type Morceaux = Uint8Array<ArrayBuffer>[];

/**
 * Les morceaux du corps (aucun, s'il est absent). Annoncé au-delà de `max` octets (content-length), il n'est pas lu ; sinon la
 * lecture s'arrête au morceau qui dépasse, qui n'est pas gardé. `suivre` voit passer chaque morceau gardé : ce qu'il rend
 * arrête aussi la lecture, et devient la réponse.
 */
export async function morceauxBornes<Arret extends string = never>(
  requete: Request,
  max: number,
  suivre?: (morceau: Uint8Array) => Arret | null,
): Promise<Morceaux | "trop" | Arret | null> {
  if (Number(requete.headers.get("content-length") ?? 0) > max) return "trop";
  const morceaux: Morceaux = [];
  if (!requete.body) return morceaux;
  let total = 0;
  try {
    const lecteur = requete.body.getReader();
    for (;;) {
      const { done, value } = await lecteur.read();
      if (done) return morceaux;
      total += value.byteLength;
      const arret = total > max ? "trop" : (suivre?.(value) ?? null);
      if (arret) {
        void lecteur.cancel().catch(() => {}); // la réponse n'attend pas la fin de l'arrêt
        return arret;
      }
      morceaux.push(value as Uint8Array<ArrayBuffer>);
    }
  } catch {
    return null;
  }
}

/** Le corps entier, en octets ; « trop » ou null comme morceauxBornes. */
export async function octetsBornes(requete: Request, max: number): Promise<Uint8Array<ArrayBuffer> | "trop" | null> {
  const morceaux = await morceauxBornes(requete, max);
  if (!morceaux || morceaux === "trop") return morceaux;
  if (morceaux.length === 1) return morceaux[0];
  const tout = new Uint8Array(morceaux.reduce((n, m) => n + m.byteLength, 0));
  let i = 0;
  for (const m of morceaux) {
    tout.set(m, i);
    i += m.byteLength;
  }
  return tout;
}

/** Un corps en JSON, ses trois issues à part : lu ({ corps }), « trop », ou null s'il est illisible (vide compris). */
export async function lireJson(requete: Request, max = CORPS_MAX): Promise<{ corps: unknown } | "trop" | null> {
  const octets = await octetsBornes(requete, max);
  if (!octets || octets === "trop") return octets;
  try {
    // Décodé comme le fait Request.json() : UTF-8 sans refus, la marque d'ordre des octets ôtée.
    return { corps: JSON.parse(new TextDecoder().decode(octets)) as unknown };
  } catch {
    return null;
  }
}

/** Le corps en JSON, ou null s'il est illisible ou trop lourd : pour une route où null mène déjà à son refus. */
export async function jsonBorne(requete: Request, max = CORPS_MAX): Promise<unknown> {
  const lu = await lireJson(requete, max);
  return lu && lu !== "trop" ? lu.corps : null;
}

/**
 * La même requête (adresse, méthode, en-têtes, signal) avec son corps déjà lu et borné, pour une bibliothèque qui le lit
 * elle-même ; « trop » au-delà. Sans corps, la requête telle quelle ; une lecture qui a échoué en route échoue encore chez elle.
 */
export async function requeteBornee(requete: Request, max = CORPS_MAX): Promise<Request | "trop"> {
  if (!requete.body) return requete;
  const octets = await octetsBornes(requete, max);
  if (octets === "trop") return "trop";
  const body = octets ?? new ReadableStream({ start: (c) => c.error(new TypeError("corps illisible")) });
  const init: RequestInit & { duplex: "half" } = { method: requete.method, headers: requete.headers, body, signal: requete.signal, duplex: "half" };
  return new Request(requete.url, init);
}
