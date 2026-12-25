import "server-only";
import { createHash, createHmac } from "node:crypto";
import { effacerUnCompte } from "../../amorce/compte.mjs";
import { retirerAccord } from "./accords";
import { enCours as accesEnCours, estJour } from "./admin/membres";
import { rendre } from "./clone-secours";
import type { ThemeCourriel } from "./clone-theme";
import type { Base } from "./donnees/base";
import { confirmer, inscrireEffacement } from "./donnees/recopie";
import { issueParrainage, type IssueParrainage } from "./parrainage";

// Le clone d'un compte (lot C1.4b). Le compte vit ici (Better Auth : mot de passe, double authentification) ; le clone vit
// dans la porte du clone (clone/, Cloudflare), qui ne connaît qu'un identifiant opaque. La console seule lui parle, avec son
// jeton (CLONE_JETON, le CLE_CONSOLE de la porte), jamais le navigateur.

type Env = Record<string, string | undefined>;

/** La porte du clone est-elle branchée ? Sinon, tout l'espace du clone répond « pas encore ouvert ». */
export function cloneBranche(env: Env = process.env): boolean {
  return !!env.CLONE_URL && (env.CLONE_JETON?.length ?? 0) >= 32;
}

/** Les colonnes ajoutées à clone_compte depuis le 22.12.2026, et leur type. */
const AJOUTS = [
  ["prenom", "TEXT"],
  ["facteur_exige", "INTEGER NOT NULL DEFAULT 0"],
  ["secours_le", "TEXT"],
  ["jeu_gare", "TEXT"],
] as const;
const aColonne = async (b: Base, nom: string) => !!(await b.un("SELECT 1 AS n FROM pragma_table_info('clone_compte') WHERE name = ?", nom));

/**
 * `prenom` : le prénom que le clone emploie, quand il vit à part du nom du compte (un clone ouvert depuis le compte d'une
 * entreprise, ou un nom changé depuis dans l'entreprise). Vide, c'est le nom du compte (prenomAPart).
 * `facteur_exige` : 1 pour un clone ouvert depuis le compte d'une entreprise ; il attend une clé d'accès ou l'application
 * (lib/clone-facteur.ts ; décision de Julien du 22.12.2026). Posée à l'ouverture seulement, elle part avec le lien.
 * `secours_le` : quand ce compte a reçu des codes de secours sans l'application (lib/clone-secours.ts) ; vide sinon.
 * `jeu_gare` : ses codes de secours mis de côté, chiffrés, le temps d'un geste sur l'application (lib/clone-secours.ts) ; vide sinon.
 */
export async function creerTableClone(b: Base): Promise<void> {
  await b.executer(`CREATE TABLE IF NOT EXISTS clone_compte (
    utilisateur TEXT PRIMARY KEY,
    titulaire TEXT NOT NULL UNIQUE,
    zone TEXT NOT NULL,
    cree_le TEXT NOT NULL,
    prenom TEXT,
    facteur_exige INTEGER NOT NULL DEFAULT 0,
    secours_le TEXT,
    jeu_gare TEXT
  )`);
  // Une base d'avant elles n'a pas ces colonnes : chacune est ajoutée une fois, vide ou à 0. Relue sous le verrou de la
  // transaction avant de l'ajouter, pour deux ouvertures simultanées du même fichier.
  for (const [nom, type] of AJOUTS)
    if (!(await aColonne(b, nom)))
      await b.transaction(async (tx) => {
        if (!(await aColonne(tx, nom))) await tx.executer(`ALTER TABLE clone_compte ADD COLUMN ${nom} ${type}`);
      });
  // Le compte d'une inscription défaite que le registre d'effacements a refusé d'effacer (api/clone/inscription, sous
  // l'option B) : sans clone ni accord, il bloquerait l'adresse. Il est repris à la prochaine inscription à cette adresse,
  // qui la prouve par son code, ou au passage d'une page d'entrée (lib/fournisseurs.ts, purgerAttentes). Effacé avec le
  // compte (amorce/compte.mjs).
  await b.executer(`CREATE TABLE IF NOT EXISTS clone_inscription_defaite (
    utilisateur TEXT PRIMARY KEY,
    le TEXT NOT NULL
  )`);
}

/** Noter le compte d'une inscription défaite que le registre a refusé d'effacer ; rejouable. */
export async function noterInscriptionDefaite(b: Base, utilisateur: string, maintenant = new Date()): Promise<void> {
  await b.ecrire("INSERT INTO clone_inscription_defaite (utilisateur, le) VALUES (?, ?) ON CONFLICT (utilisateur) DO NOTHING", utilisateur, maintenant.toISOString());
}

/**
 * Les comptes d'inscriptions défaites encore là (ou ce seul compte, s'il en est un) : jamais un compte qui a un clone ou
 * une place (admin_membre), au cas où une ligne aurait survécu à un lien ou à une place écrits depuis.
 */
