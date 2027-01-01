// Le magasin d'une entreprise : la base de son instance, sa clé, ses réglages. À part de l'instance, comme celui d'un titulaire
// (src/titulaire/magasin.ts) : ses méthodes ne sont jamais appelables à distance.
//
// Deux secrets propres à l'entreprise. Sa clé de données, enveloppée par la clé de sa zone, chiffre les colonnes « _c ». Sa clé des
// empreintes, tirée à part et gardée chiffrée, fait les colonnes « _e » : le même numéro chez deux entreprises donne deux
// empreintes, et une rotation de la clé de zone n'en change aucune.

import { b64, clesDeZone, Coffre, hmac, nouvelleCleEnveloppee, reenvelopper } from "../../../src/titulaire/chiffrement";
import type { Env } from "../env";
import type { ConfigEntreprise } from "./config";

/** Les versions de clés actives au plus, par sens et par portée, le temps d'une rotation. */
export const VERSIONS_MAX = 2;

export type Ligne = Record<string, SqlStorageValue>;

const ZONE_CLE: Record<string, "CLE_ZONE_ENTREPRISES_EUROPE" | "CLE_ZONE_ENTREPRISES_ETATS_UNIS"> = {
  europe: "CLE_ZONE_ENTREPRISES_EUROPE",
  "etats-unis": "CLE_ZONE_ENTREPRISES_ETATS_UNIS",
};

/** Les clés d'une zone (la courante et les anciennes, pendant une rotation), ou null si la zone n'est pas servie. */
export const cleDeZone = (env: Env, zone: string) => (Object.hasOwn(ZONE_CLE, zone) ? clesDeZone(env[ZONE_CLE[zone]]) : null);

export interface Naissance {
  entreprise: string;
  zone: string;
  epoque: number;
  config: ConfigEntreprise;
  maintenant: number;
}

/** Un texte à garder, et la table où sa ligne va naître. Pour `messages`, sa colonne est `texte_c` ; pour `signaux`, `donnees_c`. */
export interface Texte {
  table: "messages" | "signaux";
  texte: string;
}
/** Le même, chiffré pour la ligne `id`, qui n'existe pas encore. */
export interface Scelle {
  id: number;
  c: string;
}
/** Ce qu'une écriture avait lu avant de chiffrer a changé : tout est annulé, et elle recommence sur ce qui est là. */
export class Depasse extends Error {}
const CHAMP = { messages: "texte", signaux: "donnees" } as const;
/** Au-delà, ce n'est plus un croisement : l'écriture échoue, et son échéance la reprend. */
const ESSAIS_ECRITURE = 8;

export class Magasin {
  #plume: Promise<unknown> = Promise.resolve();
  #coffre: Coffre | null = null;
  #cleEmpreintes: string | null = null;
  /** La configuration en service, déchiffrée une fois par version. */
  #config: { version: number; valeur: ConfigEntreprise } | null = null;
  /** deleteAll() a emporté les tables : plus rien ne se lit ni ne s'écrit dans cette vie de l'instance. */
  #vide = false;

  constructor(
    readonly ctx: DurableObjectState,
    readonly env: Env,
  ) {}

  sql<T extends Ligne = Ligne>(requete: string, ...params: SqlStorageValue[]): T[] {
    return this.ctx.storage.sql.exec<T>(requete, ...params).toArray();
  }

  /** Écrire, et rendre le nombre de lignes écrites : une écriture sous condition se juge à lui. */
  ecrites(requete: string, ...params: SqlStorageValue[]): number {
    this.sql(requete, ...params);
    return this.sql<{ n: number }>("SELECT changes() AS n")[0].n;
  }

  reglage(cle: string): string | null {
    return this.sql<{ valeur: string }>("SELECT valeur FROM reglages WHERE cle = ?", cle)[0]?.valeur ?? null;
  }

  poser(cle: string, valeur: string | number): void {
    this.sql("INSERT INTO reglages (cle, valeur) VALUES (?, ?) ON CONFLICT (cle) DO UPDATE SET valeur = excluded.valeur", cle, String(valeur));
  }

  get vide(): boolean {
    return this.#vide;
  }

  /** La création est allée au bout, et rien n'est effacé. Sans elle, l'instance refuse tout avant d'écrire. */
  prete(): boolean {
    return !this.#vide && this.reglage("prete") === "1";
  }

