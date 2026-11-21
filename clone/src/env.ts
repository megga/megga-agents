import type { PasserelleRpc } from "../commun/modele";
import type { Titulaire } from "./titulaire/instance";

export interface Env {
  TITULAIRES: DurableObjectNamespace<Titulaire>;
  ANNUAIRE: D1Database;
  /** La passerelle des modèles : un autre Worker, joint par une liaison de service ; il a seul les clés. */
  PASSERELLE: PasserelleRpc;
  ZONES_OUVERTES: string;
  PLACES_GRATUITES: string;
  MODE: string;
  // Secrets.
  CLE_SESSION: string;
  CLE_ANNUAIRE: string;
  CLE_ZONE_EUROPE: string;
  CLE_ZONE_ETATS_UNIS?: string;
  STRIPE_SIGNATURE: string;
  CLE_ADMIN: string;
}
