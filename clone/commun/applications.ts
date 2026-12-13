// Les applications à clé d'API (sous-lot 26.4, docs/clone-agent/27-applications-a-cle.md) : la seconde voie de connexion.
// Le titulaire colle sa clé dans une fenêtre de l'app ; l'instance la garde chiffrée ; les intégrations libres (licence MIT)
// tournent dans nos Workers d'applications, appelés par le relais seul. Les applications à bouton (OAuth) restent chez le
// fournisseur de connexions. Rien ici n'est montré au client tel quel : les noms des applications seulement.

import { CHAMPS_FERMES, champsControles, ECRITURES_CONTROLEES } from "./ecritures";
import type { FamilleApplications } from "./familles-applications";
import { ApplicationsInvalides } from "./tables-applications";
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
  /**
   * Un champ qui n'est pas une clé, hors des lettres de SURE, avec sa propre règle : l'adresse du service du titulaire
   * (adresseSure), ou l'identifiant de connexion d'un compte, souvent un e-mail (IDENTIFIANT). Jamais secret.
   */
  sorte?: "adresse" | "identifiant";
  /**
   * Les espaces ASCII ôtées à l'entrée de la clé dans l'instance (brancherCle), avant cleValide et avant l'enregistrement
   * (cleNormalisee) : le mot de passe d'application de WordPress, que WordPress affiche en six groupes de quatre séparés par
   * des espaces. Ce champ seul.
   */
  sansEspaces?: boolean;
  /**
   * Un identifiant (sorte « identifiant ») qui accepte des espaces à l'intérieur (IDENTIFIANT_ESPACES) : l'identifiant de
   * connexion de WordPress, qui peut en avoir (« Jean Dupont »), choix de Julien du 12.12.2026. Ce champ seul ; les autres
   * identifiants (Odoo) gardent IDENTIFIANT.
   */
  espaces?: boolean;
  /** La valeur que la fenêtre propose d'avance, modifiable (l'adresse du service hébergé d'Invoice Ninja). */
  defaut?: string;
  /**
   * Un champ que la fenêtre ne demande jamais : l'instance le déduit des autres champs (cleNormalisee), avant cleValide (26.8,
   * le plan d'un compte DeepL, lu dans sa clé).
   */
  deduit?: (cle: Record<string, unknown>) => string;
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
  /**
   * Le champ de la clé qui donne l'adresse du service (sa boutique, son serveur) : son hôte s'ajoute à `hotes`, pour l'appel
   * qui porte cette clé seulement (applications/src/creer.ts). Ce champ est de la sorte « adresse ».
   */
  hoteDe?: string;
  /**
   * La clé part aussi en « Basic » (base64 de « utilisateur:mot de passe ») : les deux champs que l'intégration y met, le mot
   * de passe absent quand elle envoie « clé: » (Close). sansCle (applications/src/moteur.ts) masque aussi cette forme.
   */
  basic?: { utilisateur: string; motDePasse?: string };
  /**
   * Les actions qui prennent un nom de modèle libre (Odoo : `model`) : le champ, les modèles jamais permis, quelle que soit
   * l'action (« ir.* » : tout ce qui commence par « ir. »), et ceux permis seulement à une action marquée lecture ou
   * recherche (`lectureSeule`, écrits de même), et ceux qu'une écriture ne vise jamais mais qu'une valeur peut lier
   * (`jamaisEcrits` ; modelePermis, modeleLiable). Le Worker d'applications refuse aussi toute valeur qui n'a pas la forme d'un
   * nom de modèle (modelePermis). `champsDe` : l'action de l'intégration par laquelle le Worker lit les champs d'un modèle
   * chez l'éditeur (applications/src/valeurs.ts, lectureDesChamps), pour relire les valeurs d'une écriture (relus,
   * « valeurs ») ; sans elle, ces écritures sont refusées.
   */
  modeles?: { champ: string; refuses: readonly string[]; lectureSeule?: readonly string[]; jamaisEcrits?: readonly string[]; champsDe?: string };
  /**
   * Les champs relus avant tout appel, par action, avec leur règle (choix de Julien du 13.12.2026, Odoo ; commun/odoo.ts) :
   * un domaine, un tri, une méthode et ses arguments, relus par le Worker d'applications et par l'instance ; les valeurs
   * d'une écriture, par le Worker seul, avec les champs du modèle lus chez l'éditeur (applications/src/valeurs.ts).
   */
  relus?: Readonly<Record<string, Readonly<Record<string, Relu>>>>;
  /**
   * Les descriptions de champs vues par le modèle à la place de celles de l'intégration, par action (en anglais). Chacune tient
   * en cent signes : l'instance n'en garde pas plus (src/titulaire/tiers.ts, schemaPropre).
   */
  descriptions?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  /**
   * Une liste fermée d'actions que l'intégration marque `audience: "both"` (pour un écran et pour un agent), offertes en plus
   * de celles marquées « ai » (PandaDoc : l'envoi d'un document et son rappel). Une action de la liste qui ne serait plus
   * marquée « both » n'est plus offerte. Le Worker d'applications (applications/src/moteur.ts, outils) tient cette liste pour
   * ce qu'il offre comme pour ce qu'il fait ; l'instance ne reçoit que sa liste.
   */
  actionsAjoutees?: readonly string[];
  /**
   * Les actions jamais offertes pour cette application, en plus de `custom_api_call` (PandaDoc : `download_document`, qui
   * écrit un fichier par `files.write`, que le contexte du Worker refuse : elle échoue toujours après le téléchargement ;
   * WordPress et PandaDoc : leurs écritures de texte hors des écritures contrôlées, W11).
   */
  actionsExclues?: readonly string[];
  /**
   * Les champs jamais offerts, par action (choix de Julien du 13.12.2026 : `transaction_id` de `update_order` chez
   * WooCommerce). Le Worker d'applications (applications/src/moteur.ts) les ôte du schéma et refuse l'appel qui en porte un,
   * quelle qu'en soit la valeur, tant que l'intégration le déclare : un champ qu'elle ne déclare plus n'est jamais lu. Une
   * action dont un champ exclu est obligatoire n'est pas offerte. Un workflow ne les vise jamais (commun/gestes.ts).
   */
  champsExclus?: Readonly<Record<string, readonly string[]>>;
  /**
   * Une application fermée (W11, choix de Julien du 12.12.2026 : WordPress et PandaDoc) : les actions sans texte libre qui restent à
   * valider, relevées une à une dans l'intégration, ses écritures qui n'ont qu'un identifiant (corbeille, suppression) et
   * les recherches que le plancher du sas garde à valider. Avec les écritures contrôlées (commun/ecritures.ts), ce sont ses
   * seules écritures offertes par le Worker, gardées par l'instance et laissées passer par le sas (actionPermise) : une
   * écriture que l'intégration ajouterait n'est jamais offerte. Une application des écritures contrôlées (P1 : Pipedrive)
   * est fermée même sans cette liste : absente, elle vaut une liste vide.
   */
  actionsSansTexte?: readonly string[];
  /**
   * Les actions au plancher de MEGGA, déclarées ici (W11, choix de Julien du 12.12.2026) : signer, supprimer, mettre à la
   * corbeille. Au plancher quelle que soit leur description, partout où il compte : leur genre (src/titulaire/tiers.ts,
   * genreTiers), la carte et la preuve d'identité d'un « oui » (auPlancherModele). Le plancher lu dans le nom et la
   * description s'y ajoute, jamais ne s'y substitue.
   */
  actionsAuPlancher?: readonly string[];
  /**
   * La clé se donne aussi par la page d'accord de l'éditeur (26.8, choix de Julien du 12.12.2026) : le titulaire n'y donne
   * que l'adresse de son site, l'éditeur crée la clé et la rend (tiers.ts, accordApplication et retourAccord). Les champs
   * restent le secours, quand le site n'offre pas cette page.
   */
  accord?: boolean;
}

