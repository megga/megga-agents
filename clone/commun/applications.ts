// Les applications à clé d'API (sous-lot 26.4, docs/clone-agent/27-applications-a-cle.md) : la seconde voie de connexion.
// Le titulaire colle sa clé dans une fenêtre de l'app ; l'instance la garde chiffrée ; les intégrations libres (licence MIT)
// tournent dans nos Workers d'applications, appelés par le relais seul. Les applications à bouton (OAuth) restent chez le
// fournisseur de connexions. Rien ici n'est montré au client tel quel : les noms des applications seulement.

import type { OutilTiers, ReponseTiers } from "./tiers";

/**
 * Un champ de la clé, tel que la fenêtre le demande : son nom chez l'intégration, s'il se masque à la saisie, et ce qu'il
 * accepte. Un champ secret a sa forme (FORME_COMMUNE par défaut) ; un champ à choix (le plan d'un compte DeepL) a sa liste de
 * valeurs, et rien d'autre ne passe.
 */
export interface ChampCle {
  nom: string;
  secret: boolean;
  /** La forme de la valeur, longueur comprise ; FORME_COMMUNE sans elle. Toujours dans les lettres de SURE (cleValide). */
  forme?: RegExp;
  /** Les seules valeurs permises d'un champ à choix, non secret. */
  valeurs?: readonly string[];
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
    champs: [{ nom: "secret_text", secret: true, forme: /^(?=.{8,500}$)rk_(test|live)_[A-Za-z0-9]+$/ }],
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
  // Les sept suivantes (lot du 07.12.2026) : des paquets publiés, tels quels. Leurs hôtes sont ceux que leur code joint.
  // Brevo, MailerLite et DeepL n'ont pas de vérification de la clé : la nôtre (applications/src/sondes.ts) la fait.
  {
    id: "brevo",
    nom: "Brevo",
    famille: "a",
    genreCle: "SECRET_TEXT",
    // Brevo ne publie pas la forme de sa clé : la forme commune.
    champs: [{ nom: "secret_text", secret: true }],
    sujet: "email and SMS campaigns, contacts, lists, transactional emails",
    logo: "brevo",
    hotes: ["api.brevo.com"],
  },
  {
    id: "mailerlite",
    nom: "MailerLite",
    famille: "a",
    genreCle: "SECRET_TEXT",
    // Un jeton à points (trois morceaux, comme un JWT), long ; MailerLite ne publie pas sa forme.
    champs: [{ nom: "secret_text", secret: true, forme: /^(?=.{8,2000}$)[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+){0,2}$/ }],
    sujet: "email campaigns, subscribers, groups, segments, automations, forms",
    logo: "mailerlite",
    hotes: ["connect.mailerlite.com"],
  },
  {
    id: "klaviyo",
    nom: "Klaviyo",
    famille: "a",
    genreCle: "SECRET_TEXT",
    // Une clé privée : « pk_ » puis des lettres et des chiffres (documentation de Klaviyo).
    champs: [{ nom: "secret_text", secret: true, forme: /^pk_[A-Za-z0-9]{5,497}$/ }],
    sujet: "email marketing profiles, lists, tags",
    logo: "klaviyo",
    hotes: ["a.klaviyo.com"],
  },
  {
    id: "close",
    nom: "Close",
    famille: "a",
    genreCle: "SECRET_TEXT",
    // « api_ », un identifiant, un point, le secret (exemple publié par Close).
    champs: [{ nom: "secret_text", secret: true, forme: /^(?=.{8,500}$)api_[A-Za-z0-9]+\.[A-Za-z0-9]+$/ }],
    sujet: "sales CRM leads, contacts, opportunities, tasks, calls, emails",
    logo: "close",
    hotes: ["api.close.com"],
  },
  {
    id: "folk",
    nom: "folk",
    famille: "a",
    genreCle: "SECRET_TEXT",
    // folk ne publie pas la forme de sa clé : la forme commune.
    champs: [{ nom: "secret_text", secret: true }],
    sujet: "CRM people, companies, groups, notes, tasks",
    logo: "folk",
    hotes: ["api.folk.app"],
  },
  {
    id: "clockify",
    nom: "Clockify",
    famille: "a",
    genreCle: "SECRET_TEXT",
    // Clockify ne publie pas la forme de sa clé : la forme commune.
    champs: [{ nom: "secret_text", secret: true }],
    sujet: "time tracking, projects, clients, tasks, reports",
    logo: "clockify",
    hotes: ["api.clockify.me", "reports.api.clockify.me"],
  },
  {
    id: "deepl",
    nom: "DeepL",
    famille: "a",
    genreCle: "CUSTOM_AUTH",
    // La clé : un UUID, suivi de « :fx » pour le plan gratuit (documentation de DeepL). Le plan choisit l'hôte.
    champs: [
      { nom: "key", secret: true, forme: /^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}(:fx)?$/ },
      { nom: "type", secret: false, valeurs: ["free", "paid"] },
    ],
    sujet: "text translation",
    logo: "deepl",
    hotes: ["api.deepl.com", "api-free.deepl.com"],
  },
];

export const applicationCle = (id: string): ApplicationCle | undefined => APPLICATIONS_CLE.find((a) => a.id === id);

/** La clé d'un titulaire pour une application : la valeur de chaque champ. Jamais journalisée, jamais vue du modèle. */
export type Cle = Record<string, string>;

/** La forme d'une clé quand l'éditeur n'en publie pas : de 8 à 500 lettres, chiffres, « _ » ou « - ». */
export const FORME_COMMUNE = /^[A-Za-z0-9_-]{8,500}$/;

/**
 * Ce que toute valeur de clé respecte, quelle que soit sa forme : des lettres, des chiffres et « _ - . : », 2 000 au plus.
 * Rien qui s'échappe dans un texte (guillemet, barre oblique inverse, espace, retour à la ligne) : la clé se retrouve alors
 * telle quelle dans un message, où sansCle (applications/src/moteur.ts) la masque.
 */
const SURE = /^[A-Za-z0-9_.:-]{1,2000}$/;

/**
 * Une clé bien formée pour cette application : exactement ses champs, chacun dans les lettres de SURE et de la forme que son
 * champ demande (ou dans sa liste de valeurs). Un champ secret a au moins 8 caractères : sansCle ne masque pas plus court.
 */
export function cleValide(a: ApplicationCle, cle: unknown): cle is Cle {
  if (!cle || typeof cle !== "object" || Array.isArray(cle)) return false;
  const c = cle as Record<string, unknown>;
  if (Object.keys(c).length !== a.champs.length) return false;
  return a.champs.every((x) => {
    const v = c[x.nom];
    if (typeof v !== "string" || !SURE.test(v)) return false;
    if (x.secret && v.length < 8) return false;
    return x.valeurs ? x.valeurs.includes(v) : (x.forme ?? FORME_COMMUNE).test(v);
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