  /** Coupée par MEGGA, à relire avant tout tour, envoi, geste ou signal. Une marque absente vaut une coupure. */
  coupee(): boolean {
    return !this.prete() || this.reglage("coupe") !== "0";
  }

  /** Combien de fois l'entreprise a été coupée. Relevé avant une composition et relu après, il dit une coupure déjà levée. */
  get coupures(): number {
    return Number(this.reglage("coupures") ?? 0);
  }

  couper(): void {
    this.poser("coupe", "1");
    this.poser("coupures", this.coupures + 1);
  }

  get entreprise(): string {
    const e = this.prete() ? this.reglage("entreprise") : null;
    if (!e) throw new Error("instance non initialisée");
    return e;
  }

  /**
   * Poser l'entreprise d'un bloc : sa clé, ses réglages, sa configuration, et en dernier la marque « prête ». Elle naît coupée : la
   * création lève la marque après avoir relu l'état dans la base de routage (porte/routage.ts, accorder).
   */
  async naitre(n: Naissance): Promise<void> {
    const zone = cleDeZone(this.env, n.zone);
    if (!zone) throw new Error("clé de zone absente");
    const cleZone = zone.cles[zone.courante];
    const enveloppe = await nouvelleCleEnveloppee(cleZone, n.entreprise);
    const coffre = await Coffre.ouvrir(cleZone, enveloppe, n.entreprise);
    const empreintes = await coffre.chiffrer(b64(crypto.getRandomValues(new Uint8Array(32))), "reglages:cle_empreintes");
    const contenu = await coffre.chiffrer(JSON.stringify(n.config), "config:1");
    this.ctx.storage.transactionSync(() => {
      this.poser("entreprise", n.entreprise);
      this.poser("zone", n.zone);
      this.poser("cle_enveloppee", enveloppe);
      this.poser("cle_version", zone.courante);
      this.poser("cle_empreintes", empreintes);
      this.poser("epoque", n.epoque);
      this.poser("coupe", "1");
      this.sql("INSERT INTO config (version, contenu_c, posee_le) VALUES (1, ?, ?)", contenu, n.maintenant);
      // La première nuit de l'instance (alarme.ts) : chacune pose ensuite la suivante.
      this.sql("INSERT INTO echeances (conversation, genre, quand, depuis) VALUES (0, 'nuit', ?1 + 86400000, ?1)", n.maintenant);
      this.poser("prete", "1");
    });
    this.#coffre = coffre;
  }

  async #ouvrir(): Promise<Coffre> {
    if (this.#coffre) return this.#coffre;
    const entreprise = this.entreprise;
    const zone = cleDeZone(this.env, this.reglage("zone") ?? "");
    const version = this.reglage("cle_version") ?? "";
    const cle = zone?.cles[version];
    if (!zone || !cle) throw new Error("clé de zone absente");
    let enveloppe = this.reglage("cle_enveloppee") ?? "";
    // Une rotation en cours : la clé de données est réenveloppée avec la clé courante, une fois pour toutes.
    if (version !== zone.courante) {
      enveloppe = await reenvelopper(cle, zone.cles[zone.courante], enveloppe, entreprise);
      this.poser("cle_enveloppee", enveloppe);
      this.poser("cle_version", zone.courante);
    }
    this.#coffre = await Coffre.ouvrir(zone.cles[zone.courante], enveloppe, entreprise);
    return this.#coffre;
  }

