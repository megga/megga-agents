// La dictée de l'onboarding (« Que faites-vous dans la vie ? », migrations/0012_dictees.sql) : POST /dictee/jeton donne au
// navigateur un jeton à usage unique du service de transcription en direct, et l'adresse WebSocket qui le porte. Le
// navigateur parle ensuite seul au service : la porte ne voit ni la voix ni le texte. La clé reste dans la porte
// (DICTEE_CLE), comme STRIPE_CLE ; le jeton n'est jamais gardé ni écrit au journal, le corps d'une réponse du service non plus.
//
// Chaque jeton réserve sa durée entière dans l'annuaire avant d'être demandé, sous deux plafonds sur 24 heures glissantes :
// par titulaire et par adresse. La réservation est une seule écriture (INSERT ... SELECT) : des demandes simultanées ne
// dépassent jamais un plafond. Un jeton que le service n'a pas donné rend sa réservation. Un plafond à vie par titulaire,
// lu dans son instance, et la fin de l'onboarding bornent le coût d'un même compte dans le temps.
//
// L'adresse est celle du visiteur, que la console relaie signée (relayee) : toute vraie requête vient de son serveur, dont
// cf-connecting-ip est la même pour tous. Le relais sert ici et au débit des naissances (src/porte/naissances.ts) ; le débit
// par adresse (src/porte/debit.ts) garde l'adresse vue, et CLE_CONSOLE n'a rien à faire devant les routes d'administration.

import type { Env } from "../env";
import { egal, hmac } from "../titulaire/chiffrement";
import { adresseClient, cleAdresse } from "./debit";

/** Les secondes données à un titulaire sur 24 heures glissantes. */
export const PLAFOND_COMPTE_S = 300;
/** Les secondes données à un titulaire depuis toujours (le compteur dictee_secondes de son instance). */
export const PLAFOND_VIE_S = 900;
/** Les secondes données à une adresse (tous titulaires ensemble) sur 24 heures glissantes. */
export const PLAFOND_ADRESSE_S = 900;
/** La fenêtre des deux plafonds, en ms. */
export const FENETRE_MS = 24 * 3600_000;
/** Le moins qu'un jeton accorde : en dessous, la demande est refusée (429). */
export const MINIMUM_S = 10;
/** Le plus qu'un jeton accorde, et la durée demandée par défaut : 5 minutes de session. */
export const MAXIMUM_S = 300;
/** La réponse du service, en 10 secondes au plus. */
export const DELAI_MS = 10_000;
/**
 * Le prix de la transcription en direct : 0,22 $ l'heure, facturé à la seconde sans minimum, sur l'audio envoyé (la page de
 * prix du service, lue le 20.12.2026 ; docs/clone-agent/10-tarifs.md). En millionièmes de dollar par seconde, comme les coûts
 * du relevé : 220 000 / 3 600.
 */
export const PRIX_MICRO_PAR_S = 220_000 / 3600;

/** Où la porte demande un jeton, et l'en-tête qui porte la clé. */
export const ADRESSE_JETON = "https://api.elevenlabs.io/v1/single-use-token/realtime_scribe";
export const ENTETE_CLE = "xi-api-key";
/** L'adresse WebSocket où le navigateur ouvre la session, et ses réglages : modèle, son en PCM 16 kHz, fin de phrase à la voix. */
export const ADRESSE_SESSION = "wss://api.elevenlabs.io/v1/speech-to-text/realtime";
const REGLAGES_SESSION = { model_id: "scribe_v2_realtime", audio_format: "pcm_16000", commit_strategy: "vad" };
/** Le jeton rendu par le service : sa forme, vérifiée avant d'entrer dans l'adresse. */
const FORME_JETON = /^[A-Za-z0-9_-]{8,200}$/;

/**
 * L'adresse du visiteur relayée par la console (console/src/lib/clone.ts, auCloneDepuis et naitre) : ENTETE_ADRESSE, l'instant de la
 * signature en ms dans ENTETE_ADRESSE_LE, et ENTETE_SIGNATURE, HMAC-SHA256 hexadécimal de CLE_CONSOLE sur
 * « dictee-adresse:<adresse>:<instant> ». Le secret lui-même ne voyage pas. Au-delà de ECART_SIGNATURE_MS dans un sens ou
 * dans l'autre, refusée.
 */
