// Les fichiers des applications (lot S2a du plan 29, docs/clone-agent/29-plan-80-workflows.md, « Un fichier par
// application ») : ce qui est déclaratif pour une application, écrit et relu par MEGGA dans
// atelier/gabarits/catalogue/_applications/<application>.json, livré avec le code. Chaque fichier porte la part de son
// application dans les tables d'avant S2a (ses textes libres, ses lectures déclarées, ses coupes de réponse, ses écritures
// contrôlées…), chacune dans sa section ; jamais une expression régulière, jamais une fonction. Un fichier invalide empêche
// le clone, le relais et le Worker d'applications de démarrer, jamais en silence.
//
// Ce module n'importe que les fichiers JSON (et un type, commun/formes.ts) : il lit chacun, sur le modèle de lireGeste (commun/gestes.ts), clés exactes à
// chaque niveau, types, bornes, noms à leur forme, jamais « __proto__ », « constructor » ni « prototype » ; une même clé de
// table (une coupe, un filtre, un geste) dans deux fichiers est refusée. Toute faute lève ApplicationsInvalides, avec le
// fichier, la section et la clé : aucune réparation, aucun repli. Les noms fermés (une forme de commun/ecritures.ts, une
// conversion des micros, une colonne ou un comportement de commun/gestes.ts) ne sont lus ici que pour leur forme : le module
// qui les possède les résout, et refuse un nom hors de sa liste (`lieu` dit où). Les règles qui croisent la table des gestes (une coupe nommée
// par une correspondance, une lecture déclarée sans geste) restent celles des vérifications de commun/gestes.ts.
//
// Les tables rebâties ici gardent l'ordre d'insertion d'avant S2a : l'ordre de FICHIERS_APPLICATIONS est celui des tables
// d'alors, puis les applications sans part à l'ordre près, par ordre alphabétique. Une application nouvelle se met à la fin.

import airtable from "../../atelier/gabarits/catalogue/_applications/airtable.json";
import brevo from "../../atelier/gabarits/catalogue/_applications/brevo.json";
import close from "../../atelier/gabarits/catalogue/_applications/close.json";
import folk from "../../atelier/gabarits/catalogue/_applications/folk.json";
import github from "../../atelier/gabarits/catalogue/_applications/github.json";
import google_analytics from "../../atelier/gabarits/catalogue/_applications/google_analytics.json";
import google_search_console from "../../atelier/gabarits/catalogue/_applications/google_search_console.json";
import googleads from "../../atelier/gabarits/catalogue/_applications/googleads.json";
import greenhouse from "../../atelier/gabarits/catalogue/_applications/greenhouse.json";
import hubspot from "../../atelier/gabarits/catalogue/_applications/hubspot.json";
import invoiceninja from "../../atelier/gabarits/catalogue/_applications/invoiceninja.json";
import linear from "../../atelier/gabarits/catalogue/_applications/linear.json";
import linkedin from "../../atelier/gabarits/catalogue/_applications/linkedin.json";
import mailchimp from "../../atelier/gabarits/catalogue/_applications/mailchimp.json";
import mailerlite from "../../atelier/gabarits/catalogue/_applications/mailerlite.json";
import notion from "../../atelier/gabarits/catalogue/_applications/notion.json";
import odoo from "../../atelier/gabarits/catalogue/_applications/odoo.json";
import pandadoc from "../../atelier/gabarits/catalogue/_applications/pandadoc.json";
import pipedrive from "../../atelier/gabarits/catalogue/_applications/pipedrive.json";
import quickbooks from "../../atelier/gabarits/catalogue/_applications/quickbooks.json";
import slack from "../../atelier/gabarits/catalogue/_applications/slack.json";
import stripe from "../../atelier/gabarits/catalogue/_applications/stripe.json";
import typeform from "../../atelier/gabarits/catalogue/_applications/typeform.json";
import woocommerce from "../../atelier/gabarits/catalogue/_applications/woocommerce.json";
import wordpress from "../../atelier/gabarits/catalogue/_applications/wordpress.json";
import zendesk from "../../atelier/gabarits/catalogue/_applications/zendesk.json";
import klaviyo from "../../atelier/gabarits/catalogue/_applications/klaviyo.json";
import clockify from "../../atelier/gabarits/catalogue/_applications/clockify.json";
import deepl from "../../atelier/gabarits/catalogue/_applications/deepl.json";
import trello from "../../atelier/gabarits/catalogue/_applications/trello.json";
import asana from "../../atelier/gabarits/catalogue/_applications/asana.json";
import clickup from "../../atelier/gabarits/catalogue/_applications/clickup.json";
import jira from "../../atelier/gabarits/catalogue/_applications/jira.json";
import monday from "../../atelier/gabarits/catalogue/_applications/monday.json";
import microsoft_planner from "../../atelier/gabarits/catalogue/_applications/microsoft_planner.json";
import confluence from "../../atelier/gabarits/catalogue/_applications/confluence.json";
import coda from "../../atelier/gabarits/catalogue/_applications/coda.json";
import salesforce from "../../atelier/gabarits/catalogue/_applications/salesforce.json";
import zoho from "../../atelier/gabarits/catalogue/_applications/zoho.json";
import attio from "../../atelier/gabarits/catalogue/_applications/attio.json";
import capsule_crm from "../../atelier/gabarits/catalogue/_applications/capsule_crm.json";
import dynamics365 from "../../atelier/gabarits/catalogue/_applications/dynamics365.json";
import freeagent from "../../atelier/gabarits/catalogue/_applications/freeagent.json";
import zoho_books from "../../atelier/gabarits/catalogue/_applications/zoho_books.json";
import zoho_invoice from "../../atelier/gabarits/catalogue/_applications/zoho_invoice.json";
import microsoft_teams from "../../atelier/gabarits/catalogue/_applications/microsoft_teams.json";
import freshservice from "../../atelier/gabarits/catalogue/_applications/freshservice.json";
import reddit from "../../atelier/gabarits/catalogue/_applications/reddit.json";
import pinterest from "../../atelier/gabarits/catalogue/_applications/pinterest.json";
import metaads from "../../atelier/gabarits/catalogue/_applications/metaads.json";
import tiktok_ads from "../../atelier/gabarits/catalogue/_applications/tiktok_ads.json";
import kit from "../../atelier/gabarits/catalogue/_applications/kit.json";
import omnisend from "../../atelier/gabarits/catalogue/_applications/omnisend.json";
import chargebee from "../../atelier/gabarits/catalogue/_applications/chargebee.json";
import bitbucket from "../../atelier/gabarits/catalogue/_applications/bitbucket.json";
import workable from "../../atelier/gabarits/catalogue/_applications/workable.json";
import formbricks from "../../atelier/gabarits/catalogue/_applications/formbricks.json";
import ghost from "../../atelier/gabarits/catalogue/_applications/ghost.json";
import harvest from "../../atelier/gabarits/catalogue/_applications/harvest.json";
import toggl from "../../atelier/gabarits/catalogue/_applications/toggl.json";
import instagram from "../../atelier/gabarits/catalogue/_applications/instagram.json";
import google_business_profile from "../../atelier/gabarits/catalogue/_applications/google_business_profile.json";
import youtube from "../../atelier/gabarits/catalogue/_applications/youtube.json";
import googlesheets from "../../atelier/gabarits/catalogue/_applications/googlesheets.json";
import googledocs from "../../atelier/gabarits/catalogue/_applications/googledocs.json";
import googledrive from "../../atelier/gabarits/catalogue/_applications/googledrive.json";
import googlesuper from "../../atelier/gabarits/catalogue/_applications/googlesuper.json";
import excel from "../../atelier/gabarits/catalogue/_applications/excel.json";
import microsoft_word from "../../atelier/gabarits/catalogue/_applications/microsoft_word.json";
import one_drive from "../../atelier/gabarits/catalogue/_applications/one_drive.json";
import dropbox from "../../atelier/gabarits/catalogue/_applications/dropbox.json";
import box from "../../atelier/gabarits/catalogue/_applications/box.json";
import agence from "../../atelier/gabarits/catalogue/_applications/agence.json";
import type { DeclarationForme } from "./formes";

