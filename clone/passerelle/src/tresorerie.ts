// La trésorerie de la passerelle (docs/clone-agent/13, « La trésorerie ») : le coût de chaque appel, et un plafond de
// dépense par fournisseur et par jour. Au-delà, la passerelle échoue fermée : Claude plafonné, la tâche passe aux
// modèles maison ; les modèles maison plafonnés, la tâche attend.
//
// Les prix sont des réglages (dollars par million de jetons : entrée, sortie, lecture du cache), recalés sur les
// factures. Le coût se compte en millionièmes de dollar, en entiers.

import { DurableObject } from "cloudflare:workers";

export type Fournisseur = "anthropic" | "maison";

export interface EnvTresorerie {
  TRESORERIE: DurableObjectNamespace<Tresorerie>;
  /** Prix « entrée,sortie,cache » en dollars par million de jetons, par gamme de modèle. */
  PRIX_STANDARD: string;
  PRIX_DIFFICILE: string;
  PRIX_MAISON_PETIT: string;
  PRIX_MAISON_GRAND: string;
  /** Plafonds du jour, en dollars, par fournisseur. */
  PLAFOND_JOUR_ANTHROPIC: string;
  PLAFOND_JOUR_MAISON: string;
}

export interface Usage {
  entree: number;
  sortie: number;
  cache: number;
}

/** « 2,10,0.1 » : entrée, sortie, cache. Un prix illisible compte au plus cher, jamais à zéro. */
export function lirePrix(brut: string | undefined): [number, number, number] {
  const p = (brut ?? "").split(",").map((x) => Number(x.trim()));
  if (p.length !== 3 || p.some((x) => !Number.isFinite(x) || x < 0)) return [100, 100, 100];
  return p as [number, number, number];
}

/** Le coût d'un appel, en millionièmes de dollar : jetons fois dollars par million, soit des millionièmes. */
export function cout(prix: [number, number, number], u: Usage): number {
  return Math.ceil(u.entree * prix[0] + u.sortie * prix[1] + u.cache * prix[2]);
}

const jour = () => new Date().toISOString().slice(0, 10);

/** Une instance par fournisseur : la dépense du jour, comptée en série (un Durable Object ne se croise pas). */
export class Tresorerie extends DurableObject {
  async etat(plafondMicro: number): Promise<{ ouvert: boolean; depense: number }> {
    const d = await this.depense();
    return { ouvert: d < plafondMicro, depense: d };
  }

  async ajouter(micro: number): Promise<number> {
    const d = (await this.depense()) + Math.max(0, Math.round(micro));
    await this.ctx.storage.put({ jour: jour(), depense: d });
    return d;
  }

  private async depense(): Promise<number> {
    const [j, d] = [await this.ctx.storage.get<string>("jour"), await this.ctx.storage.get<number>("depense")];
    return j === jour() ? (d ?? 0) : 0;
  }
}

export const plafondMicro = (dollars: string | undefined): number => {
  const n = Number(dollars);
  // Un plafond illisible ferme le robinet : mieux vaut une tâche qui attend qu'une dépense sans borne.
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 1_000_000) : 0;
};

export const tresorerie = (env: EnvTresorerie, f: Fournisseur) => env.TRESORERIE.get(env.TRESORERIE.idFromName(f));
