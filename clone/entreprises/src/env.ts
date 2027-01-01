import type { PasserelleRpc } from "../../commun/modele";
import type { RelaisEntreprisesRpc } from "../../commun/relais";
import type { Entreprise } from "./entreprise/instance";

export interface Env {
  ENTREPRISES: DurableObjectNamespace<Entreprise>;
  /** La base de routage (migrations/) : qui peut entrer, et rien de ce qui se dit. */
  ROUTAGE: D1Database;
  /** La passerelle des modèles, avec le relais la seule sortie de ce Worker. Un seul appel dans tout le code (src/entreprise/tour.ts). */
  PASSERELLE: Pick<PasserelleRpc, "generer">;
  /** L'entrée des entreprises du relais : seule voie vers le système d'une entreprise (src/entreprise/gestes.ts). */
  RELAIS: RelaisEntreprisesRpc;
  /** Les refus d'avant le routage, par appelant (src/porte/debit.ts). */
  DEBIT_REFUS: RateLimit;
  /** Les appels faits avec une clé reconnue, refusés ou non, par entreprise. */
  DEBIT_ENTREPRISE: RateLimit;
  /** Les routes d'administration, par adresse. */
  DEBIT_ADMIN: RateLimit;
  /** « essai » dans les essais seulement ; toute autre valeur vaut la production. */
  MODE: string;
  /** « fermee » (par défaut), ou l'heure UTC où l'administration se referme seule (src/porte/administration.ts). */
  ADMINISTRATION?: string;
  // Secrets, propres à ce Worker : aucun n'est partagé avec celui des titulaires.
  /** Nomme les instances. Ne tourne jamais : la changer les rendrait toutes introuvables. */
  CLE_ANNUAIRE_ENTREPRISES: string;
  /** Tire les empreintes données à la passerelle et au relais. Peut tourner. */
  CLE_EMPREINTES_ENTREPRISES: string;
  /** La clé de zone qui enveloppe la clé de chaque entreprise ; « v2:…,v1:… » pendant une rotation. */
  CLE_ZONE_ENTREPRISES_EUROPE: string;
  CLE_ZONE_ENTREPRISES_ETATS_UNIS?: string;
  /** Une clé par opérateur : « op-1:<empreinte SHA-256>,op-2:<empreinte SHA-256> ». Absente, aucune route ne s'ouvre. */
  CLES_ADMIN_ENTREPRISES?: string;
}