export async function inscriptionsDefaites(b: Base, utilisateur?: string): Promise<string[]> {
  const lignes = await b.tous<{ utilisateur: string }>(
    `SELECT d.utilisateur FROM clone_inscription_defaite d
     WHERE NOT EXISTS (SELECT 1 FROM clone_compte c WHERE c.utilisateur = d.utilisateur)
       AND NOT EXISTS (SELECT 1 FROM admin_membre m WHERE m.utilisateur = d.utilisateur)${utilisateur === undefined ? "" : " AND d.utilisateur = ?"}
     ORDER BY d.le`,
    ...(utilisateur === undefined ? [] : [utilisateur]),
  );
  return lignes.map((l) => l.utilisateur);
}

export type Lien = { titulaire: string; zone: string };

export async function cloneDe(b: Base, utilisateur: string): Promise<Lien | undefined> {
  return b.un<Lien>("SELECT titulaire, zone FROM clone_compte WHERE utilisateur = ?", utilisateur);
}

/** Un compte de clone n'a rien à faire dans les API des entreprises (agents, CopilotKit) : elles le refusent. */
export async function estClone(b: Base, utilisateur: string): Promise<boolean> {
  return !!(await cloneDe(b, utilisateur));
}

/**
 * Lier un compte à son clone ; `prenom`, seulement s'il vit à part du nom du compte ; `exige`, seulement pour un clone ouvert
 * depuis le compte d'une entreprise (facteurExige).
 */
export async function lier(b: Base, utilisateur: string, l: Lien, prenom: string | null = null, exige = false): Promise<void> {
  await b.ecrire(
    "INSERT INTO clone_compte (utilisateur, titulaire, zone, cree_le, prenom, facteur_exige) VALUES (?, ?, ?, ?, ?, ?)",
    utilisateur,
    l.titulaire,
    l.zone,
    new Date().toISOString(),
    prenom,
    exige ? 1 : 0,
  );
}

/** Le clone de ce compte attend-il une clé d'accès ou l'application (un clone ouvert depuis le compte d'une entreprise) ? */
export async function facteurExige(b: Base, utilisateur: string): Promise<boolean> {
  return !!(await b.un("SELECT 1 AS n FROM clone_compte WHERE utilisateur = ? AND facteur_exige <> 0", utilisateur));
}

/** Le prénom du clone gardé à part du nom du compte, ou null : c'est alors le nom du compte. */
export async function prenomAPart(b: Base, utilisateur: string): Promise<string | null> {
  return (await b.un<{ prenom: string | null }>("SELECT prenom FROM clone_compte WHERE utilisateur = ?", utilisateur))?.prenom || null;
}

/** Changer le prénom gardé à part ; lève si le compte n'a pas de clone. */
export async function garderPrenomAPart(b: Base, utilisateur: string, prenom: string): Promise<void> {
  if (!(await b.ecrire("UPDATE clone_compte SET prenom = ? WHERE utilisateur = ?", prenom, utilisateur)).changements) throw new Error("clone absent");
}

export class RefusPorte extends Error {
  readonly statut: number;
  /** Le champ en cause, quand la porte le nomme (un refus 400). */
  readonly champ?: string;
  /** Un achat de crédits en panne, dont la porte sait que rien n'a été prélevé (une autre clé peut repartir). */
  readonly rienPreleve: boolean;
  /**
   * Le code du refus, quand la porte en donne un : une pièce jointe refusée (lot H) rend { erreur: <code>, champ: "pieces",
   * rang } (clone/commun/pieces.ts) ; et le rang de la pièce en cause.
   */
  readonly code?: string;
  readonly piece?: number;
  /** Le plafond atteint, quand la porte refuse la dictée (429 quota, clone/src/porte/dictee.ts). */
  readonly epuise?: "compte" | "adresse" | "compte-et-adresse";
  /** Le groupe d'agents qui porte déjà le nom demandé (409, clone/src/titulaire/groupes.ts) ; « archives » : le dossier de la barre. */
  readonly groupe?: number | "archives";
  constructor(
    statut: number,
    message: string,
    champ?: string,
    rienPreleve = false,
    detail: { code?: string; piece?: number; epuise?: "compte" | "adresse" | "compte-et-adresse"; groupe?: number | "archives" } = {},
  ) {
    super(message);
    this.statut = statut;
    this.champ = champ;
    this.rienPreleve = rienPreleve;
    this.code = detail.code;
    this.piece = detail.piece;
    this.epuise = detail.epuise;
    this.groupe = detail.groupe;
  }
}

