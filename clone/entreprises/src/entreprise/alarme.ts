// L'alarme d'une entreprise (plan 26.E, « L'alarme, les tours en parallèle et le filet »). Elle lit les échéances dues et les mène :
// un regroupement fini ouvre un tour, un tour abandonné se reprend, un envoi en retard repart, la nuit ferme, purge et pousse les
// compteurs. Elle remet aussi les signaux (signaux.ts) et rend les mains que personne ne tient plus (main.ts) ; coupée, ni l'un ni l'autre.
//
// Quatre règles. Elle se réarme d'abord : un réveil de secours à l'entrée, celui de la prochaine échéance à la sortie. Chaque
// échéance est isolée : une erreur la repousse, et rien ne sort d'ici, sans quoi Cloudflare rejouerait tout. Seul l'appel au modèle
// prend une place : ouvrir et envoyer n'en demandent pas, et un mot d'alerte ne fait donc la queue derrière aucune composition, pas
// même celle de sa conversation. Une conversation n'a qu'une de ces étapes à la fois. Rien n'est tenu en mémoire seule. La remise des
// signaux court à côté, seule de sa sorte : un serveur lent ne fait attendre personne.

import { reveillerPersonne } from "../canaux/site";
import { REPLI_MAX_MS, REPLI_MS } from "./delai";
import { GARDE_VUS_MS } from "./enveloppe";
import { envoyer, existe, type Contexte } from "./envoi";
import { nomDe, noter } from "./journal";
import { fermerMuettes, reprendreMains } from "./main";
import { pousserMesures } from "./mesures";
import { purgerAppelsVus, purgerInstance } from "./purges";
import { prochainSignal, remettre, remettreTombee } from "./signaux";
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
export { REPLI_MS };
const TOUTES = -1;
/** Les échéances d'une conversation : effacée, elle n'en a plus. */
const DE_CONVERSATION = ["tour", "envoi", "reprise"];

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

/** La plus proche de ces heures, ou null. */
const premiere = (heures: (number | null)[]): number | null => heures.reduce((a, b) => (a === null || (b !== null && b < a) ? b : a), null);

export class Alarme {
  #passage: Promise<void> | null = null;
  #sonnette: () => void = () => {};
  /** Ce qui est resté dû malgré ce passage, chacun sa cause : il attend un peu, au lieu d'être relu aussitôt, et n'arrête pas l'autre. */
  #enPanne = { reprise: false, remise: false };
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
    const { m } = this.x;
    return m.prete() ? premiere([m.sql<Record<"MIN(quand)", number | null>>("SELECT MIN(quand) FROM echeances")[0]["MIN(quand)"], ...this.#aCote()]) : null;
  }

  /** Le prochain signal et la prochaine main à rendre : rien de tel tant que l'entreprise est coupée, la relance les retrouve. */
  #aCote(): (number | null)[] {
    const { m, horloge } = this.x;
    if (m.coupee()) return [];
    const plusTard = (quand: number | null, enPanne: boolean) => (quand !== null && enPanne ? Math.max(quand, horloge() + REPLI_MS) : quand);
    return [
      plusTard(prochainSignal(m), this.#enPanne.remise),
      plusTard(m.sql<Record<"MIN(reprise_le)", number | null>>("SELECT MIN(reprise_le) FROM conversations WHERE reprise_le IS NOT NULL")[0]["MIN(reprise_le)"], this.#enPanne.reprise),
    ];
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
      this.#enPanne = { reprise: false, remise: false };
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
    let remise: Promise<void> | null = null;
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
      if (!m.coupee()) {
        // Une main rendue ne change rien aux échéances : rien n'attend ici.
        const pannes = reprendreMains(m, maintenant);
        if (pannes && !this.#enPanne.reprise) await this.#noter("reprise-en-panne", null, { pannes });
        this.#enPanne.reprise ||= pannes > 0;
        if (!remise && !this.#enPanne.remise && ouvert() && (prochainSignal(m) ?? Infinity) <= maintenant) remise = this.#remettre(ouvert).finally(() => (remise = null));
      }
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
      if (!etapes.size && !compositions.size && !remise) return;
      let minuteur: ReturnType<typeof setTimeout> | undefined;
      const prochaine = m.prete() ? premiere([m.sql<Record<"MIN(quand)", number | null>>("SELECT MIN(quand) FROM echeances WHERE quand > ?", maintenant)[0]["MIN(quand)"], ...this.#aCote().filter((q) => q !== null && q > maintenant)]) : null;
      const terme = new Promise<void>((r) => {
        if (prochaine !== null) minuteur = setTimeout(r, Math.min(prochaine - maintenant, MINUTE));
      });
      await Promise.race([...etapes.values(), ...[...compositions].flatMap((c) => c.fin ?? []), ...(remise ? [remise] : []), sonnee, terme]);
      clearTimeout(minuteur);
    }
  }

  /** Remettre les signaux dus. Une panne les repousse tous : les relire aussitôt tournerait à vide. */
  async #remettre(ouvert: () => boolean): Promise<void> {
    try {
      await remettre(this.x, ouvert);
    } catch (erreur) {
      if (!this.x.m.prete()) return;
      await this.#noter("remise-en-panne", erreur);
      await remettreTombee(this.x).catch(() => (this.#enPanne.remise = true));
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
      const { m } = this.x;
      // Sa conversation vient d'être effacée : elle n'a plus rien à mener.
      if (m.prete() && DE_CONVERSATION.includes(e.genre) && !existe(m, e.conversation)) return void m.sql("DELETE FROM echeances WHERE conversation = ?", e.conversation);
      await this.#noter("echeance-en-panne", erreur, { genre: e.genre, essais: e.essais + 1 });
      await this.#repousser(e);
    } finally {
      reveillerPersonne(this.x, e.conversation);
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

  /**
   * La fermeture, la purge et les compteurs, en dernier et une fois par jour, sur les durées de l'entreprise. La panne de l'un n'arrête
   * pas les autres.
   */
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
      try {
        fermerMuettes(m, maintenant - durees.fermeture_jours * JOUR, maintenant);
      } catch (erreur) {
        await this.#noter("fermeture-en-panne", erreur);
      }
      const bilan = purgerInstance(m.ctx.storage, maintenant, durees.conversations_jours * JOUR);
      const lignes = Object.values(bilan.lignes).reduce((a, b) => a + b, 0);
      for (const purge of bilan.pannes) await noter(this.x, "purge-en-panne", { purge });
      if (lignes || bilan.pannes.length) await noter(this.x, "nuit", { lignes, pannes: bilan.pannes.length });
      await pousserMesures(this.x);
    } catch (erreur) {
      await this.#noter("echeance-en-panne", erreur, { genre: e.genre, essais: e.essais + 1 });
      await this.#repousser(e);
    }
  }
}