  /** Chiffrer avec la clé de l'entreprise ; `ou` (table, ligne et champ) entre dans les données associées. */
  async c(texte: string, ou: string): Promise<string> {
    return (await this.#ouvrir()).chiffrer(texte, ou);
  }

  async d(scelle: string, ou: string): Promise<string> {
    return (await this.#ouvrir()).dechiffrer(scelle, ou);
  }

  /**
   * Écrire d'un bloc des lignes qui portent des textes. Un texte est lié au rang de sa ligne : déplacé dans une autre, il ne se
   * déchiffre plus. Ce rang se lit donc avant de chiffrer, et `poser` vérifie que la ligne l'a bien pris (rang). Les écritures
   * passent l'une après l'autre ; pendant qu'on chiffre, le reste de l'instance continue, et `poser` relit ce dont il dépend.
   *
   * `preparer` lit et rend les textes ; `poser` écrit, sans attendre, dans la transaction. L'un ou l'autre lève Depasse quand ce qui
   * a été lu ne tient plus : rien ne reste écrit, et tout recommence.
   */
  ecrire<T>(preparer: () => Texte[] | Promise<Texte[]>, poser: (scelles: Scelle[]) => T): Promise<T> {
    const p = this.#plume.then(async () => {
      for (let n = 1; ; n++)
        try {
          const textes = await preparer();
          const suivant: Record<string, number> = {};
          const rangs = textes.map(({ table }) => (suivant[table] = (suivant[table] ?? this.dernierRang(table)) + 1));
          const scelles = await Promise.all(textes.map(async ({ table, texte }, i) => ({ id: rangs[i], c: await this.c(texte, `${table}:${rangs[i]}:${CHAMP[table]}`) })));
          // Un effacement a pu passer pendant le chiffrement : plus rien ne s'écrit.
          if (!this.prete()) throw new Error("instance non initialisée");
          return this.ctx.storage.transactionSync(() => poser(scelles));
        } catch (e) {
          if (!(e instanceof Depasse) || n >= ESSAIS_ECRITURE) throw e;
        }
    });
    this.#plume = p.catch(() => undefined);
    return p;
  }

  /** Le dernier rang donné par une table, lignes effacées comprises : un rang ne ressert pas. */
  dernierRang(table: "messages" | "signaux"): number {
    return this.sql<{ seq: number }>("SELECT seq FROM sqlite_sequence WHERE name = ?", table)[0]?.seq ?? 0;
  }

  /** La ligne insérée a-t-elle pris le rang pour lequel son texte est chiffré ? Sinon, tout recommence. */
  rang(lignes: { id: number }[], attendu: Scelle): number {
    if (lignes[0]?.id !== attendu.id) throw new Depasse();
    return attendu.id;
  }

  /** L'empreinte d'un identifiant de personne sur un canal, tirée avec une clé propre à l'entreprise. */
  async empreinte(canal: string, identifiant: string): Promise<string> {
    return hmac(await this.#empreintes(), `${canal}:${identifiant}`);
  }

  /** Ce que la passerelle reçoit à la place du nom d'un tour. La barre n'entre pas dans un nom de canal : jamais l'empreinte d'une personne. */
  async empreinteTour(ref: string): Promise<string> {
    return hmac(await this.#empreintes(), `tour/${ref}`);
  }

  async #empreintes(): Promise<string> {
    return (this.#cleEmpreintes ??= await this.d(this.reglage("cle_empreintes") ?? "", "reglages:cle_empreintes"));
  }

  /**
   * La configuration en service : la plus haute version. Elle a été validée avant d'être posée, et son chiffrement la protège : la
   * juger encore, avec un catalogue ou des bornes qui ont changé depuis, rendrait muette une entreprise déjà servie.
   */
  async config(): Promise<ConfigEntreprise> {
    const version = this.#versionPosee();
    if (this.#config?.version !== version.version) this.#config = { version: version.version, valeur: JSON.parse((await this.#configPosee(version)).texte) as ConfigEntreprise };
    return this.#config.valeur;
  }

  #versionPosee(): { version: number; contenu_c: string } {
    const l = this.sql<{ version: number; contenu_c: string }>("SELECT version, contenu_c FROM config WHERE version = (SELECT MAX(version) FROM config)")[0];
    if (!l) throw new Error("configuration absente");
    return l;
  }

  async #configPosee(l = this.#versionPosee()): Promise<{ version: number; texte: string }> {
    return { version: l.version, texte: await this.d(l.contenu_c, `config:${l.version}`) };
  }

  /** Poser une version de plus, qui sert aussitôt. La même configuration n'en pose pas : l'appel se rejoue. */
  async configurer(config: ConfigEntreprise, maintenant: number): Promise<{ version: number; changee: boolean }> {
    const posee = await this.#configPosee();
    const texte = JSON.stringify(config);
    if (texte === posee.texte) return { version: posee.version, changee: false };
    const version = posee.version + 1;
    const contenu = await this.c(texte, `config:${version}`);
    this.sql("INSERT INTO config (version, contenu_c, posee_le) VALUES (?, ?, ?)", version, contenu, maintenant);
    return { version, changee: true };
  }

  /** Tout effacer : les données et les deux clés, l'alarme avec. Rejouable. */
  async vider(): Promise<void> {
    this.#vide = true;
    this.#coffre = null;
    this.#cleEmpreintes = null;
    this.#config = null;
    await this.ctx.storage.deleteAll();
  }
}
