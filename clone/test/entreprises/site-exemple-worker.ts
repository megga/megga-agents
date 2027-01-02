// Le serveur d'exemple d'un site (entreprises/site-exemple/), bâti pour les essais avec les entreprises (`npm run construire-entreprises`).
// Son compteur laisse en plus jouer son alarme et lire ce qu'il garde.

import { Compteur as DuSite } from "../../entreprises/site-exemple/compteur";

export class Compteur extends DuSite {
  async essaiGarde(): Promise<{ garde: string[]; alarme: number | null }> {
    return { garde: [...this.ctx.storage.kv.list()].map((l) => JSON.stringify(l)), alarme: await this.ctx.storage.getAlarm() };
  }
  async essaiAlarme(): Promise<void> {
    await this.alarm();
  }
}
export { default } from "../../entreprises/site-exemple/index";
