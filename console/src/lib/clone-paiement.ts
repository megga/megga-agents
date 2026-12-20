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
  /**
   * L'essai : sa durée, ses crédits ; s'il est possible, l'instant où finirait un essai commencé maintenant (le premier
   * prélèvement) et celui du rappel, calculés par la porte. Une porte qui ne les dit pas encore : null.
   */
  essai: { jours: number; credits: number; fin: number | null; rappel: number | null };
  finEssai: number | null;
  fin: number | null;
  arret: number | null;
  impayeLe: number | null;
  attente: Attente | null;
  /** Continuer à l'usage (Q3) : allumé ou non, le plafond du mois en centimes (null : aucun), ce que l'usage a payé de la période. */
  usage: { actif: boolean; plafond: number | null; credits: number; montant: number };
  /** Les crédits achetés qui restent (ils ne périment pas). */
  achetes: number;
  /** Le prix d'un crédit au-delà de l'offre, en dixièmes de centime (60 : 6 centimes) ; null sans offre payante. */
  prixCredit: number | null;
  /** Les paquets qu'on achète (100, 500, 1 000 crédits). */
  paquets: number[];
  /** Les plafonds du mois de l'usage pour l'offre, dans la devise (20 : 20 CHF) ; null : aucun plafond. */
  plafonds: (number | null)[];
  /** La fin de la période des crédits (le mois en cours d'un annuel) ; null sans période. */
  periodeFin: number | null;
  /** La jauge du mois : ce qui reste, sur tout ce que la période donne (compris, recharges, offerts, achetés, usage). */
  jauge: { reste: number; total: number } | null;
};

const ETATS: readonly EtatAbonnement[] = ["ancien", "sans", "essai", "actif", "impaye", "pause", "offert"];
export const estEtat = (v: unknown): v is EtatAbonnement => ETATS.some((e) => e === v);
const ATTENTES: readonly Attente[] = ["abonnement", "pause", "essai", "credits", "plafond"];
const objet = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const centimes = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v > 0 && v < 10_000_000 ? v : null);
/** Un instant en millisecondes, dans ce que Date sait écrire (au-delà, la date ferait tomber l'écran). */
const instant = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 && v <= 8.64e15 ? v : null);
const entier = (v: unknown, repli: number) => (typeof v === "number" && Number.isInteger(v) && v > 0 && v < 1000 ? v : repli);
/** Un compte (des crédits, des centimes) : un entier de zéro à dix millions, zéro sinon. */
const compte = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v < 10_000_000 ? v : 0);
/** Une liste courte d'entiers positifs sans doublon (les paquets, les plafonds), dans l'ordre rendu ; null admis s'il le faut. */
function liste<T extends number | null>(v: unknown, avecNull: boolean): T[] {
  if (!Array.isArray(v)) return [];
  const vus: T[] = [];
  for (const x of v.slice(0, 8)) {
    const ok = (avecNull && x === null) || (typeof x === "number" && Number.isInteger(x) && x > 0 && x <= 100_000);
    if (ok && !vus.includes(x as T)) vus.push(x as T);
  }
  return vus;
}

/** L'usage se lit : allumé ou non, et un plafond lisible ou vraiment aucun (null) ; sinon, rien de l'usage ne se montre. */
export function usageLisible(v: unknown): boolean {
  const u = objet(v);
  return typeof u.actif === "boolean" && (u.plafond === null || centimes(u.plafond) !== null);
}

/** L'usage tel que la porte le rend (GET /paiement, PUT /paiement/usage), relu champ par champ ; éteint s'il est illisible. */
export function usageDe(v: unknown): Paiement["usage"] {
  const u = objet(v);
  return { actif: u.actif === true, plafond: centimes(u.plafond), credits: compte(u.credits), montant: compte(u.montant) };
}

/** La jauge rendue avec l'abonnement (credits) ; null si elle ne se lit pas. */
function jaugeDe(v: unknown): Paiement["jauge"] {
  const j = objet(v);
  // Un reste qui n'est pas un compte valide ne se dit pas (jamais un faux « Il reste 0 crédits »).
  if (typeof j.reste !== "number" || !Number.isInteger(j.reste) || j.reste < 0 || j.reste >= 10_000_000) return null;
  return { reste: compte(j.reste), total: compte(j.inclus) + compte(j.recharges) + compte(j.offerts) + compte(j.achetes) + compte(j.usage) };
}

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
  const u = x.usage;
  const prixCredit = x.prixCredit;
  return {
    ouvert: x.paiement === "test" || x.paiement === "reel",
    etat,
    offre: estOffre(x.offre) ? x.offre : null,
    rythme: estRythme(x.rythme) ? x.rythme : null,
    devise: x.devise === "eur" ? "eur" : "chf",
    essaiPossible: x.essaiPossible === true,
    renonciation: x.renonciation === true,
    prix,
    essai: { jours: entier(e.jours, 14), credits: entier(e.credits, 50), fin: instant(e.fin), rappel: instant(e.rappel) },
    finEssai: instant(x.finEssai),
    fin: instant(x.fin),
    arret: instant(x.arret),
    impayeLe: instant(x.impayeLe),
    attente: ATTENTES.find((a) => a === x.attente) ?? null,
    periodeFin: instant(x.periodeFin),
    jauge: jaugeDe(x.credits),
    // Les crédits en plus (PR 3.2 de la porte) : une porte qui ne les dit pas encore laisse l'usage éteint et rien à acheter.
    usage: usageDe(u),
    achetes: compte(x.achetes),
    prixCredit: typeof prixCredit === "number" && Number.isInteger(prixCredit) && prixCredit > 0 && prixCredit < 1000 ? prixCredit : null,
    paquets: liste<number>(x.paquets, false),
    // Un usage illisible (un plafond qui ne se lit pas se dirait « Aucun ») : l'usage ne se règle pas d'ici.
    plafonds: usageLisible(u) ? liste<number | null>(x.plafonds, true) : [],
  };
}

