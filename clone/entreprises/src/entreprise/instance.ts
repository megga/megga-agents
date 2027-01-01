// L'instance d'une entreprise (plan 26.E, section 5) : une par entreprise, dans la juridiction de sa zone. Tout ce qui lui est
// propre y vit, chiffré avec sa clé. Elle n'est jointe que par la porte de ce Worker, par appel de méthode.
//
// Toute méthode publique d'une instance s'appelle à distance : ce qui n'a pas à l'être est privé (#), ou dans le magasin. Un refus
// attendu se rend, il ne se lève pas : la porte le lit et répond.
//
// Aucune requête ne compose : une arrivée garde le message et pose une échéance, l'alarme mène le tour (alarme.ts, tour.ts) ; celles du
// site attendent sa réponse, au plus vingt secondes (canaux/site.ts). Les seules sorties sont la passerelle des modèles et le relais,
// pour les gestes et les signaux (gestes.ts, signaux.ts). Toute méthode vérifie en partant que l'alarme est posée (#servir).

import { DurableObject } from "cloudflare:workers";
import { ATTENTE_MS, Attentes, Debits } from "../canaux/site";
import type { Env } from "../env";
import { Alarme } from "./alarme";
import { type Issue, recevoirSigne } from "./appels";
import { arriver, type Canal, MESSAGE_MAX, type Rang, type RefusArrivee } from "./arrivee";
import { type ConfigEntreprise, manques } from "./config";
import type { Arrivee } from "./enveloppe";
import { accorderGestes, relever, type RefusAccord, type RefusReleve, type Releve } from "./gestes";
import { lire, type Lecture } from "./lectures";
import { Magasin, type Naissance, VERSIONS_MAX } from "./magasin";
import { FIL_SIGNES, signesFil } from "./plafonds";
import { INDEX, migrer, SCHEMA, VERSION_SCHEMA } from "./schema";
import { DELAI_MS } from "./tour";

/** Une version sans empreinte à la porte est orpheline après ce temps ; plus jeune, son émission est peut-être en route. */
export const ORPHELINE_MS = 60_000;

const PAS_PRETE = { refus: "pas_prete" } as const;
/** Le seul canal de ces deux méthodes : l'appelant n'en nomme pas. */
const ESSAI: Canal = "essai";

export interface EmissionRecue {
  portee: string;
  secret: string;
  /** La plus haute version de cette portée que la base de routage connaît, retirées comprises ; 0 sans aucune. */
  plancher: number;
  /** Les versions que la base de routage dit actives. */
  actives: number[];
  maintenant: number;
}

export class Entreprise extends DurableObject<Env> {
  readonly #m: Magasin;
  readonly #alarme: Alarme;
  readonly #horloge: () => number;
  #file: Promise<unknown> = Promise.resolve();

