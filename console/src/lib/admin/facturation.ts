import type { Abonnement, Contrat, Forfait } from "./atelier";

// La facturation des entreprises (atelier/routes_facturation.py, 25.12.2026) : le contrat du palier Entreprise et les factures,
// tels que les écrans les montrent. Pur, sans serveur : l'onglet Argent, l'espace du client et les essais s'en servent.

/** L'identifiant d'un abonnement sur contrat, réservé par l'atelier : ses chiffres sont dans le contrat, pas au catalogue. */
export const SUR_CONTRAT = "sur-contrat";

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

/** Les champs du contrat qui changent ce que Stripe encaisse. */
export const contratChangeLePrix = (avant: Contrat | null, apres: { prix_mensuel: number; remise_annuelle: number }): boolean =>
  !avant || avant.prix_mensuel !== apres.prix_mensuel || avant.remise_annuelle !== apres.remise_annuelle;
