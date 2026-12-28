import type { Acces } from "./acces";
import type { Forfait, VuePayants } from "./atelier";
import type { LigneArgent } from "./argent";
import { SUR_CONTRAT } from "./facturation";
import { TAG } from "./textes-argent";

// L'écran Argent de la console (toile Console MEGGA, Argent.dc.html assemblé dans Console.dc.html) : ce que chaque côté
// (Entreprises, Clones) ouvre selon les droits du membre, et les calculs de ses blocs, purs, sans serveur. Les pages
// (app/admin/(espace)/argent) et les essais s'en servent. Le cadre de l'écran, côté navigateur, l'importe aussi : rien
// d'acces.ts ici sinon son type (acces.ts tire @/lib/agents, réservé au serveur) ; un droit se lit dans a.droits, et ceux des
// clones avec un périmètre complet seulement, comme peut (acces.ts).

/** Le côté de la bascule : les entreprises (l'atelier) ou les clones (la porte). */
export type Qui = "entreprises" | "clones";
/** Les vues de la navigation du panneau, dans l'ordre de la toile. */
export type VueArgent = "mois" | "forfaits" | "tarifs" | "parrainage";
export const VUES: readonly VueArgent[] = ["mois", "forfaits", "tarifs", "parrainage"];

/** Le côté demandé par l'adresse (?qui=clones) ; tout le reste vaut les entreprises. */
export const quiDe = (v: string | string[] | undefined): Qui => (v === "clones" ? "clones" : "entreprises");

/**
 * Les vues que chaque côté ouvre au membre. Les entreprises : tout avec couts.voir. Les clones, seulement si la porte est
 * branchée : le mois (les remboursements) avec couts.voir et clones.voir, les forfaits (la grille) avec couts.voir, le
 * parrainage avec clones.voir. Les tarifs n'existent pas côté clones (la porte n'en a pas de propres).
 */
export function vuesOuvertes(a: Acces, branches: boolean): Record<Qui, VueArgent[]> {
  const couts = a.droits.has("couts.voir");
  const clones = a.droits.has("clones.voir") && a.perimetre === "tous";
  return {
    entreprises: couts ? [...VUES] : [],
    clones: !branches ? [] : VUES.filter((v) => (v === "mois" ? couts && clones : v === "forfaits" ? couts : v === "parrainage" ? clones : false)),
  };
}

/**
 * L'adresse d'une vue d'un côté : /admin/argent pour le mois, /admin/argent/<vue> sinon ; ?qui=clones pour les clones. La
 * devise de lecture choisie (?devise=EUR) suit d'une vue à l'autre ; CHF, celle par défaut, n'écrit rien.
 */
export function adresseArgent(vue: VueArgent, qui: Qui, devise?: string | null): string {
  const q = [...(qui === "clones" ? ["qui=clones"] : []), ...(devise && devise !== "CHF" ? [`devise=${encodeURIComponent(devise)}`] : [])];
  return (vue === "mois" ? "/admin/argent" : `/admin/argent/${vue}`) + (q.length ? `?${q.join("&")}` : "");
}

/** Le mois lu dans une devise (la liste « Devise de lecture »). */
export const adresseLecture = (qui: Qui, devise: string) => adresseArgent("mois", qui, devise);

/**
 * La vue demandée, si elle est ouverte de ce côté ; sinon l'adresse où aller : la même vue de l'autre côté, puis la première
 * vue ouverte d'un côté (celui demandé d'abord). null : rien d'ouvert, la page n'existe pas pour ce membre.
 */
export function routeArgent(
  ouvertes: Record<Qui, VueArgent[]>, vue: VueArgent, qui: Qui, devise?: string | null,
): { vue: VueArgent; qui: Qui } | { vers: string } | null {
  if (ouvertes[qui].includes(vue)) return { vue, qui };
  const autre: Qui = qui === "clones" ? "entreprises" : "clones";
  if (ouvertes[autre].includes(vue)) return { vers: adresseArgent(vue, autre, devise) };
  for (const q of [qui, autre]) if (ouvertes[q].length) return { vers: adresseArgent(ouvertes[q][0], q, devise) };
  return null;
}

/** La bascule : chaque côté ouvert, vers la même vue s'il l'a, sinon vers sa première. Un seul côté : pas de bascule. */
export function bascule(ouvertes: Record<Qui, VueArgent[]>, vue: VueArgent, devise?: string | null): { qui: Qui; href: string }[] {
  const cotes = (["entreprises", "clones"] as const).filter((q) => ouvertes[q].length);
  if (cotes.length < 2) return [];
  return cotes.map((q) => ({ qui: q, href: adresseArgent(ouvertes[q].includes(vue) ? vue : ouvertes[q][0], q, devise) }));
}

/**
 * Un client en tête du mois : son revenu, dans sa devise (toile : « 540 € »), et sa part du revenu de tous, en %, à une
 * décimale, comptée dans la devise de lecture (null sans taux pour le lire).
 */