/** Chaque fichier livré, par son nom (sans « .json »), dans l'ordre des tables (plus haut). */
export const FICHIERS_APPLICATIONS: readonly (readonly [string, unknown])[] = Object.freeze([
  ["github", github],
  ["linear", linear],
  ["notion", notion],
  ["airtable", airtable],
  ["brevo", brevo],
  ["mailerlite", mailerlite],
  ["close", close],
  ["folk", folk],
  ["invoiceninja", invoiceninja],
  ["odoo", odoo],
  ["stripe", stripe],
  ["mailchimp", mailchimp],
  ["wordpress", wordpress],
  ["pandadoc", pandadoc],
  ["pipedrive", pipedrive],
  ["hubspot", hubspot],
  ["google_analytics", google_analytics],
  ["google_search_console", google_search_console],
  ["googleads", googleads],
  ["greenhouse", greenhouse],
  ["linkedin", linkedin],
  ["quickbooks", quickbooks],
  ["slack", slack],
  ["typeform", typeform],
  ["woocommerce", woocommerce],
  ["zendesk", zendesk],
  // Les applications à clé sans autre part (S2e), à la fin, dans l'ordre d'APPLICATIONS_CLE.
  ["klaviyo", klaviyo],
  ["clockify", clockify],
  ["deepl", deepl],
  // Le lot A1 du plan 29 : la gestion de projet, sur la voie du fournisseur de connexions.
  ["trello", trello],
  ["asana", asana],
  ["clickup", clickup],
  ["jira", jira],
  ["monday", monday],
  ["microsoft_planner", microsoft_planner],
  // Le lot A1, les documents : Confluence sur la voie du fournisseur de connexions, Coda par sa clé.
  ["confluence", confluence],
  ["coda", coda],
  // Le lot A2 du plan 29 : le CRM, sur la voie du fournisseur de connexions.
  ["salesforce", salesforce],
  ["zoho", zoho],
  ["attio", attio],
  ["capsule_crm", capsule_crm],
  ["dynamics365", dynamics365],
  // Le lot A2, la comptabilité et la facturation, sur la même voie.
  ["freeagent", freeagent],
  ["zoho_books", zoho_books],
  ["zoho_invoice", zoho_invoice],
  // Le lot A3 du plan 29 : Microsoft Teams sur la voie du fournisseur de connexions, Freshservice par sa clé.
  ["microsoft_teams", microsoft_teams],
  ["freshservice", freshservice],
  // Le lot A4 du plan 29 : Reddit et Pinterest publient, Meta Ads et TikTok Ads rendent le rapport de la semaine, Kit et
  // Omnisend les résultats des campagnes ; tous sur la voie du fournisseur de connexions.
  ["reddit", reddit],
  ["pinterest", pinterest],
  ["metaads", metaads],
  ["tiktok_ads", tiktok_ads],
  ["kit", kit],
  ["omnisend", omnisend],
  // Le lot A5 du plan 29 : Chargebee par sa clé, en lecture seule.
  ["chargebee", chargebee],
  // Le lot A6 du plan 29 : Bitbucket lit une demande de fusion, sur la voie du fournisseur de connexions ; Workable lit les
  // candidatures d'un poste, par sa clé.
  ["bitbucket", bitbucket],
  ["workable", workable],
  // Le lot A7 du plan 29 : Formbricks lit les réponses d'une enquête, Ghost crée un article en brouillon, chacun par sa clé.
  ["formbricks", formbricks],
  ["ghost", ghost],
  // Le lot A9 du plan 29 : le temps passé par client, Harvest sur la voie du fournisseur de connexions, Toggl Track par sa clé,
  // en lecture seule.
  ["harvest", harvest],
  ["toggl", toggl],
  // La vague W19 du plan 29 : les statistiques d'Instagram et les avis de Google Business Profile, chacune par sa coupe (la
  // forme nommée de l'établissement est dans commun/identifiants.ts, FORMES_NOMMEES) ; YouTube, dont les statistiques
  // reçoivent leur premier geste, sans coupe.
  ["instagram", instagram],
  ["google_business_profile", google_business_profile],
  ["youtube", youtube],
  // Le bloc G du plan 29 : Google Sheets et Google Docs par l'adresse du fichier, en lecture (les formes des adresses sont dans
  // commun/adresses-google.ts) ; Google Drive et Google Super, sans geste, pour leurs actions au plancher seulement.
  ["googlesheets", googlesheets],
  ["googledocs", googledocs],
  ["googledrive", googledrive],
  ["googlesuper", googlesuper],
  // Le lot A8 du plan 29 (choix de Julien du 17.12.2026) : Excel, Word, OneDrive, Dropbox et Box, sans geste, pour leurs
  // actions au plancher seulement (partager, copier, déplacer, remplacer, vider) ; SharePoint n'a pas de fichier.
  ["excel", excel],
  ["microsoft_word", microsoft_word],
  ["one_drive", one_drive],
  ["dropbox", dropbox],
  ["box", box],
  // Le système d'une agence immobilière, une intégration écrite ici (applications/sources/agence).
  ["agence", agence],
] as const);

export const VERSION_APPLICATIONS = 1;

/** Une faute dans un fichier d'application : le clone, le relais et le Worker d'applications ne démarrent pas. */
export class ApplicationsInvalides extends Error {}

/** Où est une donnée : « pandadoc.json, champs_fermes, send_document.silent ». */
export const lieu = (application: string, section?: string, ...cles: string[]): string =>
  [`${application}.json`, ...(section ? [section] : []), ...(cles.length ? [cles.join(".")] : [])].join(", ");

export type Scalaire = string | number | boolean;
/** Une forme d'un champ fermé : un nom de la liste de commun/ecritures.ts, ou le choix d'une liste de valeurs. */
export type FormeNommee = string | Readonly<{ choix: readonly string[] }>;
type Liste = readonly string[];
type ParOutil<T> = Readonly<Record<string, T>>;
/**
 * La déclaration d'une forme d'identifiant (S2b, « identifiants ») : un genre paramétré, ou une forme nommée du code. Lue ici
 * pour sa structure seulement ; commun/identifiants.ts résout les classes, les signes et les noms fermés, et bâtit la forme.
 */
export type DeclarationIdentifiant =
  | Readonly<{ genre: "uuid" }>
  | Readonly<{ genre: "signes"; alphabet: Liste; longueur: readonly [number, number]; signes?: Liste; prefixes?: Liste; debut?: Liste; refuses?: Liste }>
  | Readonly<{ genre: "nommee"; nom: string }>;

/**
 * Un champ de la clé d'une application à clé (S2e, « cle ») : lu ici pour sa structure ; commun/applications.ts bâtit sa forme
 * (commun/formes.ts), résout sa déduction et croise les règles d'un champ (ChampCle).
 */
export type ChampCleLu = Readonly<{
  nom: string;
  secret: boolean;
  forme?: DeclarationForme;
  valeurs?: Liste;
  sorte?: "adresse" | "identifiant";
  sansEspaces?: true;
  espaces?: true;
  defaut?: string;
  deduit?: string;
}>;

/**
 * Une application à clé (S2e, « cle ») : tout ce que commun/applications.ts tenait en code (ApplicationCle), et son rang dans
 * APPLICATIONS_CLE. Ses noms fermés (la famille, une règle relue, une déduction) sont résolus par commun/applications.ts.
 */
export type DeclarationCle = Readonly<{
  rang: number;
  nom: string;
  famille: string;
  genreCle: "SECRET_TEXT" | "CUSTOM_AUTH";
  champs: readonly ChampCleLu[];
  sujet: string;
  lectureSeule?: true;
  logo: string;
  hotes: Liste;
  hoteDe?: string;
  basic?: Readonly<{ utilisateur: string; motDePasse?: string; motDePasseLitteral?: string }>;
  modeles?: Readonly<{ champ: string; refuses: Liste; lectureSeule?: Liste; jamaisEcrits?: Liste; champsDe?: string }>;
  relus?: ParOutil<Readonly<Record<string, string>>>;
  descriptions?: ParOutil<Readonly<Record<string, string>>>;
  lecturesDecrites?: ParOutil<string>;
  actionsAjoutees?: Liste;
  actionsExclues?: Liste;
  actionsDesWorkflows?: Liste;
  champsExclus?: ParOutil<Liste>;
  actionsSansTexte?: Liste;
  actionsAuPlancher?: Liste;
  accord?: true;
  listesOuvertes?: ParOutil<Liste>;
  exigeOui?: true;
  provenances?: ParOutil<Provenance>;
  controles?: ParOutil<Controle>;
  depots?: ParOutil<Depot>;
}>;

/**
 * Qui a dit le texte d'une écriture (l'agence, « venu_de ») : le champ, sa valeur quand ce sont les mots du titulaire, et sa
 * valeur dans tous les autres cas. Posé par le programme (src/titulaire/moteur.ts, executerOutil), jamais par le modèle.
 */
export type Provenance = Readonly<{ champ: string; titulaire: string; dehors: string }>;

/**
 * La lecture de la même application qui juge une écriture avant qu'elle soit proposée (src/titulaire/controle.ts) : `action`,
 * son nom ; `sans`, les arguments de l'écriture qui n'y vont pas ; `sauf`, les valeurs exactes qui dispensent du contrôle ;
 * `exige`, les champs qu'un champ donné demande avec lui : sans eux, ni contrôle ni proposition ; `signal`, ce que la carte dit
 * alors de l'écriture (a_valider.signaux).
 */
export type Controle = Readonly<{ action: string; sans?: Liste; sauf?: Readonly<Record<string, boolean>>; exige?: Readonly<Record<string, Liste>>; signal?: "public" }>;

/**
 * Une écriture qui porte des photos (l'agence, ajouter_photos ; src/titulaire/photos-envoi.ts) : `champ`, la liste de leurs
 * identifiants ; `octets`, le poids d'une photo au plus ; `nombre`, celles d'une écriture ; `total`, celles de la fiche, les
 * nouvelles comprises ; `deja`, la lecture qui dit celles qu'elle a (`liste`, leur clé dans la réponse, `avec`, les arguments
 * de l'écriture qu'elle reçoit, `exige`, le champ de la réponse qui, à faux, dit une fiche que le titulaire ne change pas). Après le « oui », chaque photo est déposée seule, hors des arguments, puis l'écriture part
 * avec ce que l'application a rendu. Sans cette déclaration, aucun fichier ne part vers une application.
 */
