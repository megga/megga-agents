// Le Worker des entreprises pour les essais (`npm run construire-entreprises`) : celui de la production, dont l'instance laisse
// en plus lire et écrire sa base, choisir son heure et jouer son alarme. Un essai ne peut pas entrer dans l'instance d'un Worker
// joint (runInDurableObject).
//
// L'alarme du moteur ne fait rien ici tant que l'essai ne le demande pas (`reelle`) : les heures écrites dans les essais finissent
// par être passées, et la nuit d'une instance partirait au milieu d'un essai.

import { Entreprise as DeProduction } from "../../entreprises/src/entreprise/instance";
import { arriver } from "../../entreprises/src/entreprise/arrivee";
import { type Arrivee, recevoirAppel } from "../../entreprises/src/entreprise/enveloppe";
import { Magasin } from "../../entreprises/src/entreprise/magasin";
import { prendre, rendre } from "../../entreprises/src/entreprise/main";
import type { Env } from "../../entreprises/src/env";
import { migrer } from "../../entreprises/src/entreprise/schema";
import { purgerAppelsVus, purgerInstance, type Bilan } from "../../entreprises/src/entreprise/purges";

interface Reglages {
  heure?: number;
  delai?: number;
  /** Ce qu'une route du site attend au plus. */
  attente?: number;
  reelle?: boolean;
  /** Les attentes que l'instance a accordées depuis qu'elle vit. */
  attentes?: number;
  pendant?: { reste: number; jouer: () => void };
}

/** Les lignes du journal de toutes les instances, les dernières : elles s'écrivent ici, hors de portée d'un essai. */
const LIGNES: string[] = [];
const ecrire = console.log;
console.log = (...a: unknown[]) => {
  LIGNES.push(a.map(String).join(" "));
  if (LIGNES.length > 2_000) LIGNES.shift();
  ecrire(...a);
};

/** Ce qu'un essai glisse entre la lecture et l'écriture d'une instance : joué une fois, quand un texte de ce lien se chiffre. */
const GLISSES = new WeakMap<DurableObjectState, { ou: string; jouer: () => void }>();
const chiffrer = Magasin.prototype.c;
Magasin.prototype.c = async function (texte, ou) {
  const g = GLISSES.get(this.ctx);
  if (g?.ou === ou) {
    GLISSES.delete(this.ctx);
    g.jouer();
  }
  return chiffrer.call(this, texte, ou);
};

/** De même, joué entre ce qu'une écriture a lu et son chiffrement, même sans texte à chiffrer. */
const GLISSES_PREPAREES = new WeakMap<DurableObjectState, () => void>();
const ecrireD = Magasin.prototype.ecrire;
Magasin.prototype.ecrire = function (preparer, poser) {
  return ecrireD.call(
    this,
    async () => {
      const textes = await preparer();
      const jouer = GLISSES_PREPAREES.get(this.ctx);
      GLISSES_PREPAREES.delete(this.ctx);
      jouer?.();
      return textes;
    },
    poser,
  ) as never;
};

/** Les identifiants de personnes qu'une instance déchiffre en même temps, au plus : chaque ouverture et chaque envoi commence par là. */
const ENSEMBLE = new WeakMap<DurableObjectState, { ici: number; plus: number }>();
const dechiffrer = Magasin.prototype.d;
/** De même, joué quand une valeur de ce lien se déchiffre. */
const GLISSES_LUES = new WeakMap<DurableObjectState, { ou: string; jouer: () => void }>();
Magasin.prototype.d = async function (scelle, ou) {
  const g = GLISSES_LUES.get(this.ctx);
  if (g?.ou === ou) {
    GLISSES_LUES.delete(this.ctx);
    g.jouer();
  }
  const e = ENSEMBLE.get(this.ctx);
  if (!e || !ou.startsWith("personnes:")) return dechiffrer.call(this, scelle, ou);
  e.plus = Math.max(e.plus, ++e.ici);
  return dechiffrer.call(this, scelle, ou).finally(() => e.ici--);
};

export class Entreprise extends DeProduction {
  readonly #r: Reglages;
  constructor(ctx: DurableObjectState, env: Env) {
    const r: Reglages = {};
    const horloge = () => {
      if (r.pendant && --r.pendant.reste === 0) r.pendant.jouer();
      return r.heure ?? Date.now();
    };
    super(ctx, env, { horloge, delai: () => r.delai ?? 5_000, attente: () => ((r.attentes = (r.attentes ?? 0) + 1), r.attente ?? 5_000) });
    this.#r = r;
  }

