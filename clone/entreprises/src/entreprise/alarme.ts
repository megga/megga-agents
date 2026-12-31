// L'alarme d'une entreprise (plan 26.E, « L'alarme, les tours en parallèle et le filet »). Elle lit les échéances dues et les mène :
// un regroupement fini ouvre un tour, un tour abandonné se reprend, un envoi en retard repart, la nuit purge.
//
// Quatre règles. Elle se réarme d'abord : un réveil de secours à l'entrée, celui de la prochaine échéance à la sortie. Chaque
// échéance est isolée : une erreur la repousse, et rien ne sort d'ici, sans quoi Cloudflare rejouerait tout. Les conversations
// avancent ensemble, dans une limite ; une conversation n'a qu'une échéance menée à la fois. Rien n'est tenu en mémoire seule.

import { envoyer, type Contexte } from "./envoi";
import { purgerInstance } from "./purges";
import { ouvrir, reprendre } from "./tour";

const MINUTE = 60_000;
const JOUR = 24 * 60 * MINUTE;
/** Si l'instance tombe pendant ce passage, l'alarme repasse au bout de ce temps. */
export const SECOURS_MS = MINUTE;
/** Les conversations menées ensemble. Une valeur de départ, à revoir à la mesure. */
export const EN_PARALLELE = 6;
/** Passé ce temps, plus rien ne se lance ; ce qui court finit. Le moteur coupe un passage à quinze minutes. */
export const PASSAGE_MS = 5 * MINUTE;
/** Une échéance en erreur revient après ce délai, doublé à chaque essai, une heure au plus. */
export const REPLI_MS = 30_000;
const REPLI_MAX_MS = 60 * MINUTE;
const LECTURE = 200;

interface Echeance extends Record<string, SqlStorageValue> {
  conversation: number;
  genre: string;
  quand: number;
  essais: number;
}

export class Alarme {
  #passage: Promise<void> | null = null;
  #sonnette: () => void = () => {};
  constructor(readonly x: Contexte) {}

  /** L'alarme. Livrée deux fois, la seconde suit la première : jamais deux passages ensemble. */
  passer(): Promise<void> {
    return (this.#passage ??= this.#passer().finally(() => (this.#passage = null)));
  }

  /** Une échéance vient de naître : le passage en cours, s'il y en a un, la relit. */
  sonner(): void {
    this.#sonnette();
  }

  /** L'alarme est-elle posée au plus tard à la prochaine échéance ? Sinon, la poser : toute requête rattrape une alarme perdue. */
  async veiller(): Promise<void> {
    try {
      const quand = this.#prochaine();
      if (quand === null) return;
      const posee = await this.x.m.ctx.storage.getAlarm();
      if (posee === null || posee > quand) await this.#poser(quand);
    } catch (e) {
      this.#noter("alarme-non-posee", e);
    }
  }

  #prochaine(): number | null {
    return this.x.m.prete() ? this.x.m.sql<Record<"MIN(quand)", number | null>>("SELECT MIN(quand) FROM echeances")[0]["MIN(quand)"] : null;
  }

