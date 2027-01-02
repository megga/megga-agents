// Le serveur d'exemple du site d'une entreprise (plan 26.E ; contrat : docs/clone-agent/34-contrat-site.md). Une entreprise le reprend dans
// son propre dépôt, avec clone/commun/enveloppe.ts, sa liste de biens et le service de preuve qu'elle a choisi.
//
// Il ne se déploie pas d'ici : aucune configuration ne l'accompagne. Il lui faut une liaison, COMPTEURS, vers l'objet durable Compteur
// (stockage SQLite), et les réglages de config.ts. Les journaux d'invocation se coupent : ils garderaient les cookies et les adresses.

import { Biens } from "./biens";
import { BIENS_EXEMPLE } from "./biens-exemple";
import type { Compteur } from "./compteur";
import { lireConfig, type Reglages } from "./config";
import { SANS_SERVICE } from "./preuve";
import { creerServeur } from "./serveur";

export { Compteur } from "./compteur";

interface Env extends Reglages {
  COMPTEURS: DurableObjectNamespace<Compteur>;
}

const BIENS = new Biens(BIENS_EXEMPLE);

export default {
  fetch: (requete, env) => creerServeur({ config: lireConfig(env), biens: BIENS, preuve: SANS_SERVICE, comptes: env.COMPTEURS })(requete),
} satisfies ExportedHandler<Env>;
