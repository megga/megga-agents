"use client";

// Ce que partagent Forfait et crédits (Réglages) et l'avis de l'argent de la conversation (lot 3 de l'audit, 3.4 et 3.5) : les
// dates au fuseau du navigateur, la flèche des boutons qui ouvrent Stripe, ce que l'abonnement permet, l'envoi d'un geste du
// paiement, les nombres de crédits.

import { enteteCompte } from "@/components/clone/compte-onglet";
import { estAbonne, type Paiement } from "@/lib/clone-paiement";

export const rien = () => () => {};
const annee = (fuseau: string, ms: number) => new Intl.DateTimeFormat("fr-CH", { year: "numeric", timeZone: fuseau }).format(ms);
/**
 * Le fuseau du navigateur et l'année en cours, lus dans le navigateur seulement : le serveur rend les dates en UTC, sans
 * l'année (il ne lit pas l'heure), puis le navigateur les redit à son fuseau.
 */
export function lireFuseau(): string {
  const fuseau = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return `${fuseau}|${annee(fuseau, Date.now())}`;
}

/**
 * Un jour à la française, au fuseau donné : « 6 décembre », « 1er décembre », et l'année quand ce n'est pas l'année en cours
 * (« 16 novembre 2027 ») ; sans année en cours connue, jamais l'année.
 */
export function dateDuJour(ms: number, fuseau: string, anneeEnCours: string | null): string {
  const autre = anneeEnCours !== null && annee(fuseau, ms) !== anneeEnCours;
  const t = new Intl.DateTimeFormat("fr-CH", { day: "numeric", month: "long", ...(autre ? { year: "numeric" } : {}), timeZone: fuseau }).format(ms);
  // D'un seul tenant (l'espace insécable, comme les dates de la page Utilisation).
  return t.replace(/\s/g, " ").replace(/^1(?= )/, "1er");
}

export function Fleche() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className="-mr-0.5 size-3.5 flex-none">
      <path d="M8 16L16 8M9.5 8H16v6.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * Ce que l'abonnement permet ici : acheter (un abonné à jour), régler l'usage (un abonné), commencer maintenant (l'essai aux
 * crédits épuisés). Calculé au rendu, et sur l'abonnement relu avant d'ouvrir un geste qui fait payer.
 */
export function droits(p: Paiement) {
  const abonne = estAbonne(p) && !!p.offre && p.prixCredit !== null;
  return {
    peutAcheter: abonne && p.etat === "actif" && p.paquets.length > 0,
    peutUsage: abonne && p.plafonds.length > 0,
    essaiEpuise: p.etat === "essai" && !p.arret && p.attente === "essai",
  };
}

/** La réponse d'un geste : son statut (0 sans réponse) et son corps. */
export async function poster(geste: string, corps: unknown): Promise<{ statut: number; c: Record<string, unknown> }> {
  const r = await fetch(`/api/clone/paiement/${geste}`, { method: "POST", headers: { "content-type": "application/json", ...enteteCompte() }, body: JSON.stringify(corps) }).catch(() => null);
  return { statut: r?.status ?? 0, c: ((await r?.json().catch(() => null)) ?? {}) as Record<string, unknown> };
}

/** Un nombre de crédits, ses milliers séparés par une espace fine insécable (comme la page Utilisation). */
export const nombre = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
