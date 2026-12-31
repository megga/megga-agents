// Le Worker des entreprises pour les essais (`npm run construire-entreprises`) : celui de la production, dont l'instance laisse
// en plus lire et écrire sa base. Un essai ne peut pas entrer dans l'instance d'un Worker joint (runInDurableObject).

import { Entreprise as DeProduction } from "../../entreprises/src/entreprise/instance";
import { migrer } from "../../entreprises/src/entreprise/schema";
import { purgerAppelsVus, purgerInstance, type Bilan } from "../../entreprises/src/entreprise/purges";

export class Entreprise extends DeProduction {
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