/**
 * Une action permise pour une application (actionsSansTexte, W11) : toutes, sans liste fermée et hors des écritures
 * contrôlées ; sinon une lecture, une écriture contrôlée ou une action de la liste. Une application des écritures contrôlées
 * sans liste (Pipedrive) est fermée : aucune autre écriture (P1). `lecture` : le classement de l'intégration (lecture ou
 * recherche) pour le Worker et pour l'instance qui garde sa liste ; le genre gardé (« lire ») pour le sas, qui n'a plus ce
 * classement.
 */
export function actionPermise(a: ApplicationCle, nom: string, lecture: boolean): boolean {
  if (!a.actionsSansTexte && !Object.hasOwn(ECRITURES_CONTROLEES, a.id)) return true;
  return lecture || champsControles(a.id, nom) !== undefined || (a.actionsSansTexte ?? []).includes(nom);
}

/** Une action qu'une application à clé déclare au plancher (actionsAuPlancher, W11) ; faux pour une application inconnue. */
export function auPlancherDeclare(application: string, nom: string): boolean {
  return (applicationCle(application)?.actionsAuPlancher ?? []).includes(nom);
}

/** Les champs jamais offerts d'une action (champsExclus) ; aucun hors de la liste. Seulement une clé propre, jamais une du prototype. */
export function champsExclusDe(a: ApplicationCle, action: string): readonly string[] {
  return a.champsExclus && Object.hasOwn(a.champsExclus, action) ? a.champsExclus[action] : [];
}

/**
 * La règle d'un champ relu avant tout appel (ApplicationCle.relus, commun/odoo.ts) : un domaine, un tri, le nom d'une
 * méthode, ses arguments positionnels, ses arguments nommés, des noms de champs demandés, les valeurs d'une écriture.
 */
