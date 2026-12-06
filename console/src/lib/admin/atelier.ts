import "server-only";
import { Refus } from "@/lib/agents";
import { estChamp, type ChampErreur } from "./champs";
import type { Releves } from "./releves";
import { TA } from "./textes";

// Le client de l'atelier, côté serveur seulement : il détient le jeton de MEGGA, que le navigateur ne voit jamais.
// Une fonction par route de docs/atelier.md ; ATELIER_URL et ATELIER_JETON se lisent à chaque appel. Les lectures sont
// gardées en mémoire, avant tout filtre de droits (suivi.ts filtre après) : servies telles quelles GARDE_MS, puis servies
// encore pendant qu'une relecture part derrière, jusqu'à AGE_MAX_MS pour ce qui change peu (catalogue, tarifs, forfaits,
// abonnements) et AGE_MAX_SANTE_MS pour le reste (santé, état des conteneurs, alertes) ; toute écriture oublie ce qui était gardé.

export type Jours = 1 | 7 | 30;

/** Un refus de l'atelier : sa phrase, et ses messages champ par champ quand il en donne. */
export class RefusChamps extends Refus {
  champs: ChampErreur[];
  constructor(statut: number, message: string, champs: ChampErreur[] = []) {
    super(statut, message);
    this.champs = champs;
  }
}

/** L'attente d'une lecture ; un essai et une mise en service attendent plus (un agent met parfois plus de 30 s à répondre). */
export const ATTENTE_MS = 10_000;
export const ATTENTE_ESSAI_MS = 120_000;
export const ATTENTE_ACTIVER_MS = 60_000;
export const GARDE_MS = 20_000; // lectures gardées en mémoire, avant tout filtre de droits
/** Au-delà de GARDE_MS, la dernière lecture réussie est encore servie, une relecture part derrière ; au-delà, on l'attend. */
export const AGE_MAX_MS = 300_000;
/** La même limite pour ce qui porte la santé ou l'état : une panne ne reste pas cachée plus d'une minute. */
export const AGE_MAX_SANTE_MS = 60_000;
const PEU_CHANGEANTES = ["/catalogue", "/gabarits", "/tarifs", "/forfaits", "/abonnements", "/parrainages"];

/** L'âge au-delà duquel une lecture gardée n'est plus servie (url : l'adresse complète de la lecture). */
function ageMax(url: string): number {
  return PEU_CHANGEANTES.some((c) => url.endsWith("/atelier" + c)) ? AGE_MAX_MS : AGE_MAX_SANTE_MS;
}

