// L'instance d'une entreprise (plan 26.E, section 5) : une par entreprise, dans la juridiction de sa zone. Tout ce qui lui est
// propre y vit, chiffré avec sa clé. Elle n'est jointe que par la porte de ce Worker, par appel de méthode.
//
// Toute méthode publique d'une instance s'appelle à distance : ce qui n'a pas à l'être est privé (#), ou dans le magasin. Un refus
// attendu se rend, il ne se lève pas : la porte le lit et répond. Aucun modèle, aucune sortie, aucune alarme ici (E2, E3).

import { DurableObject } from "cloudflare:workers";
import type { Env } from "../env";
import type { ConfigEntreprise } from "./config";
import { Magasin, type Naissance, VERSIONS_MAX } from "./magasin";
import { INDEX, migrer, SCHEMA, VERSION_SCHEMA } from "./schema";

/** Une version sans empreinte à la porte est orpheline après ce temps ; plus jeune, son émission est peut-être en route. */
export const ORPHELINE_MS = 60_000;

const PAS_PRETE = { refus: "pas_prete" } as const;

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
  #file: Promise<unknown> = Promise.resolve();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.#m = new Magasin(ctx, env);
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

  /** Où elle en est : la porte s'en sert avant d'ouvrir ou de relancer. */
  etat(): { prete: boolean; coupee: boolean } {
    return { prete: this.#m.prete(), coupee: this.#m.coupee() };
  }

  /** La naissance, rejouable : la même entreprise avec la même configuration ne change rien. */
  creer(n: Naissance): Promise<{ prete: true } | { refus: "effacee" | "autre_entreprise" | "autre_configuration" }> {
    return this.#enSerie(async () => {
      if (this.#m.vide) return { refus: "effacee" };
      if (!this.#m.prete()) {
        await this.#m.naitre(n);
        return { prete: true };
      }
      if (this.#m.entreprise !== n.entreprise || this.#m.reglage("zone") !== n.zone) return { refus: "autre_entreprise" };
      const posee: ConfigEntreprise = await this.#m.config();
      return JSON.stringify(posee) === JSON.stringify(n.config) ? { prete: true } : { refus: "autre_configuration" };
    });
  }

  /** Remplacer la configuration entière. Les versions d'avant restent, chiffrées, jusqu'à l'effacement de l'entreprise. */
  configurer(c: { config: ConfigEntreprise; maintenant: number }): Promise<{ version: number; changee: boolean } | typeof PAS_PRETE> {
    return this.#enSerie(async () => (this.#m.prete() ? this.#m.configurer(c.config, c.maintenant) : PAS_PRETE));
  }

  couper(): { coupee: true } | typeof PAS_PRETE {
    if (!this.#m.prete()) return PAS_PRETE;
    this.#m.poser("coupe", "1");
    return { coupee: true };
  }

  relancer(): { coupee: false } | typeof PAS_PRETE {
    if (!this.#m.prete()) return PAS_PRETE;
    this.#m.poser("coupe", "0");
    return { coupee: false };
  }

  /**
   * Le secret d'une portée, de l'entreprise vers la plateforme. La clé d'entrée n'entre pas ici : la porte n'en garde que
   * l'empreinte. Une émission cassée avant la base de routage laisse une version sans empreinte : la suivante la retire.
   */
  emettreRecu(e: EmissionRecue): Promise<{ version: number } | { refus: "limite"; versions: number[] } | typeof PAS_PRETE> {
    return this.#enSerie(async () => {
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
    });
  }

  /** Le secret de la plateforme et la clé d'entrée du Worker de l'entreprise : les deux se gardent, chiffrés. */
  emettreEmis(e: { secret: string; cle: string; maintenant: number }): Promise<{ version: number } | { refus: "limite"; versions: number[] } | typeof PAS_PRETE> {
    return this.#enSerie(async () => {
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
    });
  }

  /** Cette version du sens émis a-t-elle existé ? La base de routage ne le sait pas. */
  emise(version: number): { emise: boolean } | typeof PAS_PRETE {
    if (!this.#m.prete()) return PAS_PRETE;
    return { emise: version >= 1 && version <= this.#dernierEmis() };
  }

  /** Retirer une version efface son secret. Rejouable ; à la suite des émissions, pour ne pas croiser celle qui compte. */
  retirer(r: { sens: "recu" | "emis"; portee: string; version: number }): Promise<{ retiree: true } | typeof PAS_PRETE> {
    return this.#enSerie(async () => {
      if (!this.#m.prete()) return PAS_PRETE;
      this.#retirer(r.sens, r.portee, r.version);
      return { retiree: true };
    });
  }

  /** Tout effacer (effacement.ts). Rejouable ; l'instance refuse tout ensuite, dans cette vie comme dans la suivante. */
  effacer(): Promise<{ efface: true }> {
    return this.#enSerie(async () => {
      await this.#m.vider();
      return { efface: true };
    });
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
