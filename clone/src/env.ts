import type { PasserelleRpc } from "../commun/modele";
import type { Titulaire } from "./titulaire/instance";

export interface Env {
  TITULAIRES: DurableObjectNamespace<Titulaire>;
  ANNUAIRE: D1Database;
  /** La passerelle des modèles : un autre Worker, joint par une liaison de service ; il a seul les clés. */
  PASSERELLE: PasserelleRpc;
  /** Le débit, compté par Cloudflare avant tout réveil d'une instance (src/porte/debit.ts). */
  DEBIT_ADRESSE: RateLimit;
  DEBIT_TITULAIRE: RateLimit;
  /** Les naissances demandées par la console, toutes ensemble : 5 par minute. */
  DEBIT_NAISSANCES: RateLimit;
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
  /** Le jeton de la console (app.megga.ai), seule à faire naître un titulaire et à lui ouvrir une session. */
  CLE_CONSOLE?: string;
  /** WhatsApp (lot C1.5c, src/porte/whatsapp.ts) : le numéro MEGGA des clones. Sans les trois premiers, rien n'est branché. */
  WHATSAPP_JETON?: string;
  WHATSAPP_SECRET?: string;
  WHATSAPP_NUMERO_ID?: string;
  WHATSAPP_VERIFICATION?: string;
  /** Le numéro, en chiffres, pour le lien qui ouvre WhatsApp (variable, pas un secret). */
  WHATSAPP_NUMERO?: string;
}
