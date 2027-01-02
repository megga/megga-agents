import { TV } from "./textes-vue";

// Les soldes des fournisseurs vus par l'écran (toile Console MEGGA, Sante.dc.html, bloc Soldes), en fonctions pures : les types,
// la part restante qui trace l'arc, ce que l'anneau et sa légende disent, et la lecture d'une recharge saisie (un montant, un
// jour JJ.MM.AAAA), la même pour la fenêtre et pour la route. Rien n'est lu d'une source ici : soldes.ts les assemble.

/** Dans l'ordre de la toile : le rang donne la teinte de l'anneau (--c-four-1, -2, -3). */
export const FOURNISSEURS = ["telnyx", "elevenlabs", "google"] as const;
export type IdFournisseur = (typeof FOURNISSEURS)[number];
export type UniteSolde = "USD" | "caracteres";
/**
 * bon, bas, vide et indisponible se calculent d'un solde (etatSolde). pas_estime : le solde estimé n'a encore aucune recharge
 * saisie, ce que la toile n'a pas dessiné ; ce n'est pas une alerte.
 */
export type EtatSolde = "bon" | "bas" | "vide" | "indisponible" | "pas_estime";

export type Solde = {
  id: IdFournisseur;
  nom: string;
  unite: UniteSolde;
  /** Ce qui reste, dans l'unité ; null si la source ne le dit pas. */
  restant: number | null;
  /** Le total d'où il part (la recharge, l'enveloppe du mois) ; null s'il n'est pas su. */
  reference: number | null;
  /** Un solde compté par MEGGA (une recharge saisie moins la dépense), non lu chez le fournisseur. */
  estime: boolean;
  /** AAAA-MM-JJ ; null si le fournisseur n'en a pas. */
  remiseAZero: string | null;
  etat: EtatSolde;
};

/** La part de la référence qui reste, de 0 à 1. Sans référence, rien ne dit que c'est peu : l'anneau est plein. */
export function partRestante(restant: number | null, reference: number | null): number {
  if (restant === null || restant <= 0) return 0;
  if (reference === null || reference <= 0) return 1;
  return Math.min(1, restant / reference);
}

const DEUX_DECIMALES = new Intl.NumberFormat("fr-CH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const JOUR_COURT = new Intl.DateTimeFormat("fr-CH", { day: "numeric", month: "short", timeZone: "UTC" });

/** Un jour AAAA-MM-JJ qui existe (pas un 30 février) en date UTC ; null sinon. */
export function dateDe(iso: string | null): Date | null {
  const m = iso ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso) : null;
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? d : null;
}

/** « 4 janv. » d'un jour AAAA-MM-JJ ; null s'il ne se lit pas. */
export function jourCourt(iso: string | null): string | null {
  const d = dateDe(iso);
  return d ? JOUR_COURT.format(d) : null;
}

export type VueSolde = {
  id: IdFournisseur;
  nom: string;
  /** 1, 2 ou 3 : la teinte de l'arc (--c-four-N). */
  teinte: 1 | 2 | 3;
  /** Le nom accessible de l'anneau : « Telnyx 84,20 USD » ; sans valeur, le nom seul (l'état suit, en mots). */
  libelle: string;
  nombre: string;
  unite: string;
  /** La part restante en pour cent, à une décimale. */
  part: number;
  /** Bas : l'arc passe au rouge. Vide : c'est la piste qui devient rouge, l'arc n'a plus de longueur. */
  arcPanne: boolean;
  pistePanne: boolean;
  /** Un solde estimé a la piste en tirets. */
  tiretee: boolean;
  etat: { ton: "panne" | "silence"; texte: string } | null;
  /** Le badge « Estimé » : seulement quand un nombre est estimé. */
  estime: boolean;
  date: string | null;
  /** Porte le « + » de la recharge. */
  recharge: boolean;
};