export type ClientAtelier = {
  id: string;
  nom_agent: string | null;
  entreprise: string | null;
  version_en_service: number | null;
  derniere_version: number | null;
  gere_par_megga: boolean;
  ecart?: boolean | null;
  annuaire?: { version?: number; conteneur?: { demarre: boolean } } | null;
  installation?: Record<string, unknown>;
  /** Le pays du client (code ISO à deux lettres), réglé dans l'atelier ; absent d'un atelier d'avant le 20.11.2026. */
  pays?: string | null;
};
/** Les forfaits et les clients payants (atelier/forfaits.py, 20.11.2026) : l'unité vendue est la conversation. */
export type Forfait = {
  id: string;
  nom: string;
  prix_mensuel: number;
  conversations: number;
  remise_annuelle: number;
  recharge: { conversations: number; prix: number } | null;
};
export type CatalogueForfaits = { devise: string; multiplicateur: number; forfaits: Forfait[]; retour_paiement?: string };
export type StatutAbonnement = "essai" | "actif" | "retard" | "parti";
export type Abonnement = { forfait: string; rythme: "mensuel" | "annuel"; statut: StatutAbonnement; debut: string; seuil_recharge: number | null };
export type LignePayant = {
  client: string;
  entreprise: string | null;
  abonnement: Abonnement;
  forfait_inconnu: boolean;
  mois: { debut: string };
  enveloppe: number;
  consommees: number;
  reste: number;
  proche: boolean;
  recharges: { nombre: number; conversations: number; prix: number };
  revenu: number;
  cout: number;
  marge: number | null;
  /** Relié à Stripe (un abonnement payé par carte) ; une recharge prélevée attend sa réponse. Absent avant Stripe. */
  stripe?: { relie: boolean; recharge_en_cours: boolean };
};
export type TotauxPayants = Record<StatutAbonnement, number> & { revenu: number; cout: number; marge: number | null; proches: number };
export type VuePayants = {
  devise: string;
  devise_couts: string | null;
  catalogue: CatalogueForfaits;
  clients: LignePayant[];
  totaux: TotauxPayants;
  releve_lisible: boolean;
};
export type Alerte = { quand: number | null; genre: string; detail: string; resolue?: number | null }; // quand : inconnu d'une installation sans relevé
export type Activite = {
  tours: number;
  tours_api: number;
  tours_en_echec: number;
  secours: number;
  personnes: number;
  rappels_en_attente: number;
  modeles: Record<string, { tours: number; entree: number; sortie: number; cache_lecture: number; cache_ecriture: number }>;
  journal: Record<string, { nombre?: number; quantite?: number }>;
};
export type Couts = { devise: string; postes: Record<string, number>; total: number; sans_tarif: string[] } | { erreur: string };
export type Suivi = ClientAtelier & { periode_jours: number; activite: Activite; couts?: Couts };
export type Version = {
  version: number;
  etat: "brouillon" | "publiee";
  auteur: "megga" | "client" | null;
  base: number | null;
  essais: number;
  cree_le: number | string | null; // en secondes depuis 1970 (Agno)
  config?: Record<string, unknown>;
};
export type Catalogue = { metiers: Record<string, string[]>; champs_client: string[]; zones: string[]; zones_porte: string[]; modeles: string[] };
export type Tarifs = {
  devise: string;
  modeles: Record<string, { entree: number; sortie: number; cache_lecture: number; cache_ecriture: number }>;
  voix_par_1000_caracteres: number | null;
  par_vocal_entendu: number | null;
};
/** Une règle des alertes envoyées (atelier/alertes.py, Regle). */
export type RegleAlerte = {
  id: string;
  nom: string;
  mesure: string;
  comparaison: ">" | ">=" | "<" | "<=";
  alerte: number;
  avertissement: number | null;
  fenetre_jours: number;
  sans_donnees: "ok" | "garder" | "signaler";
  clients: string[];
  destinations: string[];
  rappel_heures: number;
  en_pause: boolean;
};
export type EtatAlerte = {
  regle: string;
  client: string;
  etat: "ok" | "avertissement" | "alerte" | "sans_donnees";
  depuis: number;
  valeur: number | null;
  envoye_le: number | null;
};
export type Destination = { id: string; genre: "courriel" | "slack" | "web"; adresse: string };
export type AlertesEnvoyees = {
  mesures: Record<string, { libelle: string; unite: string }>;
  fenetre_max: number;
  proposees: boolean;
  regles: RegleAlerte[];
  destinations: Destination[];
  etats: EtatAlerte[];
};
export type Gabarit = { id: string; titre: string; description: string; metier: string; reglages: Record<string, unknown> };
export type Corps = Record<string, unknown>;

/** Les en-têtes d'un appel au nom d'un client (l'accueil, lib/accueil.ts) : le jeton de MEGGA et X-Megga-Client, qui fait
 * de l'appel celui de ce client, avec ses droits de client seulement (atelier/app.py, identite). */
export function entetesClient(client: string): Record<string, string> {
  return { authorization: `Bearer ${process.env.ATELIER_JETON ?? ""}`, "x-megga-client": client };
}

export function atelierBranche(): boolean {
  return !!process.env.ATELIER_URL;
}

/**
 * Un refus de l'atelier : sa phrase (erreur) ; details, seulement s'il est une liste de { champ, message }. Une réponse d'une
 * autre forme (le 422 de FastAPI, un texte) donne une phrase générale. Le jeton de la console refusé (401, 403) est une
 * panne du branchement, pas un refus fait au membre : 502.
 */
export function lireErreur(statut: number, corps: unknown): RefusChamps {
  const s = statut === 401 || statut === 403 ? 502 : statut;
  const c = corps && typeof corps === "object" ? (corps as { erreur?: unknown; details?: unknown }) : null;
  if (!c || typeof c.erreur !== "string" || !c.erreur) return new RefusChamps(s, TA.atelierRefus);
  return new RefusChamps(s, c.erreur, Array.isArray(c.details) ? c.details.filter(estChamp) : []);
}

function adresse(): string {
  const url = process.env.ATELIER_URL;
  if (!url) throw new RefusChamps(503, TA.moteurNonBranche);
  return url.replace(/\/+$/, "") + "/atelier";
}