export type Relu = "domaine" | "tri" | "methode" | "arguments" | "options" | "champs" | "valeurs";

/** Les champs relus d'une action et leur règle (relus) ; aucun hors de la liste. Seulement des clés propres. */
export function relusDe(a: ApplicationCle, action: string): Readonly<Record<string, Relu>> {
  return a.relus && Object.hasOwn(a.relus, action) ? a.relus[action] : {};
}

/** Notre description d'un champ (descriptions), ou undefined : celle de l'intégration reste. Seulement des clés propres. */
export function descriptionDe(a: ApplicationCle, action: string, champ: string): string | undefined {
  const d = a.descriptions && Object.hasOwn(a.descriptions, action) ? a.descriptions[action] : undefined;
  return d && Object.hasOwn(d, champ) ? d[champ] : undefined;
}

/**
 * Nos descriptions des champs d'Odoo (descriptions), chacune en cent signes au plus : le domaine (commun/odoo.ts,
 * domaineSur), la méthode d'odoo_call_method et ses arguments (methodeSure, argumentsSurs, optionsSures).
 */
const DOMAINE_ODOO = 'JSON list of [field, op, value] on own fields only, no "." or any. Relation: ["x_id", "in", [ids]]';
const METHODE_ODOO = {
  method: "Method: action_* or button_*, message_subscribe, message_unsubscribe or toggle_active.",
  ids: "Record IDs to call the method on, for example [12].",
  args: "Leave empty.",
  kwargs: "JSON object: empty, except partner_ids for message_subscribe/unsubscribe, subtype_ids for subscribe.",
};

