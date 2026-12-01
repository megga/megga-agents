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

/** Le paiement a été refusé par la banque (carte refusée, fonds insuffisants) : rien n'est donné, la facture est annulée. */
export class PaiementRefuse extends Error {
  constructor() {
    super("paiement refusé");
  }
}

/**
 * Facturer et prélever tout de suite. Rend l'identifiant de la facture payée. Un refus de la carte annule la facture
 * (PaiementRefuse) ; une panne de Stripe lève PanneStripe (la facture, si elle existe, reste ouverte et sera relue par son
 * événement).
 */
export async function facturer(env: Env, f: Facturation): Promise<string> {
  const description = f.genre === "achat" ? `${f.credits} crédits` : `${f.credits} crédits à l'usage`;
  const meta = { "metadata[usage]": "clone-credits", "metadata[titulaire]": f.titulaire, "metadata[credits]": f.credits, "metadata[genre]": f.genre };
  const facture = await stripe<{ id: string }>(
    env,
    "POST",
    "/v1/invoices",
    { customer: f.client, currency: f.devise, collection_method: "charge_automatically", auto_advance: false, pending_invoice_items_behavior: "exclude", description, ...meta },
    `${f.cle}-facture`,
  );
  await stripe(env, "POST", "/v1/invoiceitems", { customer: f.client, invoice: facture.id, amount: f.montant, currency: f.devise, description, ...meta }, `${f.cle}-ligne`);
  const finale = await stripe<{ status?: string }>(env, "POST", `/v1/invoices/${encodeURIComponent(facture.id)}/finalize`, { auto_advance: false }, `${f.cle}-finale`);
  // Un solde en faveur du client chez Stripe : la facture est déjà payée à la finalisation.
  if (finale.status === "paid") return facture.id;
  try {
    const p = await stripe<{ status: string }>(env, "POST", `/v1/invoices/${encodeURIComponent(facture.id)}/pay`, f.moyen ? { payment_method: f.moyen } : {}, `${f.cle}-paie`);
    if (p.status !== "paid") throw new PaiementRefuse();
  } catch (e) {
    // La carte refusée (402) : la facture est annulée, rien ne reste à payer.
    if (e instanceof PaiementRefuse || (e instanceof PanneStripe && e.statut === 402)) {
      await stripe(env, "POST", `/v1/invoices/${encodeURIComponent(facture.id)}/void`, {}, `${f.cle}-annule`).catch(() => undefined);
      throw new PaiementRefuse();
    }
    throw e;
  }
  return facture.id;
}