type Methode = "GET" | "POST" | "PUT" | "DELETE";

/** La trace d'une panne, côté serveur : le nom de l'erreur et sa cause (un code), jamais le jeton ni l'en-tête. */
function noterPanne(e: unknown, delai: boolean): void {
  const cause = e instanceof Error ? (e.cause as { code?: unknown; name?: unknown } | undefined) : undefined;
  const nom = e instanceof Error ? e.name : typeof e;
  const texte = cause ? `${nom} (${String(cause.code ?? cause.name ?? "?")})` : nom;
  const jeton = process.env.ATELIER_JETON;
  console.error(`atelier : ${delai ? "pas de réponse à temps" : "injoignable"},`, jeton ? texte.replaceAll(jeton, "[masqué]") : texte);
}

/**
 * Un appel, borné : la minuterie couvre la réponse et son corps ; un atelier muet donne 504, injoignable 502. Une réponse
 * réussie mais illisible (une page HTML, autre chose qu'un objet JSON) est un refus 502, jamais un succès vide.
 */
async function appel<T>(url: string, methode: Methode, corps?: unknown, attente = ATTENTE_MS): Promise<T> {
  const arret = new AbortController();
  const minuterie = setTimeout(() => arret.abort(), attente);
  try {
    const r = await fetch(url, {
      method: methode,
      headers: { authorization: `Bearer ${process.env.ATELIER_JETON ?? ""}`, ...(corps === undefined ? {} : { "content-type": "application/json" }) },
      body: corps === undefined ? undefined : JSON.stringify(corps),
      signal: arret.signal,
      cache: "no-store",
    });
    if (!r.ok) throw lireErreur(r.status, await r.json().catch(() => null));
    const lu: unknown = await r.json().catch((e: unknown) => {
      if (arret.signal.aborted) throw e;
      throw new RefusChamps(502, TA.atelierRefus);
    });
    if (!lu || typeof lu !== "object") throw new RefusChamps(502, TA.atelierRefus);
    return lu as T;
  } catch (e) {
    if (e instanceof RefusChamps) throw e;
    noterPanne(e, arret.signal.aborted);
    throw new RefusChamps(arret.signal.aborted ? 504 : 502, arret.signal.aborted ? TA.atelierLent : TA.atelierInjoignable);
  } finally {
    clearTimeout(minuterie);
  }
}

/**
 * Les lectures gardées, une seule fois par processus : Next charge ce module une fois pour une page et une autre pour une
 * route ; sans ce partage, l'écriture d'une route n'oublierait pas ce que la page a gardé, qui montrerait l'état d'avant.
 */
const GARDEES = Symbol.for("megga.admin.atelier.gardees");
/** quand : le départ de la lecture servie ; relue : une relecture est partie derrière, une seule à la fois. */
type Gardee = { quand: number; valeur: Promise<unknown>; relue?: boolean };
const gardees: Map<string, Gardee> = ((globalThis as { [GARDEES]?: Map<string, Gardee> })[GARDEES] ??= new Map());

/** Oublie toutes les lectures gardées (après une écriture). */
export function oublier(): void {
  gardees.clear();
}

/** La lecture de ce chemin est gardée et encore servie (ageMax) : le préchauffage la laisse, sans relecture. */
export function gardee(chemin: string): boolean {
  const url = adresse() + chemin;
  const g = gardees.get(url);
  return !!g && Date.now() - g.quand < ageMax(url);
}

/** Combien de lectures sont gardées (pour les essais). */
export function tailleGarde(): number {
  return gardees.size;
}

/**
 * Une lecture, gardée : deux lectures rapprochées n'en font qu'une ; un refus n'est pas gardé. Passé GARDE_MS, la dernière
 * valeur réussie est servie tout de suite et une seule relecture part derrière ; elle prend sa place si elle réussit, sinon
 * l'ancienne reste jusqu'à son âge maximal (ageMax). Une écriture faite pendant la relecture (oublier) écarte ce qu'elle rapporte.
 */