// Les familles des Workers d'applications (FAMILLES), dans un module sans import que vitest.config.ts lit aussi.
export { FAMILLES, liaisonApplications, workerApplications, type FamilleApplications, type LiaisonApplications } from "./familles-applications";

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
    // La piece l'envoie en Basic, la clé comme utilisateur, sans mot de passe (« clé: »).
    basic: { utilisateur: "secret_text" },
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
  // P1 (13.12.2026) : une intégration de MEGGA (applications/sources/pipedrive), par le jeton d'API personnel.
  {
    id: "pipedrive",
    nom: "Pipedrive",
    famille: "a",
    genreCle: "SECRET_TEXT",
    // La forme commune, tant qu'un vrai jeton n'a pas confirmé la sienne (40 lettres minuscules et chiffres).
    champs: [{ nom: "secret_text", secret: true }],
    sujet: "sales CRM persons, open deals, pipeline stages, tasks",
    logo: "pipedrive",
    hotes: ["api.pipedrive.com"],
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
    // La clé : un UUID, suivi de « :fx » pour le plan gratuit (documentation de DeepL). Le plan choisit l'hôte ; il est lu
    // dans la clé, jamais demandé (26.8).
    champs: [
      { nom: "key", secret: true, forme: /^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}(:fx)?$/ },
      { nom: "type", secret: false, valeurs: ["free", "paid"], deduit: (c) => (typeof c.key === "string" && c.key.endsWith(":fx") ? "free" : "paid") },
    ],
    sujet: "text translation",
    logo: "deepl",
    hotes: ["api.deepl.com", "api-free.deepl.com"],
  },
  // W11 (12.12.2026) : un paquet publié, tel quel. Sa vérification de la clé avale toute erreur (un 429 ou une panne y
  // deviendrait une clé refusée) : la nôtre la remplace (applications/src/sondes.ts).
  {
    id: "pandadoc",
    nom: "PandaDoc",
    famille: "a",
    genreCle: "SECRET_TEXT",
    // PandaDoc ne publie pas la forme de sa clé : la forme commune. La piece la pose en « API-Key <clé> ».
    champs: [{ nom: "secret_text", secret: true }],
    sujet: "documents and contracts sent for e-signature, templates, contacts",
    logo: "pandadoc",
    hotes: ["api.pandadoc.com"],
    // Envoyer un document en brouillon à ses destinataires, et leur rappeler de le signer : marquées « both ».
    actionsAjoutees: ["send_document", "send_document_reminder"],
    // Joindre un fichier à un document : une adresse de fichier et un nom écrits par le modèle, hors des écritures contrôlées.
    actionsExclues: ["download_document", "add_document_attachment"],
    // Fermée (W11) : ses écritures sont toutes dans la table des écritures contrôlées ; ses trois lectures (un document, sa
    // recherche, ses pièces jointes) restent des lectures dans l'instance. Aucune action sans texte libre en plus.
    actionsSansTexte: [],
    // Au plancher (W11) : envoyer un document à signer et rappeler de le signer, quoi que dise leur description.
    actionsAuPlancher: ["send_document", "send_document_reminder"],
  },
  // La famille « b » (lot du 07.12.2026) : l'adresse du service est dans la clé du titulaire (hoteDe), contrôlée par
  // adresseSure. Aucun hôte fixe : seulement celui de la clé de l'appel.
  {
    id: "invoiceninja",
    nom: "Invoice Ninja",
    famille: "b",
    genreCle: "CUSTOM_AUTH",
    champs: [
      // https://invoicing.co pour le service hébergé, ou l'adresse du serveur du titulaire.
      { nom: "base_url", secret: false, sorte: "adresse", defaut: "https://invoicing.co" },
      // Le jeton d'API (Settings > Account Management > API Tokens) ; Invoice Ninja ne publie pas sa forme.
      { nom: "access_token", secret: true },
    ],
    sujet: "invoices, quotes, recurring invoices, payments, credits, clients, products, expenses, tasks, projects, vendors",
    logo: "invoiceninja",
    hotes: [],
    hoteDe: "base_url",
  },
  {
    id: "odoo",
    nom: "Odoo",
    famille: "b",
    // Le téléchargement d'une pièce jointe n'est pas offert (choix de Julien du 13.12.2026).
    actionsExclues: ["odoo_download_attachment"],
    // Les factures et les commandes de vente par leurs actions à elles : au plancher, comme par le modèle (commun/odoo.ts).
    // Un message posté sur un enregistrement aussi, quels que soient le modèle et le genre du message, et un fichier joint à
    // un enregistrement.
    actionsAuPlancher: ["odoo_create_invoice", "odoo_post_invoice", "odoo_create_sale_order", "odoo_confirm_sale_order", "odoo_post_message", "odoo_attach_file"],
    genreCle: "CUSTOM_AUTH",
    // Pas de champ « port » : toujours 443, le port par défaut de l'intégration.
    champs: [
      { nom: "base_url", secret: false, sorte: "adresse" },
      // Le nom d'une base Odoo : des lettres, des chiffres, « _ . - », une lettre ou un chiffre d'abord.
      { nom: "database", secret: false, forme: /^[A-Za-z0-9][A-Za-z0-9_.-]{0,62}$/ },
      // L'identifiant de connexion, souvent un e-mail.
      { nom: "username", secret: false, sorte: "identifiant" },
      // La clé d'API d'un utilisateur (My Profile > Account Security) ; Odoo ne publie pas sa forme.
      { nom: "api_key", secret: true },
    ],
    sujet: "ERP: contacts, CRM leads, sales orders, invoices, products, projects, tasks, any model",
    logo: "odoo",
    hotes: [],
    hoteDe: "base_url",
    // Les modèles qui gardent des secrets (database.secret, smtp_pass, clés d'API, fournisseurs de paiement et de connexion,
    // réglages des terminaux de paiement) ou la configuration du serveur : jamais visés par le champ `model`, même avec une
    // clé d'administrateur. Un modèle de paiement visé par ce champ ne sert qu'à une lecture (choix de Julien du 13.12.2026).
    // Les utilisateurs, les groupes, le site et les assistants du portail et des mots de passe ne sont jamais écrits, mais
    // une valeur peut les lier (choix de Julien du même jour). Tout ce qui envoie un message (mail.*, sms.*, mailing.*,
    // snailmail.*, whatsapp.* : les e-mails, le fil des messages, les abonnés, les activités, les modèles d'e-mail, les SMS,
    // les campagnes, les lettres, WhatsApp) se lit seulement : aucune écriture ni méthode ne le vise, aucune ligne liée ne
    // le crée, un many2one le lie (choix de Julien du 14.12.2026).
    modeles: {
      champ: "model",
      refuses: [
        "ir.*", "base.*", "res.users.apikeys*", "ir.mail_server", "fetchmail.server", "payment.provider", "pos.payment.method", "auth.oauth.provider", "res.config.settings", "bus.*", "iap.*",
        "certificate.*",
      ],
      lectureSeule: ["payment.*", "account.payment", "account.payment.register", "account.batch.payment"],
      jamaisEcrits: [
        "res.users*", "res.groups*", "website", "portal.wizard*", "change.password*", "mail.*", "sms.*", "mailing.*", "snailmail.*",
        "whatsapp.*",
      ],
      champsDe: "odoo_call_method",
    },
    // Choix de Julien du 13.12.2026 : un domaine ne porte que des conditions sur les champs du modèle lui-même, avec un
    // opérateur de la liste fermée, un tri aucun « . » ; aucun champ secret n'est demandé, filtré, trié ni écrit ; une méthode appelée est un bouton (action_, button_) ou l'une des trois de la liste, sans argument, sauf les
    // abonnés d'un suivi ; les valeurs d'une écriture ne visent que des champs connus du modèle et des modèles liés permis
    // en écriture, chemins liés compris.
    relus: {
      odoo_count_records: { domain: "domaine" },
      odoo_search_records: { domain: "domaine", order: "tri", fields: "champs" },
      odoo_get_records: { fields: "champs" },
      odoo_get_model_fields: { field_names: "champs" },
      odoo_name_search: { domain: "domaine" },
      odoo_call_method: { method: "methode", args: "arguments", kwargs: "options" },
      odoo_create_record: { values: "valeurs" },
      odoo_update_records: { values: "valeurs" },
    },
    descriptions: {
      odoo_count_records: { domain: DOMAINE_ODOO },
      odoo_search_records: { domain: DOMAINE_ODOO },
      odoo_name_search: { domain: DOMAINE_ODOO },
      odoo_call_method: METHODE_ODOO,
    },
  },
  {
    id: "woocommerce",
    nom: "WooCommerce",
    famille: "b",
    genreCle: "CUSTOM_AUTH",
    champs: [
      { nom: "baseUrl", secret: false, sorte: "adresse" },
      // « ck_ » et « cs_ », puis 40 caractères hexadécimaux (le code de WooCommerce, wc_rand_hash). Les deux sont masqués.
      { nom: "consumerKey", secret: true, forme: /^ck_[0-9A-Fa-f]{40}$/ },
      { nom: "consumerSecret", secret: true, forme: /^cs_[0-9A-Fa-f]{40}$/ },
    ],
    sujet: "online store: orders, refunds, products, customers, coupons, sales reports",
    logo: "woocommerce",
    hotes: [],
    hoteDe: "baseUrl",
    // La piece envoie « consumerKey:consumerSecret » en Basic.
    basic: { utilisateur: "consumerKey", motDePasse: "consumerSecret" },
    // La référence du paiement d'une commande, jamais offerte (choix de Julien du 13.12.2026). update_order garde id, status
    // et customer_note.
    champsExclus: { update_order: ["transaction_id"] },
    // La page d'accord de WooCommerce (/wc-auth/v1/authorize) : la boutique envoie la clé et le secret à la console.
    accord: true,
  },
  // W11 (12.12.2026) : WordPress installé chez le titulaire, un paquet publié, tel quel. Sa vérification de la clé lit une
  // route publique, qui répond sans la clé : la nôtre la remplace (applications/src/sondes.ts).
  {
    id: "wordpress",
    nom: "WordPress",
    famille: "b",
    genreCle: "CUSTOM_AUTH",
    champs: [
      // L'adresse du site ; la piece y ajoute « /wp-json/wp/v2 », après en avoir ôté les barres finales.
      { nom: "website_url", secret: false, sorte: "adresse" },
      // L'identifiant de connexion, ou l'e-mail, que WordPress accepte aussi. Il peut avoir des espaces à l'intérieur (espaces).
      { nom: "username", secret: false, sorte: "identifiant", espaces: true },
      // Un mot de passe d'application (Users > Profile > Application Passwords) : 24 lettres et chiffres, que WordPress
      // affiche en six groupes de quatre. Les espaces sont ôtées à l'entrée (cleNormalisee).
      { nom: "password", secret: true, forme: /^[A-Za-z0-9]{24}$/, sansEspaces: true },
    ],
    sujet: "website: posts, pages, categories, tags, comments, media, users",
    logo: "wordpress",
    hotes: [],
    hoteDe: "website_url",
    // La piece envoie « username:password » en Basic.
    basic: { utilisateur: "username", motDePasse: "password" },
    // Les écritures de texte hors des écritures contrôlées (W11, commun/ecritures.ts, choix de Julien du 12.12.2026) : un
    // commentaire, une catégorie, une étiquette, les textes d'un média. Le texte d'un titre, d'un article ou d'une page part
    // seulement converti par le sas ; ces quatre ne partent pas. Ni modifier un article ou une page : sur un article déjà
    // publié, le nouveau texte serait en ligne dès l'appel, et un appel ne fait que des brouillons. Ni modérer un
    // commentaire : l'approuver publie le texte d'un inconnu, que la carte ne montre pas. Supprimer ou mettre à la corbeille
    // n'écrivent aucun texte : offerts.
    actionsExclues: ["create_comment", "create_category", "create_tag", "update_media_details", "update_blog_post", "update_page", "moderate_comment"],
    // Fermée (W11) : hors des écritures contrôlées, seules ces actions sans texte libre restent à valider. Mettre à la
    // corbeille, supprimer : un identifiant. Et les deux recherches que le plancher garde à valider, leur description nommant
    // trash_post et trash_page.
    actionsSansTexte: ["delete_category", "delete_comment", "delete_media", "delete_post_permanently", "delete_tag", "trash_page", "trash_post", "list_pages", "list_posts"],
    // Au plancher (W11) : mettre à la corbeille et supprimer, quoi que dise leur description.
    actionsAuPlancher: ["trash_post", "trash_page", "delete_post_permanently", "delete_category", "delete_comment", "delete_media", "delete_tag"],
    // La page d'accord de WordPress (authorize-application.php, depuis WordPress 5.6) : le mot de passe d'application revient
    // dans l'adresse de retour.
    accord: true,
  },
];