export type ClientDuMois = {
  client: string; nom: string; offre: string | null; revenu: number; devise: string; part: number | null;
  /** Le revenu dans la devise de lecture (le total de la page) ; null sans taux. */
  lecture: number | null;
};

/**
 * Les clients du mois, du plus gros revenu au plus petit, comparés dans la devise de lecture (dans la leur, sans taux) ;
 * ceux sans revenu n'y sont pas.
 */
export function meilleursClients(lignes: readonly Pick<LigneArgent, "client" | "nom" | "forfait" | "revenu" | "devise" | "revenuLecture">[]): ClientDuMois[] {
  const lu = (l: (typeof lignes)[number]) => l.revenuLecture ?? l.revenu;
  const sansTaux = lignes.some((l) => l.revenu > 0 && l.revenuLecture === null);
  const total = lignes.reduce((n, l) => n + Math.max(0, lu(l)), 0);
  return lignes
    .filter((l) => l.revenu > 0)
    .sort((x, y) => lu(y) - lu(x) || x.nom.localeCompare(y.nom, "fr"))
    .map((l) => ({
      client: l.client, nom: l.nom, offre: l.forfait?.nom ?? null, revenu: l.revenu, devise: l.devise, lecture: l.revenuLecture,
      part: !sansTaux && total > 0 ? Math.round((lu(l) / total) * 1000) / 10 : null,
    }));
}

/** Une part de l'anneau « Revenu par offre » : son nom, son montant, sa part en % entier, sa couleur. */
export type PartOffre = { cle: string; nom: string; montant: number; part: number; couleur: string };

/** Les couleurs de l'anneau, dans l'ordre de la toile ; les recharges, toujours en orange. */
const COULEURS_OFFRES = ["var(--c-hb-actif-3)", "var(--c-hb-actif-2)", "var(--c-hb-violet)", "var(--c-hb-turquoise)", "var(--c-hb-mauve)", "var(--ag-bleu)"];
const COULEUR_RECHARGES = "var(--c-hb-orange)";

/**
 * Le revenu du mois par offre, depuis les payants : le revenu de chaque abonné moins ses recharges, rangé sous son forfait
 * (dans l'ordre du catalogue, puis les forfaits retirés sous leur identifiant), et toutes les recharges ensemble, à la fin.
 * Une part nulle n'y est pas.
 */
export function revenuParOffre(
  v: Pick<VuePayants, "catalogue" | "clients">,
  /** Plusieurs devises : le revenu et les recharges de chaque client dans la devise de lecture (moisArgent). */
  lus?: ReadonlyMap<string, { revenu: number | null; recharges: number | null }>,
): PartOffre[] {
  const montants = new Map<string, number>();
  const duCatalogue = new Set(v.catalogue.forfaits.map((f) => f.id));
  let recharges = 0;
  for (const l of v.clients) {
    const x = lus?.get(l.client);
    if (lus && (!x || x.revenu === null || x.recharges === null)) continue; // sans taux : ni compté, ni converti
    const r = Math.max(0, x ? x.recharges! : (l.recharges?.prix ?? 0));
    recharges += r;
    montants.set(l.abonnement.forfait, (montants.get(l.abonnement.forfait) ?? 0) + Math.max(0, (x ? x.revenu! : l.revenu) - r));
  }
  const noms = new Map(v.catalogue.forfaits.map((f) => [f.id, f.nom]));
  // Les contrats ensemble, sous un seul nom : chacun a ses chiffres, et peut porter un autre nom.
  if (montants.has(SUR_CONTRAT)) noms.set(SUR_CONTRAT, TAG.contrats);
  const ordre = [...v.catalogue.forfaits.map((f) => f.id), ...[...montants.keys()].filter((id) => !duCatalogue.has(id)).sort()];
  const lignes = ordre.flatMap((id) => ((montants.get(id) ?? 0) > 0 ? [{ cle: id, nom: noms.get(id) ?? id, montant: montants.get(id)! }] : []));
  if (recharges > 0) lignes.push({ cle: "recharges", nom: TAG.recharges, montant: recharges });
  const total = lignes.reduce((n, l) => n + l.montant, 0);
  let i = 0;
  return lignes.map((l) => ({
    ...l,
    montant: Math.round(l.montant * 100) / 100,
    part: total > 0 ? Math.round((l.montant / total) * 100) : 0,
    couleur: l.cle === "recharges" ? COULEUR_RECHARGES : COULEURS_OFFRES[i++ % COULEURS_OFFRES.length],
  }));
}

/** Le cercle de l'anneau (toile, r = 15,9 dans un carré de 42) et l'écart entre deux arcs. */
const CIRCONFERENCE = 2 * Math.PI * 15.9;
const ECART = 3;