export async function lire<T>(chemin: string): Promise<T> {
  const url = adresse() + chemin;
  const maintenant = Date.now();
  for (const [cle, g] of gardees) if (maintenant - g.quand >= ageMax(cle)) gardees.delete(cle); // les périmées s'en vont
  const g = gardees.get(url);
  if (g) {
    if (maintenant - g.quand >= GARDE_MS && !g.relue) relire(url, g);
    return g.valeur as Promise<T>;
  }
  const valeur = appel<T>(url, "GET");
  gardees.set(url, { quand: maintenant, valeur });
  valeur.catch(() => {
    if (gardees.get(url)?.valeur === valeur) gardees.delete(url);
  });
  return valeur;
}

/** La relecture d'une lecture gardée, derrière : réussie, elle remplace l'ancienne ; en échec, l'ancienne reste. */
function relire(url: string, g: Gardee): void {
  g.relue = true;
  const quand = Date.now();
  const valeur = appel(url, "GET");
  valeur.then(
    () => {
      if (gardees.get(url) === g) gardees.set(url, { quand, valeur });
    },
    () => {
      g.relue = false;
    },
  );
}

/** Une écriture : jamais gardée, et elle oublie les lectures gardées, réussie ou non. */
export async function ecrire<T>(chemin: string, methode: Exclude<Methode, "GET">, corps?: unknown, attente?: number): Promise<T> {
  try {
    return await appel<T>(adresse() + chemin, methode, corps, attente);
  } finally {
    oublier();
  }
}

const c = (id: string) => `/clients/${encodeURIComponent(id)}`;
const v = (id: string, n: number) => `${c(id)}/versions/${encodeURIComponent(String(n))}`;