export const applicationCle = (id: string): ApplicationCle | undefined => APPLICATIONS_CLE.find((a) => a.id === id);

/**
 * Chaque écriture contrôlée d'une application à clé a ses champs fermés (relecture de sécurité de S2a) : sans eux, tout champ
 * hors des textes contrôlés partirait sans contrôle (commun/ecritures.ts, hors), un statut publié ou un auteur choisi. Sur la
 * voie du fournisseur de connexions (HubSpot), les autres champs restent ouverts, comme avant S2a. Sinon le clone, le relais
 * et le Worker d'applications ne démarrent pas.
 */
export function ecrituresCleFermees(
  applications: readonly ApplicationCle[],
  ecritures: Readonly<Record<string, Readonly<Record<string, unknown>>>> = ECRITURES_CONTROLEES,
  fermes: Readonly<Record<string, Readonly<Record<string, unknown>>>> = CHAMPS_FERMES,
): void {
  for (const a of applications) {
    if (!Object.hasOwn(ecritures, a.id)) continue;
    for (const outil of Object.keys(ecritures[a.id]))
      if (!Object.hasOwn(fermes, a.id) || !Object.hasOwn(fermes[a.id], outil))
        throw new ApplicationsInvalides(`${a.id}.json, ecritures_controlees, ${outil} : application à clé sans champs fermés pour cet outil`);
  }
}
ecrituresCleFermees(APPLICATIONS_CLE);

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
 * L'identifiant de connexion d'un compte (sorte « identifiant ») : un e-mail, ou un nom de connexion sans domaine
 * (« admin »). Des lettres, des chiffres, « . _ + - », un seul « @ » suivi d'un domaine ; ni espace, ni guillemet, ni barre
 * oblique inverse. 254 caractères au plus.
 */