  /** Un effacement a pu passer : une instance vidée ne garde pas d'alarme. */
  async #poser(quand: number): Promise<void> {
    if (this.x.m.prete()) await this.x.m.ctx.storage.setAlarm(quand);
  }

  #noter(quoi: string, e: unknown, plus: Record<string, string | number> = {}): void {
    // Le nom de l'erreur seul : son message peut citer une ligne de la base.
    console.log(JSON.stringify({ entreprises: quoi, erreur: e instanceof Error ? e.name : "inconnue", ...plus }));
  }

  async #passer(): Promise<void> {
    try {
      if (!this.x.m.prete()) return;
      await this.#poser(this.x.horloge() + SECOURS_MS);
      await this.#mener();
      await this.#nuit();
      const quand = this.#prochaine();
      if (quand !== null) await this.#poser(quand);
    } catch (e) {
      // Le réveil de secours est posé : le passage suivant reprend.
      this.#noter("alarme-en-panne", e);
    }
  }

  /** Lancer ce qui est dû, et relire à chaque conversation finie et à chaque échéance qui arrive à terme. */
  async #mener(): Promise<void> {
    const { m, horloge } = this.x;
    const debut = horloge();
    const enCours = new Map<number, Promise<void>>();
    for (;;) {
      const sonnee = new Promise<void>((r) => (this.#sonnette = r));
      const maintenant = horloge();
      if (m.prete() && maintenant - debut < PASSAGE_MS)
        for (const e of m.sql<Echeance>("SELECT conversation, genre, quand, depuis, essais FROM echeances WHERE quand <= ? ORDER BY quand LIMIT ?", maintenant, LECTURE)) {
          if (enCours.size >= EN_PARALLELE) break;
          if (e.genre === "nuit" || enCours.has(e.conversation)) continue;
          enCours.set(e.conversation, this.#isoler(e).finally(() => enCours.delete(e.conversation)));
        }
      // Plus rien ne court : ce qui vient plus tard est le travail du prochain réveil.
      if (!enCours.size) return;
      let minuteur: ReturnType<typeof setTimeout> | undefined;
      const prochaine = m.prete() ? m.sql<Record<"MIN(quand)", number | null>>("SELECT MIN(quand) FROM echeances WHERE quand > ?", maintenant)[0]["MIN(quand)"] : null;
      const terme = new Promise<void>((r) => {
        if (prochaine !== null) minuteur = setTimeout(r, Math.min(prochaine - maintenant, MINUTE));
      });
      await Promise.race([...enCours.values(), sonnee, terme]);
      clearTimeout(minuteur);
    }
  }

  async #isoler(e: Echeance): Promise<void> {
    try {
      if (e.genre === "tour") await ouvrir(this.x, e.conversation);
      else if (e.genre === "reprise") await reprendre(this.x, e.conversation);
      else if (e.genre === "envoi") await envoyer(this.x, e.conversation);
      else throw new Error("genre inconnu");
      // Menée, et pourtant là, inchangée : la relire aussitôt tournerait à vide.
      const reste = this.x.m.prete() ? this.x.m.sql<{ quand: number }>("SELECT quand FROM echeances WHERE conversation = ? AND genre = ?", e.conversation, e.genre)[0] : undefined;
      if (reste?.quand === e.quand) this.#repousser(e);
    } catch (erreur) {
      this.#noter("echeance-en-panne", erreur, { genre: e.genre, essais: e.essais + 1 });
      this.#repousser(e);
    }
  }

  /** Repoussée seulement si elle est encore due : un message arrivé depuis a pu la reposer. */
  #repousser(e: Echeance): void {
    try {
      if (!this.x.m.prete()) return;
      const maintenant = this.x.horloge();
      this.x.m.sql(
        "UPDATE echeances SET quand = ?, essais = essais + 1 WHERE conversation = ? AND genre = ? AND quand <= ?",
        maintenant + Math.min(REPLI_MS * 2 ** Math.min(e.essais, 20), REPLI_MAX_MS), e.conversation, e.genre, maintenant,
      );
    } catch (erreur) {
      this.#noter("echeance-non-repoussee", erreur, { genre: e.genre });
    }
  }

  /** La purge, en dernier et une fois par jour, sur les durées de l'entreprise. */
  async #nuit(): Promise<void> {
    const { m } = this.x;
    if (!m.prete()) return;
    const maintenant = this.x.horloge();
    const e = m.sql<Echeance>("SELECT conversation, genre, quand, depuis, essais FROM echeances WHERE quand <= ? ORDER BY quand LIMIT ?", maintenant, -1).find((l) => l.genre === "nuit");
    if (!e) return;
    try {
      const { durees } = await m.config();
      // La nuit suivante d'abord : une purge qui fait tomber l'instance ne repart pas en boucle.
      m.sql("UPDATE echeances SET quand = ?, essais = 0 WHERE conversation = ? AND genre = ?", maintenant + JOUR, e.conversation, e.genre);
      const bilan = purgerInstance(m.ctx.storage, maintenant, durees.conversations_jours * JOUR);
      const lignes = Object.values(bilan.lignes).reduce((a, b) => a + b, 0);
      if (lignes || bilan.pannes.length) console.log(JSON.stringify({ entreprises: "nuit", lignes, pannes: bilan.pannes.length }));
    } catch (erreur) {
      this.#noter("echeance-en-panne", erreur, { genre: e.genre, essais: e.essais + 1 });
      this.#repousser(e);
    }
  }
}
