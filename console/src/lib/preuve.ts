// L'authentification forte (décision de Thomas du 26.11.2026, docs/clone-agent/05, le plancher) : une clé d'accès, ou le code
// de la double authentification (celui de l'application ou un code de secours). Son heure est gardée dans la session de la
// console (champ forteLe, lib/auth.ts). La console la dit à la porte du clone (forte_le) quand elle demande une session pour
// valider une proposition : la porte exige qu'elle ait moins de 10 minutes pour un engagement au plancher.
// Sans dépendance au serveur : les essais et les écrans s'en servent aussi.

/** Au-delà, la console ne dit plus l'heure à la porte (la porte l'ignorerait aussi). */
export const FORTE_MAX_MS = 12 * 3600_000;

/** La fenêtre d'une preuve : au plancher (la porte), et pour changer une clé d'accès ou la double authentification (ici). */
export const PREUVE_MS = 10 * 60_000;

/** Une date lue de la session (Date, texte ISO, ou millisecondes), en millisecondes ; sinon undefined. */
export function enMs(v: unknown): number | undefined {
  if (v === null || v === undefined || v === "") return undefined;
  const t = v instanceof Date ? v.getTime() : typeof v === "number" ? v : typeof v === "string" ? (/^\d+$/.test(v) ? Number(v) : Date.parse(v)) : NaN;
  return Number.isFinite(t) ? t : undefined;
}

/** forte_le : l'heure de la dernière authentification forte, seulement si elle a moins de 12 heures et n'est pas dans le futur. */
export function forteLe(v: unknown, maintenant = Date.now()): number | undefined {
  const t = enMs(v);
  return t !== undefined && t <= maintenant && maintenant - t < FORTE_MAX_MS ? t : undefined;
}

/** Une preuve de moins de 10 minutes, jamais dans le futur. */
export function recente(v: unknown, maintenant = Date.now()): boolean {
  const t = enMs(v);
  return t !== undefined && t <= maintenant && maintenant - t < PREUVE_MS;
}

/** Le refus de la porte qui demande une authentification forte récente, au plancher (clone/src/titulaire/instance.ts). */
export const estRefusSansPreuve = (message: string) => /preuve d'identité attendue/.test(message);

/** Le code d'erreur de Better Auth quand un geste sur les facteurs forts attend une preuve récente (lib/auth.ts). */
export const PREUVE_ATTENDUE = "PREUVE_ATTENDUE";

/** Ce qu'un compte peut donner comme preuve : une clé d'accès, le code de sa double authentification. */
export type Facteurs = { cle: boolean; code: boolean };
