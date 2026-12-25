// La lecture bornée des corps reçus : le seul endroit de console/src qui lit le corps d'une requête entrante (vérifié par
// tests/corps-borne.test.ts). Un corps se lit en flux, et la lecture s'arrête dès qu'il dépasse sa limite, en octets, que sa
// taille soit annoncée ou non. Rien ne lève ici : un corps trop lourd rend « trop », une lecture qui échoue en route rend null.

/** La limite par défaut : celle de la porte du clone (clone/src/index.ts, CORPS_MAX). */
export const CORPS_MAX = 64 * 1024;

/** Un tour de conversation de la console, l'historique compris : la borne de l'atelier (routes_accueil.py, CORPS_MAX). */
export const TOUR_MAX = 5_000_000;

/** La taille des blocs où un corps lu est gardé ; la limite du corps, si elle est plus petite. */
export const BLOC = 64 * 1024;

export type Morceaux = Uint8Array<ArrayBuffer>[];

/** Le morceau suivant, ou null si rien n'arrive en `ms` ; sans délai, la lecture attend. */
async function morceauSuivant(lecteur: ReadableStreamDefaultReader<Uint8Array>, ms?: number) {
  if (ms === undefined) return lecteur.read();
  let minuterie: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([lecteur.read(), new Promise<null>((ok) => (minuterie = setTimeout(ok, ms, null)))]);
  } finally {
    clearTimeout(minuterie);
  }
}

/**
 * Le corps en blocs (aucun, s'il est absent) : ce qui arrive y est recopié, chaque bloc rempli avant le suivant, pour que leur
 * nombre ne dépende pas du découpage reçu. Annoncé au-delà de `max` octets (content-length), le corps n'est pas lu ; sinon la
 * lecture s'arrête au morceau qui dépasse, qui n'est pas gardé. `suivre` voit passer chaque morceau gardé, tel que reçu : ce
 * qu'il rend arrête aussi la lecture, et devient la réponse. `silence` : le temps sans rien recevoir, depuis le début ou le
 * dernier morceau, qui arrête la lecture, et la réponse alors ; sans lui, elle attend.
 */
export async function morceauxBornes<Arret extends string = never>(
  requete: Request,
  max: number,
  suivre?: (morceau: Uint8Array) => Arret | null,
  silence?: { ms: number; rend: Arret },
): Promise<Morceaux | "trop" | Arret | null> {
  if (Number(requete.headers.get("content-length") ?? 0) > max) return "trop";
  const blocs: Morceaux = [];
  if (!requete.body) return blocs;
  const taille = Math.min(BLOC, max);
  let libre = 0; // ce qui reste à remplir du dernier bloc
  let total = 0;
  try {
    const lecteur = requete.body.getReader();
    for (;;) {
      const lu = await morceauSuivant(lecteur, silence?.ms);
      if (!lu) {
        void lecteur.cancel().catch(() => {});
        return silence!.rend;
      }
      const { done, value } = lu;
      if (done) {
        if (libre) blocs.push(blocs.pop()!.subarray(0, taille - libre));
        return blocs;
      }
      total += value.byteLength;
      const arret = total > max ? "trop" : (suivre?.(value) ?? null);
      if (arret) {
        void lecteur.cancel().catch(() => {}); // la réponse n'attend pas la fin de l'arrêt
        return arret;
      }
      for (let i = 0; i < value.byteLength; ) {
        if (!libre) {
          blocs.push(new Uint8Array(taille));
          libre = taille;
        }
        const partie = value.subarray(i, i + libre);
        blocs[blocs.length - 1].set(partie, taille - libre);
        libre -= partie.byteLength;
        i += partie.byteLength;
      }
    }
  } catch {
    return null;
  }
}

/** La taille que le corps annonce (content-length), en octets : 0 sans corps, null si elle n'est pas annoncée, ou mal. */
export function tailleAnnoncee(requete: Request): number | null {
  if (!requete.body) return 0;
  const annonce = requete.headers.get("content-length") ?? "";
  return /^\d+$/.test(annonce) ? Number(annonce) : null;
}

/** Le rythme d'un corps, en ms : `silence` sans rien recevoir au plus, et `arrivee` pour arriver en entier. */
export type Delais = { silence: number; arrivee: number };

/**
 * Suit un corps de `taille` octets : passé un premier `silence`, la part reçue ne prend pas de retard sur la part écoulée de
 * `arrivee`.
 */
function auRythme(taille: number, { silence, arrivee }: Delais) {
  const debut = performance.now();
  let recu = 0;
  return (morceau: Uint8Array) => {
    recu += morceau.byteLength;
    const ecoule = performance.now() - debut;
    return ecoule > silence && recu / taille < ecoule / arrivee ? "lent" : null;
  };
}

/**
 * Le corps entier, en octets ; « trop » ou null comme morceauxBornes. Avec des `delais`, null aussi s'il ne les tient pas : son
 * rythme suit la taille qu'il annonce, ou `max`.
 */
export async function octetsBornes(requete: Request, max: number, delais?: Delais): Promise<Uint8Array<ArrayBuffer> | "trop" | null> {
  const rythme = delais && auRythme(tailleAnnoncee(requete) ?? max, delais);
  const blocs = await morceauxBornes<"lent">(requete, max, rythme, delais && { ms: delais.silence, rend: "lent" });
  if (blocs === "lent") return null;
  if (!blocs || blocs === "trop") return blocs;
  if (blocs.length === 1) return blocs[0];
  const tout = new Uint8Array(blocs.reduce((n, b) => n + b.byteLength, 0));
  let i = 0;
  for (const b of blocs) {
    tout.set(b, i);
    i += b.byteLength;
  }
  return tout;
}

/** Un corps en JSON, ses trois issues à part : lu ({ corps }), « trop », ou null s'il est illisible (vide ou hors délais compris). */
export async function lireJson(requete: Request, max = CORPS_MAX, delais?: Delais): Promise<{ corps: unknown } | "trop" | null> {
  const octets = await octetsBornes(requete, max, delais);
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
export async function requeteBornee(requete: Request, max = CORPS_MAX, delais?: Delais): Promise<Request | "trop"> {
  if (!requete.body) return requete;
  const octets = await octetsBornes(requete, max, delais);
  if (octets === "trop") return "trop";
  const body = octets ?? new ReadableStream({ start: (c) => c.error(new TypeError("corps illisible")) });
  const init: RequestInit & { duplex: "half" } = { method: requete.method, headers: requete.headers, body, signal: requete.signal, duplex: "half" };
  return new Request(requete.url, init);
}