/** Un appel à la porte, borné à 10 secondes (ou `delaiMs`) ; son statut et son corps JSON, ou RefusPorte. */
export async function porte<T>(chemin: string, corps: unknown, env: Env = process.env, delaiMs = 10_000, entetes: Record<string, string> = {}): Promise<{ statut: number; corps: T }> {
  if (!cloneBranche(env)) throw new RefusPorte(503, "porte non branchée");
  const r = await fetch(`${env.CLONE_URL!.replace(/\/+$/, "")}${chemin}`, {
    method: "POST",
    headers: { ...entetes, "content-type": "application/json", authorization: `Bearer ${env.CLONE_JETON}` },
    body: JSON.stringify(corps),
    signal: AbortSignal.timeout(delaiMs),
  });
  const c = (await r.json().catch(() => ({}))) as T & { erreur?: string };
  if (!r.ok) throw new RefusPorte(r.status, c.erreur ?? `porte ${r.status}`);
  return { statut: r.status, corps: c };
}

/**
 * La naissance d'un titulaire : son clone. Pas de liste d'attente : une zone fermée ou des places gratuites prises sont un
 * refus de la porte (RefusPorte 403). parrain : le code de
 * parrainage (docs/parrainage.md), déjà bien formé ; la porte dit s'il a été rattaché ou ignoré (parrainage), sans jamais
 * refuser la naissance pour lui. adresse : celle du visiteur (adresseDuClient), relayée signée : la porte borne les naissances
 * par adresse (clone/src/porte/naissances.ts).
 */
export async function naitre(
  d: { courriel: string; prenom: string; pays: string; accordUe: boolean; parrain?: string; adresse?: string },
  env: Env = process.env,
): Promise<Lien & { deja: boolean; parrainage: IssueParrainage | null }> {
  const { statut, corps } = await porte<{ titulaire?: string; zone?: string; message?: string; deja?: boolean; parrainage?: unknown }>(
    "/interne/titulaires",
    {
      courriel: d.courriel, prenom: d.prenom, pays: d.pays, accord_ue: d.accordUe, consentements: { traitement: true, comptes: true },
      ...(d.parrain ? { parrain: d.parrain } : {}),
    },
    env,
    undefined,
    d.adresse ? entetesAdresse(d.adresse, env) : {},
  );
  if (statut === 202) throw new RefusPorte(403, "places gratuites prises");
  if (!corps.titulaire || !corps.zone) throw new RefusPorte(502, "naissance sans titulaire");
  return { titulaire: corps.titulaire, zone: corps.zone, deja: corps.deja === true, parrainage: issueParrainage(corps.parrainage) };
}

/**
 * Un refus de la porte qui ferme l'inscription (pays non ouvert, places gratuites du mois prises), reconnu à son message :
 * un autre 403 (un pare-feu devant la porte, par exemple) reste une panne.
 */
export const inscriptionFermee = (e: unknown): boolean =>
  e instanceof RefusPorte && e.statut === 403 && /^(pays non ouvert|places gratuites prises)/.test(e.message);

/** Révoquer toutes les sessions de la porte d'un compte lié à un clone ; sans lien, rien. Une panne est consignée, jamais levée. */
export async function revoquerClone(b: Base, utilisateur: string, env: Env = process.env): Promise<void> {
  const lien = await cloneDe(b, utilisateur);
  if (!lien) return;
  oublierSession(lien.titulaire);
  await porte("/interne/revoquer", { titulaire: lien.titulaire }, env).catch(() => console.error("révocation du clone impossible"));
}

/**
 * Les sessions de la porte, gardées ici (en mémoire du serveur, jamais dans le navigateur) : la porte note chaque nouvelle
 * session comme une connexion, que le titulaire voit. La console réutilise donc la sienne tant qu'elle vit, la renouvelle
 * en la présentant (un renouvellement n'est pas une connexion), et n'en demande une neuve qu'au premier appel, après
 * 15 minutes sans rien, ou sur un refus.
 */
const sessions = new Map<string, { jeton: string; fin: number }>();
const SESSIONS_MAX = 10_000;
/** Les demandes de session en cours : deux appels simultanés d'un titulaire n'en font qu'une (une seule connexion notée). */
const enCours = new Map<string, Promise<string>>();
/** Révoquer ou effacer change l'époque d'un titulaire : une session demandée avant n'est jamais gardée après. */
const epoques = new Map<string, number>();

function oublierSession(titulaire: string): void {
  sessions.delete(titulaire);
  enCours.delete(titulaire);
  epoques.set(titulaire, (epoques.get(titulaire) ?? 0) + 1);
}

/** Pour les essais : oublier toutes les sessions gardées. */
export function oublierSessions(): void {
  sessions.clear();
  enCours.clear();
  epoques.clear();
}