export type Depot = Readonly<{ champ: string; octets: number; nombre: number; total: number; deja: Readonly<{ action: string; liste: string; avec: Liste; exige?: string }> }>;

export type FichierApplication = Readonly<{
  application: string;
  /** Les formes des identifiants tapés que ses correspondances nomment (FORMES_FERMEES), chacune par son nom. */
  identifiants?: Readonly<Record<string, DeclarationIdentifiant>>;
  /**
   * Les identités du compte connecté qu'une correspondance peut poser (S2c, IDENTITES) : par nom, la lecture qui la donne et
   * le nom de la fonction du code qui en tire la valeur (commun/gestes.ts, VALEURS_IDENTITE).
   */
  identites?: Readonly<Record<string, Readonly<{ outil: string; valeur: string }>>>;
  /** Les champs d'outil de texte libre propres à l'application (TEXTE_LIBRE_PAR_APPLICATION). */
  textes_libres?: Liste;
  /** Les chemins d'outil en « Number » qu'une valeur lue peut remplir (ETIQUETTES_LUES). */
  etiquettes_lues?: Liste;
  lectures_declarees?: Liste;
  lectures_declarees_cle?: Liste;
  cles_refusees?: Readonly<Record<string, Readonly<{ outil: string; cles: Liste }>>>;
  liens_exiges?: Readonly<Record<string, Readonly<{ outil: string; cle: string; gabarit: string; sansCasse: Liste }>>>;
  /**
   * Les commentaires contrôlés (S2c, COMMENTAIRES_CONTROLES), par geste : le contrôle choisi par son nom (commun/gestes.ts,
   * COMPORTEMENTS_COMMENTAIRE), l'outil, le champ du geste, celui des mentions et les chemins du ticket commenté.
   */
  commentaires_controles?: Readonly<Record<string, Readonly<{ comportement: string; outil: string; champ: string; mentions: string; numero: string; compte: string; depot: string }>>>;
  filtres?: Readonly<Record<string, Readonly<{ outil: string; chemin: Liste; comparaison: "adresse" | "entier" }>>>;
  cellules?: Readonly<{
    outil: string;
    chemin: string;
    liste: string;
    ligne: string;
    formes: Readonly<Record<string, string>>;
    colonne: string;
    lecture?: Readonly<{ outil: string; coupe: string; constantes: Readonly<Record<string, Scalaire>> }>;
    /** W15 : la recherche d'une ligne par une colonne et sa valeur, la formule bâtie par le code seul (commun/gestes.ts). */
    recherche?: Readonly<{ outil: string; coupe: string; formule: string; constantes: Readonly<Record<string, Scalaire>> }>;
    /** W15 : la modification d'une ligne par son identifiant, l'objet des cellules à `chemin`. */
    modification?: Readonly<{ outil: string; chemin: string; formes: Readonly<Record<string, string>> }>;
  }>;
  /**
   * Les écritures d'un tableur par la lettre des colonnes (lot A8, choix de Julien du 17.12.2026, Google Sheets), par outil :
   * un ajout pose la plage (l'onglet entier) à `plage` et la ligne à `valeurs` ; une modification pose ses cellules, une par
   * paire, à `donnees`. Et les constantes exactes de chaque correspondance de l'outil (commun/gestes.ts, GRILLES). Chaque outil
   * porte le nom de l'application ; jamais avec « cle ».
   */
  grilles?: ParOutil<Readonly<{ plage?: string; valeurs?: string; donnees?: string; constantes: Readonly<Record<string, Scalaire>> }>>;
  /**
   * Les conversions des montants en micros d'une lecture (S2c, CONVERSIONS_MICROS), par nom : la conversion choisie par son nom
   * (commun/gestes.ts, COMPORTEMENTS_MICROS), l'outil, la liste des lignes, les chemins des montants et la réponse vide reconnue.
   */
  conversions_micros?: Readonly<Record<string, Readonly<{ comportement: string; outil: string; lignes: string; chemins: readonly Liste[]; vide: Liste; vide_avec: string }>>>;
  depassements?: Readonly<Record<string, Readonly<{ conversion: string; depense: Liste; budget: Liste; fuseau: Readonly<{ requete: string; chemin: Liste }>; plafond: number }>>>;
  coupes_dites?: Readonly<Record<string, Readonly<{ conversion: string; plafond: number }>>>;
  coupes?: Readonly<Record<string, Readonly<{ outil: string; cle?: true; chemins: Liste; plafond?: number; exiges: Liste; ecarte?: Liste }>>>;
  /**
   * Les fiches lues (W16, FICHES_LUES) : par geste de recherche, la lecture dont la réponse coupée donne l'identifiant d'une
   * fiche (commun/gestes.ts, ficheLue) : l'outil et sa coupe, la liste des fiches, le chemin de l'identifiant et celui de ses
   * adresses dans chaque fiche, la forme fermée de l'identifiant, et ce qui dit la réponse entière.
   */
  fiches_lues?: Readonly<Record<string, DeclarationFicheLue>>;
  champs_fermes?: ParOutil<Readonly<Record<string, FormeNommee>>>;
  ecritures_controlees?: ParOutil<Readonly<Record<string, string>>>;
  jours?: ParOutil<Liste>;
  modifications?: Liste;
  lus_controles?: ParOutil<Liste>;
  requis?: ParOutil<Liste>;
  poses?: ParOutil<Readonly<Record<string, Scalaire>>>;
  adresses_destinataires?: ParOutil<Liste>;
  sens?: Readonly<Record<string, string>>;
  /**
   * Une application du bouton entièrement réservée aux workflows (choix de Julien du 16.12.2026, Google Business Profile) :
   * aucun de ses outils n'est offert, ouvert ni cherché par un agent en conversation, et l'instance comme le relais refusent tout
   * appel sans la coupe que pose l'interprète d'un workflow (commun/applications.ts, applicationDesWorkflows). Seulement vrai ;
   * jamais avec « cle » (une application à clé a `actionsDesWorkflows`) ; au moins une coupe de sa voie, chacune sur un outil
   * de son nom (outilDesWorkflows).
   */
  reservee_aux_workflows?: true;
  /**
   * Les outils d'une application du bouton mis au plancher par MEGGA (bloc G, choix de Julien du 16.12.2026) : effacer,
   * remplacer tout un contenu ou partager, quoi que disent leur marque et leur description. Toujours proposés, avec la preuve
   * d'identité (commun/applications.ts, auPlancherDeclare). Chacun porte le nom de l'application ; jamais avec « cle » (une
   * application à clé a `actionsAuPlancher`).
   */
  au_plancher?: Liste;
  /** L'application à clé (S2e, APPLICATIONS_CLE), entière : jamais coupée en deux. */
  cle?: DeclarationCle;
}>;

/**
 * Une fiche lue (W16) : `liste`, une clé de la racine de la réponse coupée ; `identifiant` et `adresses`, des chemins dans
 * chaque fiche (`adresses` peut traverser une liste, « emailAddresses[].address ») ; `forme`, une forme des identifiants du
 * même fichier ; `entiere`, au moins une des preuves que la réponse n'a pas d'autre page : un total égal au nombre de fiches
 * (`total`), un drapeau vrai (`fini`) ou faux (`encore`), ou moins de fiches que la page demandée (`page`).
 */
export type DeclarationFicheLue = Readonly<{
  outil: string;
  coupe: string;
  liste: string;
  identifiant: string;
  adresses: string;
  forme: string;
  entiere: Readonly<{ total?: string; fini?: string; encore?: string; page?: number }>;
}>;

/** Les sections d'un fichier, dans l'ordre où elles s'écrivent. */
export const SECTIONS = Object.freeze([
  "identifiants", "identites", "textes_libres", "etiquettes_lues", "lectures_declarees", "lectures_declarees_cle", "cles_refusees", "liens_exiges", "commentaires_controles",
  "filtres", "cellules", "grilles", "conversions_micros", "depassements", "coupes_dites", "coupes", "fiches_lues", "champs_fermes", "ecritures_controlees", "jours", "modifications", "lus_controles", "requis", "poses", "adresses_destinataires", "sens", "reservee_aux_workflows", "au_plancher", "cle",
] as const);
export type Section = (typeof SECTIONS)[number];

// ---------- Les formes des noms ----------