  override async alarm(): Promise<void> {
    if (this.#r.reelle) await super.alarm();
  }

  async essaiRegler(r: Reglages): Promise<void> {
    Object.assign(this.#r, r);
  }

  /** Chaque attente accordée demande une fois combien elle dure. */
  async essaiAttentes(): Promise<number> {
    return this.#r.attentes ?? 0;
  }

  /** L'alarme, livrée maintenant, à l'heure dite si l'essai en donne une. */
  async essaiReveil(heure?: number): Promise<void> {
    if (heure !== undefined) this.#r.heure = heure;
    await super.alarm();
  }

  /** Des écritures glissées dans l'instance à sa énième lecture de l'heure : ce qu'une autre requête ferait à ce moment. */
  async essaiPendant(reste: number, requetes: [string, ...(string | number | null)[]][]): Promise<void> {
    this.#r.pendant = { reste, jouer: () => requetes.forEach(([q, ...p]) => this.ctx.storage.sql.exec(q, ...p)) };
  }

  /** Des écritures glissées pendant que le texte de ce lien se chiffre : après ce que l'instance a lu, avant ce qu'elle écrit. */
  async essaiAuChiffrement(ou: string, requetes: [string, ...(string | number | null)[]][]): Promise<void> {
    GLISSES.set(this.ctx, { ou, jouer: () => requetes.forEach(([q, ...p]) => this.ctx.storage.sql.exec(q, ...p)) });
  }

  /** De même, entre la préparation de la prochaine écriture et son chiffrement. */
  async essaiApresPreparation(requetes: [string, ...(string | number | null)[]][]): Promise<void> {
    GLISSES_PREPAREES.set(this.ctx, () => requetes.forEach(([q, ...p]) => this.ctx.storage.sql.exec(q, ...p)));
  }

  /** De même, pendant que la valeur de ce lien se déchiffre. */
  async essaiAuDechiffrement(ou: string, requetes: [string, ...(string | number | null)[]][]): Promise<void> {
    GLISSES_LUES.set(this.ctx, { ou, jouer: () => requetes.forEach(([q, ...p]) => this.ctx.storage.sql.exec(q, ...p)) });
  }

  /** Le plus d'étapes menées ensemble depuis le dernier appel. */
  async essaiEnsemble(): Promise<number> {
    const plus = ENSEMBLE.get(this.ctx)?.plus ?? 0;
    ENSEMBLE.set(this.ctx, { ici: 0, plus: 0 });
    return plus;
  }

  /** Les lignes du journal qui portent cette empreinte d'entreprise. */
  async essaiJournal(empreinte: string): Promise<string[]> {
    return LIGNES.filter((l) => l.includes(empreinte));
  }

  async essaiAlarme(): Promise<number | null> {
    return this.ctx.storage.getAlarm();
  }

  async essaiPerdreAlarme(): Promise<void> {
    await this.ctx.storage.deleteAlarm();
  }

  /** L'instance tombe : sa mémoire part, sa base reste. */
  async essaiTomber(): Promise<void> {
    this.ctx.abort("tombée par l'essai");
  }

  /** La main, prise et rendue sans passer par la porte : par une entreprise à l'essai, qui n'a pas encore ses routes. */
  async essaiPrendre(conversation: number, reprise_le: number | null = null): Promise<boolean> {
    return prendre(new Magasin(this.ctx, this.env), { conversation, par: "camille", reprise_le, maintenant: this.#r.heure ?? Date.now() });
  }

  async essaiRendre(conversation: number): Promise<boolean> {
    return rendre(new Magasin(this.ctx, this.env), { conversation, par: "camille", maintenant: this.#r.heure ?? Date.now() });
  }

  /** L'arrivée d'un événement daté par son canal, comme un canal de Meta le livrera (E5). */
  async essaiArriver(a: { texte: string; personne: string; canal_le: number }) {
    return arriver(new Magasin(this.ctx, this.env), "essai", a, () => this.#r.heure ?? Date.now());
  }

  /** L'empreinte d'un identifiant sur un canal, pour écrire une personne qu'aucune route ne déclare encore. */
  async essaiEmpreinte(canal: string, identifiant: string): Promise<string> {
    return new Magasin(this.ctx, this.env).empreinte(canal, identifiant);
  }

  /** Un appel signé de l'entreprise, vérifié et noté sans être servi. */
  async essaiRecevoir(a: Arrivee, maintenant: number) {
    return recevoirAppel(new Magasin(this.ctx, this.env), a, maintenant);
  }

  /** Lire une colonne chiffrée, ou l'erreur de son lien ; chiffrer une valeur qu'aucune route n'écrit encore. */
  async essaiClair(scelle: string, ou: string): Promise<string> {
    return new Magasin(this.ctx, this.env).d(scelle, ou).catch(() => "illisible");
  }

  async essaiSceller(texte: string, ou: string): Promise<string> {
    return new Magasin(this.ctx, this.env).c(texte, ou);
  }

  /** Une requête jouée dans la base de l'instance ; l'erreur de la base est rendue, pour que l'essai la lise. */
  async essaiSql(requete: string, ...p: (string | number | null)[]): Promise<{ lignes: Record<string, SqlStorageValue>[] } | { erreur: string }> {
    try {
      return { lignes: this.ctx.storage.sql.exec(requete, ...p).toArray() };
    } catch (e) {
      return { erreur: String((e as Error).message ?? e) };
    }
  }

  /** Des migrations d'essai, passées dans la base de l'instance. */
  async essaiMigrer(depuis: number, jusqua: number, migrations: Record<number, string[]>): Promise<void> {
    migrer(this.ctx.storage.sql, depuis, jusqua, migrations);
  }

  /** La nuit de l'instance, puis ses appels vus, à l'heure dite. */
  async essaiPurger(maintenant: number, dureeConversations: number, fenetreAppels: number): Promise<{ nuit: Bilan; appels: Bilan }> {
    return { nuit: purgerInstance(this.ctx.storage, maintenant, dureeConversations), appels: purgerAppelsVus(this.ctx.storage, maintenant, fenetreAppels) };
  }
}
export { default } from "../../entreprises/src/index";