/** La fin d'une session de la porte, lue dans son jeton (« corps.signature », le corps en JSON base64url). */
function finDe(jeton: string): number {
  try {
    const exp = (JSON.parse(Buffer.from(jeton.split(".")[0], "base64url").toString()) as { exp?: unknown }).exp;
    if (typeof exp === "number") return exp;
  } catch {
    // Un jeton illisible : on le garde peu.
  }
  return Date.now() + 60_000;
}

/** La session d'un titulaire ; `refusee` : celle que le clone vient de refuser, plus jamais présentée ni gardée. */
function sessionDe(titulaire: string, env: Env, refusee?: string): Promise<string> {
  if (refusee !== undefined && sessions.get(titulaire)?.jeton === refusee) sessions.delete(titulaire);
  const gardee = sessions.get(titulaire);
  if (gardee && gardee.fin - Date.now() > 60_000) return Promise.resolve(gardee.jeton);
  const deja = enCours.get(titulaire);
  if (deja) return deja;
  const epoque = epoques.get(titulaire) ?? 0;
  const demande = (async () => {
    const maintenant = Date.now();
    const precedente = gardee && gardee.fin > maintenant ? { session: gardee.jeton } : {};
    const { corps: s } = await porte<{ jeton?: string }>("/interne/session", { titulaire, ...precedente }, env);
    if (!s.jeton) throw new RefusPorte(502, "session absente");
    // Révoqué ou effacé pendant la demande : la session sert à cet appel, mais n'est pas gardée.
    if ((epoques.get(titulaire) ?? 0) !== epoque) return s.jeton;
    sessions.delete(titulaire);
    if (sessions.size >= SESSIONS_MAX) {
      for (const [t, x] of sessions) if (x.fin <= maintenant) sessions.delete(t);
      if (sessions.size >= SESSIONS_MAX) sessions.delete(sessions.keys().next().value!);
    }
    sessions.set(titulaire, { jeton: s.jeton, fin: finDe(s.jeton) });
    return s.jeton;
  })().finally(() => {
    if (enCours.get(titulaire) === demande) enCours.delete(titulaire);
  });
  enCours.set(titulaire, demande);
  return demande;
}

/**
 * Un appel au clone d'un titulaire, au nom du titulaire : sa session de la porte (la console seule peut la demander), puis
 * la route du clone. Une session refusée (révoquée ailleurs) est redemandée une fois. Son corps JSON, ou RefusPorte avec
 * le statut de la porte.
 */
export function auClone<T>(titulaire: string, chemin: string, corps?: unknown, env: Env = process.env, delaiMs = 20_000, methode?: "PUT" | "DELETE"): Promise<T> {
  return appel<T>(titulaire, chemin, corps, { env, delaiMs, methode });
}

/**
 * Une lecture au clone qui peut ne rien rendre : son corps JSON, ou null quand le clone répond 204 (la tâche en cours, quand
 * rien ne tourne). Les autres appels gardent leur règle : un corps vide y reste une panne.
 */
export function auCloneOuRien<T>(titulaire: string, chemin: string, env: Env = process.env, delaiMs = 20_000): Promise<T | null> {
  return appel<T | null>(titulaire, chemin, undefined, { env, delaiMs, vide: true });
}

/**
 * Un appel au clone avec la preuve de la session de la console (lib/preuve.ts) : `forte`, l'heure en millisecondes de la
 * preuve qui vaut au plancher (lib/clone-session.ts, preuvePlancher : sa dernière authentification forte, clé d'accès ou code
 * de l'application ; pour un compte qui n'a ni l'une ni l'autre, le code reçu par e-mail), déjà bornée à 12 heures. La porte
 * la garde dans la session qu'elle rend (forte_le), et en exige moins de 10 minutes au plancher : valider un engagement
 * (payer, signer, supprimer...). Sans elle, l'appel part avec la session ordinaire, et la porte refuse ce qui attend une preuve.
 */
export function auCloneFort<T>(titulaire: string, forte: number | undefined, chemin: string, corps?: unknown, env: Env = process.env, delaiMs = 20_000, methode?: "PUT" | "DELETE"): Promise<T> {
  return appel<T>(titulaire, chemin, corps, { env, delaiMs, forte, methode });
}

/**
 * La session de la porte qui porte la preuve : demandée en renouvelant la session gardée du titulaire (ce n'est pas une
 * connexion), avec forte_le. Elle sert à cet appel seul et n'est jamais gardée : aucun autre appel, ni une autre session de la
 * console du même titulaire (un autre appareil, sans preuve), n'en hérite.
 */
async function avecPreuve(titulaire: string, base: string, forte: number | undefined, env: Env): Promise<string> {
  if (forte === undefined) return base;
  const { corps: s } = await porte<{ jeton?: string }>("/interne/session", { titulaire, session: base, forte_le: forte }, env);
  if (!s.jeton) throw new RefusPorte(502, "session absente");
  return s.jeton;
}

