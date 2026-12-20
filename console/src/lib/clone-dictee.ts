import "server-only";

// La dictée de l'onboarding (lot O4), côté serveur : ce que la route /api/clone/premiers-pas/dictee relit dans la réponse de
// la porte (POST /dictee/jeton, clone/src/porte/dictee.ts) avant de la rendre au navigateur. L'adresse de la session et ses
// réglages sont ceux de la porte (ADRESSE_SESSION et REGLAGES_SESSION) ; ils ne vont jamais dans le code du navigateur.

/** L'adresse où le navigateur ouvre la session de transcription en direct (clone/src/porte/dictee.ts, ADRESSE_SESSION). */
export const ADRESSE_SESSION = "wss://api.elevenlabs.io/v1/speech-to-text/realtime";
const HOTE = "api.elevenlabs.io";
const CHEMIN = "/v1/speech-to-text/realtime";
/** Les réglages que la porte met dans l'adresse (REGLAGES_SESSION) : rien d'autre n'y est admis, à part le jeton. */
const REGLAGES = { model_id: "scribe_v2_realtime", audio_format: "pcm_16000", commit_strategy: "vad" } as const;
/** La forme d'un jeton (FORME_JETON de la porte). */
const FORME_JETON = /^[A-Za-z0-9_-]{8,200}$/;

/** L'adresse rendue par la porte, relue : la session attendue, en wss, ses réglages, un jeton de la bonne forme ; null sinon. */
export function adresseSure(v: unknown): string | null {
  if (typeof v !== "string" || v.length > 600 || !v.startsWith(`${ADRESSE_SESSION}?`)) return null;
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    return null;
  }
  if (u.protocol !== "wss:" || u.host !== HOTE || u.pathname !== CHEMIN || u.username || u.password || u.hash) return null;
  const cles = [...u.searchParams.keys()];
  if (cles.length !== 4 || new Set(cles).size !== 4) return null;
  for (const [k, attendu] of Object.entries(REGLAGES)) if (u.searchParams.get(k) !== attendu) return null;
  return FORME_JETON.test(u.searchParams.get("token") ?? "") ? v : null;
}

/** Ce que le navigateur reçoit : une session, ou le genre du refus. */
export type RefusDictee = "compte" | "adresse" | "indisponible";
export type ReponseDictee = { adresse: string; secondes: number } | { refus: RefusDictee };

/** Les secondes accordées par la porte : un entier de 10 à 300 (MINIMUM_S et MAXIMUM_S) ; null sinon. */
export function secondesAccordees(v: unknown): number | null {
  return typeof v === "number" && Number.isInteger(v) && v >= 10 && v <= 300 ? v : null;
}

/** La réponse 200 de la porte, relue champ par champ ; null si un champ manque ou n'a pas la forme attendue. */
export function lireSession(corps: unknown): { adresse: string; secondes: number } | null {
  const c = (corps && typeof corps === "object" ? corps : {}) as Record<string, unknown>;
  const adresse = adresseSure(c.adresse);
  const secondes = secondesAccordees(c.secondes);
  return adresse && secondes ? { adresse, secondes } : null;
}

/**
 * Un refus de la porte traduit pour le navigateur : un plafond (429 quota) dit lequel ; compte-et-adresse se dit comme le
 * compte. Tout le reste (sans_cle, service, coupe, accueil_termine, sans_adresse, une panne) : indisponible.
 */
export function refusDe(statut: number, code: string | undefined, epuise: string | undefined): { refus: RefusDictee } {
  if (statut === 429 && code === "quota") {
    if (epuise === "adresse") return { refus: "adresse" };
    if (epuise === "compte" || epuise === "compte-et-adresse") return { refus: "compte" };
  }
  return { refus: "indisponible" };
}
