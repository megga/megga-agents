// L'alarme d'une entreprise (plan 26.E, « L'alarme, les tours en parallèle et le filet »). Elle lit les échéances dues et les mène :
// un regroupement fini ouvre un tour, un tour abandonné se reprend, un envoi en retard repart, la nuit purge.
//
// Quatre règles. Elle se réarme d'abord : un réveil de secours à l'entrée, celui de la prochaine échéance à la sortie. Chaque
// échéance est isolée : une erreur la repousse, et rien ne sort d'ici, sans quoi Cloudflare rejouerait tout. Seul l'appel au modèle
// prend une place : ouvrir et envoyer n'en demandent pas, et un mot d'alerte ne fait donc la queue derrière aucune composition, pas
// même celle de sa conversation. Une conversation n'a qu'une de ces étapes à la fois. Rien n'est tenu en mémoire seule.

import { GARDE_VUS_MS } from "./enveloppe";
import { envoyer, type Contexte } from "./envoi";
import { nomDe, noter } from "./journal";
import { purgerAppelsVus, purgerInstance } from "./purges";
import { type Attente, dernierDe, ouvrir, reprendre } from "./tour";

const MINUTE = 60_000;
const JOUR = 24 * 60 * MINUTE;
/** Si l'instance tombe pendant ce passage, l'alarme repasse au bout de ce temps. */
export const SECOURS_MS = MINUTE;
/** Les compositions menées ensemble. Une valeur de départ, à revoir à la mesure. */
export const EN_PARALLELE = 6;
/** Les ouvertures et les envois menés ensemble : du chiffrement et la base, jamais un modèle. */
export const ETAPES = 20;
/** Passé ce temps, plus aucune composition ne se lance ; ce qui court finit. Le moteur coupe un passage à quinze minutes. */
export const PASSAGE_MS = 5 * MINUTE;
/** Une échéance en erreur revient après ce délai, doublé à chaque essai, une heure au plus. */
export const REPLI_MS = 30_000;
const REPLI_MAX_MS = 60 * MINUTE;
const TOUTES = -1;

interface Echeance extends Record<string, SqlStorageValue> {
  conversation: number;
  genre: string;
  quand: number;
  essais: number;
}