/**
 * Un formulaire au clone d'un titulaire (multipart/form-data : un message et ses pièces jointes, lot H), au nom du titulaire,
 * avec la même session et la même preuve qu'auClone : seul le corps change, que fetch écrit avec sa frontière. Son corps JSON,
 * ou RefusPorte.
 */
export function auCloneFormulaire<T>(titulaire: string, chemin: string, formulaire: FormData, env: Env = process.env, delaiMs = 20_000): Promise<T> {
  return appel<T>(titulaire, chemin, formulaire, { env, delaiMs });
}

/**
 * L'adresse du visiteur relayée à la porte, qui la voit sinon comme celle de ce serveur, la même pour tous : dans
 * ENTETE_ADRESSE_CLIENT, signée (clone/src/porte/dictee.ts, relayee) : l'instant en ms dans ENTETE_ADRESSE_LE, et
 * HMAC-SHA256 hexadécimal de CLONE_JETON sur « dictee-adresse:<adresse>:<instant> » dans ENTETE_ADRESSE_SIGNATURE. Ces
 * en-têtes ne portent pas le jeton ; la porte refuse une signature de plus de 60 s. Seulement pour la dictée et la naissance
 * (naitre) ; jamais rendue au navigateur ni écrite au journal.
 */
export const ENTETE_ADRESSE_CLIENT = "x-megga-adresse-client";
export const ENTETE_ADRESSE_LE = "x-megga-adresse-le";
export const ENTETE_ADRESSE_SIGNATURE = "x-megga-adresse-signature";

/** Les trois en-têtes de l'adresse relayée, signés avec le jeton de la console ; aucun sans jeton. */
export function entetesAdresse(adresse: string, env: Env = process.env, maintenant = Date.now()): Record<string, string> {
  const jeton = env.CLONE_JETON;
  if (!jeton) return {};
  const le = String(maintenant);
  return {
    [ENTETE_ADRESSE_CLIENT]: adresse,
    [ENTETE_ADRESSE_LE]: le,
    [ENTETE_ADRESSE_SIGNATURE]: createHmac("sha256", jeton).update(`dictee-adresse:${adresse}:${le}`).digest("hex"),
  };
}

/**
 * L'adresse du visiteur, lue dans x-forwarded-for, que seul le Worker d'hébergement écrit (cf-connecting-ip ; il l'efface
 * sinon) : la première valeur, d'une forme d'IPv4 ou d'IPv6 ; undefined sans elle. La porte la revalide.
 */
export function adresseDuClient(entetes: Headers): string | undefined {
  const a = (entetes.get("x-forwarded-for") ?? "").split(",")[0].trim();
  if (!a || a.length > 45 || !/^[0-9a-fA-F:.]+$/.test(a)) return undefined;
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(a) || a.includes(":") ? a : undefined;
}

/**
 * Un appel au clone d'un titulaire, comme auClone, qui relaie l'adresse du visiteur (adresseDuClient de `entetes`, ceux de
 * la requête reçue : requete.headers, ou headers() de next/headers) : pour la dictée (POST /dictee/jeton), bornée par
 * adresse. Sans adresse, l'appel part sans les en-têtes, et la porte refuse la dictée (sans_adresse).
 */
export function auCloneDepuis<T>(titulaire: string, chemin: string, corps: unknown, entetes: Headers, env: Env = process.env, delaiMs = 20_000): Promise<T> {
  return appel<T>(titulaire, chemin, corps, { env, delaiMs, adresse: adresseDuClient(entetes) });
}

async function appel<T>(titulaire: string, chemin: string, corps: unknown, o: { env: Env; delaiMs: number; methode?: "PUT" | "DELETE"; forte?: number; vide?: true; adresse?: string }): Promise<T> {
  const r = await reponseDuClone(titulaire, chemin, corps, o);
  if (o.vide && r.status === 204) return null as T;
  // Le refus garde le texte de la porte (jamais montré tel quel : les routes choisissent le leur), pour en reconnaître le genre.
  if (!r.ok) {
    const c = (await r.json().catch(() => ({}))) as { erreur?: unknown; champ?: unknown; rien_preleve?: unknown; code?: unknown; rang?: unknown; epuise?: unknown; groupe?: unknown };
    const code = c.code ?? (c.champ === "pieces" ? c.erreur : undefined);
    const detail = {
      ...(typeof code === "string" && /^[a-z_]{1,64}$/.test(code) ? { code } : {}),
      ...(Number.isInteger(c.rang) && (c.rang as number) >= 0 && (c.rang as number) < 100 ? { piece: c.rang as number } : {}),
      ...(c.epuise === "compte" || c.epuise === "adresse" || c.epuise === "compte-et-adresse" ? { epuise: c.epuise as "compte" | "adresse" | "compte-et-adresse" } : {}),
      ...(c.groupe === "archives" || (Number.isSafeInteger(c.groupe) && (c.groupe as number) > 0) ? { groupe: c.groupe as number | "archives" } : {}),
    };
    throw new RefusPorte(r.status, typeof c.erreur === "string" ? c.erreur : `porte ${r.status}`, typeof c.champ === "string" ? c.champ : undefined, c.rien_preleve === true, detail);
  }
  return r.json() as Promise<T>;
}