  /** Le moteur ne donne que `ctx` et `env` ; l'horloge, le délai d'un appel et l'attente du site ne se choisissent que dans les essais. */
  constructor(ctx: DurableObjectState, env: Env, reglages: { horloge?: () => number; delai?: () => number; attente?: () => number } = {}) {
    super(ctx, env);
    this.#m = new Magasin(ctx, env);
    this.#horloge = reglages.horloge ?? Date.now;
    const { delai = () => DELAI_MS, attente = () => ATTENTE_MS } = reglages;
    this.#alarme = new Alarme({
      m: this.#m, env, horloge: this.#horloge, get delai() { return delai(); },
      attentes: new Attentes(), get attente() { return attente(); }, debits: new Debits(),
      lancer: () => {
        this.#alarme.sonner();
        return this.#alarme.veiller();
      },
    });
    ctx.blockConcurrencyWhile(async () => {
      ctx.storage.sql.exec(SCHEMA);
      this.#migrer();
      ctx.storage.sql.exec(INDEX);
    });
  }

  /**
   * Un schéma plus ancien passe, d'un bloc, par chaque migration (schema.ts) : tout ou rien. La version s'écrit dès que les tables
   * naissent, avant l'entreprise : une création cassée puis finie sous un code plus récent passe aussi par ses migrations.
   */
  #migrer(): void {
    const v = Number(this.#m.reglage("schema") ?? VERSION_SCHEMA);
    this.ctx.storage.transactionSync(() => {
      migrer(this.ctx.storage.sql, v);
      // Un retour à un code d'avant ne fait pas redescendre la version : ses migrations sont déjà passées.
      this.#m.poser("schema", Math.max(v, VERSION_SCHEMA));
    });
  }

  /** Ce qui lit, chiffre, puis écrit passe l'un après l'autre. La coupure n'attend personne : elle n'écrit qu'une marque. */
  #enSerie<T>(f: () => Promise<T>): Promise<T> {
    const p = this.#file.then(f, f);
    this.#file = p.catch(() => undefined);
    return p;
  }

  /** Toute méthode passe ici : elle fait son travail, puis vérifie l'alarme. Une alarme perdue se rattrape à la première requête. */
  async #servir<T>(f: () => T | Promise<T>): Promise<T> {
    try {
      return await f();
    } finally {
      await this.#alarme.veiller();
    }
  }

  /** L'alarme : le moteur seul l'appelle. Rien n'en sort (alarme.ts). */
  alarm(): Promise<void> {
    return this.#alarme.passer();
  }

  /** Le passage planifié (porte/passage.ts) : vérifier l'alarme, et rien d'autre. */
  reveiller(): Promise<{ prete: boolean }> {
    return this.#servir(() => ({ prete: this.#m.prete() }));
  }

  /** Où elle en est : la porte s'en sert avant d'ouvrir ou de relancer. */
  etat(): Promise<{ prete: boolean; coupee: boolean }> {
    return this.#servir(() => ({ prete: this.#m.prete(), coupee: this.#m.coupee() }));
  }

  /** La naissance, rejouable : la même entreprise avec la même configuration ne change rien. */
  creer(n: Naissance): Promise<{ prete: true } | { refus: "effacee" | "autre_entreprise" | "autre_configuration" }> {
    return this.#servir(() => this.#enSerie(async () => {
      if (this.#m.vide) return { refus: "effacee" };
      if (!this.#m.prete()) {
        await this.#m.naitre(n);
        return { prete: true };
      }
      if (this.#m.entreprise !== n.entreprise || this.#m.reglage("zone") !== n.zone) return { refus: "autre_entreprise" };
      const posee: ConfigEntreprise = await this.#m.config();
      return JSON.stringify(posee) === JSON.stringify(n.config) ? { prete: true } : { refus: "autre_configuration" };
    }));
  }

  /** Remplacer la configuration entière. Les versions d'avant restent, chiffrées, jusqu'à l'effacement de l'entreprise. */
  configurer(c: { config: ConfigEntreprise; maintenant: number }): Promise<{ version: number; changee: boolean } | typeof PAS_PRETE> {
    return this.#servir(() => this.#enSerie(async () => (this.#m.prete() ? this.#m.configurer(c.config, c.maintenant) : PAS_PRETE)));
  }

  couper(): Promise<{ coupee: true } | typeof PAS_PRETE> {
    return this.#servir(() => {
      if (!this.#m.prete()) return PAS_PRETE;
      this.#m.couper();
      return { coupee: true as const };
    });
  }

  relancer(): Promise<{ coupee: false } | typeof PAS_PRETE> {
    return this.#servir(() => {
      if (!this.#m.prete()) return PAS_PRETE;
      this.#m.poser("coupe", "0");
      return { coupee: false as const };
    });
  }

  /**
   * Un message sur le canal d'essai, comme une personne l'écrirait. Sans personne, une nouvelle naît sous un identifiant tiré ici. Une
   * configuration qui ne peut pas servir un tour se refuse avant toute écriture, ses champs manquants nommés ; trop de messages en
   * attente aussi.
   */
  essaiEcrire(e: { texte: string; personne: string | null }): Promise<{ personne: string; rang: Rang } | { refus: "config_incomplete"; champs: string[] } | { refus: RefusArrivee | "texte" } | typeof PAS_PRETE> {
    return this.#servir(async () => {
      if (!this.#m.prete()) return PAS_PRETE;
      if (typeof e.texte !== "string" || !e.texte.trim() || e.texte.length > MESSAGE_MAX || !e.texte.isWellFormed() || signesFil(e.texte) > FIL_SIGNES) return { refus: "texte" };
      const champs = manques(await this.#m.config());
      if (champs.length) return { refus: "config_incomplete", champs };
      const issue = await arriver(this.#m, ESSAI, e, this.#horloge);
      this.#alarme.sonner();
      return issue;
    });
  }

  /** Les réponses du canal d'essai depuis un rang ; le présenter accuse ce qui le précède. */
  essaiLire(l: { personne: string; rang: Rang | null }): Promise<Lecture | { refus: "personne_inconnue" } | typeof PAS_PRETE> {
    return this.#servir(async () => (this.#m.prete() ? lire(this.#m, ESSAI, l, this.#horloge()) : PAS_PRETE));
  }

  /** Un appel signé de l'entreprise, quelle que soit sa route (appels.ts). Un envoi ou un signal qu'il a fait naître part aussitôt. */
  appeler(a: Arrivee): Promise<Issue | typeof PAS_PRETE> {
    return this.#servir(async () => {
      if (!this.#m.prete()) return PAS_PRETE;
      const issue = await recevoirSigne(this.#alarme.x, a);
      this.#alarme.sonner();
      return issue;
    });
  }

  /** Relire la liste des gestes d'un rôle chez l'entreprise, pour que MEGGA la juge. Coupée, l'entreprise n'appelle rien. */
  releverGestes(role: string): Promise<Releve | { refus: RefusReleve } | typeof PAS_PRETE> {
    return this.#servir(async () => (this.#m.prete() ? relever(this.#alarme.x, role) : PAS_PRETE));
  }

  /** L'accord de MEGGA sur la liste qu'elle a lue. */
  accorderGestes(a: { role: string; empreinte: string; lectures: string[]; maintenant: number }): Promise<{ gestes: number; lectures: number } | { refus: RefusAccord; geste?: string } | typeof PAS_PRETE> {
    return this.#servir(async () => (this.#m.prete() ? accorderGestes(this.#m, a) : PAS_PRETE));
  }

  /**
   * Le secret d'une portée, de l'entreprise vers la plateforme. La clé d'entrée n'entre pas ici : la porte n'en garde que
   * l'empreinte. Une émission cassée avant la base de routage laisse une version sans empreinte : la suivante la retire.
   */
  emettreRecu(e: EmissionRecue): Promise<{ version: number } | { refus: "limite"; versions: number[] } | typeof PAS_PRETE> {
    return this.#servir(() => this.#enSerie(async () => {
      if (!this.#m.prete()) return PAS_PRETE;
      const lignes = this.#versions("recu", e.portee);
      const orphelines = lignes.filter((l) => !e.actives.includes(l.version) && e.maintenant - l.cree_le > ORPHELINE_MS);
      const restantes = lignes.filter((l) => !orphelines.includes(l)).map((l) => l.version);
      if (restantes.length >= VERSIONS_MAX) return { refus: "limite", versions: restantes };
      const version = Math.max(e.plancher, ...lignes.map((l) => l.version)) + 1;
      const secret = await this.#m.c(e.secret, `cles_echange:recu:${e.portee}:${version}:secret`);
      this.ctx.storage.transactionSync(() => {
        for (const o of orphelines) this.#retirer("recu", e.portee, o.version);
        this.#poser("recu", e.portee, version, secret, null, e.maintenant);
      });
      return { version };
    }));
  }

  /** Le secret de la plateforme et la clé d'entrée du Worker de l'entreprise : les deux se gardent, chiffrés. */
  emettreEmis(e: { secret: string; cle: string; maintenant: number }): Promise<{ version: number } | { refus: "limite"; versions: number[] } | typeof PAS_PRETE> {
    return this.#servir(() => this.#enSerie(async () => {
      if (!this.#m.prete()) return PAS_PRETE;
      const versions = this.#versions("emis", "").map((l) => l.version);
      if (versions.length >= VERSIONS_MAX) return { refus: "limite", versions };
      // Une version retirée n'a plus de ligne : le dernier numéro se garde à part, pour ne pas resservir.
      const version = this.#dernierEmis() + 1;
      const secret = await this.#m.c(e.secret, `cles_echange:emis::${version}:secret`);
      const cle = await this.#m.c(e.cle, `cles_echange:emis::${version}:cle`);
      this.ctx.storage.transactionSync(() => {
        this.#poser("emis", "", version, secret, cle, e.maintenant);
        this.#m.poser("emis_dernier", version);
      });
      return { version };
    }));
  }

  /** Cette version du sens émis a-t-elle existé ? La base de routage ne le sait pas. */
  emise(version: number): Promise<{ emise: boolean } | typeof PAS_PRETE> {
    return this.#servir(() => (this.#m.prete() ? { emise: version >= 1 && version <= this.#dernierEmis() } : PAS_PRETE));
  }

  /** Retirer une version efface son secret. Rejouable ; à la suite des émissions, pour ne pas croiser celle qui compte. */
  retirer(r: { sens: "recu" | "emis"; portee: string; version: number }): Promise<{ retiree: true } | typeof PAS_PRETE> {
    return this.#servir(() => this.#enSerie(async () => {
      if (!this.#m.prete()) return PAS_PRETE;
      this.#retirer(r.sens, r.portee, r.version);
      return { retiree: true };
    }));
  }

  /** Tout effacer (effacement.ts). Rejouable ; l'instance refuse tout ensuite, dans cette vie comme dans la suivante. */
  effacer(): Promise<{ efface: true }> {
    return this.#servir(() => this.#enSerie(async () => {
      await this.#m.vider();
      return { efface: true };
    }));
  }

  #dernierEmis(): number {
    return Number(this.#m.reglage("emis_dernier") ?? 0);
  }

  #versions(sens: string, portee: string) {
    return this.#m.sql<{ version: number; cree_le: number }>("SELECT version, cree_le FROM cles_echange WHERE sens = ? AND portee = ? ORDER BY version DESC", sens, portee);
  }

  /** La même écriture que celle de `cles` : la limite tient dans l'écriture elle-même. */
  #poser(sens: string, portee: string, version: number, secret: string, cle: string | null, le: number): void {
    const ecrites = this.#m.sql(
      `INSERT INTO cles_echange (sens, portee, version, secret_c, cle_c, cree_le) SELECT ?1, ?2, ?3, ?4, ?5, ?6
       WHERE (SELECT COUNT(*) FROM cles_echange WHERE sens = ?1 AND portee = ?2) < ${VERSIONS_MAX} RETURNING version`,
      sens, portee, version, secret, cle, le,
    );
    if (!ecrites.length) throw new Error("version non écrite");
  }

  #retirer(sens: string, portee: string, version: number): void {
    this.#m.sql("DELETE FROM cles_echange WHERE sens = ? AND portee = ? AND version = ?", sens, portee, version);
  }
}
