// Les comptes du site : un objet durable par adresse, par visiteur et par preuve, et un pour tout le site.
//
// Il en faut un, et pas la mémoire du Worker : un Worker a plusieurs instances, qui ne se voient pas, et chacune compterait de zéro. Une
// preuve à usage unique demande aussi que deux présentations arrivées ensemble se départagent quelque part. Les limites de débit de
// l'hébergeur comptent lieu par lieu, à peu près : elles ne tiennent ni l'un ni l'autre.

import { DurableObject } from "cloudflare:workers";

interface Fenetre {
  fin: number;
  n: Record<string, number>;
}

export class Compteur extends DurableObject {
  /** Compter un de plus sous chaque nom, jusqu'à `fin`. Si l'un est à son maximum, rien ne se compte, et la réponse est fausse. */
  async compter(maxima: Record<string, number>, maintenant: number, fin: number): Promise<boolean> {
    const { kv } = this.ctx.storage;
    const avant = kv.get<Fenetre>("fenetre");
    // Une instance du Worker dont l'horloge retarde compte dans la fenêtre en cours : elle ne la remet pas à zéro.
    const f = avant && maintenant < avant.fin ? avant : { fin, n: {} as Record<string, number> };
    if (Object.entries(maxima).some(([quoi, max]) => (f.n[quoi] ?? 0) >= max)) return false;
    for (const quoi of Object.keys(maxima)) f.n[quoi] = (f.n[quoi] ?? 0) + 1;
    kv.put("fenetre", f);
    if (f !== avant) await this.ctx.storage.setAlarm(f.fin);
    return true;
  }

  /** À la fin de la fenêtre, il ne reste rien de l'adresse, du visiteur ni de la preuve. */
  override async alarm(): Promise<void> {
    await this.ctx.storage.deleteAll();
  }
}