/**
 * Forfait et crédits n'a rien à montrer paiement coupé (« ancien » : la naissance d'avant, rien à payer) : la section quitte
 * le menu et son adresse n'existe pas. Sans réponse de la porte (null), elle reste : la section dit la panne.
 */
export const sansForfait = (p: Paiement | null) => !!p && (p.etat === "ancien" || !p.ouvert);

/** « Votre essai » se montre : paiement ouvert, et ni essai ni abonnement encore. */
export const doitChoisir = (p: Paiement | null) => !!p && p.ouvert && p.etat === "sans";

/** Les trois places du titulaire après l'inscription : l'onboarding, « Votre essai » (l'écran 8), le logiciel. */
export type Place = "premiers-pas" | "essai" | "logiciel";
export const ADRESSE_PLACE: Record<Place, string> = { "premiers-pas": "/clone/premiers-pas", essai: "/clone/essai", logiciel: "/clone" };

/** L'onboarding fini, lu de ce que rend GET /accueil : true, false, ou null quand la porte n'a rien rendu. */
export const termineDe = (accueil: unknown): boolean | null =>
  accueil && typeof accueil === "object" ? (accueil as { termine?: unknown }).termine === true : null;

/**
 * Où doit être le titulaire (onboarding K, lot O6 : l'essai à la fin du parcours). L'onboarding pas fini passe avant tout ;
 * fini, « Votre essai » tant qu'il y a à choisir ; sinon le logiciel (paiement coupé, porte muette sur le paiement, essai ou
 * abonnement déjà là : un compte payé n'est jamais renvoyé à l'essai). L'onboarding inconnu (la porte ne répond pas) n'impose
 * rien (null) : chaque page reste où elle est. Les trois pages suivent la même réponse : aucune ne renvoie à une autre qui la
 * renverrait.
 */
export function placeDuTitulaire(termine: boolean | null, p: Paiement | null): Place | null {
  if (termine === null) return null;
  if (!termine) return "premiers-pas";
  return doitChoisir(p) ? "essai" : "logiciel";
}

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

/** Le prix d'un paquet de crédits en centimes, comme la porte le calcule (au centime supérieur). */
export const prixDuPaquet = (credits: number, prixCredit: number) => Math.ceil((credits * prixCredit) / 10);

/** Le prix d'un crédit en centimes, à la française : « 6 », « 5,5 ». */
export const centimesDuCredit = (prixCredit: number) => nombre(prixCredit / 10, prixCredit % 10 ? 1 : 0);

/** Un abonné (Q3 de Thomas) : lui seul a les crédits en plus ; ni l'essai, ni l'accès offert, ni sans abonnement. */
export const estAbonne = (p: Paiement) => p.etat === "actif" || p.etat === "impaye" || p.etat === "pause";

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

/**
 * L'avis de l'argent en tête de la conversation (lot 3 de l'audit, 3.5 ; toile, Main) : il reste 20 % des crédits, crédits
 * épuisés, plafond atteint, essai épuisé, paiement refusé, pause, abonnement terminé. attend : le clone attend (la saisie se
 * retire, rien ne se valide) ; un paiement refusé et les 20 % le laissent faire. Paiement coupé ou porte muette : rien.
 */
export type Avis = { attend: boolean } & (
  | { genre: "vingt"; reste: number; fin: number | null }
  | { genre: "credits"; fin: number | null }
  | { genre: "plafond"; plafond: number | null }
  | { genre: "essai" }
  | { genre: "impaye"; le: number | null }
  | { genre: "pause"; le: number | null }
  | { genre: "abonnement" }
);

/** La part des crédits qui reste sous laquelle l'avis des 20 % paraît (comme l'e-mail de la porte). */
const SEUIL_RESTE = 0.2;

export function avisDe(p: Paiement | null): Avis | null {
  if (!p || !p.ouvert || p.etat === "ancien") return null;
  // Un paiement refusé passe avant tout : « Payer » est le geste qui débloque (l'usage ne paie que pour un abonnement à jour).
  if (p.etat === "impaye") return { attend: p.attente !== null, genre: "impaye", le: p.impayeLe };
  switch (p.attente) {
    case "essai":
      return { attend: true, genre: "essai" };
    case "credits":
      return { attend: true, genre: "credits", fin: p.periodeFin };
    case "plafond":
      return { attend: true, genre: "plafond", plafond: p.usage.plafond };
    case "pause":
      return { attend: true, genre: "pause", le: p.impayeLe };
    case "abonnement":
      return { attend: true, genre: "abonnement" };
  }
  const j = p.jauge;
  // Les 20 % : pas quand l'usage est allumé (le clone continue en payant ; la toile n'a pas d'avis « à l'usage »).
  if (p.etat === "actif" && !p.usage.actif && j && j.total > 0 && j.reste <= j.total * SEUIL_RESTE) return { attend: false, genre: "vingt", reste: j.reste, fin: p.periodeFin };
  return null;
}

/** Le clone attend (paiement ouvert) : rien ne se valide, la conversation n'a plus de saisie. */
export const cloneEnAttente = (p: Paiement | null) => !!avisDe(p)?.attend;
