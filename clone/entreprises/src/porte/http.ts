// Ce que la porte et l'administration partagent : des réponses en JSON, un corps lu sous une borne.

/** Un corps au-delà n'est pas lu : un appel d'une entreprise en pèse bien moins. */
export const CORPS_MAX = 64 * 1024;
/** Celui d'une route du site : un message d'un visiteur y tient au large. */
export const CORPS_SITE_MAX = 32 * 1024;
/** Une route d'administration, dont « creer », qui porte une configuration entière (entreprise/config.ts, TAILLE_MAX). */
export const CORPS_ADMIN_MAX = 512 * 1024;
/** Et le temps de l'envoyer : la clé de l'opérateur est jugée avant, elle ne doit pas valoir longtemps après son retrait. */
export const CORPS_ADMIN_DELAI_MS = 10_000;

export class Refus extends Error {
  constructor(
    message: string,
    readonly statut = 400,
    /** Ce que la réponse porte en plus du message : jamais un secret ni un texte. */
    readonly plus: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

export const reponse = (corps: unknown, statut = 200) =>
  new Response(JSON.stringify(corps), {
    status: statut,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" },
  });

export const erreur = (message: string, statut = 400, plus: Record<string, unknown> = {}) => reponse({ erreur: message, ...plus }, statut);

/** Une route inconnue, et l'administration fermée : la même réponse, pour que l'une ne se distingue pas de l'autre. */
export const introuvable = () => erreur("introuvable", 404);

export function tropVite(plus: Record<string, unknown> = {}): Response {
  const r = erreur("trop de requêtes", 429, plus);
  r.headers.set("retry-after", "60");
  return r;
}

/** La clé présentée (« Authorization: Bearer … »), ou une chaîne vide. */
export const clePresentee = (r: Request) => (r.headers.get("authorization") ?? "").match(/^Bearer (\S+)$/)?.[1] ?? "";

/**
 * Le corps d'une requête, lu morceau par morceau : au-delà de `max` octets, la lecture s'arrête (même sans content-length), comme au
 * bout de `delai` millisecondes s'il est donné.
 */
export async function lireBorne(r: Request, max = CORPS_MAX, delai?: number): Promise<Uint8Array<ArrayBuffer>> {
  if (Number(r.headers.get("content-length") ?? 0) > max) throw new Refus("requête trop grande", 413);
  if (!r.body) return new Uint8Array(0);
  const lecteur = r.body.getReader();
  const morceaux: Uint8Array[] = [];
  let taille = 0;
  let minuterie: ReturnType<typeof setTimeout> | undefined;
  const tard = delai === undefined ? null : new Promise<"tard">((dire) => (minuterie = setTimeout(() => dire("tard"), delai)));
  try {
    for (;;) {
      const lu = await (tard ? Promise.race([lecteur.read(), tard]) : lecteur.read());
      if (lu === "tard") {
        // Sans attendre : l'annulation peut dépendre de celui qui tarde.
        void lecteur.cancel().catch(() => undefined);
        throw new Refus("requête trop lente", 408);
      }
      if (lu.done) break;
      taille += lu.value.byteLength;
      if (taille > max) {
        await lecteur.cancel();
        throw new Refus("requête trop grande", 413);
      }
      morceaux.push(lu.value);
    }
  } finally {
    clearTimeout(minuterie);
  }
  const tout = new Uint8Array(taille);
  let i = 0;
  for (const m of morceaux) {
    tout.set(m, i);
    i += m.byteLength;
  }
  return tout;
}

/** Un objet JSON, ses champs pris dans `champs` : un champ de plus est une erreur de l'appelant, pas un détail à taire. */
export async function lireObjet(r: Request, champs: string[], max: number, delai: number): Promise<Record<string, unknown>> {
  const brut = await lireBorne(r, max, delai);
  let v: unknown;
  try {
    v = JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(brut));
  } catch {
    throw new Refus("JSON attendu");
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Refus("un objet JSON attendu");
  if (Object.keys(v).some((k) => !champs.includes(k))) throw new Refus(`champs admis : ${champs.join(", ")}`);
  return v as Record<string, unknown>;
}