/** Le nom court d'une application : celui de la table des gestes (commun/gestes.ts, APPLICATION). */
const APPLICATION = /^[a-z0-9]+(?:[_-][a-z0-9]+)*$/;
/** Le nom d'un outil chez son serveur, ou d'une action d'une intégration. */
const OUTIL = /^[A-Za-z0-9_-]{1,100}$/;
/** Un champ d'outil, ou un segment d'un chemin. */
const CHAMP = /^[A-Za-z_][A-Za-z0-9_]{0,99}$/;
/** Une place dans une liste, sans zéro en tête. */
const INDICE = /^(0|[1-9]\d?)$/;
/** Un geste de la table : « <famille>__<geste> ». */
const GESTE = /^[a-z0-9]+(?:_[a-z0-9]+)*__[a-z0-9]+(?:_[a-z0-9]+)*$/;
/** Un nom de MEGGA : une coupe, un filtre, une forme, une conversion, une colonne. */
const NOM = /^[a-z0-9]+(?:_[a-z0-9]+)*$/;
const INTERDITS = new Set(["__proto__", "prototype", "constructor"]);
/** Une étiquette lue : un seul nom, une majuscule au début, fini par « Number ». */
const ETIQUETTE = /^[A-Z][A-Za-z]{0,58}Number$/;
/** Le nom d'une forme d'identifiant : la clé de la liste de ses chemins dans une correspondance. */
const FORME_IDENTIFIANT = /^[a-z][a-z0-9_]{0,47}$/;
/** Un préfixe littéral d'un identifiant (« du_ », « app »). */
const PREFIXE_IDENTIFIANT = /^[A-Za-z0-9_-]{1,16}$/;
/** Un signe de plus dans l'alphabet d'un identifiant : un seul signe ASCII visible, résolu par commun/identifiants.ts. */
const SIGNE_IDENTIFIANT = /^[!-~]$/;
/** Les bornes d'un genre « signes » : la longueur du corps, les préfixes, les valeurs refusées. */
const BORNES_IDENTIFIANT = { longueur: 256, prefixes: 8, refuses: 8 };
/** Les bornes d'une forme de clé (S2e, choix de Julien du 14.12.2026) : la longueur, le nombre de morceaux. */
const BORNES_CLE = { longueur: 2000, morceaux: 8 };
/** Un suffixe littéral d'un UUID de clé (« :fx »). */
const SUFFIXE_CLE = /^[A-Za-z0-9_:.-]{1,16}$/;
/**
 * Le mot de passe écrit tel quel d'une clé envoyée en Basic (lot A3, ApplicationCle.basic) : des lettres et des chiffres, un à
 * huit ; ou « api_token », celui que Toggl Track écrit après le jeton (lot A9), seul nommé : rien d'autre n'est desserré.
 * Jamais un secret, que le fichier ne porte pas.
 */
const LITTERAL_BASIC = /^(?:[A-Za-z0-9]{1,8}|api_token)$/;
/** Le nom d'un hôte fixe d'une application à clé : un nom public, en minuscules. */
const HOTE_CLE = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
/** Un modèle d'une liste de « modeles » (Odoo) : un nom de modèle, fini au plus par « * » (tout ce qui commence par lui). */
const MODELE_CLE = /^[a-z0-9_.]{1,128}\*?$/;
const BORNES = { nom: 64, liste: 100, texte: 300, chemin: 5, section: 50 };
/** Le chemin des adresses d'une fiche lue (W16) : des champs séparés par des points, « [] » après l'un d'eux au plus. */
const CHEMIN_ADRESSES = /^[A-Za-z_][A-Za-z0-9_]{0,99}(?:\[\])?(?:\.[A-Za-z_][A-Za-z0-9_]{0,99}(?:\[\])?){0,4}$/;

