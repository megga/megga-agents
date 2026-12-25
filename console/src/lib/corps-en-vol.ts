import { CORPS_MAX, TOUR_MAX, tailleAnnoncee } from "./corps-borne";

// Les places des gros corps (plus de 64 Kio, CORPS_MAX) que la console tient en même temps : une part par compte, un total pour
// tous. La place se prend avant la lecture, à la taille que le corps annonce, et se rend une fois sa requête finie, et le tour
// de l'agent s'il dure plus qu'elle. Un petit corps n'en prend pas, ni un corps annoncé trop lourd, qui ne sera pas lu. La
// lecture, elle, reste dans lib/corps-borne.ts.

/** Le corps d'une écriture : 600 000 octets au plus (une image de 400 Ko en base64 et son JSON). */
export const ECRITURE_MAX = 600_000;

/**
 * Deux réserves séparées, en octets : le plus gros corps admis, la part d'un compte et le total. Les écritures (premiers pas,
 * agents, groupes) et les tours de conversation (les deux routes de CopilotKit). Réglées pour l'instance de
 * hebergement/wrangler.jsonc.
 */
export const RESERVES = {
  ecritures: { corps: ECRITURE_MAX, compte: 4 * ECRITURE_MAX, total: 16 * ECRITURE_MAX },
  tours: { corps: TOUR_MAX, compte: TOUR_MAX, total: 2 * TOUR_MAX },
};
type Reserve = keyof typeof RESERVES;

/** Un corps qui tient une place et dont rien n'arrive pendant ce délai est traité comme illisible : il la rend. */
export const SILENCE_MAX_MS = 15_000;

/**
 * Ce qui est en cours. La console tient dans un seul processus (hebergement/) ; sur globalThis, comme la base (lib/base.ts) :
 * les réserves restent communes même si chaque route recevait son exemplaire de ce module.
 */
type EnVol = Record<Reserve, { parCompte: Map<string, number>; total: number }>;
const globale = globalThis as unknown as { corpsEnVol?: EnVol };
const enVol: EnVol = (globale.corpsEnVol ??= { ecritures: { parCompte: new Map(), total: 0 }, tours: { parCompte: new Map(), total: 0 } });

/** Tient la place d'un corps, et donne de quoi la rendre : les appels suivants ne font rien. */
export type Tenir = () => () => void;
/** Comment lire le corps : jamais au-delà de `max` octets. S'il tient une place : `silence`, en ms, et de quoi la tenir encore. */
type Lecture = { max: number; silence?: number; tenir?: Tenir };
/** Sa lecture, et de quoi rendre sa place s'il en tient une. */
type Place = { lecture: Lecture; rendre?: () => void };

/** Une place pour le corps de cette requête, avant sa lecture ; null s'il n'y en a pas. */
function prendrePlace(reserve: Reserve, compte: string, requete: Request): Place | null {
  const bornes = RESERVES[reserve];
  const octets = tailleAnnoncee(requete) ?? bornes.corps;
  const max = Math.min(octets, bornes.corps);
  if (octets <= CORPS_MAX || octets > bornes.corps) return { lecture: { max } };
  const { parCompte } = enVol[reserve];
  const siens = parCompte.get(compte) ?? 0;
  const pleine = siens + octets > bornes.compte ? "part du compte" : enVol[reserve].total + octets > bornes.total ? "total" : null;
  if (pleine) {
    console.error("corps en vol :", reserve, pleine);
    return null;
  }
  const compter = (n: number) => {
    const reste = (parCompte.get(compte) ?? 0) + n;
    if (reste) parCompte.set(compte, reste);
    else parCompte.delete(compte);
    enVol[reserve].total += n;
  };
  // La place revient quand plus personne ne la tient. Tenue de nouveau après, elle est recomptée, sans refus : le corps est là.
  let tenants = 0;
  const tenir: Tenir = () => {
    if (!tenants++) compter(octets);
    let tenue = true;
    return () => {
      if (!tenue) return;
      tenue = false;
      if (!--tenants) compter(-octets);
    };
  };
  return { lecture: { max, silence: SILENCE_MAX_MS, tenir }, rendre: tenir() };
}

/** Traite une requête, la place de son corps tenue jusqu'à la fin du traitement ; null, rien n'étant lu, s'il n'y en a pas. */
export async function avecPlace(reserve: Reserve, compte: string, requete: Request, traiter: (lecture: Lecture) => Promise<Response>): Promise<Response | null> {
  const place = prendrePlace(reserve, compte, requete);
  if (!place) return null;
  try {
    return await traiter(place.lecture);
  } finally {
    place.rendre?.();
  }
}

/**
 * De même quand la réponse est un flux : la place est tenue jusqu'à sa fin (terminé, en erreur, annulé). Le départ du client
 * la rend aussi : parti avant que la réponse ne commence, Next n'ouvre ni n'annule son flux. Ce qui travaille encore après lui
 * la tient de son côté (`tenir`). Le flux passe un morceau à la fois, à la demande ; la réponse d'un petit corps passe telle
 * quelle.
 */
export async function avecPlaceEnFlux(reserve: Reserve, compte: string, requete: Request, traiter: (lecture: Lecture) => Promise<Response>): Promise<Response | null> {
  const place = prendrePlace(reserve, compte, requete);
  if (!place) return null;
  const { lecture, rendre } = place;
  if (!rendre) return traiter(lecture);
  let reponse: Response;
  try {
    reponse = await traiter(lecture);
  } catch (e) {
    rendre();
    throw e;
  }
  if (!reponse.body || requete.signal.aborted) {
    rendre();
    return reponse;
  }
  const lecteur = reponse.body.getReader();
  // Le flux garde la requête par ici : ramassée avant lui, son signal ne préviendrait plus du départ du client.
  const finir = () => {
    requete.signal.removeEventListener("abort", finir);
    rendre();
  };
  requete.signal.addEventListener("abort", finir);
  const flux = new ReadableStream<Uint8Array>(
    {
      async pull(c) {
        try {
          const { done, value } = await lecteur.read();
          if (!done) return c.enqueue(value);
          finir();
          c.close();
        } catch (e) {
          finir();
          c.error(e);
        }
      },
      cancel(raison) {
        finir();
        return lecteur.cancel(raison);
      },
    },
    { highWaterMark: 0 },
  );
  return new Response(flux, reponse);
}
