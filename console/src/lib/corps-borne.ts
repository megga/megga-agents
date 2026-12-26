// La lecture bornée des corps reçus : le seul endroit de console/src qui lit le corps d'une requête entrante (vérifié par
// tests/corps-borne.test.ts). Un corps se lit en flux, et la lecture s'arrête dès qu'il dépasse sa limite, en octets, que sa
// taille soit annoncée ou non. Rien ne lève ici : un corps trop lourd rend « trop », une lecture qui échoue en route rend null.

/** La limite par défaut : celle de la porte du clone (clone/src/index.ts, CORPS_MAX). */
export const CORPS_MAX = 64 * 1024;

/** Un tour de conversation de la console, l'historique compris : la borne de l'atelier (routes_accueil.py, CORPS_MAX). */
export const TOUR_MAX = 5_000_000;

/** L'identifiant du fil d'un tour, en caractères : la console en fait de 36. */
export const FIL_MAX = 128;

/**
 * Les éléments d'un tour (ses « { », « [ » et virgules hors des chaînes) : `base`, un de plus tous les `octets` reçus, `max` en
 * tout. Une conversation ordinaire en a un pour 15 octets ou plus.
 */
export const ELEMENTS = { base: 1000, octets: 10, max: 100_000 };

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

/** Le rythme d'un corps, en ms : `silence` sans rien recevoir au plus (moins qu'`arrivee`), et `arrivee` pour arriver en entier. */
export type Delais = { silence: number; arrivee: number };

/**
 * Suit un corps de `taille` octets : rien n'est exigé pendant un premier `silence` ; ensuite, la part reçue ne prend pas de
 * retard sur la part écoulée du temps qui reste jusqu'à `arrivee`.
 */
function auRythme(taille: number, { silence, arrivee }: Delais) {
  const debut = performance.now();
  let recu = 0;
  return (morceau: Uint8Array) => {
    recu += morceau.byteLength;
    const ecoule = performance.now() - debut;
    return recu / taille < (ecoule - silence) / (arrivee - silence) ? "lent" : null;
  };
}

/**
 * Le corps en blocs, comme morceauxBornes. Avec des `delais`, null aussi s'il ne les tient pas : son rythme suit la taille
 * qu'il annonce, ou `max`. `suivre` voit passer chaque morceau avant le rythme, et peut arrêter la lecture.
 */
export async function morceauxAuRythme<Arret extends string = never>(
  requete: Request,
  max: number,
  delais?: Delais,
  suivre?: (morceau: Uint8Array) => Arret | null,
): Promise<Morceaux | "trop" | Arret | null> {
  const rythme = delais && auRythme(tailleAnnoncee(requete) ?? max, delais);
  const voir = (morceau: Uint8Array) => suivre?.(morceau) ?? rythme?.(morceau) ?? null;
  const blocs = await morceauxBornes<Arret | "lent">(requete, max, voir, delais && { ms: delais.silence, rend: "lent" });
  if (blocs !== "lent") return blocs;
  console.error("corps en vol :", "envoi trop lent ou bloqué");
  return null;
}

/**
 * Compte les éléments d'un corps JSON à mesure qu'il arrive, octet par octet : le compte ne dépend pas du découpage reçu.
 * « trop » dès qu'il dépasse ELEMENTS.
 */
function compterElements() {
  let recu = 0;
  let elements = 0;
  let chaine = false;
  let echappe = false; // l'octet précédent est une barre oblique inverse, dans une chaîne
  return (morceau: Uint8Array) => {
    for (const o of morceau) {
      recu++;
      if (echappe) echappe = false;
      else if (o === 0x22) chaine = !chaine; // "
      else if (chaine) echappe = o === 0x5c; // \
      else if (o === 0x7b || o === 0x5b || o === 0x2c) { // { [ ,
        if (++elements > Math.min(ELEMENTS.max, ELEMENTS.base + recu / ELEMENTS.octets)) return "trop";
      }
    }
    return null;
  };
}

/**
 * Le corps entier, en octets ; « trop » ou null comme morceauxBornes. Avec des `delais`, null aussi s'il ne les tient pas : son
 * rythme suit la taille qu'il annonce, ou `max`. `compter` voit passer chaque morceau, et peut le dire « trop » aussi.
 */
export async function octetsBornes(
  requete: Request,
  max: number,
  delais?: Delais,
  compter?: (morceau: Uint8Array) => "trop" | null,
): Promise<Uint8Array<ArrayBuffer> | "trop" | null> {
  const blocs = await morceauxAuRythme(requete, max, delais, compter);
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
  return !octets || octets === "trop" ? octets : enJson(octets);
}

/** Ces octets en JSON, ou null s'ils sont illisibles. */
function enJson(octets: Uint8Array): { corps: unknown } | null {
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
  return octets === "trop" ? "trop" : refaite(requete, octets);
}

/**
 * De même pour un tour de conversation, dont la forme est bornée aussi : « trop » au-delà d'ELEMENTS, compté pendant la
 * lecture, ou si l'identifiant de son fil dépasse FIL_MAX. Un corps illisible, ou sans cet identifiant, passe : la bibliothèque
 * le refuse.
 */
export async function tourBorne(requete: Request, max: number, delais?: Delais): Promise<Request | "trop"> {
  if (!requete.body) return requete;
  const octets = await octetsBornes(requete, max, delais, compterElements());
  if (octets === "trop" || (octets && longueurDuFil(octets) > FIL_MAX)) return "trop";
  return refaite(requete, octets);
}

/** La longueur de l'identifiant du fil (threadId) d'un tour ; 0 s'il n'y en a pas en texte. */
function longueurDuFil(octets: Uint8Array): number {
  const fil = (enJson(octets)?.corps as { threadId?: unknown } | null | undefined)?.threadId;
  return typeof fil === "string" ? fil.length : 0;
}

/** Cette requête, son corps remplacé par ces octets ; null, sa lecture a échoué : la lire échoue encore. */
function refaite(requete: Request, octets: Uint8Array<ArrayBuffer> | null): Request {
  const body = octets ?? new ReadableStream({ start: (c) => c.error(new TypeError("corps illisible")) });
  const init: RequestInit & { duplex: "half" } = { method: requete.method, headers: requete.headers, body, signal: requete.signal, duplex: "half" };
  return new Request(requete.url, init);
}
