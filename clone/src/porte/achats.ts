// Les crédits en plus, facturés chez Stripe (lot 3 de l'audit, Q3) : un paquet acheté, ou une tranche de l'usage, payés avec
// la carte de l'abonnement. Une facture à part (pas une ligne de l'abonnement) : elle a son reçu, se lit dans le portail, et ses
// métadonnées disent ce qu'elle donne (usage=clone-credits, credits, genre). Les crédits arrivent au paiement, une seule fois
// par facture (l'instance garde la clé), qu'il soit vu ici ou par l'événement invoice.paid.

import type { Devise } from "../../commun/offres";
import type { Env } from "../env";
import { PanneStripe, stripe } from "./stripe";

export type Genre = "achat" | "usage";

export interface Facturation {
  client: string;
  moyen: string | null;
  montant: number;
  devise: Devise;
  credits: number;
  genre: Genre;
  titulaire: string;
  /** Une clé propre à ce geste (idempotence de chaque appel). */
  cle: string;
}

/**
 * Une panne de Stripe dont on sait que rien n'a été prélevé (avant le paiement, ou la facture relue ouverte puis annulée) :
 * un nouvel essai peut prendre une autre clé sans risque de payer deux fois.
 */
export class PanneSansPrelevement extends PanneStripe {}

/** Le paiement a été refusé par la banque (carte refusée, fonds insuffisants) : rien n'est donné, la facture est annulée. */
export class PaiementRefuse extends Error {
  constructor() {
    super("paiement refusé");
  }
}

/**
 * Facturer et prélever tout de suite. Rend l'identifiant de la facture payée. Un refus de la carte annule la facture
 * (PaiementRefuse). Une panne avant le paiement, ou au paiement quand la facture relue n'est pas payée (elle est alors
 * annulée), lève PanneSansPrelevement ; une panne dont l'issue reste inconnue lève PanneStripe (la facture, payée, sera
 * comptée par son événement).
 *
 * Chaque appel a sa clé : celle du geste, puis la carte et le montant. Stripe refuse une clé déjà vue avec d'autres
 * paramètres ; une autre carte ou un autre montant font donc un autre essai, et le même geste rejoué retombe sur le même.
 */
export async function facturer(env: Env, f: Facturation): Promise<string> {
  const k = `${f.cle}-${f.moyen ?? "defaut"}-${f.montant}${f.devise}`;
  const description = f.genre === "achat" ? `${f.credits} crédits` : `${f.credits} crédits à l'usage`;
  const meta = { "metadata[usage]": "clone-credits", "metadata[titulaire]": f.titulaire, "metadata[credits]": f.credits, "metadata[genre]": f.genre };
  const annuler = (id: string) => stripe(env, "POST", `/v1/invoices/${encodeURIComponent(id)}/void`, {}, `${k}-annule`).catch(() => undefined);
  let facture: { id: string } | null = null;
  let finale: { status?: string };
  try {
    facture = await stripe<{ id: string }>(
      env,
      "POST",
      "/v1/invoices",
      { customer: f.client, currency: f.devise, collection_method: "charge_automatically", auto_advance: false, pending_invoice_items_behavior: "exclude", description, ...meta },
      `${k}-facture`,
    );
    await stripe(env, "POST", "/v1/invoiceitems", { customer: f.client, invoice: facture.id, amount: f.montant, currency: f.devise, description, ...meta }, `${k}-ligne`);
    finale = await stripe<{ status?: string }>(env, "POST", `/v1/invoices/${encodeURIComponent(facture.id)}/finalize`, { auto_advance: false }, `${k}-finale`);
  } catch (e) {
    // Rien n'est prélevé avant le paiement : la facture commencée part, et un autre essai prendra une autre clé.
    if (e instanceof PanneStripe) {
      if (facture) await annuler(facture.id);
      throw new PanneSansPrelevement(e.statut, e.code);
    }
    throw e;
  }
  // Un solde en faveur du client chez Stripe : la facture est déjà payée à la finalisation.
  if (finale.status === "paid") return facture.id;
  try {
    const p = await stripe<{ status: string }>(env, "POST", `/v1/invoices/${encodeURIComponent(facture.id)}/pay`, f.moyen ? { payment_method: f.moyen } : {}, `${k}-paie`);
    if (p.status !== "paid") throw new PaiementRefuse();
  } catch (e) {
    // La carte refusée (402) : la facture est annulée, rien ne reste à payer.
    if (e instanceof PaiementRefuse || (e instanceof PanneStripe && e.statut === 402)) {
      await annuler(facture.id);
      throw new PaiementRefuse();
    }
    if (!(e instanceof PanneStripe)) throw e;
    // Sans réponse nette (Stripe garde même ses pannes sous la clé) : la facture relue dit ce qui s'est passé.
    const lue = await stripe<{ status?: string }>(env, "GET", `/v1/invoices/${encodeURIComponent(facture.id)}`).catch(() => null);
    if (lue?.status === "paid") return facture.id;
    if (lue?.status === "open" || lue?.status === "draft") {
      await annuler(facture.id);
      throw new PanneSansPrelevement(e.statut, e.code);
    }
    throw e;
  }
  return facture.id;
}