export const atelier = {
  catalogue: () => lire<Catalogue>("/catalogue"),
  gabarits: () => lire<{ gabarits: Gabarit[] }>("/gabarits"),
  clients: () => lire<{ clients: ClientAtelier[]; porte: boolean }>("/clients"),
  client: (id: string) => lire<ClientAtelier & { config: Corps | null }>(c(id)),
  versions: (id: string) => lire<{ versions: Version[] }>(`${c(id)}/versions`),
  version: (id: string, n: number) => lire<Version>(v(id, n)),
  valider: (id: string, corps: Corps) => ecrire<{ base: number; config: Corps; manques: string[] }>(`${c(id)}/valider`, "POST", corps),
  ajouterVersion: (id: string, corps: Corps) => ecrire<Version & { manques: string[] }>(`${c(id)}/versions`, "POST", corps),
  depuisGabarit: (id: string, corps: Corps) => ecrire<Version & { manques: string[] }>(`${c(id)}/gabarit`, "POST", corps),
  essai: (id: string, n: number, corps: Corps) =>
    ecrire<{ version: number; conversation: string; reponse: string }>(`${v(id, n)}/essai`, "POST", corps, ATTENTE_ESSAI_MS),
  activer: (id: string, n: number, corps: Corps) => ecrire<Corps>(`${v(id, n)}/activer`, "POST", corps, ATTENTE_ACTIVER_MS),
  reglerPays: (id: string, pays: string | null) => ecrire<{ client: string; pays: string | null }>(`${c(id)}/pays`, "PUT", { pays }),
  reprise: (id: string, corps: Corps) => ecrire<{ client: string; gere_par_megga: boolean }>(`${c(id)}/reprise`, "POST", corps),
  creerJeton: (id: string) => ecrire<{ client: string; jeton: string }>(`${c(id)}/jetons`, "POST"),
  retirerJetons: (id: string) => ecrire<{ client: string; retires: number }>(`${c(id)}/jetons`, "DELETE"),
  cles: (id: string) => lire<{ client: string; cles: Corps[] }>(`${c(id)}/cles`),
  creerCle: (id: string, corps: Corps) =>
    ecrire<{ client: string; id: string; logiciel: string; par_minute: number; cle: string }>(`${c(id)}/cles`, "POST", corps),
  retirerCle: (id: string, cle: string) => ecrire<Corps>(`${c(id)}/cles/${encodeURIComponent(cle)}`, "DELETE"),
  suivi: (id: string, jours: Jours) => lire<Suivi>(`${c(id)}/suivi?jours=${jours}`),
  alertes: (id: string, jours: Jours) => lire<{ periode_jours: number; alertes: Alerte[] }>(`${c(id)}/alertes?jours=${jours}`),
  installations: () => lire<{ installations: (Corps & { client: string })[]; cle_pilotage: boolean }>("/installations"),
  installation: (id: string) => lire<Corps>(`${c(id)}/installation`),
  enregistrerInstallation: (id: string, corps: Corps) => ecrire<{ client: string; cle: string }>(`${c(id)}/installation`, "PUT", corps),
  revoquerInstallation: (id: string) => ecrire<{ client: string; revoquee: boolean }>(`${c(id)}/installation`, "DELETE"),
  proposerImage: (id: string, corps: Corps) => ecrire<Corps>(`${c(id)}/installation/image`, "POST", corps),
  /**
   * Le relevé chiffré des `jours` derniers jours : 1, 7 ou 30 pour les périodes de l'écran ; 31 pour un mois civil entier ;
   * 2, 14 ou 60 pour une période et celle d'avant (la variation de la Vue d'ensemble). 92 au plus (atelier/releves.py).
   */
  releves: (jours: Jours | 2 | 14 | 31 | 60) => lire<Releves>(`/releves?jours=${jours}`),
  tarifs: () => lire<Tarifs>("/tarifs"),
  reglerTarifs: (corps: Corps) => ecrire<Tarifs>("/tarifs", "PUT", corps),
  alertesEnvoyees: () => lire<AlertesEnvoyees>("/alertes"),
  reglerAlertes: (regles: unknown[]) => ecrire<{ regles: RegleAlerte[] }>("/alertes/regles", "PUT", regles),
  ajouterDestination: (corps: Corps) => ecrire<Destination & { secret?: string }>("/alertes/destinations", "POST", corps),
  retirerDestination: (id: string) => ecrire<{ retiree: string }>(`/alertes/destinations/${encodeURIComponent(id)}`, "DELETE"),
  essayerDestination: (id: string) => ecrire<{ envoye: boolean }>(`/alertes/destinations/${encodeURIComponent(id)}/essai`, "POST"),
  forfaits: () => lire<CatalogueForfaits>("/forfaits"),
  reglerForfaits: (corps: Corps) => ecrire<CatalogueForfaits>("/forfaits", "PUT", corps),
  payants: () => lire<VuePayants>("/abonnements"),
  reglerAbonnement: (id: string, corps: Corps) => ecrire<Abonnement & { client: string }>(`${c(id)}/abonnement`, "PUT", corps),
  retirerAbonnement: (id: string) => ecrire<{ client: string; retire: boolean }>(`${c(id)}/abonnement`, "DELETE"),
  lienPaiement: (id: string) => ecrire<{ client: string; url: string }>(`${c(id)}/stripe/lien`, "POST"),
  portailPaiement: (id: string) => ecrire<{ client: string; url: string }>(`${c(id)}/stripe/portail`, "POST"),
  recharger: (id: string, corps: Corps) => ecrire<{ client: string; conversations: number; prix: number }>(`${c(id)}/recharges`, "POST", corps),
  creerClient: (corps: Corps) =>
    ecrire<Version & { client: string; parrainage?: unknown; parrainage_motif?: unknown }>("/clients", "POST", corps),
  // Le parrainage des entreprises (docs/parrainage.md) : la vue de MEGGA (lue avec vueAdmin, lib/parrainage.ts), le réglage,
  // refuser un parrainage encore inscrit, suspendre ou rétablir le code d'un client.
  parrainages: () => lire<Corps>("/parrainages"),
  reglerParrainage: (corps: Corps) => ecrire<Corps>("/parrainage", "PUT", corps),
  refuserParrainage: (filleul: string) => ecrire<Corps>(`/parrainages/${encodeURIComponent(filleul)}/refuser`, "POST", {}),
  suspendreCodeParrainage: (client: string, suspendu: boolean) =>
    ecrire<{ client: string; code: string; suspendu: boolean }>(`/parrainage/codes/${encodeURIComponent(client)}`, "PUT", { suspendu }),
};

/** Pour un écran : la réponse, ou le refus de l'atelier (sa phrase, son statut), que l'écran montre au lieu de lever. */
export function ouRefus<T>(lecture: Promise<T>): Promise<T | RefusChamps> {
  return lecture.catch((e: unknown) => {
    if (e instanceof RefusChamps) return e;
    console.error("atelier :", e);
    return new RefusChamps(500, TA.erreurInterne);
  });
}

/** Ce que le suivi lit (suivi.ts, lireSuivis et lireAlertes) : remplaçable dans les essais. */
export type Lecteur = Pick<typeof atelier, "clients" | "suivi" | "alertes">;
