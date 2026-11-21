// Les offres et les crédits (docs/clone-agent/10-tarifs.md, 11-offre-locale.md).
//
// Un crédit, c'est environ 2 centimes de coût pour MEGGA. Une tâche vaut 1 crédit, une tâche difficile 5. Le tri des
// mails ne coûte pas de crédit mais a son propre plafond par offre.

export type Offre = "free" | "plus" | "pro" | "ultra" | "local";

export interface DefOffre {
  credits: number;
  mailsTries: number;
  tachesSimultanees: number;
}

export const OFFRES: Record<Offre, DefOffre> = {
  free: { credits: 25, mailsTries: 300, tachesSimultanees: 1 },
  plus: { credits: 400, mailsTries: 2000, tachesSimultanees: 1 },
  pro: { credits: 2000, mailsTries: 6000, tachesSimultanees: 3 },
  ultra: { credits: 4500, mailsTries: 10000, tachesSimultanees: 10 },
  // Local : le renfort cloud, compté au coût réel ; ce que fait la machine ne compte pas.
  local: { credits: 75, mailsTries: Number.MAX_SAFE_INTEGER, tachesSimultanees: 1 },
};

export const POIDS = { tache: 1, difficile: 5 } as const;

/** Une recharge achetée : 100 crédits. */
export const RECHARGE = 100;

export function estOffre(v: unknown): v is Offre {
  return typeof v === "string" && v in OFFRES;
}
