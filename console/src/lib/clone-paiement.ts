// Le paiement du clone, vu de la console (lot 3 de l'audit ; docs/clone-agent/26-paiement.md) : ce que la porte rend
// (GET /paiement), relu champ par champ, les prix à la française, et les adresses de Stripe où l'on peut envoyer le
// titulaire. Rien de ce module ne parle à la porte : il sert au serveur comme au navigateur.

export type Offre = "plus" | "pro" | "ultra";
export type Rythme = "mois" | "an";
export type Devise = "chf" | "eur";
export type EtatAbonnement = "ancien" | "sans" | "essai" | "actif" | "impaye" | "pause" | "offert";
export type Attente = "abonnement" | "pause" | "essai" | "credits" | "plafond";

export const OFFRES: readonly Offre[] = ["plus", "pro", "ultra"];
export const estOffre = (v: unknown): v is Offre => typeof v === "string" && (OFFRES as readonly string[]).includes(v);
export const estRythme = (v: unknown): v is Rythme => v === "mois" || v === "an";

export type Paiement = {
  /** Le paiement de la porte ouvert (test ou réel) ; coupé, rien à payer (la naissance d'avant). */
  ouvert: boolean;
  etat: EtatAbonnement;
  offre: Offre | null;
  rythme: Rythme | null;
  devise: Devise;
  essaiPossible: boolean;
  /** Sans essai, hors de Suisse : la demande de commencer tout de suite (conditions § 10). */
  renonciation: boolean;
  /** Les prix en centimes, ceux de la porte. */
  prix: Record<Offre, Record<Rythme, number>>;
  essai: { jours: number; credits: number };
  finEssai: number | null;
  fin: number | null;
  arret: number | null;
  impayeLe: number | null;
  attente: Attente | null;
};

const ETATS: readonly EtatAbonnement[] = ["ancien", "sans", "essai", "actif", "impaye", "pause", "offert"];
export const estEtat = (v: unknown): v is EtatAbonnement => ETATS.some((e) => e === v);
const ATTENTES: readonly Attente[] = ["abonnement", "pause", "essai", "credits", "plafond"];
const objet = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const centimes = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v > 0 && v < 10_000_000 ? v : null);
const instant = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);
const entier = (v: unknown, repli: number) => (typeof v === "number" && Number.isInteger(v) && v > 0 && v < 1000 ? v : repli);

/** Ce que la porte rend, relu champ par champ ; null si ce n'est pas lisible (un prix manquant, un état inconnu). */
export function paiementDe(v: unknown): Paiement | null {
  const x = objet(v);
  const etat = ETATS.find((e) => e === x.etat);
  if (!etat) return null;
  const p = objet(x.prix);
  const prix = {} as Record<Offre, Record<Rythme, number>>;
  for (const o of OFFRES) {
    const mois = centimes(objet(p[o]).mois), an = centimes(objet(p[o]).an);
    if (!mois || !an) return null;
    prix[o] = { mois, an };
  }
  const e = objet(x.essai);
  return {
    ouvert: x.paiement === "test" || x.paiement === "reel",
    etat,
    offre: estOffre(x.offre) ? x.offre : null,
    rythme: estRythme(x.rythme) ? x.rythme : null,
    devise: x.devise === "eur" ? "eur" : "chf",
    essaiPossible: x.essaiPossible === true,
    renonciation: x.renonciation === true,
    prix,
    essai: { jours: entier(e.jours, 14), credits: entier(e.credits, 50) },
    finEssai: instant(x.finEssai),
    fin: instant(x.fin),
    arret: instant(x.arret),
    impayeLe: instant(x.impayeLe),
    attente: ATTENTES.find((a) => a === x.attente) ?? null,
  };
}

/** « Votre essai » se montre : paiement ouvert, et ni essai ni abonnement encore. */
export const doitChoisir = (p: Paiement | null) => !!p && p.ouvert && p.etat === "sans";

/**
 * Les pages de Stripe où l'on peut envoyer le titulaire : la page de paiement, le portail et la facture à payer, en https.
 * Toute autre adresse rendue par la porte est refusée.
 */
const HOTES_STRIPE = new Set(["checkout.stripe.com", "billing.stripe.com", "invoice.stripe.com"]);
export function adresseStripe(v: unknown): string | null {
  if (typeof v !== "string") return null;
  try {
    const u = new URL(v);
    return u.protocol === "https:" && HOTES_STRIPE.has(u.hostname) && !u.username && !u.password && !u.port ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Un nombre à la française, l'espace fine insécable pour les milliers (comme la page Utilisation). */
function nombre(n: number, decimales: number): string {
  const [ent, dec] = n.toFixed(decimales).split(".");
  return ent.replace(/\B(?=(\d{3})+(?!\d))/g, " ") + (dec ? `,${dec}` : "");
}

/** Un prix en centimes : « 20 CHF », « 16,58 € », « 1 990 CHF ». */
export function prix(c: number, devise: Devise): string {
  const n = c / 100;
  return `${nombre(n, Number.isInteger(n) ? 0 : 2)} ${devise === "chf" ? "CHF" : "€"}`;
}

/** Le prix par mois d'une offre à l'année : son total divisé par douze, au centime inférieur (16,58 pour 199). */
export const parMoisDeLAnnee = (c: number) => Math.floor(c / 12);

/**
 * L'offre venue du site (?offre=pro&rythme=an), gardée par l'inscription dans un cookie jusqu'à « Votre essai », qui le lit
 * côté serveur (rien ne bascule après le chargement) ; la déconnexion l'efface.
 */
export const COOKIE_OFFRE = "megga-offre";
export const valeurCookieOffre = (v: { offre: Offre; rythme: Rythme }) => `${v.offre}-${v.rythme}`;
export function lireCookieOffre(v: string | undefined): { offre: Offre; rythme: Rythme } | null {
  const [offre, rythme] = (v ?? "").split("-");
  return offreVoulue({ offre, rythme });
}
export function offreVoulue(v: unknown): { offre: Offre; rythme: Rythme } | null {
  const x = objet(v);
  return estOffre(x.offre) ? { offre: x.offre, rythme: estRythme(x.rythme) ? x.rythme : "mois" } : null;
}