/** La réponse brute du clone à un appel au nom du titulaire, sa session redemandée une fois si elle est refusée. */
async function reponseDuClone(titulaire: string, chemin: string, corps: unknown, o: { env: Env; delaiMs: number; methode?: "PUT" | "DELETE"; forte?: number; adresse?: string }): Promise<Response> {
  const { env, delaiMs, methode, forte, adresse } = o;
  // Signés à chaque envoi : une session redemandée repart avec un instant neuf.
  const relais = () => (adresse ? entetesAdresse(adresse, env) : {});
  // Un formulaire part tel quel : fetch pose son type, avec sa frontière ; il se relit à l'identique si la session est redemandée.
  const formulaire = corps instanceof FormData;
  const appeler = (jeton: string) =>
    fetch(`${env.CLONE_URL!.replace(/\/+$/, "")}${chemin}`, {
      method: methode ?? (corps === undefined ? "GET" : "POST"),
      headers: { authorization: `Bearer ${jeton}`, ...relais(), ...(corps === undefined || formulaire ? {} : { "content-type": "application/json" }) },
      body: corps === undefined ? undefined : formulaire ? corps : JSON.stringify(corps),
      signal: AbortSignal.timeout(delaiMs),
    });
  const jeton = await sessionDe(titulaire, env);
  let r = await appeler(await avecPreuve(titulaire, jeton, forte, env));
  if (r.status === 401) {
    await r.body?.cancel();
    r = await appeler(await avecPreuve(titulaire, await sessionDe(titulaire, env, jeton), forte, env));
  }
  return r;
}

/**
 * Une image que le clone garde pour son titulaire (l'avatar de son clone, GET /profil/avatar, lot 6) : WebP, PNG ou JPEG, de
 * 400 Ko au plus ; null s'il n'y en a pas ou si ce n'en est pas une. RefusPorte sur un autre refus.
 */
export async function imageDuClone(titulaire: string, chemin: string, env: Env = process.env): Promise<{ type: string; octets: ArrayBuffer } | null> {
  const r = await reponseDuClone(titulaire, chemin, undefined, { env, delaiMs: 10_000 });
  if (r.status === 404) {
    await r.body?.cancel();
    return null;
  }
  if (!r.ok) {
    await r.body?.cancel();
    throw new RefusPorte(r.status, `porte ${r.status}`);
  }
  const type = (r.headers.get("content-type") ?? "").split(";")[0].trim();
  // Une image d'un autre type, ou annoncée trop lourde, n'est pas lue du tout.
  if (!["image/webp", "image/png", "image/jpeg"].includes(type) || Number(r.headers.get("content-length") ?? 0) > 400_000) {
    await r.body?.cancel();
    return null;
  }
  const octets = await r.arrayBuffer();
  return octets.byteLength > 0 && octets.byteLength <= 400_000 ? { type, octets } : null;
}

/**
 * Un document que le clone garde pour son titulaire (une pièce jointe, lot H : GET /documents/:id de la porte), en flux : ni
 * gardé ni lu en entier ici. Son type et sa taille annoncés, avec le flux ; null s'il n'existe pas. RefusPorte sur un autre
 * refus. Le délai couvre la lecture du flux entier, au pas du navigateur qui le reçoit (2 minutes).
 */