const IDENTIFIANT = /^(?=.{1,254}$)[A-Za-z0-9._+-]+(@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+)?$/;
/**
 * Le même, avec des espaces ASCII à l'intérieur de la partie avant « @ » (ChampCle.espaces) : jamais au bord (le trim de
 * cleNormalisee les ôte), jamais « : » (il couperait « identifiant:mot de passe » en Basic), ni tabulation, ni caractère de
 * contrôle, ni espace insécable. 254 caractères au plus.
 */
const IDENTIFIANT_ESPACES = /^(?=.{1,254}$)[A-Za-z0-9._+-]+( +[A-Za-z0-9._+-]+)*(@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+)?$/;

/**
 * Les suffixes refusés dans l'adresse d'un service : les noms qui ne sont pas publics (RFC 6761, 6762, 8375 et l'usage) et
 * les domaines de MEGGA et de ses Workers, que le Worker d'applications ne doit jamais joindre au nom d'un titulaire.
 */
const SUFFIXES_REFUSES = [
  "localhost", "local", "localdomain", "internal", "intranet", "private", "corp", "lan", "home", "arpa", "test", "example",
  "invalid", "onion", "megga.ai", "megga.dev", "megga.sh", "workers.dev",
];

/** Un nom d'hôte public : des étiquettes de lettres, de chiffres et de tirets, au moins un point, un domaine final en lettres. */
const HOTE = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/**
 * L'adresse d'un service donnée par le titulaire (sorte « adresse ») : rendue sous une forme sûre, « https://hôte » suivi
 * d'un chemin éventuel, sans barre finale ; null si elle n'est pas acceptée. Une fonction pure, appelée par cleValide (refus
 * avant tout appel), par le relais et par le Worker d'applications (deuxième contrôle, puis l'hôte permis de l'appel).
 *
 * Acceptée : https seulement, sans identifiants (« user:pass@ »), sans port (443, le port par défaut), sans requête ni
 * fragment. Le chemin, des segments de lettres, chiffres et « . _ ~ - », jamais « . » ni « .. » seuls. L'hôte : un nom public
 * (au moins un point, un domaine final en lettres, donc jamais une adresse IP, en quelque écriture que ce soit), en ASCII,
 * sans étiquette punycode (« xn-- »), hors des suffixes de SUFFIXES_REFUSES. 300 caractères au plus.
 *
 * Limite : un nom public qui pointe vers une adresse privée n'est pas vu ici (le DNS n'est pas lu).
 */