/** Les arcs de l'anneau, comme la toile : chacun sa longueur, un écart de 3 entre deux, le premier en haut. */
export function arcsAnneau(parts: readonly { montant: number; couleur: string }[]): { couleur: string; dasharray: string; dashoffset: string }[] {
  const total = parts.reduce((n, p) => n + p.montant, 0);
  if (total <= 0) return [];
  const seul = parts.filter((p) => p.montant > 0).length === 1;
  let depart = 0;
  return parts.flatMap((p) => {
    if (p.montant <= 0) return [];
    const longueur = (p.montant / total) * CIRCONFERENCE;
    const trait = seul ? CIRCONFERENCE : Math.max(0.5, longueur - ECART);
    const arc = {
      couleur: p.couleur,
      dasharray: `${trait.toFixed(2)} ${(CIRCONFERENCE - trait).toFixed(2)}`,
      dashoffset: (-(depart + (seul ? 0 : ECART / 2)) + CIRCONFERENCE / 4).toFixed(2),
    };
    depart += longueur;
    return [arc];
  });
}

/** Les initiales d'une entreprise (toile) : la première lettre du premier et du dernier mot, sans les articles. */
export function initiales(nom: string): string {
  const mots = nom.split(/[\s-]+/).filter((m) => m && !/^(le|la|les|du|des|de|d['’])$/i.test(m));
  if (!mots.length) return (nom.trim()[0] ?? "?").toUpperCase();
  return ((mots[0][0] ?? "") + (mots.length > 1 ? (mots[mots.length - 1][0] ?? "") : "")).toUpperCase();
}

/** La couleur pleine de la pastille d'un nom (toile) : toujours la même pour le même nom. */
const COULEURS_PASTILLE = ["var(--c-hb-violet)", "var(--c-hb-turquoise)", "var(--c-hb-orange)", "var(--ag-bleu)", "var(--c-hb-mauve)", "var(--c-hb-rouge)"];
export function couleurPastille(nom: string): string {
  return COULEURS_PASTILLE[[...nom].reduce((n, c) => n + c.charCodeAt(0), 0) % COULEURS_PASTILLE.length];
}

/** Une valeur commune à tous les forfaits, ou null quand ils diffèrent (ou qu'il n'y en a aucun). */
function commune<T>(forfaits: readonly Forfait[], f: (x: Forfait) => T, cle: (x: T) => string): T | null {
  if (!forfaits.length) return null;
  const premiere = f(forfaits[0]);
  return forfaits.every((x) => cle(f(x)) === cle(premiere)) ? premiere : null;
}

/** La remise à l'année de tous les forfaits, quand elle est la même pour tous. */
export const remiseCommune = (forfaits: readonly Forfait[]) => commune(forfaits, (x) => x.remise_annuelle, String);

/** La recharge de tous les forfaits, quand elle est la même pour tous et qu'ils en ont une. */
export const rechargeCommune = (forfaits: readonly Forfait[]) =>
  commune(forfaits, (x) => x.recharge, (r) => (r ? `${r.conversations}|${r.prix}|${JSON.stringify(Object.entries(r.prix_devises ?? {}).sort())}` : "")) ?? null;

/**
 * La part de l'enveloppe sous laquelle l'atelier propose la recharge, en % : PROCHE_PART d'atelier/forfaits.py (0,10), quand
 * l'abonnement n'a pas de seuil propre. L'atelier ne la rend pas : la changer là-bas, c'est la changer ici.
 */
export const PART_RECHARGE = 10;

/**
 * L'entonnoir du parrainage (toile : Codes partagés, Inscrits, Ont payé, Conversations ou Crédits offerts) depuis les totaux
 * de l'atelier ou de la porte : inscrits, tous les parrainages (encore inscrits, récompensés, au plafond, refusés) ; ont payé,
 * les récompensés et ceux au plafond (le premier paiement est passé). Un total absent compte 0.
 */
export function entonnoir(t: Readonly<Record<string, number>>): { codes: number; inscrits: number; ontPaye: number; offerts: number } {
  const n = (k: string) => t[k] ?? 0;
  return {
    codes: n("codes"),
    inscrits: n("inscrits") + n("recompenses") + n("plafond") + n("refuses"),
    ontPaye: n("recompenses") + n("plafond"),
    offerts: n("conversations_donnees") + n("credits_donnes"),
  };
}

/** Le ton du badge plein de l'état d'un parrainage (toile : silence, bon, souci, panne). */
export const TON_PARRAINAGE = { inscrit: "silence", recompense: "bon", plafond: "souci", refuse: "panne" } as const;

const DATE = new Intl.DateTimeFormat("fr-CH", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Zurich" });
/** Une date de la liste (toile : « 26.11.2026 »), à Zurich ; « - » sans date. */
export const dateCourte = (iso: string | null) => (iso && !Number.isNaN(Date.parse(iso)) ? DATE.format(new Date(iso)) : "-");
