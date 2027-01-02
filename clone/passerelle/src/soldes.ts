// Le solde estimé d'un fournisseur (Google) : le fournisseur n'en rend aucun, il se calcule. Les recharges saisies par
// l'équipe, moins la dépense que la trésorerie a comptée depuis la première. Des fonctions pures : ni clé, ni appel
// extérieur, rien du stockage. La trésorerie (tresorerie.ts) les range et les lit.

import type { SoldeEstime } from "../../commun/modele";

/** Une recharge saisie : son montant en dollars, le jour où elle a été faite, et quand elle a été saisie. */
export interface Recharge {
  montant: number;
  date: string;
  saisi_le: string;
}

/** Les recharges gardées, et le plus gros montant d'une seule (de quoi garder les sommes en entiers exacts). */
export const RECHARGES_MAX = 200;
export const MONTANT_MAX = 10_000_000;
/** Le plus petit montant d'une recharge : le centime, comme la console. */
export const MONTANT_MIN = 0.01;
/** Combien de jours de dépense l'historique garde, le jour courant compris. */
export const JOURS_GARDES = 400;

const JOUR = /^\d{4}-\d{2}-\d{2}$/;
const MICRO = 1_000_000;
const JOUR_MS = 86_400_000;

/** Le jour qui précède `jour` de `n` jours. */
const jourAvant = (jour: string, n: number): string => new Date(Date.parse(`${jour}T00:00:00Z`) - n * JOUR_MS).toISOString().slice(0, 10);

/** Un vrai jour du calendrier, AAAA-MM-JJ (le 30 février n'en est pas un). */
export function estUnJour(v: unknown): v is string {
  if (typeof v !== "string" || !JOUR.test(v)) return false;
  const t = Date.parse(`${v}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === v;
}

/** L'historique tel que rangé : jour → millionièmes de dollar. Tout ce qui n'est pas un jour avec un nombre fini est écarté. */
export function lireHistorique(brut: unknown): Record<string, number> {
  const h: Record<string, number> = {};
  if (brut && typeof brut === "object" && !Array.isArray(brut))
    for (const [j, m] of Object.entries(brut)) if (estUnJour(j) && typeof m === "number" && Number.isFinite(m) && m >= 0) h[j] = m;
  return h;
}

/**
 * L'historique avec la dépense du jour, ou null quand il n'y a rien à écrire. La dépense du jour ne fait que croître : la
 * valeur du jour est le total du compte, jamais une somme, et jamais une valeur plus basse que celle déjà notée. Les jours de
 * plus de JOURS_GARDES jours partent, mais leur dépense se reporte sur le premier jour gardé : les recharges, elles, restent, et
 * le solde estimé ne remonte pas quand la dépense ancienne s'efface.
 */
export function noterJour(brut: unknown, jour: string, depense: number): Record<string, number> | null {
  const h = lireHistorique(brut);
  if (!(depense > 0) || !Number.isFinite(depense) || (h[jour] ?? 0) >= depense) return null;
  h[jour] = depense;
  const limite = jourAvant(jour, JOURS_GARDES - 1);
  let parti = 0;
  for (const j of Object.keys(h))
    if (j < limite) {
      parti += h[j];
      delete h[j];
    }
  if (parti > 0) h[limite] = (h[limite] ?? 0) + parti;
  return h;
}

/** Les recharges telles que rangées : une entrée illisible est écartée. */
export function lireRecharges(brut: unknown): Recharge[] {
  if (!Array.isArray(brut)) return [];
  return brut.filter(
    (r): r is Recharge =>
      !!r && typeof r === "object" && typeof r.montant === "number" && Number.isFinite(r.montant) && r.montant > 0 && estUnJour(r.date) && typeof r.saisi_le === "string",
  );
}

/** Une saisie vérifiée : la recharge à ranger, ou le refus, en une ligne lisible. `jour` est aujourd'hui (UTC), `deja` le nombre gardé. */
export function verifierRecharge(saisie: { montant: unknown; date: unknown }, deja: number, jour: string, maintenant: string): { ok: true; recharge: Recharge } | { ok: false; erreur: string } {
  const { montant, date } = saisie;
  if (typeof montant !== "number" || !Number.isFinite(montant) || montant <= 0) return { ok: false, erreur: "montant : un nombre supérieur à 0" };
  if (montant < MONTANT_MIN) return { ok: false, erreur: "montant : 0,01 au moins" };
  if (montant > MONTANT_MAX) return { ok: false, erreur: "montant trop grand" };
  if (!estUnJour(date)) return { ok: false, erreur: "date : AAAA-MM-JJ attendu" };
  if (date > jour) return { ok: false, erreur: "date : pas dans le futur" };
  if (date < jourAvant(jour, JOURS_GARDES)) return { ok: false, erreur: `date : ${JOURS_GARDES} jours au plus` };
  if (deja >= RECHARGES_MAX) return { ok: false, erreur: `plus de ${RECHARGES_MAX} recharges` };
  return { ok: true, recharge: { montant, date, saisi_le: maintenant } };
}

/**
 * Le solde estimé : les recharges, moins la dépense des jours depuis la première recharge (le jour de la recharge et le jour
 * courant compris). `reference` : ce qui restait juste après la dernière recharge, la dépense d'avant son jour seule
 * retranchée, donc jamais moins que `restant`. Sans recharge, rien à estimer : null. Des dollars, au millionième près.
 */
export function estimer(recharges: Recharge[], historique: Record<string, number>, releve_le: string): SoldeEstime {
  const base = { id: "google", unite: "USD", estime: true, releve_le, recharges: recharges.length } as const;
  if (!recharges.length) return { ...base, restant: null, reference: null };
  const dates = recharges.map((r) => r.date).sort();
  const [premiere, derniere] = [dates[0], dates[dates.length - 1]];
  const rechargeMicro = recharges.reduce((s, r) => s + Math.round(r.montant * MICRO), 0);
  const depense = (de: string, avant = "9999-12-31") => Object.entries(historique).reduce((s, [j, m]) => (j >= de && j < avant ? s + m : s), 0);
  const restant = Math.max(0, rechargeMicro - depense(premiere));
  const reference = Math.max(restant, rechargeMicro - depense(premiere, derniere));
  return { ...base, restant: restant / MICRO, reference: reference / MICRO };
}
