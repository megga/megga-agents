// Lire un événement de Stripe (docs/clone-agent/22) : à quel titulaire il s'adresse, quand il est né, et ce qu'il fait à son
// offre (commun/offres.ts, Facturation). La règle : on ne monte qu'après un paiement ; on descend tout de suite, dès qu'un
// paiement est refusé ou qu'un abonnement finit. Le client paie toujours avant que MEGGA ne paie.
//
// Où Stripe met les métadonnées :
//  - une session de paiement (checkout.session.*) et un abonnement (customer.subscription.*) : `metadata` ;
//  - une facture (invoice.*) : celles de l'abonnement sont recopiées dans `parent.subscription_details.metadata` (API
//    récentes) ou `subscription_details.metadata` (API de 2022 à 2024), et sur ses lignes ; `metadata` de la facture elle-même
//    est vide pour un renouvellement. Sans elles, le titulaire se retrouve par son client Stripe (l'annuaire le garde au
//    premier paiement).

import { estOffre, type Facturation } from "../../commun/offres";

export interface Lu {
  /** L'identifiant de l'événement : une relivraison ne fait rien de plus. */
  id: string;
  /** Sa naissance chez Stripe, en millisecondes : un événement plus ancien que le dernier appliqué ne change plus l'offre. */
  quand: number;
  titulaire?: string;
  client?: string;
  geste: Facturation | null;
}

type Objet = Record<string, unknown>;
const objet = (v: unknown): Objet => (v && typeof v === "object" && !Array.isArray(v) ? (v as Objet) : {});
const chaines = (v: unknown): Record<string, string> =>
  Object.fromEntries(Object.entries(objet(v)).filter((e): e is [string, string] => typeof e[1] === "string"));

/** Les métadonnées d'un objet de Stripe, où qu'elles soient ; les siennes passent en dernier, donc devant les autres. */
export function metadonnees(o: Objet): Record<string, string> {
  const ligne = (objet(o.lines).data as unknown[] | undefined)?.[0];
  return {
    ...chaines(objet(ligne).metadata),
    ...chaines(objet(objet(o.parent).subscription_details).metadata),
    ...chaines(objet(o.subscription_details).metadata),
    ...chaines(o.metadata),
  };
}

/** Une facture d'abonnement (et non d'une recharge ou d'un autre produit) : elle porte une offre, ou un abonnement. */
const dAbonnement = (o: Objet, meta: Record<string, string>) =>
  estOffre(meta.offre) || typeof o.subscription === "string" || !!objet(objet(o.parent).subscription_details).subscription;

export function lire(evt: Objet): Lu | null {
  if (typeof evt.id !== "string" || !evt.id || typeof evt.type !== "string") return null;
  const o = objet(objet(evt.data).object);
  const meta = metadonnees(o);
  const recharge = meta.recharge === "1";
  // Une tranche de dépassement (commun/offres.ts, TRANCHE), prélevée d'avance par la console.
  const tranche = meta.tranche === "1";
  const offre = estOffre(meta.offre) ? meta.offre : null;
  const cree = Number(evt.created);
  let geste: Facturation | null = null;
  switch (evt.type) {
    case "checkout.session.completed":
      // Un paiement qui n'est pas encore passé (prélèvement SEPA, virement) arrivera par invoice.paid.
      if (o.payment_status === "unpaid") break;
      geste = recharge ? { genre: "recharge" } : offre ? { genre: "payee", offre } : null;
      break;
    case "invoice.paid":
      // Une facture à zéro n'achète rien (un brouillon resté vide).
      if (tranche) {
        const montant = Number(o.amount_paid) / 100;
        geste = Number.isFinite(montant) && montant > 0 ? { genre: "tranche", montant } : null;
      } else if (recharge) geste = o.amount_paid === 0 ? null : { genre: "recharge" };
      else if (offre) geste = { genre: "payee", offre };
      break;
    case "invoice.payment_failed":
      // Une recharge refusée n'a rien donné : rien à reprendre. Un mois d'abonnement refusé suspend l'offre.
      if (tranche) geste = { genre: "tranche_refusee" };
      else if (!recharge && dAbonnement(o, meta)) geste = { genre: "impaye" };
      break;
    case "customer.subscription.updated":
      if (o.status === "past_due" || o.status === "unpaid") geste = { genre: "impaye" };
      else if (o.status === "canceled" || o.status === "incomplete_expired") geste = { genre: "fin" };
      else if ((o.status === "active" || o.status === "trialing") && offre) geste = { genre: "changee", offre };
      break;
    case "customer.subscription.deleted":
      geste = { genre: "fin" };
      break;
  }
  return {
    id: evt.id,
    quand: Number.isFinite(cree) && cree > 0 ? cree * 1000 : Date.now(),
    ...(meta.titulaire ? { titulaire: meta.titulaire.slice(0, 64) } : {}),
    ...(typeof o.customer === "string" ? { client: o.customer.slice(0, 64) } : {}),
    geste,
  };
}