export function adresseSure(v: unknown): string | null {
  if (typeof v !== "string" || v.length > 300) return null;
  const m = /^https:\/\/([A-Za-z0-9.-]+)((?:\/[A-Za-z0-9._~-]+)*)\/?$/.exec(v);
  if (!m) return null;
  const hote = m[1].toLowerCase();
  const chemin = m[2];
  if (!HOTE.test(hote)) return null;
  const etiquettes = hote.split(".");
  if (etiquettes.some((e) => e.startsWith("xn--"))) return null;
  if (SUFFIXES_REFUSES.some((s) => hote === s || hote.endsWith(`.${s}`))) return null;
  if (chemin.split("/").some((s) => s === "." || s === "..")) return null;
  return `https://${hote}${chemin}`;
}

/** Deux hôtes qui ne diffèrent que par un « www. » en tête de l'un (« exemple.ch » et « www.exemple.ch »). */
const hotesJumeaux = (a: string, b: string) => (b === `www.${a}` && !a.startsWith("www.")) || (a === `www.${b}` && !b.startsWith("www."));

/**
 * Deux adresses sûres du même site à « www. » près (26.8) : chacune telle qu'adresseSure la rend, le même chemin, et des
 * hôtes jumeaux. Le relais et l'instance n'acceptent une adresse adoptée par le Worker d'applications qu'ainsi.
 */
export function adressesJumelles(a: unknown, b: unknown): boolean {
  if (typeof a !== "string" || typeof b !== "string" || adresseSure(a) !== a || adresseSure(b) !== b) return false;
  const x = new URL(a);
  const y = new URL(b);
  return x.pathname === y.pathname && hotesJumeaux(x.hostname, y.hostname);
}

/**
 * L'adresse adoptée après une redirection (26.8) : le site répond à `demandee` (une requête faite sur `adresse`) par une
 * redirection vers la même adresse à « www. » près, en https, sans port ni identifiants, au même chemin et à la même requête.
 * Rendue : `adresse` refaite sur l'autre hôte, contrôlée de nouveau par adresseSure ; null pour toute autre redirection (un
 * autre hôte, un autre chemin, http, une adresse relative). Une fonction pure : elle ne suit rien.
 */
export function adresseJumelle(adresse: string, demandee: string, lieu: string | null | undefined): string | null {
  if (!lieu || adresseSure(adresse) !== adresse) return null;
  let d: URL;
  let l: URL;
  try {
    d = new URL(demandee);
    l = new URL(lieu, d);
  } catch {
    return null;
  }
  const a = new URL(adresse);
  if (d.hostname !== a.hostname || l.protocol !== "https:" || l.port || l.username || l.password || l.hash) return null;
  if (l.pathname !== d.pathname || l.search !== d.search || !hotesJumeaux(d.hostname, l.hostname)) return null;
  const adoptee = adresseSure(`https://${l.hostname}${a.pathname === "/" ? "" : a.pathname}`);
  return adoptee !== null && adressesJumelles(adresse, adoptee) ? adoptee : null;
}

/** La forme d'un nom de modèle Odoo : des minuscules, des chiffres, « _ », séparés par des points. 128 caractères au plus. */
const NOM_MODELE = /^(?=.{1,128}$)[a-z0-9_]+(\.[a-z0-9_]+)*$/;

/** Un nom de modèle dans une liste de ApplicationCle.modeles : une entrée finie par « * » vaut tout ce qui commence par ce qui la précède. */
const dansListe = (liste: readonly string[], v: string) => liste.some((r) => (r.endsWith("*") ? v.startsWith(r.slice(0, -1)) : v === r));

/**
 * Un nom de modèle que le modèle de langue peut viser (ApplicationCle.modeles) : de la forme d'un nom de modèle, hors des
 * modèles refusés ; un modèle en lecture seule ou jamais écrit, seulement pour une lecture (`lecture` : une action marquée
 * lecture ou recherche).
 */
export function modelePermis(a: ApplicationCle, v: unknown, lecture: boolean): boolean {
  if (!a.modeles) return true;
  if (typeof v !== "string" || !NOM_MODELE.test(v) || dansListe(a.modeles.refuses, v)) return false;
  return lecture || (!dansListe(a.modeles.lectureSeule ?? [], v) && !dansListe(a.modeles.jamaisEcrits ?? [], v));
}

/**
 * Un modèle qu'une valeur d'écriture peut lier (applications/src/valeurs.ts) : de la forme d'un nom de modèle, hors des
 * modèles refusés et en lecture seule. Un modèle jamais écrit se lie, sans y créer ni y modifier de ligne.
 */
export function modeleLiable(a: ApplicationCle, v: unknown): boolean {
  if (!a.modeles) return true;
  if (typeof v !== "string" || !NOM_MODELE.test(v) || dansListe(a.modeles.refuses, v)) return false;
  return !dansListe(a.modeles.lectureSeule ?? [], v);
}

/** L'hôte d'une adresse sûre (adresseSure), ou null. */
export function hoteSur(v: unknown): string | null {
  const a = adresseSure(v);
  return a === null ? null : new URL(a).hostname;
}

