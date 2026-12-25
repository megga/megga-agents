import { prixDe, type Devise } from "./argent-devises";
import type { Abonnement, Contrat, Forfait, LignePayant } from "./atelier";
import { estObjet } from "./champs";

// La facturation des entreprises (atelier/routes_facturation.py, 25.12.2026) : le contrat du palier Entreprise et les factures,
// tels que les écrans les montrent. Pur, sans serveur : l'onglet Argent, l'espace du client et les essais s'en servent.

/** L'identifiant d'un abonnement sur contrat, réservé par l'atelier : ses chiffres sont dans le contrat, pas au catalogue. */
export const SUR_CONTRAT = "sur-contrat";

/** Ce que la première facture demandera et à qui elle part (GET stripe/apercu) ; echeance_jours : celle du contrat, sinon null. */
export type ApercuFacture = {
  forfait: string;
  rythme: Abonnement["rythme"];
  prix: number;
  mise_en_service: number;
  total: number;
  devise: string;
  courriel: string;
  echeance_jours: number | null;
};

/** L'échéance d'une facture, en jours, quand personne n'en choisit une autre ; l'atelier en admet de 1 à 90. */
export const ECHEANCE_JOURS = 30;
export const ECHEANCE_MAX = 90;

export type StatutFacture = "brouillon" | "a_payer" | "en_retard" | "refusee" | "payee" | "annulee" | "irrecouvrable";
export type FactureEntreprise = {
  id: string;
  numero: string | null;
  /** Secondes. */
  quand: number | null;
  echeance: number | null;
  statut: StatutFacture;
  montant: number;
  reste: number;
  devise: string;
  /** La page de la facture chez Stripe, où elle se paie ; et son PDF. */
  lien: string | null;
  pdf: string | null;
};

const JOUR = new Intl.DateTimeFormat("fr-CH", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Zurich" });
/** Une date en secondes, écrite JJ.MM.AAAA à l'heure de Zurich ; null sans date. */
export const jourDe = (s: number | null | undefined): string | null =>
  typeof s === "number" && Number.isFinite(s) && s > 0 ? JOUR.format(new Date(s * 1000)) : null;

/** Une adresse de facture où le navigateur peut partir : celles de Stripe, jamais une autre. */
export const adresseFacture = (url: unknown): string | null =>
  typeof url === "string" && /^https:\/\/(invoice|pay)\.stripe\.com\//.test(url) ? url : null;

/** Un abonnement saisi par erreur se retire ; pas celui que Stripe encaisse, ni celui qu'il a déjà facturé (l'atelier le refuse). */
export const seRetire = (stripe: LignePayant["stripe"]): boolean => !stripe?.relie && !stripe?.deja_facture;

/** Ce qu'il reste à payer d'une facture réglée en partie ; null quand son montant le dit déjà. */
export const resteAPayer = (f: Pick<FactureEntreprise, "statut" | "reste" | "montant">): number | null => (attendPaiement(f) && f.reste !== f.montant ? f.reste : null);

/** Une facture qui attend encore de l'argent : elle se paie, ou son virement se note. */
export const attendPaiement = (f: Pick<FactureEntreprise, "statut">): boolean => ["a_payer", "en_retard", "refusee"].includes(f.statut);

/** Le contrat sous la forme d'un forfait : le reste de la console compte et nomme un contrat comme un forfait du catalogue. */
export function forfaitDuContrat(c: Contrat): Forfait {
  const prix = (n: number) => ({ [c.devise]: n });
  return {
    id: SUR_CONTRAT,
    nom: c.nom,
    prix_mensuel: c.prix_mensuel,
    prix_devises: prix(c.prix_mensuel),
    conversations: c.conversations,
    remise_annuelle: c.remise_annuelle,
    recharge: c.recharge ? { ...c.recharge, prix_devises: prix(c.recharge.prix) } : null,
  };
}

/** Le changement touche ce que Stripe encaisse : le forfait ou le rythme d'un abonnement déjà relié. Il se confirme à part. */
export const changeLePrix = (avant: Pick<Abonnement, "forfait" | "rythme"> | null, apres: Pick<Abonnement, "forfait" | "rythme">): boolean =>
  !!avant && (avant.forfait !== apres.forfait || avant.rythme !== apres.rythme);

/** Au centime comme l'atelier (round de Python) : le plus proche, et le pair quand deux centimes sont exactement à égalité. */
const auCentime = (x: number): number => ((x * 8) % 2 === 1 ? (2 * Math.round(x * 50)) / 100 : Number(x.toFixed(2)));

/**
 * Ce que Stripe encaisse à chaque période (atelier/forfaits.py, achat_de) : le mois, ou douze mois remisés. L'écran le montre,
 * puis le redit à l'atelier, qui refuse s'il calcule autre chose : un montant ne part jamais sans avoir été vu.
 */
export const prixPeriode = (mois: number, remise: number, rythme: Abonnement["rythme"]): number =>
  rythme === "annuel" ? auCentime(auCentime(mois * (1 - remise / 100)) * 12) : auCentime(mois);

/** Le même, pour un forfait dans la devise d'un client ; null sans prix dans cette devise. */
export function prixDuForfait(f: Forfait | null | undefined, rythme: Abonnement["rythme"], devise: string, duCatalogue: string): number | null {
  const mois = f ? prixDe(f, f.prix_mensuel, duCatalogue)[devise as Devise] : undefined;
  return mois === undefined ? null : prixPeriode(mois, f?.remise_annuelle ?? 0, rythme);
}

/** Les champs du contrat qui changent ce que Stripe encaisse. */
export const contratChangeLePrix = (avant: Contrat | null, apres: { prix_mensuel: number; remise_annuelle: number }): boolean =>
  !avant || avant.prix_mensuel !== apres.prix_mensuel || avant.remise_annuelle !== apres.remise_annuelle;

/** Les montants que l'écran a montrés, repris d'un corps reçu : des nombres, sinon rien. */
export function lireVus(v: unknown): { prix?: number; mise_en_service?: number } {
  const o = estObjet(v) ? v : {};
  const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : undefined);
  return { prix: n(o.prix), mise_en_service: n(o.mise_en_service) };
}

/** Les mêmes, dans l'adresse de l'atelier ; rien de vu, rien d'écrit. */
export function montantsVus(vu: { prix?: number; mise_en_service?: number }): string {
  const q = new URLSearchParams(Object.entries(vu).flatMap(([k, n]) => (n === undefined ? [] : [[k, String(n)]])));
  return q.size ? `?${q}` : "";
}
