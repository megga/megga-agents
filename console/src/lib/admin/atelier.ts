import "server-only";
import type { ChoixDepassement, ReglageDepassement } from "@/lib/depassement";
import type { DemandeForfait } from "@/lib/offres";
import { Refus } from "@/lib/agents";
import { estChamp, type ChampErreur } from "./champs";
import type { Devise, FactureAtelier } from "./argent-devises";
import { montantsVus, type ApercuFacture, type FactureEntreprise } from "./facturation";
import type { FicheEntreprise, LogoEntreprise } from "./fiche";
import type { Propositions } from "./propositions";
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
/**
 * Les clés d'un client vivent dans son agent, qui se réveille en 20 à 60 s : l'atelier l'attend 90 s (ATTENTE_CLES,
 * atelier/porte.py), et la console plus que lui, pour ne pas manquer sa réponse. L'hébergeur de la console ne borne pas la durée
 * d'une requête (ses limites publiées, relues le 25.12.2026) ; l'essai d'une version en attend déjà 120.
 */
export const ATTENTE_CLES_MS = 100_000;
/** Un geste de facturation enchaîne plusieurs appels à Stripe : abandonné trop tôt, il finirait sans que l'écran le sache. */
export const ATTENTE_STRIPE_MS = 60_000;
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
  /** Sa devise (celle de sa fiche, sinon celle de son pays) ; absente d'un atelier d'avant le 07.12.2026. */
  devise?: Devise;
};
/** Un prix saisi pour chaque devise, jamais converti : une devise absente n'a pas de prix. */
export type PrixDevises = Partial<Record<Devise, number>>;
/** Les forfaits et les clients payants (atelier/forfaits.py, 20.11.2026) : l'unité vendue est la conversation. */
export type Forfait = {
  id: string;
  nom: string;
  /** Le prix d'avant, dans la devise du catalogue ; prix_devises fait foi (absent d'un atelier d'avant le 07.12.2026). */
  prix_mensuel: number;
  prix_devises?: PrixDevises | null;
  conversations: number;
  remise_annuelle: number;
  recharge: { conversations: number; prix: number; prix_devises?: PrixDevises | null } | null;
};
export type CatalogueForfaits = {
  devise: string;
  multiplicateur: number;
  forfaits: Forfait[];
  retour_paiement?: string;
  /** Les forfaits que les entreprises voient dans leur espace ; absent d'un atelier d'avant le 29.12.2026. */
  proposes?: string[];
};
export type StatutAbonnement = "essai" | "actif" | "retard" | "parti";
export type Abonnement = { forfait: string; rythme: "mensuel" | "annuel"; statut: StatutAbonnement; debut: string; seuil_recharge: number | null };
/** Le contrat d'une entreprise au palier Entreprise (atelier/forfaits.py, 25.12.2026) : des chiffres négociés, hors du catalogue. */
export type Contrat = {
  nom: string;
  prix_mensuel: number;
  devise: string;
  conversations: number;
  remise_annuelle: number;
  recharge: { conversations: number; prix: number } | null;
  /** Payée une seule fois, avec la première facture. */
  mise_en_service: number;
  paiement: "facture" | "carte";
  echeance_jours: number;
  bon_de_commande: string | null;
};
export type LignePayant = {
  client: string;
  entreprise: string | null;
  abonnement: Abonnement;
  forfait_inconnu: boolean;
  /** Le nom du forfait ou du contrat, et le contrat s'il est en cours ; absents d'un atelier d'avant le 25.12.2026. */
  forfait_nom?: string | null;
  contrat?: Contrat | null;
  /** Le premier jour du retard de paiement (secondes). */
  retard_depuis?: number | null;
  /** Le choix de l'entreprise pour ses conversations épuisées ; attente : ce qui manque pour facturer un mois fini. Absent avant le 28.12.2026. */
  depassement?: {
    choix: ChoixDepassement | null;
    suspendu: boolean;
    impaye?: boolean;
    plafond?: number | null;
    plafond_atteint?: boolean;
    /** Un tarif, un taux ou la marge manque : la dépense ne se connaît pas, l'agent ne s'arrêtera pas à son plafond. */
    plafond_aveugle?: boolean;
    attente: string | null;
    facture: { mois: string; montant: number; devise: string; conversations: number } | null;
  };
  mois: { debut: string };
  enveloppe: number;
  consommees: number;
  reste: number;
  proche: boolean;
  /** prix : les recharges du mois dans la devise du client ; prix_par_devise : toutes, chacune dans la sienne (07.12.2026). */
  recharges: { nombre: number; conversations: number; prix: number; prix_par_devise?: Record<string, number> };
  /** La devise du client et de son revenu ; absente d'un atelier d'avant le 07.12.2026 (la devise du catalogue). */
  devise?: string;
  revenu: number;
  /** Le revenu par devise, quand une recharge d'avant est dans une autre ; absent avant le 07.12.2026. */
  revenu_par_devise?: Record<string, number>;
  /** Aucun prix du forfait dans la devise du client : rien de compté. */
  prix_manquant?: boolean;
  cout: number;
  marge: number | null;
  /**
   * Relié à Stripe, qui encaisse par carte ou sur facture ; une recharge prélevée attend sa réponse. Absent avant Stripe ; les
   * quatre derniers, absents avant le 25.12.2026. fin_prevue : la fin d'un abonnement résilié pour la fin de sa période
   * (secondes) ; periode_fin : le jour de la prochaine facture chez Stripe ; ecart_prix : le mois que Stripe encaisse, quand il n'est plus celui du forfait.
   */
  stripe?: { relie: boolean; recharge_en_cours: boolean; encaissement?: "carte" | "facture" | null; fin_prevue?: number | null; periode_fin?: number | null; ecart_prix?: number | null;
    /** La mise en service du contrat est partie sur une facture : elle ne se facture qu'une fois. */
    mise_en_service_facturee?: boolean;
    /** Stripe l'a facturée au moins une fois, même résiliée depuis : son abonnement ne se retire plus. */
    deja_facture?: boolean };
};
/**
 * revenu : le revenu d'une seule devise, celle du catalogue ; null quand plusieurs devises se mêlent (revenu_par_devise les
 * garde chacune, absent d'un atelier d'avant le 07.12.2026). marge : seulement dans la devise des coûts.
 */