/** Une place prise pour composer. Sans `fin`, l'ouverture qui l'a prise n'a pas encore rendu sa composition. */
interface Composition {
  conversation: number;
  fin?: Promise<void>;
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
      await this.#noter("alarme-non-posee", e);
    }
  }

  #prochaine(): number | null {
    return this.x.m.prete() ? this.x.m.sql<Record<"MIN(quand)", number | null>>("SELECT MIN(quand) FROM echeances")[0]["MIN(quand)"] : null;
  }

  /** Un effacement a pu passer : une instance vidée ne garde pas d'alarme. */
  async #poser(quand: number): Promise<void> {
    if (this.x.m.prete()) await this.x.m.ctx.storage.setAlarm(quand);
  }

  #noter(quoi: string, e: unknown, plus: Record<string, string | number> = {}): Promise<void> {
    return noter(this.x, quoi, { erreur: nomDe(e), ...plus });
  }

  async #passer(): Promise<void> {
    try {
      if (!this.x.m.prete()) return;
      await this.#poser(this.x.horloge() + SECOURS_MS);
      await this.#mener();
      await this.#nuit();
      await this.#oublierVus();
      const quand = this.#prochaine();
      if (quand !== null) await this.#poser(quand);
    } catch (e) {
      // Le réveil de secours est posé : le passage suivant reprend.
      await this.#noter("alarme-en-panne", e);
    }
  }

  /** Lancer ce qui est dû, et relire à chaque étape ou composition finie et à chaque échéance qui arrive à terme. */
  async #mener(): Promise<void> {
    const { m, horloge } = this.x;
    const debut = horloge();
    const etapes = new Map<number, Promise<unknown>>();
    const compositions = new Set<Composition>();
    // Ce qui attend une place ou la fin de son tour, et le dernier message connu quand il a été jugé : le rejuger avant ne changerait
    // rien. Un message arrivé depuis le fait toujours rejuger, même quand il ne déplace plus l'échéance.
    const attentes = new Map<number, { dernier: number; quoi: Attente }>();
    const ouvert = () => horloge() - debut < PASSAGE_MS;
    const libres = () => (ouvert() ? EN_PARALLELE - compositions.size : 0);
    const vivante = (conversation: number) => [...compositions].some((c) => c.conversation === conversation);

    const composer = (e: Echeance, c: Composition, faire: () => Promise<void>) => {
      c.fin = this.#isoler(e, faire).finally(() => compositions.delete(c));
    };
    const ouvrirTour = async (e: Echeance): Promise<boolean> => {
      let place: Composition | undefined;
      const prendre = () => {
        if (!place && libres() > 0) compositions.add((place = { conversation: e.conversation }));
        return place !== undefined;
      };
      // Lu avant d'ouvrir : un message arrivé pendant l'ouverture la fait recommencer.
      const dernier = dernierDe(m, e.conversation);
      let suite: Awaited<ReturnType<typeof ouvrir>> = null;
      try {
        suite = await ouvrir(this.x, e.conversation, { vivante: () => vivante(e.conversation), prendre });
      } finally {
        if (place && typeof suite !== "function") compositions.delete(place);
      }
      if (typeof suite === "string") attentes.set(e.conversation, { dernier, quoi: suite });
      if (typeof suite === "function") composer(e, place!, suite);
      return typeof suite === "string";
    };

    for (;;) {
      const sonnee = new Promise<void>((r) => (this.#sonnette = r));
      const maintenant = horloge();
      // Passé le temps des compositions, un mot d'alerte s'ouvre encore tant que l'une d'elles court.
      if (m.prete() && (ouvert() || compositions.size)) {
        let places = libres();
        for (const e of m.sql<Echeance>("SELECT conversation, genre, quand, depuis, essais FROM echeances WHERE quand <= ? ORDER BY quand LIMIT ?", maintenant, TOUTES)) {
          if (etapes.size >= ETAPES) break;
          if (e.genre === "nuit" || etapes.has(e.conversation)) continue;
          if (e.genre === "reprise") {
            // Un tour encore vivant ici n'est pas perdu.
            if (places <= 0 || vivante(e.conversation)) continue;
            places--;
            const place = { conversation: e.conversation };
            compositions.add(place);
            composer(e, place, () => reprendre(this.x, e.conversation));
            continue;
          }
          const attente = attentes.get(e.conversation);
          if (e.genre === "tour" && attente?.dernier === dernierDe(m, e.conversation) && (attente.quoi === "tour" ? vivante(e.conversation) : places-- <= 0)) continue;
          const faire = () => (e.genre === "tour" ? ouvrirTour(e) : this.#envoyer(e));
          etapes.set(e.conversation, this.#isoler(e, faire).finally(() => etapes.delete(e.conversation)));
        }
      }
      // Plus rien ne court : ce qui vient plus tard est le travail du prochain réveil.
      if (!etapes.size && !compositions.size) return;
      let minuteur: ReturnType<typeof setTimeout> | undefined;
      const prochaine = m.prete() ? m.sql<Record<"MIN(quand)", number | null>>("SELECT MIN(quand) FROM echeances WHERE quand > ?", maintenant)[0]["MIN(quand)"] : null;
      const terme = new Promise<void>((r) => {
        if (prochaine !== null) minuteur = setTimeout(r, Math.min(prochaine - maintenant, MINUTE));
      });
      await Promise.race([...etapes.values(), ...[...compositions].flatMap((c) => c.fin ?? []), sonnee, terme]);
      clearTimeout(minuteur);
    }
  }

  async #envoyer(e: Echeance): Promise<void> {
    if (e.genre !== "envoi") throw new Error("genre inconnu");
    await envoyer(this.x, e.conversation);
  }

  /** `faire` rend vrai quand l'échéance reste à dessein : elle attend une place, ou la fin de son tour. */
  async #isoler(e: Echeance, faire: () => Promise<boolean | void>): Promise<void> {
    try {
      if (await faire()) return;
      // Menée, et pourtant là, inchangée : la relire aussitôt tournerait à vide.
      const reste = this.x.m.prete() ? this.x.m.sql<{ quand: number }>("SELECT quand FROM echeances WHERE conversation = ? AND genre = ?", e.conversation, e.genre)[0] : undefined;
      if (reste?.quand === e.quand) await this.#repousser(e);
    } catch (erreur) {
      await this.#noter("echeance-en-panne", erreur, { genre: e.genre, essais: e.essais + 1 });
      await this.#repousser(e);
    }
  }

  /** Repoussée seulement si elle est encore due : un message arrivé depuis a pu la reposer. */
  async #repousser(e: Echeance): Promise<void> {
    try {
      if (!this.x.m.prete()) return;
      const maintenant = this.x.horloge();
      this.x.m.sql(
        "UPDATE echeances SET quand = ?, essais = essais + 1 WHERE conversation = ? AND genre = ? AND quand <= ?",
        maintenant + Math.min(REPLI_MS * 2 ** Math.min(e.essais, 20), REPLI_MAX_MS), e.conversation, e.genre, maintenant,
      );
    } catch (erreur) {
      await this.#noter("echeance-non-repoussee", erreur, { genre: e.genre });
    }
  }

  /** Les appels signés déjà vus qu'aucune enveloppe ne pourrait plus rejouer : à chaque passage, la table prend une ligne par appel. */
  async #oublierVus(): Promise<void> {
    const { m, horloge } = this.x;
    if (!m.prete()) return;
    for (const purge of purgerAppelsVus(m.ctx.storage, horloge(), GARDE_VUS_MS).pannes) await noter(this.x, "purge-en-panne", { purge });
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
      for (const purge of bilan.pannes) await noter(this.x, "purge-en-panne", { purge });
      if (lignes || bilan.pannes.length) await noter(this.x, "nuit", { lignes, pannes: bilan.pannes.length });
    } catch (erreur) {
      await this.#noter("echeance-en-panne", erreur, { genre: e.genre, essais: e.essais + 1 });
      await this.#repousser(e);
    }
  }
}