export const ENTETE_ADRESSE = "x-megga-adresse-client";
export const ENTETE_ADRESSE_LE = "x-megga-adresse-le";
export const ENTETE_SIGNATURE = "x-megga-adresse-signature";
export const ECART_SIGNATURE_MS = 60_000;
export const messageSigne = (adresse: string, le: number | string) => `dictee-adresse:${adresse}:${le}`;

export type Dictee =
  | { statut: 200; corps: { jeton: string; adresse: string; secondes: number; reste: { compte: number } } }
  | { statut: 400 | 403 | 429 | 502 | 503; corps: Record<string, unknown> };

/** Une adresse IPv4 ou IPv6 bien formée (IPv6 en minuscules) ; null sinon. */
export function adresseValide(v: string | null | undefined): string | null {
  const a = (v ?? "").trim();
  if (!a || a.length > 45) return null;
  const quatre = a.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (quatre) return quatre.slice(1).every((o) => Number(o) <= 255 && (o === "0" || !o.startsWith("0"))) ? a : null;
  if (!a.includes(":") || !/^[0-9a-fA-F:.]+$/.test(a)) return null;
  try {
    new URL(`http://[${a}]/`);
    return a.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * L'adresse signée par la console, ou null : en-tête absent ou mal formé, instant trop loin, signature fausse, ou
 * CLE_CONSOLE absente. Jamais d'erreur ni de journal : un en-tête forgé est ignoré.
 */
export async function relayee(env: Env, r: Request, maintenant = Date.now()): Promise<string | null> {
  const brute = r.headers.get(ENTETE_ADRESSE);
  const le = r.headers.get(ENTETE_ADRESSE_LE) ?? "";
  const signature = (r.headers.get(ENTETE_SIGNATURE) ?? "").toLowerCase();
  const cle = env.CLE_CONSOLE;
  if (!brute || !cle || cle.length < 32 || !/^\d{1,16}$/.test(le) || !/^[0-9a-f]{64}$/.test(signature)) return null;
  if (Math.abs(maintenant - Number(le)) > ECART_SIGNATURE_MS) return null;
  if (!egal(await hmac(cle, messageSigne(brute, le)), signature)) return null;
  return adresseValide(brute);
}

/**
 * La clé d'une adresse pour les plafonds de la dictée et le débit des naissances : une IPv4 entière ; une IPv6 réduite à son préfixe /56, celui qu'un
 * abonné reçoit souvent (un /64 de plus ne coûte rien à obtenir). Le débit garde son /64 (cleAdresse).
 */
export function cleAdresseDictee(adresse: string): string {
  const c = cleAdresse(adresse);
  if (!c.includes(":")) return c;
  const g = c.split(":");
  g[3] = (parseInt(g[3] || "0", 16) & 0xff00).toString(16);
  return `${g.slice(0, 4).join(":")}/56`;
}

/** L'adresse WebSocket de la session, jeton compris. */
export function adresseSession(jeton: string): string {
  return `${ADRESSE_SESSION}?${new URLSearchParams({ ...REGLAGES_SESSION, token: jeton })}`;
}

/** Les secondes demandées : absentes, le maximum ; un nombre est ramené entre le minimum et le maximum ; le reste, refusé. */
export function secondesDemandees(v: unknown): number | null {
  if (v === undefined || v === null) return MAXIMUM_S;
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  return Math.min(MAXIMUM_S, Math.max(MINIMUM_S, Math.floor(v)));
}

/** L'instant (ms) où, en retirant les plus anciennes lignes de la fenêtre, au moins MINIMUM_S se libèrent sous `plafond`. */
function reprise(lignes: { le: number; secondes: number }[], plafond: number): number | null {
  let somme = lignes.reduce((s, l) => s + l.secondes, 0);
  for (const l of lignes) {
    if (plafond - somme >= MINIMUM_S) break;
    somme -= l.secondes;
    if (plafond - somme >= MINIMUM_S) return l.le + FENETRE_MS;
  }
  return null;
}

/** Le jeton du service, ou null : injoignable, délai dépassé, statut d'erreur, réponse sans jeton de la bonne forme. */
async function demanderJeton(env: Env, cle: string, secondes: number, delaiMs: number): Promise<string | null> {
  // Pour les essais seulement : le faux service (test/faux-dictee.js). En ligne, absent : la porte parle au vrai.
  const appel = env.DICTEE_API ? (u: string, i: RequestInit) => env.DICTEE_API!.fetch(u, i) : fetch;
  try {
    const r = await appel(`${ADRESSE_JETON}?max_session_duration_seconds=${secondes}`, {
      method: "POST",
      headers: { [ENTETE_CLE]: cle },
      signal: AbortSignal.timeout(delaiMs),
    });
    if (r.status >= 400) {
      await r.body?.cancel();
      console.log(JSON.stringify({ porte: "dictee-refusee", statut: r.status }));
      return null;
    }
    const donne = ((await r.json().catch(() => null)) as { token?: unknown } | null)?.token;
    if (typeof donne === "string" && FORME_JETON.test(donne)) return donne;
    console.log(JSON.stringify({ porte: "dictee-sans-jeton" }));
    return null;
  } catch (e) {
    console.log(JSON.stringify({ porte: "dictee-injoignable", genre: e instanceof Error ? e.name : "inconnue" }));
    return null;
  }
}

/** Le coût estimé d'un jeton, en millionièmes de dollar : ses secondes réservées entières, le plus que le service facture. */
export const coutMicro = (secondes: number) => Math.round(secondes * PRIX_MICRO_PAR_S);

/** Ce que l'instance dit de la dictée de son titulaire : l'onboarding fini, et les secondes déjà données. */
export type EtatDictee = { termine: boolean; secondes: number };

/**
 * Un jeton pour le titulaire `titulaire`, connecté : la clé d'abord (sans elle, rien n'est réservé), puis la coupure,
 * l'adresse, l'état de l'instance (`lire`, une seule lecture), la réservation, et le jeton. `noter` reçoit les secondes
 * données (le relevé de l'instance) ; une panne n'y défait rien.
 */
export async function jeton(
  env: Env,
  r: Request,
  titulaire: string,
  coupe: boolean,
  demandees: number,
  lire: () => Promise<EtatDictee>,
  noter: (secondes: number) => Promise<void>,
  o: { maintenant?: number; delaiMs?: number } = {},
): Promise<Dictee> {
  const maintenant = o.maintenant ?? Date.now();
  const cle = env.DICTEE_CLE;
  if (!cle) return { statut: 503, corps: { erreur: "dictée indisponible", code: "sans_cle" } };
  // Un clone coupé par MEGGA, ou la coupure générale (docs/clone-agent/22) : la dictée s'arrête comme le reste.
  if (coupe || env.COUPURE_GENERALE === "1") return { statut: 403, corps: { erreur: "dictée coupée", code: "coupe" } };
  // L'adresse signée par la console. Hors essai, sans elle, rien : cf-connecting-ip serait celle du serveur de la console,
  // et le plafond de l'adresse deviendrait un plafond pour tous. En essai, l'adresse vue, ou une adresse fixe.
  const vue = (await relayee(env, r, maintenant)) ?? (env.MODE === "essai" ? (adresseClient(r) ?? "essai") : null);
  if (!vue) {
    console.log(JSON.stringify({ porte: "dictee-sans-adresse" }));
    return { statut: 400, corps: { erreur: "requête refusée", code: "sans_adresse" } };
  }
  const adresse = await hmac(env.CLE_ANNUAIRE, `adresse:${cleAdresseDictee(vue)}`);

  // L'onboarding fini, la dictée se ferme ; et le plafond à vie. Lus avant la réservation, hors de son écriture : deux
  // demandes simultanées peuvent le dépasser ensemble, au plus du plafond de 24 heures (300 s), que la réservation tient.
  const etat = await lire();
  if (etat.termine) return { statut: 403, corps: { erreur: "dictée fermée", code: "accueil_termine" } };
  const resteVie = Math.max(0, PLAFOND_VIE_S - etat.secondes);
  if (resteVie < MINIMUM_S) return { statut: 429, corps: { erreur: "dictée épuisée", code: "quota", epuise: "compte", reste: { compte: 0 } } };
  const voulues = Math.min(demandees, resteVie);

  const a = env.ANNUAIRE;
  const depuis = maintenant - FENETRE_MS;
  const [reservee, sommes] = await a.batch<Record<string, number>>([
    a
      .prepare(
        `WITH c AS (SELECT COALESCE(SUM(secondes), 0) AS s FROM dictees WHERE titulaire = ?1 AND le > ?3),
              a AS (SELECT COALESCE(SUM(secondes), 0) AS s FROM dictees WHERE adresse = ?2 AND le > ?3),
              d AS (SELECT min(?4, ?5 - c.s, ?6 - a.s) AS accorde FROM c, a)
         INSERT INTO dictees (titulaire, adresse, le, secondes)
         SELECT ?1, ?2, ?7, accorde FROM d WHERE accorde >= ?8
         RETURNING id, secondes`,
      )
      .bind(titulaire, adresse, depuis, voulues, PLAFOND_COMPTE_S, PLAFOND_ADRESSE_S, maintenant, MINIMUM_S),
    a
      .prepare(
        `SELECT (SELECT COALESCE(SUM(secondes), 0) FROM dictees WHERE titulaire = ?1 AND le > ?3) AS compte,
                (SELECT COALESCE(SUM(secondes), 0) FROM dictees WHERE adresse = ?2 AND le > ?3) AS adresse`,
      )
      .bind(titulaire, adresse, depuis),
  ]);
  const s = sommes.results[0] ?? { compte: 0, adresse: 0 };
  const ligne = reservee.results[0] as { id: number; secondes: number } | undefined;
  const resteJour = Math.max(0, PLAFOND_COMPTE_S - s.compte);
  // Le reste de l'adresse n'est jamais rendu : il dirait l'usage des autres personnes de la même adresse.
  const reste = { compte: Math.min(resteJour, Math.max(0, resteVie - (ligne?.secondes ?? 0))) };

  if (!ligne) {
    const compteVide = resteJour < MINIMUM_S;
    const adresseVide = PLAFOND_ADRESSE_S - s.adresse < MINIMUM_S;
    const epuise = compteVide && adresseVide ? "compte-et-adresse" : compteVide ? "compte" : "adresse";
    // La reprise : l'instant où chaque plafond épuisé libère de nouveau MINIMUM_S, le plus tardif des deux.
    const [lc, la] = await a.batch<{ le: number; secondes: number }>([
      a.prepare("SELECT le, secondes FROM dictees WHERE titulaire = ? AND le > ? ORDER BY le").bind(titulaire, depuis),
      a.prepare("SELECT le, secondes FROM dictees WHERE adresse = ? AND le > ? ORDER BY le").bind(adresse, depuis),
    ]);
    const instants = [compteVide ? reprise(lc.results, PLAFOND_COMPTE_S) : null, adresseVide ? reprise(la.results, PLAFOND_ADRESSE_S) : null].filter(
      (x): x is number => x !== null,
    );
    return { statut: 429, corps: { erreur: "dictée épuisée", code: "quota", epuise, reste, ...(instants.length ? { reprise: Math.max(...instants) } : {}) } };
  }

  const donne = await demanderJeton(env, cle, ligne.secondes, o.delaiMs ?? DELAI_MS);
  if (!donne) {
    // La réservation rendue ; une panne de l'annuaire la laisse compter jusqu'à sa purge, sans changer la réponse.
    try {
      await a.prepare("DELETE FROM dictees WHERE id = ?").bind(ligne.id).run();
    } catch (e) {
      console.log(JSON.stringify({ porte: "dictee-rendu-en-panne", genre: e instanceof Error ? e.name : "inconnue" }));
    }
    return { statut: 502, corps: { erreur: "dictée indisponible", code: "service" } };
  }
  await noter(ligne.secondes).catch((e) => console.log(JSON.stringify({ porte: "dictee-releve-en-panne", genre: e instanceof Error ? e.name : "inconnue" })));
  return { statut: 200, corps: { jeton: donne, adresse: adresseSession(donne), secondes: ligne.secondes, reste } };
}

/** La purge du jour : les lignes sorties de la fenêtre ne comptent plus pour aucun plafond. */
export const purger = (env: Env, maintenant = Date.now()) => env.ANNUAIRE.prepare("DELETE FROM dictees WHERE le < ?").bind(maintenant - FENETRE_MS).run();

/** L'effacement d'un titulaire : ses lignes restent comptées pour l'adresse jusqu'à leur purge, sans son identifiant. */
export const aEffacer = (env: Env, titulaire: string): D1PreparedStatement[] => [env.ANNUAIRE.prepare("UPDATE dictees SET titulaire = NULL WHERE titulaire = ?").bind(titulaire)];