export type TotauxPayants = Record<StatutAbonnement, number> & {
  revenu: number | null;
  revenu_par_devise?: Record<string, number>;
  cout: number;
  marge: number | null;
  proches: number;
};
/** Les factures de Stripe et les recharges ajoutées à la main (GET /factures), chacune dans sa devise. */
export type VueFactures = { factures: FactureAtelier[] };
export type VuePayants = {
  devise: string;
  devise_couts: string | null;
  catalogue: CatalogueForfaits;
  clients: LignePayant[];
  totaux: TotauxPayants;
  /** Les forfaits demandés sans réponse, les plus anciens d'abord ; absents d'un atelier d'avant le 29.12.2026. */
  demandes?: ({ client: string } & DemandeForfait)[];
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
/**
 * Le solde d'un fournisseur lu par l'atelier (GET /fournisseurs/soldes) : ce qui reste, la référence d'où il part, le jour de sa
 * remise à zéro (AAAA-MM-JJ) et l'instant du relevé. Un solde que le fournisseur ne dit pas arrive à null. soldes.ts les
 * vérifie champ par champ : rien de ce qui est lu ici n'est cru tel quel.
 */
export type SoldeAtelier = {
  id: string;
  unite: string;
  restant: number | null;
  reference: number | null;
  remise_a_zero: string | null;
  releve_le: string | null;
};

/** Le journal du moteur (atelier/moteur.py, GET /moteur) : l'onglet Moteur du journal. */
export type GenreMoteur = "installations" | "base" | "envois";
export type ResultatMoteur = "ok" | "refuse" | "expire";
/** La vie d'un ordre de pilotage, pour son dossier : déposé quand et par qui (l'identifiant du membre), remis, son dernier état. */
export type OrdreMoteur = {
  numero: number;
  genre: "config" | "image" | null;
  version: number | string | null;
  image: string | null;
  depose: string | null;
  par: string | null;
  role: string | null;
  remis: string | null;
  etat: string | null;
  etat_le: string | null;
};
export type LigneMoteur = {
  id: string;
  /** ISO 8601, en UTC. */
  quand: string;
  /** L'identifiant du client ; « :atelier » pour la base de l'atelier. */
  client: string;
  genre: GenreMoteur;
  /** installations : depose, remis, applique, refuse, echec, expire, cle_enregistree… ; base : geler, dégeler, restaurer,
   * restauration finie, effacer, exporter… ; envois : envoi_refuse. */
  action: string;
  resultat: ResultatMoteur;
  raison: string | null;
  /** L'identifiant du membre qui a agi ; null pour le moteur, un script ou une ligne d'avant le 06.12.2026. */
  qui: string | null;
  /** Des champs séparés (nombres, textes courts) ; null pour une ligne d'avant, qui n'a que sa phrase (texte). */
  detail: Record<string, string | number | boolean | null> | null;
  texte: string | null;
  numero: number | null;
  ordre: OrdreMoteur | null;
};
export type JournalMoteur = {
  lignes: LigneMoteur[];
  page: number;
  pages: number;
  total: number;
  par_page: number;
  /** Le nombre d'événements de chaque jour de Zurich (AAAA-MM-JJ) de la page, sur toute la sélection. */
  jours: Record<string, number>;
  /** Les genres que la porte n'a pas pu donner : la page est incomplète. */
  incomplet: GenreMoteur[];
};
/** depuis, jusqua : des jours de Zurich (AAAA-MM-JJ), inclus. perimetre et membre : ce qu'un membre limité à une liste voit. */
export type FiltresMoteur = {
  page?: number;
  resultats?: readonly ResultatMoteur[];
  genres?: readonly GenreMoteur[];
  depuis?: string;
  jusqua?: string;
  clients?: readonly string[];
  perimetre?: readonly string[];
  membre?: string;
};

/** La requête de GET /moteur : seuls les filtres donnés partent ; une liste vide part vide (elle ne laisse rien passer). */
export function requeteMoteur(f: FiltresMoteur): string {
  const q = new URLSearchParams();
  if (f.page && f.page > 1) q.set("page", String(f.page));
  for (const k of ["resultats", "genres", "clients", "perimetre"] as const) if (f[k]) q.set(k, f[k]!.join(","));
  for (const k of ["depuis", "jusqua", "membre"] as const) if (f[k]) q.set(k, f[k]!);
  const texte = q.toString();
  return texte ? `?${texte}` : "";
}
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

type Methode = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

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
async function appel<T>(url: string, methode: Methode, corps?: unknown, attente = ATTENTE_MS, entetes: Record<string, string> = {}): Promise<T> {
  const arret = new AbortController();
  const minuterie = setTimeout(() => arret.abort(), attente);
  try {
    const r = await fetch(url, {
      method: methode,
      headers: { ...entetes, authorization: `Bearer ${process.env.ATELIER_JETON ?? ""}`, ...(corps === undefined ? {} : { "content-type": "application/json" }) },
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
 * Une image de l'atelier (le logo d'une entreprise) : ses octets et son type, jamais gardée en mémoire. Le type doit être celui
 * d'une image admise ; sinon 502, comme une réponse illisible. Un refus de l'atelier (404 : aucun logo) se lit comme ailleurs.
 */
async function lireImage(chemin: string): Promise<{ type: LogoEntreprise["type"]; octets: Uint8Array }> {
  const arret = new AbortController();
  const minuterie = setTimeout(() => arret.abort(), ATTENTE_MS);
  try {
    const r = await fetch(adresse() + chemin, {
      headers: { authorization: `Bearer ${process.env.ATELIER_JETON ?? ""}` },
      signal: arret.signal,
      cache: "no-store",
    });
    if (!r.ok) throw lireErreur(r.status, await r.json().catch(() => null));
    const type = (r.headers.get("content-type") ?? "").split(";")[0].trim();
    if (type !== "image/png" && type !== "image/jpeg" && type !== "image/webp") throw new RefusChamps(502, TA.atelierRefus);
    return { type, octets: new Uint8Array(await r.arrayBuffer()) };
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
export async function ecrire<T>(chemin: string, methode: Exclude<Methode, "GET">, corps?: unknown, attente?: number, entetes?: Record<string, string>): Promise<T> {
  try {
    return await appel<T>(adresse() + chemin, methode, corps, attente, entetes);
  } finally {
    oublier();
  }
}

/** L'identifiant du compte d'un membre, tel que l'atelier l'admet (atelier/app.py, MEMBRE). */
const MEMBRE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/**
 * L'en-tête qui dit à l'atelier quel membre agit (X-Megga-Membre), noté au journal du moteur ; rien pour un identifiant que
 * l'atelier refuserait (le geste se fait, sans auteur noté).
 */
export function entetesMembre(membre?: string): Record<string, string> {
  return membre && MEMBRE.test(membre) ? { "x-megga-membre": membre } : {};
}

const c = (id: string) => `/clients/${encodeURIComponent(id)}`;
const v = (id: string, n: number) => `${c(id)}/versions/${encodeURIComponent(String(n))}`;

export const atelier = {
  catalogue: () => lire<Catalogue>("/catalogue"),
  gabarits: () => lire<{ gabarits: Gabarit[] }>("/gabarits"),
  /** Les soldes des fournisseurs que l'atelier lit lui-même (Santé, bloc Soldes) ; un atelier d'avant n'a pas la route (404). */
  soldes: () => lire<{ fournisseurs: SoldeAtelier[] }>("/fournisseurs/soldes"),
  clients: () => lire<{ clients: ClientAtelier[]; porte: boolean }>("/clients"),
  /** fiche et logo : absents d'un atelier d'avant le 06.12.2026. */
  client: (id: string) => lire<ClientAtelier & { config: Corps | null; fiche?: FicheEntreprise; logo?: LogoEntreprise | null }>(c(id)),
  versions: (id: string) => lire<{ versions: Version[] }>(`${c(id)}/versions`),
  version: (id: string, n: number) => lire<Version>(v(id, n)),
  valider: (id: string, corps: Corps) => ecrire<{ base: number; config: Corps; manques: string[] }>(`${c(id)}/valider`, "POST", corps),
  ajouterVersion: (id: string, corps: Corps) => ecrire<Version & { manques: string[] }>(`${c(id)}/versions`, "POST", corps),
  depuisGabarit: (id: string, corps: Corps) => ecrire<Version & { manques: string[] }>(`${c(id)}/gabarit`, "POST", corps),
  essai: (id: string, n: number, corps: Corps) =>
    ecrire<{ version: number; conversation: string; reponse: string }>(`${v(id, n)}/essai`, "POST", corps, ATTENTE_ESSAI_MS),
  /** membre : l'identifiant du membre qui agit, noté au journal du moteur (un ordre de pilotage, hors Cloudflare). */
  activer: (id: string, n: number, corps: Corps, membre?: string) =>
    ecrire<Corps>(`${v(id, n)}/activer`, "POST", corps, ATTENTE_ACTIVER_MS, entetesMembre(membre)),
  reglerPays: (id: string, pays: string | null) => ecrire<{ client: string; pays: string | null }>(`${c(id)}/pays`, "PUT", { pays }),
  // La fiche de l'entreprise et son logo (atelier/fiche.py) : hors de la configuration, aucune version.
  reglerFiche: (id: string, corps: Corps) => ecrire<{ client: string; fiche: FicheEntreprise }>(`${c(id)}/fiche`, "PATCH", corps, ATTENTE_STRIPE_MS),
  logo: (id: string) => lireImage(`${c(id)}/logo`),
  poserLogo: (id: string, corps: { type: string; donnees: string }) =>
    ecrire<{ client: string; logo: LogoEntreprise }>(`${c(id)}/logo`, "PUT", corps),
  retirerLogo: (id: string) => ecrire<{ client: string; logo: null; retire: boolean }>(`${c(id)}/logo`, "DELETE"),
  reprise: (id: string, corps: Corps) => ecrire<{ client: string; gere_par_megga: boolean }>(`${c(id)}/reprise`, "POST", corps),
  creerJeton: (id: string) => ecrire<{ client: string; jeton: string }>(`${c(id)}/jetons`, "POST"),
  retirerJetons: (id: string) => ecrire<{ client: string; retires: number }>(`${c(id)}/jetons`, "DELETE"),
  cles: (id: string) => lire<{ client: string; cles: Corps[] }>(`${c(id)}/cles`),
  creerCle: (id: string, corps: Corps) =>
    ecrire<{ client: string; id: string; logiciel: string; par_minute: number; cle: string }>(`${c(id)}/cles`, "POST", corps, ATTENTE_CLES_MS),
  retirerCle: (id: string, cle: string) => ecrire<Corps>(`${c(id)}/cles/${encodeURIComponent(cle)}`, "DELETE", undefined, ATTENTE_CLES_MS),
  suivi: (id: string, jours: Jours) => lire<Suivi>(`${c(id)}/suivi?jours=${jours}`),
  alertes: (id: string, jours: Jours) => lire<{ periode_jours: number; alertes: Alerte[] }>(`${c(id)}/alertes?jours=${jours}`),
  installations: () => lire<{ installations: (Corps & { client: string })[]; cle_pilotage: boolean }>("/installations"),
  installation: (id: string) => lire<Corps>(`${c(id)}/installation`),
  enregistrerInstallation: (id: string, corps: Corps, membre?: string) =>
    ecrire<{ client: string; cle: string }>(`${c(id)}/installation`, "PUT", corps, undefined, entetesMembre(membre)),
  revoquerInstallation: (id: string, membre?: string) =>
    ecrire<{ client: string; revoquee: boolean }>(`${c(id)}/installation`, "DELETE", undefined, undefined, entetesMembre(membre)),
  proposerImage: (id: string, corps: Corps, membre?: string) =>
    ecrire<Corps>(`${c(id)}/installation/image`, "POST", corps, undefined, entetesMembre(membre)),
  /** Le journal du moteur de tous les clients (atelier/moteur.py) ; le périmètre d'un membre se pose par lireMoteur (moteur.ts). */
  moteur: (f: FiltresMoteur = {}) => lire<JournalMoteur>(`/moteur${requeteMoteur(f)}`),
  /**
   * Le relevé chiffré des `jours` derniers jours : 1, 7 ou 30 pour les périodes de l'écran ; 31 pour un mois civil entier ;
   * 2, 14 ou 60 pour une période et celle d'avant (la variation de la Vue d'ensemble). 92 au plus (atelier/releves.py).
   */
  releves: (jours: Jours | 2 | 14 | 31 | 60) => lire<Releves>(`/releves?jours=${jours}`),
  tarifs: () => lire<Tarifs>("/tarifs"),
  reglerTarifs: (corps: Corps) => ecrire<Tarifs>("/tarifs", "PUT", corps),
  depassement: () => lire<ReglageDepassement>("/depassement"),
  reglerDepassement: (corps: Corps) => ecrire<ReglageDepassement>("/depassement", "PUT", corps),
  choisirDepassement: (id: string, corps: { choix: ChoixDepassement; plafond?: number | null }) => ecrire<{ client: string; choix: ChoixDepassement }>(`${c(id)}/depassement`, "PUT", corps),
  alertesEnvoyees: () => lire<AlertesEnvoyees>("/alertes"),
  reglerAlertes: (regles: unknown[]) => ecrire<{ regles: RegleAlerte[] }>("/alertes/regles", "PUT", regles),
  ajouterDestination: (corps: Corps) => ecrire<Destination & { secret?: string }>("/alertes/destinations", "POST", corps),
  retirerDestination: (id: string) => ecrire<{ retiree: string }>(`/alertes/destinations/${encodeURIComponent(id)}`, "DELETE"),
  essayerDestination: (id: string) => ecrire<{ envoye: boolean }>(`/alertes/destinations/${encodeURIComponent(id)}/essai`, "POST"),
  /** Les voix et les applications proposées à tous les clients (atelier/routes_propositions.py) ; les régler remplace les deux listes. */
  propositions: () => lire<Propositions>("/propositions"),
  reglerPropositions: (corps: Corps) => ecrire<Propositions>("/propositions", "PUT", corps),
  forfaits: () => lire<CatalogueForfaits>("/forfaits"),
  reglerForfaits: (corps: Corps) => ecrire<CatalogueForfaits>("/forfaits", "PUT", corps),
  ecarterDemandeForfait: (id: string) => ecrire<unknown>(`${c(id)}/demande-forfait`, "DELETE"),
  payants: () => lire<VuePayants>("/abonnements"),
  factures: (jours = 31) => lire<VueFactures>(`/factures?jours=${jours}`),
  /** vu : les montants que l'écran a montrés, quand le geste change ce que Stripe encaisse ; l'atelier refuse s'il en calcule d'autres. */
  reglerAbonnement: (id: string, corps: Corps, vu: { prix?: number } = {}) =>
    ecrire<Abonnement & { client: string }>(`${c(id)}/abonnement${montantsVus(vu)}`, "PUT", corps, ATTENTE_STRIPE_MS),
  retirerAbonnement: (id: string) => ecrire<{ client: string; retire: boolean }>(`${c(id)}/abonnement`, "DELETE", undefined, ATTENTE_STRIPE_MS),
  lienPaiement: (id: string) => ecrire<{ client: string; url: string }>(`${c(id)}/stripe/lien`, "POST"),
  // La facturation des entreprises (atelier/routes_facturation.py) : le contrat, l'abonnement payé sur facture, sa fin, ses factures.
  contrat: (id: string) => lire<{ client: string; contrat: Contrat | null; en_cours: boolean }>(`${c(id)}/contrat`),
  reglerContrat: (id: string, corps: Corps, vu: { prix?: number; mise_en_service?: number } = {}) =>
    ecrire<{ client: string; contrat: Contrat; abonnement: Abonnement }>(`${c(id)}/contrat${montantsVus(vu)}`, "PUT", corps, ATTENTE_STRIPE_MS),
  apercuFacture: (id: string) => lire<ApercuFacture & { client: string }>(`${c(id)}/stripe/apercu`),
  appliquerPrix: (id: string, corps: { prix: number }) => ecrire<{ client: string; change: boolean }>(`${c(id)}/stripe/prix`, "POST", corps, ATTENTE_STRIPE_MS),
  facturer: (id: string, corps: Corps) =>
    ecrire<{ client: string; abonnement: string; echeance_jours: number; envoyee_a: string }>(`${c(id)}/stripe/facturer`, "POST", corps, ATTENTE_STRIPE_MS),
  resilier: (id: string, corps: Corps) =>
    ecrire<{ client: string; resilie: boolean; fin_prevue: number | null }>(`${c(id)}/stripe/resilier`, "POST", corps, ATTENTE_STRIPE_MS),
  reprendreAbonnement: (id: string) => ecrire<{ client: string; fin_prevue: number | null }>(`${c(id)}/stripe/reprendre`, "POST", undefined, ATTENTE_STRIPE_MS),
  facturesDe: (id: string) => lire<{ client: string; factures: FactureEntreprise[] }>(`${c(id)}/factures`),
  noterPayee: (id: string, facture: string) =>
    ecrire<{ client: string; facture: FactureEntreprise }>(`${c(id)}/factures/${encodeURIComponent(facture)}/payee`, "POST", undefined, ATTENTE_STRIPE_MS),
  portailPaiement: (id: string) => ecrire<{ client: string; url: string }>(`${c(id)}/stripe/portail`, "POST"),
  recharger: (id: string, corps: Corps) => ecrire<{ client: string; conversations: number; prix: number }>(`${c(id)}/recharges`, "POST", corps),
  creerClient: (corps: Corps) =>
    ecrire<Version & { client: string; parrainage?: unknown; parrainage_motif?: unknown; pays?: string | null; fiche?: FicheEntreprise }>(
      "/clients", "POST", corps),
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