/**
 * Les hôtes qu'un appel avec cette clé peut joindre : ceux de l'application, plus celui de l'adresse de la clé (hoteDe).
 * null si l'adresse de la clé n'est pas sûre. Rien d'autre : ni l'hôte d'un autre titulaire, ni celui d'un appel précédent.
 */
export function hotesDeLaCle(a: ApplicationCle, cle: Cle): ReadonlySet<string> | null {
  const l = new Set(a.hotes);
  if (a.hoteDe) {
    const h = hoteSur(cle[a.hoteDe]);
    if (h === null) return null;
    l.add(h);
  }
  return l;
}

/**
 * La clé telle que l'instance la garde (brancherCle), avant cleValide et avant l'enregistrement : chaque champ de
 * l'application ôté des blancs du début et de la fin (26.8, une clé collée avec son retour à la ligne) ; les espaces ASCII
 * ôtées partout des seuls champs qui le demandent (ChampCle.sansEspaces, le mot de passe d'application de WordPress) ; les
 * champs déduits posés (ChampCle.deduit, le plan DeepL), à la place de toute valeur reçue. Rien d'autre ne change : un
 * champ de trop ou une clé qui n'est pas un objet restent tels quels, et cleValide en juge. Le relais et le Worker
 * d'applications ne normalisent rien : une clé qui leur arrive avec une espace est refusée.
 */
export function cleNormalisee(a: ApplicationCle, cle: unknown): unknown {
  if (!cle || typeof cle !== "object" || Array.isArray(cle)) return cle;
  const c: Record<string, unknown> = { ...(cle as Record<string, unknown>) };
  for (const x of a.champs) {
    const v = c[x.nom];
    if (typeof v === "string") c[x.nom] = x.sansEspaces ? v.trim().replaceAll(" ", "") : v.trim();
  }
  for (const x of a.champs) if (x.deduit) c[x.nom] = x.deduit(c);
  return c;
}

/**
 * Une clé bien formée pour cette application : exactement ses champs, chacun dans les lettres de SURE et de la forme que son
 * champ demande (ou dans sa liste de valeurs). Un champ secret a au moins 8 caractères : sansCle ne masque pas plus court. Un
 * champ d'une autre sorte suit sa propre règle (adresseSure, IDENTIFIANT), hors de SURE, et n'est jamais secret.
 */
export function cleValide(a: ApplicationCle, cle: unknown): cle is Cle {
  if (!cle || typeof cle !== "object" || Array.isArray(cle)) return false;
  const c = cle as Record<string, unknown>;
  if (Object.keys(c).length !== a.champs.length) return false;
  return a.champs.every((x) => {
    const v = c[x.nom];
    if (typeof v !== "string") return false;
    if (x.sorte === "adresse") return !x.secret && adresseSure(v) !== null;
    if (x.sorte === "identifiant") return !x.secret && (x.espaces ? IDENTIFIANT_ESPACES : IDENTIFIANT).test(v);
    if (!SURE.test(v)) return false;
    if (x.secret && v.length < 8) return false;
    return x.valeurs ? x.valeurs.includes(v) : (x.forme ?? FORME_COMMUNE).test(v);
  });
}

/** Ce qu'un Worker d'applications sait faire, par RPC ; seul le relais l'appelle. */
export interface ApplicationsRpc {
  /** Les actions d'une application, prêtes pour le sas : nom, description, schéma, marques de lecture ou de destruction. */
  outils(d: { application: string }): Promise<{ outils: OutilTiers[] }>;
  /**
   * La clé est-elle acceptée par l'application ? Rien d'autre ne revient : ni message, ni compte. `adresse` : pour une
   * application à page d'accord (WordPress, WooCommerce), l'adresse du site adoptée après une redirection à « www. » près
   * (adresseJumelle), quand la clé y est acceptée ; l'instance la garde à la place de celle donnée.
   */
  verifier(d: { application: string; cle: Cle }): Promise<{ valide: boolean; adresse?: string }>;
  /**
   * La page d'accord de l'éditeur sur ce site (26.8, une application marquée `accord`) : son adresse, lue sur le site, ou null
   * s'il ne l'offre pas. Seul l'hôte de l'adresse est joint ; une seule redirection est suivie, vers la même adresse à
   * « www. » près (adresseJumelle), dans un second appel à ce seul hôte : `adresse` est alors l'adresse adoptée.
   */
  accord(d: { application: string; adresse: string }): Promise<{ point: string | null; adresse?: string }>;
  /** Faire une action avec la clé du titulaire. */
  executer(d: { application: string; action: string; cle: Cle; arguments: Record<string, unknown> }): Promise<ReponseTiers>;
  /** Les avis de licence des intégrations portées, tels que leurs licences les demandent. */
  licences(): Promise<string>;
}
