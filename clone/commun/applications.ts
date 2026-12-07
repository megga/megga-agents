// Les applications à clé d'API (sous-lot 26.4, docs/clone-agent/27-applications-a-cle.md) : la seconde voie de connexion.
// Le titulaire colle sa clé dans une fenêtre de l'app ; l'instance la garde chiffrée ; les intégrations libres (licence MIT)
// tournent dans nos Workers d'applications, appelés par le relais seul. Les applications à bouton (OAuth) restent chez le
// fournisseur de connexions. Rien ici n'est montré au client tel quel : les noms des applications seulement.

import type { OutilTiers, ReponseTiers } from "./tiers";

/** Un champ de la clé, tel que la fenêtre le demande : son nom chez l'intégration, et s'il se masque à la saisie. */
export interface ChampCle {
  nom: string;
  secret: boolean;
  /** La forme que la valeur doit avoir, en plus de la règle commune (cleValide). */
  forme?: RegExp;
}

/** Une application à clé du catalogue de MEGGA. */
export interface ApplicationCle {
  /** Son nom court : « stripe », « notion ». Dans la table des serveurs, « k-<nom court> ». */
  id: string;
  nom: string;
  /** Le Worker d'applications qui la porte (un par famille). */
  famille: FamilleApplications;
  /** Ce que la clé demande : un secret seul (SECRET_TEXT) ou plusieurs champs (CUSTOM_AUTH). */
  genreCle: "SECRET_TEXT" | "CUSTOM_AUTH";
  champs: ChampCle[];
  /** Ce que le service contient, pour le modèle (en anglais), avant qu'il ne l'ouvre. */
  sujet: string;
  /** Seulement les lectures arrivent au modèle (Stripe, choix de Julien du 23.11.2026 pour le même service). */
  lectureSeule?: boolean;
  /** Le nom court de son logo officiel. */
  logo: string;
  /** Les seuls hôtes que son intégration peut joindre, en https : le Worker d'applications refuse tout le reste. */
  hotes: string[];
}

/** Les Workers d'applications. Un par famille, chacun sous la limite de taille d'un Worker. */
export const FAMILLES = ["a"] as const;
export type FamilleApplications = (typeof FAMILLES)[number];

/** Le catalogue des applications à clé. Une application n'y entre qu'avec son intégration dans un Worker d'applications. */
export const APPLICATIONS_CLE: ApplicationCle[] = [
  {
    id: "stripe",
    nom: "Stripe",
    famille: "a",
    genreCle: "SECRET_TEXT",
    // Seulement une clé restreinte (rk_) : ses droits se règlent chez Stripe. Une clé secrète (sk_) ouvre tout le compte.
    champs: [{ nom: "secret_text", secret: true, forme: /^rk_(test|live)_[A-Za-z0-9]+$/ }],
    sujet: "payments, customers, invoices, subscriptions (read only)",
    lectureSeule: true,
    logo: "stripe",
    hotes: ["api.stripe.com", "files.stripe.com"],
  },
  {
    id: "notion",
    nom: "Notion",
    famille: "a",
    genreCle: "CUSTOM_AUTH",
    champs: [{ nom: "accessToken", secret: true }],
    sujet: "pages, databases, comments",
    logo: "notion",
    hotes: ["api.notion.com"],
  },
];

export const applicationCle = (id: string): ApplicationCle | undefined => APPLICATIONS_CLE.find((a) => a.id === id);

/** La clé d'un titulaire pour une application : la valeur de chaque champ. Jamais journalisée, jamais vue du modèle. */
export type Cle = Record<string, string>;

/**
 * Une clé bien formée pour cette application : exactement ses champs, chacun de 8 à 500 lettres, chiffres, « _ » ou « - »,
 * et de la forme que l'application demande. Rien qui s'échappe dans un texte (guillemet, barre oblique inverse) : la clé
 * se retrouve alors telle quelle dans un message, où sansCle (applications/src/moteur.ts) la masque.
 */
export function cleValide(a: ApplicationCle, cle: unknown): cle is Cle {
  if (!cle || typeof cle !== "object" || Array.isArray(cle)) return false;
  const c = cle as Record<string, unknown>;
  if (Object.keys(c).length !== a.champs.length) return false;
  return a.champs.every((x) => {
    const v = c[x.nom];
    return typeof v === "string" && /^[A-Za-z0-9_-]{8,500}$/.test(v) && (!x.forme || x.forme.test(v));
  });
}

/** Ce qu'un Worker d'applications sait faire, par RPC ; seul le relais l'appelle. */
export interface ApplicationsRpc {
  /** Les actions d'une application, prêtes pour le sas : nom, description, schéma, marques de lecture ou de destruction. */
  outils(d: { application: string }): Promise<{ outils: OutilTiers[] }>;
  /** La clé est-elle acceptée par l'application ? Rien d'autre ne revient : ni message, ni compte. */
  verifier(d: { application: string; cle: Cle }): Promise<{ valide: boolean }>;
  /** Faire une action avec la clé du titulaire. */
  executer(d: { application: string; action: string; cle: Cle; arguments: Record<string, unknown> }): Promise<ReponseTiers>;
  /** Les avis de licence des intégrations portées, tels que leurs licences les demandent. */
  licences(): Promise<string>;
}