export async function documentDuClone(
  titulaire: string,
  chemin: string,
  env: Env = process.env,
  delaiMs = 120_000,
): Promise<{ type: string; taille: number | null; disposition: string | null; flux: ReadableStream<Uint8Array> } | null> {
  const r = await reponseDuClone(titulaire, chemin, undefined, { env, delaiMs });
  if (r.status === 404) {
    await r.body?.cancel();
    return null;
  }
  if (!r.ok || !r.body) {
    await r.body?.cancel();
    throw new RefusPorte(r.status, `porte ${r.status}`);
  }
  const taille = Number(r.headers.get("content-length"));
  return {
    type: (r.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase(),
    taille: Number.isSafeInteger(taille) && taille >= 0 ? taille : null,
    disposition: r.headers.get("content-disposition"),
    flux: r.body,
  };
}

/** Tout ce que le clone garde de son titulaire, lisible (GET /export de la porte). */
export function exporterALaPorte(titulaire: string, env: Env = process.env): Promise<unknown> {
  return auClone(titulaire, "/export", undefined, env);
}

/**
 * Le compte d'un clone, effacé de la console : ses sessions, ses accès (mot de passe, Google, Microsoft, Apple), sa double
 * authentification, ses clés d'accès, sa photo, son lien au clone, ses accords (lib/accords.ts), un changement d'adresse en
 * cours, son activité et ses appareils, ses agents et leur usage, sa ligne dans l'équipe, ses jetons et ses codes en cours,
 * et le compte lui-même, tout ou rien. Le clone, lui, est effacé à la porte avant (effacerALaPorte).
 * Les lignes effacées sont celles de amorce/compte.mjs, que le rejeu du registre d'effacements partage (un seul contrat).
 * Sous l'option B (phase 6 de la base, lot 4) : la demande entre d'abord au registre d'effacements de l'objet (D6), sans quoi
 * rien n'est effacé, et une restauration ne fait jamais revenir le compte ; puis l'effacement est confirmé par la recopie
 * (D3). Lève RegistreInjoignable ou RecopieNonConfirmee (donnees/recopie.ts) : la route répond 503.
 *
 * `purge` : la purge des comptes pas finis, au passage d'une page d'entrée (lib/fournisseurs.ts). Le registre seul, avec un
 * délai court ; pas de confirmation : le registre suffit à rendre l'effacement durable, et une page n'attend jamais R2.
 * Rend le nombre de lignes effacées : 0 quand une autre demande a déjà tout effacé.
 */
export async function effacerCompte(b: Base, utilisateur: string, o: { purge?: boolean } = {}): Promise<number> {
  await inscrireEffacement(utilisateur, process.env, o.purge ? PURGE_REGISTRE_MS : undefined);
  const lignes = await b.transaction((tx) => effacerUnCompte(tx, utilisateur));
  if (!o.purge) await confirmer();
  return lignes;
}

/** Le délai du registre pour la purge : une page d'entrée ne l'attend pas plus. */
const PURGE_REGISTRE_MS = 2_000;

/** Ce compte a-t-il une place (admin_membre), dans une entreprise ou l'équipe de MEGGA, même échue ? */
export async function aUnePlace(b: Base, utilisateur: string): Promise<boolean> {
  return !!(await b.un("SELECT 1 AS n FROM admin_membre WHERE utilisateur = ?", utilisateur));
}

/**
 * Ce compte a-t-il une place en cours ? Quand la personne demande elle-même la suppression, une place dont l'accès est fini ne
 * retient plus son compte (décision de Julien du 22.12.2026). Une fin d'accès illisible retient le compte, comme une place.
 */
export async function aUnePlaceEnCours(b: Base, utilisateur: string, maintenant = new Date()): Promise<boolean> {
  const place = await b.un<{ fin_acces: string | null }>("SELECT fin_acces FROM admin_membre WHERE utilisateur = ?", utilisateur);
  return !!place && (!estJour(place.fin_acces) || accesEnCours(place.fin_acces, maintenant));
}

/**
 * Retirer d'un compte qui a une place le clone que la porte vient d'effacer (api/clone/effacer), ou dont elle a fini
 * l'effacement (lib/admin/comptes.ts). Partent ce que le clone seul portait ici : le lien et son prénom, une relance de
 * l'équipe, une page d'accord en cours, l'activité pas encore remise, les appareils vus, l'identifiant de support, un
 * changement d'adresse commencé, la marque d'une inscription défaite, les codes de secours reçus sans l'application ; l'accord de
 * lecture de la boîte est retiré. Restent le compte, son nom, ses moyens de connexion, sa photo, ses agents, ses sessions, sa
 * place, et les accords donnés aux conditions et à la politique. Rien n'entre au registre d'effacements : la personne n'est pas
 * effacée. `placeEnCours` : seule une place en cours compte (la demande de la personne) ; sinon toute place, même échue (la
 * fermeture par la porte, lib/admin/comptes.ts). La place et le lien se relisent dans la transaction :
 * - « delie » : le lien à ce titulaire est retiré ;
 * - « deja » : le compte a une place, mais plus ce lien (retiré par une autre demande, ou un nouveau clone) ; rien n'est écrit ;
 * - « sans-place » : le compte n'a pas de place ; rien n'est écrit.
 */
export function delierDuClone(b: Base, utilisateur: string, titulaire: string, { placeEnCours = false, maintenant = new Date() }: { placeEnCours?: boolean; maintenant?: Date } = {}): Promise<"delie" | "deja" | "sans-place"> {
  return b.transaction(async (tx) => {
    if (!(await (placeEnCours ? aUnePlaceEnCours(tx, utilisateur, maintenant) : aUnePlace(tx, utilisateur)))) return "sans-place";
    // Un jeu mis de côté part avec le lien : rendu d'abord, il suit la règle des autres codes.
    if (await tx.un("SELECT 1 AS n FROM clone_compte WHERE titulaire = ? AND utilisateur = ?", titulaire, utilisateur)) await rendre(tx, utilisateur, maintenant);
    // Avant le lien, qui dit que ces codes sont ceux du clone ; l'application, elle, garde les siens au compte.
    await tx.ecrire(
      `DELETE FROM "twoFactor" WHERE "userId" = ? AND EXISTS (SELECT 1 FROM clone_compte WHERE titulaire = ? AND utilisateur = ? AND secours_le IS NOT NULL)
         AND NOT EXISTS (SELECT 1 FROM "user" WHERE id = ? AND "twoFactorEnabled" = 1)`,
      utilisateur,
      titulaire,
      utilisateur,
      utilisateur,
    );
    const { changements } = await tx.ecrire("DELETE FROM clone_compte WHERE titulaire = ? AND utilisateur = ?", titulaire, utilisateur);
    if (!changements) return "deja";
    await tx.ecrire("DELETE FROM admin_clone_relance WHERE titulaire = ?", titulaire);
    await tx.ecrire("DELETE FROM clone_accord_cle WHERE titulaire = ?", titulaire);
    await tx.ecrire("DELETE FROM clone_activite_attente WHERE utilisateur = ?", utilisateur);
    await tx.ecrire("DELETE FROM clone_appareil WHERE utilisateur = ?", utilisateur);
    await tx.ecrire("DELETE FROM clone_support WHERE utilisateur = ?", utilisateur);
    await tx.ecrire("DELETE FROM clone_adresse WHERE utilisateur = ?", utilisateur);
    await tx.ecrire("DELETE FROM clone_inscription_defaite WHERE utilisateur = ?", utilisateur);
    await retirerAccord(tx, utilisateur, "boite", maintenant);
    return "delie";
  });
}

/** Effacer un titulaire à la porte (un compte qui n'a pas pu naître, ou l'effacement de Mes données). */
/**
 * La nouvelle adresse du titulaire, à la porte (docs/clone-agent/24) : l'annuaire, puis l'instance qui le reconnaît dans ses
 * mails. RefusPorte 409 : l'adresse est déjà prise, et rien n'a changé. Rejouée avec la même adresse, rien ne change.
 */
export async function changerCourrielALaPorte(titulaire: string, courriel: string, env: Env = process.env): Promise<void> {
  await porte("/interne/courriel", { titulaire, courriel }, env);
}

/** Le nouveau prénom du titulaire, à la porte (docs/clone-agent/24, étape 1) : celui que son clone emploie. Rejouable. */
export async function changerPrenomALaPorte(titulaire: string, prenom: string, env: Env = process.env): Promise<void> {
  await porte("/interne/prenom", { titulaire, prenom }, env);
}

/** Une lecture du thème ne fait jamais attendre un e-mail de sécurité plus de 2 secondes. */
const DELAI_THEME_MS = 2_000;

/**
 * Le thème des e-mails d'un titulaire (POST /interne/theme de la porte), celui qu'il a choisi dans le logiciel : clair,
 * sombre ou systeme (l'e-mail suit alors l'appareil). Clair si la porte n'est pas branchée, ne répond pas à temps ou
 * refuse : un e-mail part toujours.
 */
export async function themeCourrielDuTitulaire(titulaire: string, env: Env = process.env): Promise<ThemeCourriel> {
  try {
    const { corps } = await porte<{ theme?: unknown }>("/interne/theme", { titulaire }, env, DELAI_THEME_MS);
    return corps.theme === "sombre" || corps.theme === "systeme" ? corps.theme : "clair";
  } catch {
    return "clair";
  }
}

/**
 * Le thème des e-mails d'un compte de la console : celui de son clone, ou clair pour un compte sans clone (le code de
 * l'inscription part avant que le clone existe) et sur toute panne.
 */
export async function themeCourrielDuCompte(b: Base, utilisateur: string, env: Env = process.env): Promise<ThemeCourriel> {
  const lien = await cloneDe(b, utilisateur).catch(() => undefined);
  return lien ? themeCourrielDuTitulaire(lien.titulaire, env) : "clair";
}

export async function effacerALaPorte(titulaire: string, env: Env = process.env): Promise<void> {
  oublierSession(titulaire);
  await porte("/interne/effacer", { titulaire }, env);
}

/**
 * Le jeton qui marque une inscription de clone faite par cette console (route /api/clone/inscription) : Better Auth la laisse
 * passer même quand l'inscription est sur invitation. Il vient du secret de Better Auth, sans jamais quitter le serveur.
 */
export function jetonInscriptionClone(env: Env = process.env): string | null {
  return env.BETTER_AUTH_SECRET ? createHash("sha256").update(`inscription-clone:${env.BETTER_AUTH_SECRET}`).digest("base64url") : null;
}

export const ENTETE_CLONE = "x-megga-inscription-clone";