/** Ce que la toile dit d'un solde : le nombre dans l'anneau, son unité, l'état en un mot, la date de remise à zéro. */
export function vueSolde(s: Solde): VueSolde {
  const lu = s.restant !== null;
  const nombre = !lu ? TV.soldes.inconnu : s.unite === "USD" ? DEUX_DECIMALES.format(s.restant!) : TV.soldes.millions(s.restant!);
  const unite = lu ? TV.soldes.unites[s.unite] : "";
  const nom = s.nom;
  const mot =
    s.etat === "bas" || s.etat === "vide"
      ? { ton: "panne" as const, texte: TV.soldes.etats[s.etat] }
      : s.etat === "indisponible"
        ? { ton: "silence" as const, texte: TV.soldes.etats.indisponible }
        : null;
  const jour = s.etat === "indisponible" ? null : jourCourt(s.remiseAZero);
  return {
    id: s.id,
    nom,
    teinte: (FOURNISSEURS.indexOf(s.id) + 1) as 1 | 2 | 3,
    libelle: lu ? `${nom} ${nombre} ${unite}` : nom,
    nombre,
    unite,
    part: Math.round(partRestante(s.restant, s.reference) * 1000) / 10,
    arcPanne: s.etat === "bas",
    pistePanne: s.etat === "vide",
    tiretee: s.estime,
    etat: mot,
    estime: s.estime && lu,
    date: jour ? TV.soldes.remiseAZero(jour) : null,
    recharge: s.id === "google",
  };
}

// ---------- La recharge saisie ----------

/** La toile refuse un jour plus ancien que 400 jours : une recharge si lointaine ne compte plus dans une estimation. */
export const JOURS_MAX_RECHARGE = 400;

/**
 * Aujourd'hui, AAAA-MM-JJ, en UTC : le jour que la porte du clone compare à la date d'une recharge (« pas dans le futur »). La
 * fenêtre et la route prennent le même, pour qu'aucun jour accepté ici ne soit refusé là-bas entre minuit et deux heures du
 * matin à Zurich.
 */
export function jourDuJour(maintenant: Date = new Date()): string {
  return maintenant.toISOString().slice(0, 10);
}

/** AAAA-MM-JJ s'écrit JJ.MM.AAAA, comme dans la fenêtre. */
export function jourTape(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : iso;
}

/**
 * Un montant tapé : de 0,01 à 999 999,99, deux décimales au plus, la virgule ou le point, les espaces et les apostrophes
 * des milliers ignorés ; un nombre (JSON) se lit de même. Sinon null.
 */
export function lireMontant(v: unknown): number | null {
  const t = typeof v === "number" ? String(v) : typeof v === "string" ? v : null;
  if (t === null) return null;
  const n = t.replace(/[\s'’]/g, "").replace(",", ".");
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(n)) return null;
  const x = Number(n);
  return x > 0 ? x : null;
}

/**
 * Un jour tapé JJ.MM.AAAA, rendu AAAA-MM-JJ : un jour qui existe, pas après aujourd'hui (AAAA-MM-JJ, en UTC), pas avant
 * JOURS_MAX_RECHARGE jours. Sinon null.
 */
export function lireJour(v: unknown, aujourdhui: string): string | null {
  const m = typeof v === "string" ? /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(v.trim()) : null;
  if (!m) return null;
  const [j, mois, a] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const d = new Date(Date.UTC(a, mois - 1, j));
  if (d.getUTCFullYear() !== a || d.getUTCMonth() !== mois - 1 || d.getUTCDate() !== j) return null;
  const ecart = Math.round((Date.parse(`${aujourdhui}T00:00:00Z`) - d.getTime()) / 86_400_000);
  return ecart >= 0 && ecart <= JOURS_MAX_RECHARGE ? d.toISOString().slice(0, 10) : null;
}

export type Recharge = { montant: number; date: string };

/** Le corps d'une recharge ({ montant, date } tapés) lu comme la fenêtre le lit ; null si l'un des deux ne se lit pas. */
export function lireRecharge(corps: unknown, aujourdhui: string): Recharge | null {
  if (!corps || typeof corps !== "object" || Array.isArray(corps)) return null;
  const c = corps as { montant?: unknown; date?: unknown };
  const montant = lireMontant(c.montant);
  const date = lireJour(c.date, aujourdhui);
  return montant !== null && date !== null ? { montant, date } : null;
}
