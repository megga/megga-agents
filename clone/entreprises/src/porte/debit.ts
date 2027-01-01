// Le débit et le compte des refus (plan 26.E, section 5, « La porte publique »).
//
// Avant le routage, seuls les refus comptent. Le système de chaque entreprise est un Worker, et tous les Workers d'une autre
// zone arrivent avec la même adresse : une limite par adresse qui compterait chaque appel fermerait la porte à toutes les
// entreprises d'un coup. L'appelant que Cloudflare dit en dépassement est gardé en mémoire le temps de la période. Après le
// routage, une seconde limite compte par entreprise et par portée. Les espaces de compte 2001 à 2003 sont réservés à ce Worker.
//
// Une adresse n'est jamais gardée : seule son empreinte sert de clé.

import { adresseClient, cleAdresse } from "../../../src/porte/debit";
import { hmac } from "../../../src/titulaire/chiffrement";
import type { Env } from "../env";

/** La période des limites de wrangler.jsonc. */
export const PERIODE_MS = 60_000;
/** Les appelants en dépassement gardés au plus : au-delà, le plus ancien sort, et ses refus se recomptent chez Cloudflare. */
export const DEPASSEMENTS_MAX = 1_000;
/** Un lot de refus s'écrit au plus toutes les dix secondes, par isolat. */
export const LOT_MS = 10_000;

/**
 * L'adresse de toute requête envoyée par un Worker vers une autre zone, la même pour tous
 * (developers.cloudflare.com/fundamentals/reference/http-headers/, « CF-Connecting-IP in Worker subrequests »).
 */
const ADRESSE_DES_WORKERS = "2a06:98c0:3600::103";

/** Les motifs d'un refus de la porte. Aucun ne nomme une entreprise. */
export const MOTIFS = ["appelant_en_depassement", "corps_trop_grand", "cle_forme", "cle_inconnue", "cle_hors_portee", "entreprise_fermee", "debit_entreprise", "admin_cle", "admin_debit"] as const;
export type Motif = (typeof MOTIFS)[number];

/**
 * L'appelant : son adresse (une IPv6 au /64). Pour la seule adresse des Workers, la zone appelante s'y ajoute. Pour toute autre
 * adresse, cf-worker est ignoré : un client le changerait à chaque requête pour repartir de zéro. null sans adresse.
 */
export async function cleAppelant(env: Env, r: Request): Promise<string | null> {
  const adresse = adresseClient(r);
  if (!adresse) return null;
  const appelant = adresse.toLowerCase() === ADRESSE_DES_WORKERS ? `${ADRESSE_DES_WORKERS}|${(r.headers.get("cf-worker") ?? "").toLowerCase()}` : cleAdresse(adresse);
  return hmac(env.CLE_EMPREINTES_ENTREPRISES, `refus:${appelant}`);
}

/** L'administration, par adresse, comme les routes de MEGGA chez les titulaires : chaque appel compte. */
export async function debitAdmin(env: Env, r: Request): Promise<"passe" | "trop" | "sans-adresse"> {
  const adresse = adresseClient(r);
  if (!adresse) return env.MODE === "essai" ? "passe" : "sans-adresse";
  return (await env.DEBIT_ADMIN.limit({ key: await hmac(env.CLE_EMPREINTES_ENTREPRISES, `admin:${cleAdresse(adresse)}`) })).success ? "passe" : "trop";
}

/** Par entreprise et par portée de clé : une portée n'épuise pas les autres. */
export async function debitEntreprise(env: Env, entreprise: string, portee: string): Promise<boolean> {
  return (await env.DEBIT_ENTREPRISE.limit({ key: await hmac(env.CLE_EMPREINTES_ENTREPRISES, `entreprise:${entreprise}:${portee}`) })).success;
}

/** Les appelants en dépassement, le temps d'une période. */
export class Depassements {
  readonly #jusqua = new Map<string, number>();

  get taille(): number {
    return this.#jusqua.size;
  }

  tient(appelant: string, maintenant: number): boolean {
    const fin = this.#jusqua.get(appelant);
    if (fin === undefined) return false;
    if (fin > maintenant) return true;
    this.#jusqua.delete(appelant);
    return false;
  }

  /** Compter un refus : c'est le seul moment où la limite est appelée. */
  async compter(env: Env, appelant: string, horloge: () => number): Promise<void> {
    if ((await env.DEBIT_REFUS.limit({ key: appelant })).success) return;
    // Reposé en dernier : la table sort toujours le plus ancien.
    this.#jusqua.delete(appelant);
    if (this.#jusqua.size >= DEPASSEMENTS_MAX) this.#jusqua.delete(this.#jusqua.keys().next().value as string);
    this.#jusqua.set(appelant, horloge() + PERIODE_MS);
  }
}

/** Les refus comptés en mémoire, écrits par lots dans `refus_porte`. Un Worker qui s'arrête perd son dernier lot. */
export class CompteDesRefus {
  #lot = new Map<string, { jour: number; motif: Motif; n: number }>();
  #ecrit_le = -Infinity;

  #ajouter(jour: number, motif: Motif, n: number): void {
    const cle = `${jour}:${motif}`;
    const l = this.#lot.get(cle);
    if (l) l.n += n;
    else this.#lot.set(cle, { jour, motif, n });
  }

  noter(env: Env, ctx: Pick<ExecutionContext, "waitUntil">, motif: Motif, maintenant: number): void {
    this.#ajouter(maintenant - (maintenant % 86_400_000), motif, 1);
    if (maintenant - this.#ecrit_le < LOT_MS) return;
    this.#ecrit_le = maintenant;
    ctx.waitUntil(this.#ecrire(env));
  }

  async #ecrire(env: Env): Promise<void> {
    const lot = [...this.#lot.values()];
    this.#lot = new Map();
    try {
      await env.ROUTAGE.batch(
        lot.map((l) => env.ROUTAGE.prepare("INSERT INTO refus_porte (jour, motif, n) VALUES (?, ?, ?) ON CONFLICT (jour, motif) DO UPDATE SET n = n + excluded.n").bind(l.jour, l.motif, l.n)),
      );
    } catch {
      for (const l of lot) this.#ajouter(l.jour, l.motif, l.n);
      console.log(JSON.stringify({ porte: "refus-non-ecrits", lignes: lot.length }));
    }
  }
}