const objet = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** La lecture d'un fichier : chaque faute lève ApplicationsInvalides à son lieu. */
class Lecteur {
  private readonly application: string;
  constructor(application: string) {
    this.application = application;
  }
  refus(section: string | undefined, cles: string[], motif: string): never {
    throw new ApplicationsInvalides(`${lieu(this.application, section, ...cles)} : ${motif}`);
  }
  /** Un objet aux clés exactes : toutes les requises, aucune hors des facultatives. */
  objet(v: unknown, s: string | undefined, c: string[], requises: readonly string[], facultatives: readonly string[] = []): Record<string, unknown> {
    if (!objet(v)) return this.refus(s, c, "objet attendu");
    for (const k of Object.keys(v)) if (!requises.includes(k) && !facultatives.includes(k)) this.refus(s, [...c, k], "clé inconnue");
    for (const k of requises) if (!Object.hasOwn(v, k)) this.refus(s, [...c, k], "clé absente");
    return v;
  }
  /** Un dictionnaire, de 1 à BORNES.section clés, chacune à sa forme ; sa valeur lue par `lire`, dans un objet neuf, gelé. */
  dico<T>(v: unknown, s: string, c: string[], cle: RegExp, lire: (x: unknown, c: string[]) => T): Readonly<Record<string, T>> {
    if (!objet(v)) return this.refus(s, c, "objet attendu");
    const cles = Object.keys(v);
    if (!cles.length || cles.length > BORNES.section) this.refus(s, c, "nombre de clés invalide");
    const o: Record<string, T> = {};
    for (const k of cles) {
      this.nom(k, cle, s, [...c, k]);
      o[k] = lire(v[k], [...c, k]);
    }
    return Object.freeze(o);
  }
  nom(v: unknown, re: RegExp, s: string | undefined, c: string[]): string {
    if (typeof v !== "string" || v.length > BORNES.texte || !re.test(v) || INTERDITS.has(v) || (re === NOM && v.length > BORNES.nom)) return this.refus(s, c, `nom invalide « ${String(v)} »`);
    return v;
  }
  texte(v: unknown, s: string, c: string[]): string {
    if (typeof v !== "string" || !v.length || v.length > BORNES.texte) return this.refus(s, c, "texte invalide");
    return v;
  }
  entier(v: unknown, s: string, c: string[], min: number, max: number): number {
    if (!Number.isInteger(v) || (v as number) < min || (v as number) > max) return this.refus(s, c, "entier invalide");
    return v as number;
  }
  scalaire(v: unknown, s: string, c: string[]): Scalaire {
    if (typeof v === "string") return this.texte(v, s, c);
    if ((typeof v === "number" && Number.isFinite(v)) || typeof v === "boolean") return v;
    return this.refus(s, c, "valeur invalide");
  }
  /** Une liste de noms, sans doublon, gelée ; vide seulement si `vide`. */
  liste(v: unknown, s: string, c: string[], re: RegExp, vide = false): Liste {
    if (!Array.isArray(v) || (!vide && !v.length) || v.length > BORNES.liste) return this.refus(s, c, "liste invalide");
    const l = v.map((x, i) => this.nom(x, re, s, [...c, String(i)]));
    if (new Set(l).size !== l.length) this.refus(s, c, "nom repris");
    return Object.freeze(l);
  }
  /** Un chemin d'outil : des champs séparés par des points, une place de liste jamais en tête. */
  chemin(v: unknown, s: string, c: string[]): string {
    const seg = typeof v === "string" ? v.split(".") : [];
    if (typeof v !== "string" || v.length > BORNES.texte || seg.length > BORNES.chemin || !CHAMP.test(seg[0]) || seg.some((x) => (!CHAMP.test(x) && !INDICE.test(x)) || INTERDITS.has(x)))
      return this.refus(s, c, `chemin invalide « ${String(v)} »`);
    return v;
  }
  /** Les chemins d'une coupe, des chaînes : leur forme est lue par commun/coupes.ts (lireCoupe). */
  chemins(v: unknown, s: string, c: string[]): Liste {
    if (!Array.isArray(v) || !v.length || v.length > BORNES.liste) return this.refus(s, c, "liste invalide");
    return Object.freeze(v.map((x, i) => (typeof x === "string" && x.length && x.length <= BORNES.texte && !/[\s"\\]/.test(x) ? x : this.refus(s, [...c, String(i)], "chemin invalide"))));
  }
  /** Des listes par outil (jours, requis…). */
  listesParOutil(v: unknown, s: string, re = CHAMP): ParOutil<Liste> {
    return this.dico(v, s, [], OUTIL, (x, c) => this.liste(x, s, c, re));
  }
}

/**
 * Une déclaration d'identifiant, aux clés exactes de son genre : « uuid » sans paramètre ; « signes » avec son alphabet (des
 * noms de classes), la longueur de son corps (deux entiers de 1 à 256), et, au choix, ses signes de plus, ses préfixes, les
 * classes de son premier signe et ses valeurs refusées ; « nommee » avec le nom d'une forme du code.
 */
function lireIdentifiant(l: Lecteur, x: unknown, c: string[]): DeclarationIdentifiant {
  return lireGenre(l, x, c, false) as DeclarationIdentifiant;
}

/**
 * Une déclaration d'un genre, aux clés exactes de son genre ; `cle` : une forme d'un champ de clé (S2e, section « cle »), qui
 * n'a pas de forme nommée, porte une longueur jusqu'à 2 000 et les paramètres des clés : pour « uuid », `tirets` (vrai) et
 * `suffixes` ; pour « signes », `total` (la longueur, préfixe compris) et `morceaux` (le séparateur, un signe, et le nombre
 * de morceaux, de 1 à 8). commun/formes.ts en juge le sens.
 */
function lireGenre(l: Lecteur, x: unknown, c: string[], cle: boolean): DeclarationIdentifiant | DeclarationForme {
  const s = cle ? "cle" : "identifiants";
  const borne = cle ? BORNES_CLE.longueur : BORNES_IDENTIFIANT.longueur;
  const paire = (v: unknown, k: string[], haut: number): readonly [number, number] => {
    if (!Array.isArray(v) || v.length !== 2) l.refus(s, k, "deux bornes attendues");
    const [a, b] = (v as unknown[]).map((n, i) => l.entier(n, s, [...k, String(i)], 1, haut));
    return Object.freeze([a, b] as const);
  };
  const genre = objet(x) ? x.genre : undefined;
  if (genre === "uuid") {
    if (!cle) {
      l.objet(x, s, c, ["genre"]);
      return Object.freeze({ genre });
    }
    const d = l.objet(x, s, c, ["genre"], ["tirets", "suffixes"]);
    if (d.tirets !== undefined && d.tirets !== true) l.refus(s, [...c, "tirets"], "vrai attendu");
    const suffixes = d.suffixes;
    if (suffixes !== undefined && (!Array.isArray(suffixes) || !suffixes.length || suffixes.length > BORNES_IDENTIFIANT.prefixes)) l.refus(s, [...c, "suffixes"], "liste invalide");
    return Object.freeze({
      genre,
      ...(d.tirets === true ? { tirets: true as const } : {}),
      ...(suffixes !== undefined ? { suffixes: l.liste(suffixes, s, [...c, "suffixes"], SUFFIXE_CLE) } : {}),
    });
  }
  if (genre === "nommee" && !cle) {
    const d = l.objet(x, s, c, ["genre", "nom"]);
    return Object.freeze({ genre, nom: l.nom(d.nom, NOM, s, [...c, "nom"]) });
  }
  if (genre !== "signes") return l.refus(s, objet(x) ? [...c, "genre"] : c, objet(x) ? `genre inconnu « ${String(genre)} »` : "objet attendu");
  const d = l.objet(x, s, c, ["genre", "alphabet", "longueur"], ["signes", "prefixes", "debut", "refuses", ...(cle ? ["total", "morceaux"] : [])]);
  const [min, max] = paire(d.longueur, [...c, "longueur"], borne);
  /** Une liste de 1 à `n` chaînes, sans doublon, chacune à sa forme. */
  const chaines = (v: unknown, k: string, re: RegExp, n: number): Liste => {
    if (!Array.isArray(v) || !v.length || v.length > n) return l.refus(s, [...c, k], "liste invalide");
    return l.liste(v, s, [...c, k], re);
  };
  const refuses = (v: unknown): Liste => {
    if (!Array.isArray(v) || !v.length || v.length > BORNES_IDENTIFIANT.refuses) return l.refus(s, [...c, "refuses"], "liste invalide");
    v.forEach((r, i) => {
      if (typeof r !== "string" || !r.length || r.length > borne) l.refus(s, [...c, "refuses", String(i)], "valeur invalide");
    });
    if (new Set(v).size !== v.length) l.refus(s, [...c, "refuses"], "valeur reprise");
    return Object.freeze([...(v as string[])]);
  };
  return Object.freeze({
    genre,
    alphabet: l.liste(d.alphabet, s, [...c, "alphabet"], NOM),
    longueur: Object.freeze([min, max] as const),
    ...(d.signes !== undefined ? { signes: chaines(d.signes, "signes", SIGNE_IDENTIFIANT, BORNES.liste) } : {}),
    ...(d.prefixes !== undefined ? { prefixes: chaines(d.prefixes, "prefixes", PREFIXE_IDENTIFIANT, BORNES_IDENTIFIANT.prefixes) } : {}),
    ...(d.debut !== undefined ? { debut: l.liste(d.debut, s, [...c, "debut"], NOM) } : {}),
    ...(d.refuses !== undefined ? { refuses: refuses(d.refuses) } : {}),
    ...(d.total !== undefined ? { total: paire(d.total, [...c, "total"], borne) } : {}),
    ...(d.morceaux !== undefined ? { morceaux: morceaux(d.morceaux) } : {}),
  });
  function morceaux(v: unknown): Readonly<{ separateur: string; nombre: readonly [number, number] }> {
    const m = l.objet(v, s, [...c, "morceaux"], ["separateur", "nombre"]);
    return Object.freeze({
      separateur: l.nom(m.separateur, SIGNE_IDENTIFIANT, s, [...c, "morceaux", "separateur"]),
      nombre: paire(m.nombre, [...c, "morceaux", "nombre"], BORNES_CLE.morceaux),
    });
  }
}

/** Un fichier, lu et gelé ; `nom` : le nom du fichier, sans « .json ». */
export function lireApplication(nom: string, x: unknown): FichierApplication {
  if (typeof nom !== "string" || !APPLICATION.test(nom) || nom.length > 40 || INTERDITS.has(nom)) throw new ApplicationsInvalides(`${String(nom)}.json : nom de fichier invalide`);
  const l = new Lecteur(nom);
  const f = l.objet(x, undefined, [], ["version", "application"], SECTIONS);
  if (f.version !== VERSION_APPLICATIONS) l.refus(undefined, ["version"], "version invalide");
  if (f.application !== nom) l.refus(undefined, ["application"], "application autre que le nom du fichier");
  const o: Record<string, unknown> = { application: nom };
  const lu = <T>(s: Section, lire: (v: unknown) => T) => {
    if (Object.hasOwn(f, s)) o[s] = lire(f[s]);
  };
  lu("identifiants", (v) => l.dico(v, "identifiants", [], FORME_IDENTIFIANT, (x, c) => lireIdentifiant(l, x, c)));
  lu("identites", (v) =>
    l.dico(v, "identites", [], FORME_IDENTIFIANT, (x, c) => {
      const d = l.objet(x, "identites", c, ["outil", "valeur"]);
      return Object.freeze({ outil: l.nom(d.outil, OUTIL, "identites", [...c, "outil"]), valeur: l.nom(d.valeur, NOM, "identites", [...c, "valeur"]) });
    }),
  );
  lu("textes_libres", (v) => l.liste(v, "textes_libres", [], CHAMP));
  lu("etiquettes_lues", (v) => {
    const liste = Array.isArray(v) && v.length && v.length <= BORNES.liste ? v.map((x, i) => l.chemin(x, "etiquettes_lues", [String(i)])) : l.refus("etiquettes_lues", [], "liste invalide");
    if (new Set(liste).size !== liste.length) l.refus("etiquettes_lues", [], "nom repris");
    // Une étiquette est un numéro de document montré dans l'aperçu (« DocNumber ») : un seul nom, fini par « Number ». Jamais
    // une adresse, une référence ni un chemin imbriqué, qu'une valeur lue remplirait alors (relecture de sécurité de S2a).
    liste.forEach((x, i) => {
      if (!ETIQUETTE.test(x)) l.refus("etiquettes_lues", [String(i)], "étiquette hors de sa forme");
    });
    return Object.freeze(liste);
  });
  lu("lectures_declarees", (v) => l.liste(v, "lectures_declarees", [], OUTIL));
  lu("lectures_declarees_cle", (v) => l.liste(v, "lectures_declarees_cle", [], OUTIL));
  lu("cles_refusees", (v) =>
    l.dico(v, "cles_refusees", [], GESTE, (x, c) => {
      const d = l.objet(x, "cles_refusees", c, ["outil", "cles"]);
      return Object.freeze({ outil: l.nom(d.outil, OUTIL, "cles_refusees", [...c, "outil"]), cles: l.liste(d.cles, "cles_refusees", [...c, "cles"], CHAMP) });
    }),
  );
  lu("liens_exiges", (v) =>
    l.dico(v, "liens_exiges", [], GESTE, (x, c) => {
      const s = "liens_exiges";
      const d = l.objet(x, s, c, ["outil", "cle", "gabarit", "sansCasse"]);
      return Object.freeze({
        outil: l.nom(d.outil, OUTIL, s, [...c, "outil"]), cle: l.nom(d.cle, CHAMP, s, [...c, "cle"]), gabarit: l.texte(d.gabarit, s, [...c, "gabarit"]),
        sansCasse: l.liste(d.sansCasse, s, [...c, "sansCasse"], CHAMP, true),
      });
    }),
  );
  lu("commentaires_controles", (v) =>
    l.dico(v, "commentaires_controles", [], GESTE, (x, c) => {
      const s = "commentaires_controles";
      const d = l.objet(x, s, c, ["comportement", "outil", "champ", "mentions", "numero", "compte", "depot"]);
      return Object.freeze({
        comportement: l.nom(d.comportement, NOM, s, [...c, "comportement"]),
        outil: l.nom(d.outil, OUTIL, s, [...c, "outil"]),
        champ: l.nom(d.champ, CHAMP, s, [...c, "champ"]),
        mentions: l.nom(d.mentions, CHAMP, s, [...c, "mentions"]),
        numero: l.chemin(d.numero, s, [...c, "numero"]),
        compte: l.chemin(d.compte, s, [...c, "compte"]),
        depot: l.chemin(d.depot, s, [...c, "depot"]),
      });
    }),
  );
  lu("filtres", (v) =>
    l.dico(v, "filtres", [], NOM, (x, c) => {
      const d = l.objet(x, "filtres", c, ["outil", "chemin", "comparaison"]);
      if (d.comparaison !== "adresse" && d.comparaison !== "entier") l.refus("filtres", [...c, "comparaison"], "comparaison inconnue");
      const chemin = d.chemin;
      // Un chemin dans un élément de la réponse, segment par segment ; une même clé peut y revenir.
      if (!Array.isArray(chemin) || !chemin.length || chemin.length > BORNES.chemin) l.refus("filtres", [...c, "chemin"], "liste invalide");
      return Object.freeze({
        outil: l.nom(d.outil, OUTIL, "filtres", [...c, "outil"]),
        chemin: Object.freeze((chemin as unknown[]).map((k, i) => l.nom(k, CHAMP, "filtres", [...c, "chemin", String(i)]))),
        comparaison: d.comparaison as "adresse" | "entier",
      });
    }),
  );
  lu("cellules", (v) => {
    const s = "cellules";
    const d = l.objet(v, s, [], ["outil", "chemin", "liste", "ligne", "formes", "colonne"], ["lecture", "recherche", "modification"]);
    const lecture = d.lecture === undefined ? undefined : l.objet(d.lecture, s, ["lecture"], ["outil", "coupe", "constantes"]);
    const recherche = d.recherche === undefined ? undefined : l.objet(d.recherche, s, ["recherche"], ["outil", "coupe", "formule", "constantes"]);
    const modification = d.modification === undefined ? undefined : l.objet(d.modification, s, ["modification"], ["outil", "chemin", "formes"]);
    return Object.freeze({
      outil: l.nom(d.outil, OUTIL, s, ["outil"]),
      chemin: l.chemin(d.chemin, s, ["chemin"]),
      liste: l.nom(d.liste, CHAMP, s, ["liste"]),
      ligne: l.nom(d.ligne, CHAMP, s, ["ligne"]),
      formes: l.dico(d.formes, s, ["formes"], CHAMP, (x, c) => l.nom(x, NOM, s, c)),
      colonne: l.nom(d.colonne, NOM, s, ["colonne"]),
      ...(lecture
        ? {
            lecture: Object.freeze({
              outil: l.nom(lecture.outil, OUTIL, s, ["lecture", "outil"]),
              coupe: l.nom(lecture.coupe, NOM, s, ["lecture", "coupe"]),
              constantes: l.dico(lecture.constantes, s, ["lecture", "constantes"], CHAMP, (x, c) => l.scalaire(x, s, c)),
            }),
          }
        : {}),
      ...(recherche
        ? {
            recherche: Object.freeze({
              outil: l.nom(recherche.outil, OUTIL, s, ["recherche", "outil"]),
              coupe: l.nom(recherche.coupe, NOM, s, ["recherche", "coupe"]),
              formule: l.nom(recherche.formule, CHAMP, s, ["recherche", "formule"]),
              constantes: l.dico(recherche.constantes, s, ["recherche", "constantes"], CHAMP, (x, c) => l.scalaire(x, s, c)),
            }),
          }
        : {}),
      ...(modification
        ? {
            modification: Object.freeze({
              outil: l.nom(modification.outil, OUTIL, s, ["modification", "outil"]),
              chemin: l.nom(modification.chemin, CHAMP, s, ["modification", "chemin"]),
              formes: l.dico(modification.formes, s, ["modification", "formes"], CHAMP, (x, c) => l.nom(x, NOM, s, c)),
            }),
          }
        : {}),
    });
  });
  lu("grilles", (v) =>
    l.dico(v, "grilles", [], OUTIL, (x, c) => {
      const s = "grilles";
      const d = l.objet(x, s, c, ["constantes"], ["plage", "valeurs", "donnees"]);
      // Un ajout (la plage et la ligne) ou une modification (les cellules) : jamais les deux, jamais à moitié.
      const ajout = d.plage !== undefined || d.valeurs !== undefined;
      if (ajout ? d.plage === undefined || d.valeurs === undefined || d.donnees !== undefined : d.donnees === undefined) l.refus(s, c, "ajout ou modification attendu");
      return Object.freeze({
        ...(ajout ? { plage: l.nom(d.plage, CHAMP, s, [...c, "plage"]), valeurs: l.nom(d.valeurs, CHAMP, s, [...c, "valeurs"]) } : { donnees: l.nom(d.donnees, CHAMP, s, [...c, "donnees"]) }),
        constantes: l.dico(d.constantes, s, [...c, "constantes"], CHAMP, (y, k) => l.scalaire(y, s, k)),
      });
    }),
  );
  lu("conversions_micros", (v) =>
    l.dico(v, "conversions_micros", [], FORME_IDENTIFIANT, (x, c) => {
      const s = "conversions_micros";
      const d = l.objet(x, s, c, ["comportement", "outil", "lignes", "chemins", "vide", "vide_avec"]);
      const chemins = d.chemins;
      // Les chemins des montants dans une ligne, segment par segment : leur sens (un nom fini par « micros ») est vérifié par
      // commun/gestes.ts (conversionsValides).
      if (!Array.isArray(chemins) || !chemins.length || chemins.length > BORNES.liste) l.refus(s, [...c, "chemins"], "liste invalide");
      return Object.freeze({
        comportement: l.nom(d.comportement, NOM, s, [...c, "comportement"]),
        outil: l.nom(d.outil, OUTIL, s, [...c, "outil"]),
        lignes: l.nom(d.lignes, CHAMP, s, [...c, "lignes"]),
        chemins: Object.freeze(
          (chemins as unknown[]).map((w, i) => {
            const k = [...c, "chemins", String(i)];
            if (!Array.isArray(w) || !w.length || w.length > BORNES.chemin) l.refus(s, k, "liste invalide");
            return Object.freeze((w as unknown[]).map((y, j) => l.nom(y, CHAMP, s, [...k, String(j)])));
          }),
        ),
        vide: l.liste(d.vide, s, [...c, "vide"], CHAMP),
        vide_avec: l.nom(d.vide_avec, CHAMP, s, [...c, "vide_avec"]),
      });
    }),
  );
  lu("depassements", (v) =>
    l.dico(v, "depassements", [], GESTE, (x, c) => {
      const s = "depassements";
      const d = l.objet(x, s, c, ["conversion", "depense", "budget", "fuseau", "plafond"]);
      const fuseau = l.objet(d.fuseau, s, [...c, "fuseau"], ["requete", "chemin"]);
      const segments = (w: unknown, k: string[]) => {
        if (!Array.isArray(w) || !w.length || w.length > BORNES.chemin) l.refus(s, k, "liste invalide");
        return Object.freeze((w as unknown[]).map((y, i) => l.nom(y, CHAMP, s, [...k, String(i)])));
      };
      return Object.freeze({
        conversion: l.nom(d.conversion, NOM, s, [...c, "conversion"]),
        depense: segments(d.depense, [...c, "depense"]),
        budget: segments(d.budget, [...c, "budget"]),
        fuseau: Object.freeze({ requete: l.texte(fuseau.requete, s, [...c, "fuseau", "requete"]), chemin: segments(fuseau.chemin, [...c, "fuseau", "chemin"]) }),
        plafond: l.entier(d.plafond, s, [...c, "plafond"], 1, 10_000),
      });
    }),
  );
  lu("coupes_dites", (v) =>
    l.dico(v, "coupes_dites", [], GESTE, (x, c) => {
      const d = l.objet(x, "coupes_dites", c, ["conversion", "plafond"]);
      return Object.freeze({ conversion: l.nom(d.conversion, NOM, "coupes_dites", [...c, "conversion"]), plafond: l.entier(d.plafond, "coupes_dites", [...c, "plafond"], 1, 10_000) });
    }),
  );
  lu("coupes", (v) =>
    l.dico(v, "coupes", [], NOM, (x, c) => {
      const s = "coupes";
      const d = l.objet(x, s, c, ["outil", "chemins", "exiges"], ["cle", "plafond", "ecarte"]);
      if (d.cle !== undefined && d.cle !== true) l.refus(s, [...c, "cle"], "voie invalide");
      return Object.freeze({
        outil: l.nom(d.outil, OUTIL, s, [...c, "outil"]),
        ...(d.cle === true ? { cle: true as const } : {}),
        chemins: l.chemins(d.chemins, s, [...c, "chemins"]),
        ...(d.plafond !== undefined ? { plafond: l.entier(d.plafond, s, [...c, "plafond"], 1, 1000) } : {}),
        exiges: l.liste(d.exiges, s, [...c, "exiges"], CHAMP),
        // Les règles nommées de la coupe : leur nom est lu par commun/coupes.ts (lireCoupe, ECARTEES).
        ...(d.ecarte !== undefined ? { ecarte: l.liste(d.ecarte, s, [...c, "ecarte"], NOM) } : {}),
      });
    }),
  );
  lu("fiches_lues", (v) =>
    l.dico(v, "fiches_lues", [], GESTE, (x, c) => {
      const s = "fiches_lues";
      const d = l.objet(x, s, c, ["outil", "coupe", "liste", "identifiant", "adresses", "forme", "entiere"]);
      const e = l.objet(d.entiere, s, [...c, "entiere"], [], ["total", "fini", "encore", "page"]);
      if (!Object.keys(e).length) l.refus(s, [...c, "entiere"], "aucune preuve de réponse entière");
      const adresses = typeof d.adresses === "string" ? d.adresses : "";
      if (!CHEMIN_ADRESSES.test(adresses) || (adresses.match(/\[\]/g) ?? []).length > 1 || adresses.split(".").some((k) => INTERDITS.has(k.replace("[]", ""))))
        l.refus(s, [...c, "adresses"], `chemin invalide « ${String(d.adresses)} »`);
      return Object.freeze({
        outil: l.nom(d.outil, OUTIL, s, [...c, "outil"]),
        coupe: l.nom(d.coupe, NOM, s, [...c, "coupe"]),
        liste: l.nom(d.liste, CHAMP, s, [...c, "liste"]),
        identifiant: l.chemin(d.identifiant, s, [...c, "identifiant"]),
        adresses,
        forme: l.nom(d.forme, FORME_IDENTIFIANT, s, [...c, "forme"]),
        entiere: Object.freeze({
          ...(e.total !== undefined ? { total: l.chemin(e.total, s, [...c, "entiere", "total"]) } : {}),
          ...(e.fini !== undefined ? { fini: l.chemin(e.fini, s, [...c, "entiere", "fini"]) } : {}),
          ...(e.encore !== undefined ? { encore: l.chemin(e.encore, s, [...c, "entiere", "encore"]) } : {}),
          ...(e.page !== undefined ? { page: l.entier(e.page, s, [...c, "entiere", "page"], 1, 100) } : {}),
        }),
      });
    }),
  );
  lu("champs_fermes", (v) =>
    l.dico(v, "champs_fermes", [], OUTIL, (x, c) =>
      l.dico(x, "champs_fermes", c, CHAMP, (y, k): FormeNommee => {
        if (typeof y === "string") return l.nom(y, NOM, "champs_fermes", k);
        const d = l.objet(y, "champs_fermes", k, ["choix"]);
        const choix = d.choix;
        if (!Array.isArray(choix) || !choix.length || choix.length > BORNES.liste || new Set(choix).size !== choix.length) return l.refus("champs_fermes", [...k, "choix"], "liste invalide");
        return Object.freeze({ choix: Object.freeze(choix.map((w, i) => (typeof w === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(w) ? w : l.refus("champs_fermes", [...k, "choix", String(i)], "valeur invalide")))) });
      }),
    ),
  );
  lu("ecritures_controlees", (v) => l.dico(v, "ecritures_controlees", [], OUTIL, (x, c) => l.dico(x, "ecritures_controlees", c, CHAMP, (y, k) => l.nom(y, NOM, "ecritures_controlees", k))));
  lu("jours", (v) => l.listesParOutil(v, "jours"));
  lu("modifications", (v) => l.liste(v, "modifications", [], OUTIL));
  lu("lus_controles", (v) => l.listesParOutil(v, "lus_controles"));
  lu("requis", (v) => l.listesParOutil(v, "requis"));
  lu("poses", (v) => l.dico(v, "poses", [], OUTIL, (x, c) => l.dico(x, "poses", c, CHAMP, (y, k) => l.scalaire(y, "poses", k))));
  lu("adresses_destinataires", (v) => l.listesParOutil(v, "adresses_destinataires"));
  lu("sens", (v) => l.dico(v, "sens", [], CHAMP, (x, c) => l.texte(x, "sens", c)));
  lu("reservee_aux_workflows", (v) => (v === true ? (true as const) : l.refus("reservee_aux_workflows", [], "vrai attendu")));
  lu("au_plancher", (v) => l.liste(v, "au_plancher", [], OUTIL));
  lu("cle", (v) => lireCle(l, v));
  // Au plancher : une application du bouton seulement, chaque outil à son nom.
  if (o.au_plancher) {
    if (o.cle !== undefined) l.refus("au_plancher", [], "application à clé : actionsAuPlancher");
    (o.au_plancher as Liste).forEach((x, i) => {
      if (!x.startsWith(`${nom.toUpperCase()}_`)) l.refus("au_plancher", [String(i)], "outil hors de l'application");
    });
  }
  // Les grilles : une application du bouton seulement, chaque outil à son nom.
  if (o.grilles) {
    if (o.cle !== undefined) l.refus("grilles", [], "application à clé");
    for (const x of Object.keys(o.grilles as object)) if (!x.startsWith(`${nom.toUpperCase()}_`)) l.refus("grilles", [x], "outil hors de l'application");
  }
  // Réservée aux workflows : jamais une application à clé, et au moins une coupe de la voie du bouton, chacune sur un outil qui
  // porte le nom de l'application (sans coupe, aucun appel ne passerait ; le relais la reconnaît à ce nom).
  if (o.reservee_aux_workflows) {
    if (o.cle !== undefined) l.refus("reservee_aux_workflows", [], "application à clé : actionsDesWorkflows");
    const coupes = Object.entries((o.coupes ?? {}) as Readonly<Record<string, Readonly<{ outil: string; cle?: true }>>>);
    if (!coupes.length) l.refus("reservee_aux_workflows", [], "aucune coupe");
    for (const [k, c] of coupes) if (c.cle === true || !c.outil.startsWith(`${nom.toUpperCase()}_`)) l.refus("coupes", [k, "outil"], "outil hors de l'application réservée aux workflows");
  }
  return Object.freeze(o) as FichierApplication;
}

/**
 * La section « cle » (S2e) : l'application à clé entière, clés exactes à chaque niveau. Les noms fermés (famille, règle
 * relue, déduction) ne sont lus que pour leur forme ; commun/applications.ts les résout et croise les champs.
 */
function lireCle(l: Lecteur, v: unknown): DeclarationCle {
  const s = "cle";
  const d = l.objet(v, s, [], ["rang", "nom", "famille", "genreCle", "champs", "sujet", "logo", "hotes"], [
    "lectureSeule", "hoteDe", "basic", "modeles", "relus", "descriptions", "lecturesDecrites", "actionsAjoutees", "actionsExclues", "champsExclus", "actionsSansTexte", "actionsAuPlancher", "accord",
    "listesOuvertes", "actionsDesWorkflows", "exigeOui", "provenances", "controles", "depots",
  ]);
  const vrai = (k: string) => {
    if (d[k] !== undefined && d[k] !== true) l.refus(s, [k], "vrai attendu");
    return d[k] === true ? { [k]: true as const } : {};
  };
  if (d.genreCle !== "SECRET_TEXT" && d.genreCle !== "CUSTOM_AUTH") l.refus(s, ["genreCle"], "genre de clé inconnu");
  const champs = d.champs;
  if (!Array.isArray(champs) || !champs.length || champs.length > 10) l.refus(s, ["champs"], "liste invalide");
  const lus = (champs as unknown[]).map((x, i): ChampCleLu => {
    const c = ["champs", String(i)];
    const ch = l.objet(x, s, c, ["nom", "secret"], ["forme", "valeurs", "sorte", "sansEspaces", "espaces", "defaut", "deduit"]);
    if (typeof ch.secret !== "boolean") l.refus(s, [...c, "secret"], "booléen attendu");
    if (ch.sorte !== undefined && ch.sorte !== "adresse" && ch.sorte !== "identifiant") l.refus(s, [...c, "sorte"], "sorte inconnue");
    for (const k of ["sansEspaces", "espaces"]) if (ch[k] !== undefined && ch[k] !== true) l.refus(s, [...c, k], "vrai attendu");
    const valeurs = ch.valeurs;
    if (valeurs !== undefined && (!Array.isArray(valeurs) || !valeurs.length || valeurs.length > 20 || new Set(valeurs).size !== valeurs.length)) l.refus(s, [...c, "valeurs"], "liste invalide");
    return Object.freeze({
      nom: l.nom(ch.nom, CHAMP, s, [...c, "nom"]),
      secret: ch.secret as boolean,
      ...(ch.forme !== undefined ? { forme: lireGenre(l, ch.forme, [...c, "forme"], true) as DeclarationForme } : {}),
      ...(valeurs !== undefined
        ? { valeurs: Object.freeze((valeurs as unknown[]).map((w, j) => (typeof w === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(w) ? w : l.refus(s, [...c, "valeurs", String(j)], "valeur invalide")))) }
        : {}),
      ...(ch.sorte !== undefined ? { sorte: ch.sorte as "adresse" | "identifiant" } : {}),
      ...(ch.sansEspaces === true ? { sansEspaces: true as const } : {}),
      ...(ch.espaces === true ? { espaces: true as const } : {}),
      ...(ch.defaut !== undefined ? { defaut: l.texte(ch.defaut, s, [...c, "defaut"]) } : {}),
      ...(ch.deduit !== undefined ? { deduit: l.nom(ch.deduit, NOM, s, [...c, "deduit"]) } : {}),
    });
  });
  if (new Set(lus.map((x) => x.nom)).size !== lus.length) l.refus(s, ["champs"], "nom repris");
  const parAction = <T>(k: string, lire: (x: unknown, c: string[]) => T) => (d[k] !== undefined ? { [k]: l.dico(d[k], s, [k], OUTIL, lire) } : {});
  const actions = (k: string, vide = false) => (d[k] !== undefined ? { [k]: l.liste(d[k], s, [k], OUTIL, vide) } : {});
  const basic = d.basic === undefined ? undefined : l.objet(d.basic, s, ["basic"], ["utilisateur"], ["motDePasse", "motDePasseLitteral"]);
  // Le lot A3 : un mot de passe écrit tel quel (Freshservice : « X »), jamais avec un champ de la clé à sa place.
  if (basic && basic.motDePasse !== undefined && basic.motDePasseLitteral !== undefined) l.refus(s, ["basic"], "un mot de passe seulement");
  const modeles = d.modeles === undefined ? undefined : l.objet(d.modeles, s, ["modeles"], ["champ", "refuses"], ["lectureSeule", "jamaisEcrits", "champsDe"]);
  return Object.freeze({
    rang: l.entier(d.rang, s, ["rang"], 1, 1000),
    nom: l.texte(d.nom, s, ["nom"]),
    famille: l.nom(d.famille, NOM, s, ["famille"]),
    genreCle: d.genreCle as "SECRET_TEXT" | "CUSTOM_AUTH",
    champs: Object.freeze(lus),
    sujet: l.texte(d.sujet, s, ["sujet"]),
    ...vrai("lectureSeule"),
    logo: l.nom(d.logo, APPLICATION, s, ["logo"]),
    hotes: l.liste(d.hotes, s, ["hotes"], HOTE_CLE, true),
    ...(d.hoteDe !== undefined ? { hoteDe: l.nom(d.hoteDe, CHAMP, s, ["hoteDe"]) } : {}),
    ...(basic
      ? {
          basic: Object.freeze({
            utilisateur: l.nom(basic.utilisateur, CHAMP, s, ["basic", "utilisateur"]),
            ...(basic.motDePasse !== undefined ? { motDePasse: l.nom(basic.motDePasse, CHAMP, s, ["basic", "motDePasse"]) } : {}),
            ...(basic.motDePasseLitteral !== undefined ? { motDePasseLitteral: l.nom(basic.motDePasseLitteral, LITTERAL_BASIC, s, ["basic", "motDePasseLitteral"]) } : {}),
          }),
        }
      : {}),
    ...(modeles
      ? {
          modeles: Object.freeze({
            champ: l.nom(modeles.champ, CHAMP, s, ["modeles", "champ"]),
            refuses: l.liste(modeles.refuses, s, ["modeles", "refuses"], MODELE_CLE),
            ...(modeles.lectureSeule !== undefined ? { lectureSeule: l.liste(modeles.lectureSeule, s, ["modeles", "lectureSeule"], MODELE_CLE) } : {}),
            ...(modeles.jamaisEcrits !== undefined ? { jamaisEcrits: l.liste(modeles.jamaisEcrits, s, ["modeles", "jamaisEcrits"], MODELE_CLE) } : {}),
            ...(modeles.champsDe !== undefined ? { champsDe: l.nom(modeles.champsDe, OUTIL, s, ["modeles", "champsDe"]) } : {}),
          }),
        }
      : {}),
    ...parAction("relus", (x, c) => l.dico(x, s, c, CHAMP, (y, k) => l.nom(y, NOM, s, k))),
    // Une description en cent signes au plus : l'instance n'en garde pas plus (src/titulaire/tiers.ts, schemaPropre).
    ...parAction("descriptions", (x, c) =>
      l.dico(x, s, c, CHAMP, (y, k) => (typeof y === "string" && y.length <= 100 ? l.texte(y, s, k) : l.refus(s, k, "texte invalide"))),
    ),
    // W15 : la description d'une lecture, écrite par MEGGA, en 300 signes au plus (applications/src/moteur.ts, outils).
    ...parAction("lecturesDecrites", (x, c) => (typeof x === "string" && x.length <= 300 ? l.texte(x, s, c) : l.refus(s, c, "texte invalide"))),
    ...actions("actionsAjoutees"),
    ...actions("actionsExclues"),
    ...actions("actionsDesWorkflows"),
    ...parAction("champsExclus", (x, c) => l.liste(x, s, c, CHAMP)),
    ...actions("actionsSansTexte", true),
    ...actions("actionsAuPlancher"),
    ...vrai("accord"),
    ...parAction("listesOuvertes", (x, c) => l.liste(x, s, c, CHAMP)),
    ...vrai("exigeOui"),
    ...parAction("provenances", (x, c): Provenance => {
      const o = l.objet(x, s, c, ["champ", "titulaire", "dehors"]);
      if (o.titulaire === o.dehors) l.refus(s, c, "deux valeurs attendues");
      return Object.freeze({ champ: l.nom(o.champ, CHAMP, s, [...c, "champ"]), titulaire: l.nom(o.titulaire, NOM, s, [...c, "titulaire"]), dehors: l.nom(o.dehors, NOM, s, [...c, "dehors"]) });
    }),
    ...parAction("controles", (x, c): Controle => {
      const o = l.objet(x, s, c, ["action"], ["sans", "sauf", "exige", "signal"]);
      if (o.signal !== undefined && o.signal !== "public") l.refus(s, [...c, "signal"], "signal inconnu");
      return Object.freeze({
        action: l.nom(o.action, OUTIL, s, [...c, "action"]),
        ...(o.sans !== undefined ? { sans: l.liste(o.sans, s, [...c, "sans"], CHAMP) } : {}),
        ...(o.sauf !== undefined ? { sauf: l.dico(o.sauf, s, [...c, "sauf"], CHAMP, (y, k): boolean => (typeof y === "boolean" ? y : l.refus(s, k, "booléen attendu"))) } : {}),
        ...(o.exige !== undefined ? { exige: l.dico(o.exige, s, [...c, "exige"], CHAMP, (y, k) => l.liste(y, s, k, CHAMP)) } : {}),
        ...(o.signal !== undefined ? { signal: "public" as const } : {}),
      });
    }),
    // 20 Mo au plus par fichier : un appel entre nos Workers en porte 32.
    ...parAction("depots", (x, c): Depot => {
      const o = l.objet(x, s, c, ["champ", "octets", "nombre", "total", "deja"]);
      const deja = l.objet(o.deja, s, [...c, "deja"], ["action", "liste", "avec"], ["exige"]);
      return Object.freeze({
        champ: l.nom(o.champ, CHAMP, s, [...c, "champ"]),
        octets: l.entier(o.octets, s, [...c, "octets"], 1, 20_000_000),
        nombre: l.entier(o.nombre, s, [...c, "nombre"], 1, 20),
        total: l.entier(o.total, s, [...c, "total"], 1, 1000),
        deja: Object.freeze({
          action: l.nom(deja.action, OUTIL, s, [...c, "deja", "action"]),
          liste: l.nom(deja.liste, CHAMP, s, [...c, "deja", "liste"]),
          avec: l.liste(deja.avec, s, [...c, "deja", "avec"], CHAMP),
          ...(deja.exige !== undefined ? { exige: l.nom(deja.exige, CHAMP, s, [...c, "deja", "exige"]) } : {}),
        }),
      });
    }),
  }) as DeclarationCle;
}

/** Les sections dont chaque clé est une clé d'une table commune à toutes les applications : jamais dans deux fichiers. */
const CLES_UNIQUES: readonly Section[] = ["identites", "cles_refusees", "liens_exiges", "commentaires_controles", "filtres", "conversions_micros", "depassements", "coupes_dites", "coupes"];

/** Les fichiers, lus dans leur ordre ; un nom de fichier repris, ou une même clé de table dans deux fichiers, refusés. */
export function lireApplications(fichiers: readonly (readonly [string, unknown])[]): readonly FichierApplication[] {
  const vus = new Set<string>();
  const cles = new Map<string, string>();
  const l = fichiers.map(([nom, x]) => {
    if (vus.has(nom)) throw new ApplicationsInvalides(`${nom}.json : fichier repris`);
    vus.add(nom);
    const f = lireApplication(nom, x);
    for (const s of CLES_UNIQUES)
      for (const k of Object.keys((f[s] as object | undefined) ?? {})) {
        const deja = cles.get(`${s}\u0000${k}`);
        if (deja !== undefined) throw new ApplicationsInvalides(`${lieu(nom, s, k)} : déjà dans ${deja}.json`);
        cles.set(`${s}\u0000${k}`, nom);
      }
    return f;
  });
  return Object.freeze(l);
}

/** Les fichiers livrés, lus au chargement. */
export const APPLICATIONS = lireApplications(FICHIERS_APPLICATIONS);

// ---------- Les tables rebâties ----------

/** Une table par application : la section de chaque fichier qui l'a, sous le nom de son application, gelée. */
export function parApplication<S extends Section, T>(applications: readonly FichierApplication[], section: S, lire: (v: NonNullable<FichierApplication[S]>, application: string) => T): Readonly<Record<string, T>> {
  const o: Record<string, T> = {};
  for (const f of applications) if (f[section] !== undefined) o[f.application] = lire(f[section] as NonNullable<FichierApplication[S]>, f.application);
  return Object.freeze(o);
}

/** Une table commune : chaque clé de la section de chaque fichier, sa valeur lue avec son application, gelée. */
export function parCle<S extends Section, T>(
  applications: readonly FichierApplication[],
  section: S,
  lire: (v: NonNullable<FichierApplication[S]> extends Readonly<Record<string, infer V>> ? V : never, application: string, cle: string) => T,
): Readonly<Record<string, T>> {
  const o: Record<string, T> = {};
  for (const f of applications)
    for (const [k, v] of Object.entries((f[section] as Readonly<Record<string, unknown>> | undefined) ?? {}))
      o[k] = Object.freeze(lire(v as never, f.application, k));
  return Object.freeze(o);
}

/** Une section par outil, chaque valeur lue avec son outil, dans un objet neuf, gelé. */
export function parOutil<V, T>(o: Readonly<Record<string, V>>, lire: (v: V, outil: string) => T): Readonly<Record<string, T>> {
  return Object.freeze(Object.fromEntries(Object.entries(o).map(([k, v]) => [k, lire(v, k)])));
}
