// Les écritures contrôlées (W11, choix de Julien du 12.12.2026) : pour chaque application de la table, les outils qui écrivent
// un texte et, pour chacun, ses champs de texte, chacun avec sa conversion (commun/html-restreint.ts). Un titre et un article
// WordPress sont réécrits en HTML par notre code : un administrateur WordPress garde, avec son mot de passe d'application, le
// droit d'écrire du HTML brut. Les textes d'un document à signer et d'un contact PandaDoc restent du texte simple, contrôlé
// jusque dans les objets et les listes (le nom du document, sur une ligne, ses destinataires, ses champs, ses variables, ses
// métadonnées, ses étiquettes). Dans chaque cas, un lien que le titulaire n'a pas écrit tel quel fait tout refuser.
//
// Dans une application de la table, les textes libres et les valeurs lues (« lus ») de la table des gestes ne vont qu'aux
// champs contrôlés (commun/gestes.ts, lireGeste), et une écriture de la table des gestes n'y appelle qu'un outil d'ici. Une
// application à clé de la table est fermée, avec ou sans liste d'actions sans texte (commun/applications.ts,
// actionsSansTexte ; sans liste, Pipedrive, aucune) : le Worker d'applications, l'instance et le sas n'y offrent ou ne
// laissent passer qu'une lecture, une écriture d'ici ou une action de sa liste (actionPermise).
//
// Pipedrive et HubSpot (lot P1, décision de Julien du 13.12.2026) : le prénom et le nom d'une personne créée viennent d'une
// extraction faite sur le mail d'un prospect, chacun sur une ligne. HubSpot passe par le fournisseur de connexions : le sas
// convertit ses écritures de la table (src/titulaire/tiers.ts, ecritureDuSas), sans Worker d'applications derrière lui.
//
// Pipedrive (lot P1) : la date d'échéance d'une tâche est un jour, requis. Un instant y devient, au sas, le jour qu'il est
// chez le titulaire (JOURS), avant la proposition : ce qu'elle montre est ce qui part.
//
// Chaque écriture de la table est fermée aussi pour le reste de ses champs (CHAMPS_FERMES) : seuls partent, sans conversion,
// ceux dont la valeur n'est pas un texte libre (un statut, une date, un slug, un identifiant, une adresse e-mail, un rôle, un
// booléen, le choix d'une liste), chacun à sa forme. Tout autre champ (« acf », un objet libre ; « meta » ; l'expéditeur
// d'un document ; ce que l'intégration ajouterait demain) fait refuser l'appel.
//
// WordPress n'a que des créations : un article ou une page en brouillon. Modifier un article déjà publié mettrait le nouveau
// texte en ligne dès l'appel ; ces deux actions ne sont pas offertes (commun/applications.ts, actionsExclues).
//
// ecritureControlee est la seule couture : elle prend les arguments qui partiraient vers l'outil et les rend convertis, ou le
// refus. Elle ne lit rien, n'écrit rien et ne décide pas d'où vient le texte du titulaire : le sas l'appelle, une seule fois,
// avant toute proposition (src/titulaire/tiers.ts, ecritureDuSas ; choix de Julien du 12.12.2026, « dans le sas »), puis y
// cherche avec le lecteur des bornes les liens que ce code ne voit pas (un domaine sans protocole, une adresse e-mail). Le
// lancement d'un workflow passe par la même conversion les champs de son entrée qui remplissent directement un texte contrôlé
// (texteControle). Le Worker d'applications refait un contrôle de la forme convertie et des champs fermés avant l'appel
// (ecritureSure).

import { ADRESSES_GOOGLE, formeAdresseGoogle, type FormeAdresseGoogle } from "./adresses-google";
import { articleEnHtml, htmlDeLArticle, ligneSimple, porteUnCodeCourt, sansInvisibles, surUneLigne, texteSimple, texteSimpleSur, titreEnHtml } from "./html-restreint";
import { APPLICATIONS, ApplicationsInvalides, lieu, parApplication, parOutil, type FichierApplication, type FormeNommee } from "./tables-applications";

/**
 * La conversion d'un champ : un titre ou un article en HTML ; un texte simple contrôlé (« texte »), ou sur une seule ligne
 * (« ligne ») ; une liste de textes simples (« textes ») ; des données dont chaque nom et chaque texte est un texte simple,
 * en texte JSON ou en objet (« donnees ») ; les variables d'un modèle, des données dont chaque valeur est un texte, un nombre,
 * un booléen ou null, jamais un objet ni une liste (« variables », VARIABLES) ; les destinataires d'un document, chacun de
 * la sous-table DESTINATAIRE (« destinataires ») ; les cellules d'une ligne (« cellules », W15, CELLULES_CONTROLEES) : un
 * objet plat, chaque nom de colonne sur une ligne, chaque valeur un texte simple non vide, jamais un effacement.
 */
export type Conversion = "titre" | "article" | "texte" | "ligne" | "textes" | "donnees" | "variables" | "destinataires" | "cellules";
/** Les conversions qu'un fichier d'application peut nommer (« ecritures_controlees »). */
export const CONVERSIONS: readonly Conversion[] = Object.freeze(["titre", "article", "texte", "ligne", "textes", "donnees", "variables", "destinataires", "cellules"]);

/**
 * Les arguments d'un appel à une application à clé, en signes de JSON, au plus : au-delà, le relais (relais/src/applications.ts)
 * et le Worker d'applications (applications/src/creer.ts) refusent l'appel. Une écriture contrôlée plus longue, une fois
 * convertie, est refusée avant toute proposition (« long ») : jamais refusée après le « oui ».
 */
export const ARGUMENTS_MAX = 50_000;

/** La forme d'une valeur qui part sans conversion (W11) : elle ne peut porter ni balise, ni lien, ni texte libre. */
type Forme = (v: unknown) => boolean;
/** Un identifiant WordPress : un entier positif ou nul (la piece : requireWholeNumber ; WordPress : « integer »). */
const IDENTIFIANT: Forme = (v) => Number.isInteger(v) && (v as number) >= 0;
/** Le rang d'une page parmi ses sœurs : un entier (la piece et WordPress : « integer »). */
const RANG: Forme = (v) => Number.isInteger(v) && Math.abs(v as number) <= 1_000_000;
/** Des catégories ou des étiquettes : au plus 100 identifiants, entiers ou chiffres (la piece : parseIdList ; WordPress : « integer »). */
const IDENTIFIANTS: Forme = (v) => Array.isArray(v) && v.length <= 100 && v.every((x) => (Number.isInteger(x) && x > 0) || (typeof x === "string" && /^[1-9][0-9]{0,9}$/.test(x)));
/** Le choix d'une liste fermée, tel que la piece le propose (WordPress le relit contre la sienne : « enum »). */
const CHOIX = (...valeurs: string[]): Forme => (v) => typeof v === "string" && valeurs.includes(v);
/** Une date ISO 8601 (WordPress : « date-time ») ; jamais une autre écriture. */
const DATE: Forme = (v) => typeof v === "string" && /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,6})?(?:Z|[+-][0-9]{2}:[0-9]{2})?$/.test(v);
/** Un jour qui existe, écrit AAAA-MM-JJ. */
const jourVrai = (d: string) => {
  const t = Date.parse(`${d}T00:00:00Z`);
  return /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(d) && Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === d;
};
/** Un instant ISO complet : un jour qui existe, l'heure (secondes et millièmes au choix), et son décalage, « Z » ou « ±HH:MM ». */
const INSTANT_COMPLET = /^([0-9]{4}-[0-9]{2}-[0-9]{2})T(?:[01][0-9]|2[0-3]):[0-5][0-9](?::[0-5][0-9](?:\.[0-9]{1,3})?)?(?:Z|[+-](?:[01][0-9]|2[0-3]):[0-5][0-9])$/;
/**
 * Le jour d'une date d'échéance (Pipedrive, create_activity) : une date nue qui existe, telle quelle ; un instant ISO complet,
 * le jour qu'il écrit, dans son propre décalage ; undefined pour toute autre valeur (« 2026-12-20xyz », une heure sans
 * fuseau, un 30 février, une heure 24). Pour le Worker d'applications, qui n'a pas le fuseau du titulaire : le sas a déjà
 * ramené un instant au jour du titulaire (jourDuTitulaire).
 */
export function jourEcrit(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  if (jourVrai(v)) return v;
  const i = INSTANT_COMPLET.exec(v);
  return i && jourVrai(i[1]) ? i[1] : undefined;
}
/** Une date nue ou un instant ISO complet (jourEcrit). */
const JOUR: Forme = (v) => jourEcrit(v) !== undefined;
/**
 * Le jour qu'il est chez le titulaire (son fuseau, celui de sa configuration) : une date nue, telle quelle ; un instant,
 * le jour de cet instant dans ce fuseau (comme src/titulaire/banque.ts, jourDe), relu comme un jour qui existe. undefined
 * hors de la forme JOUR, et pour un instant dont le jour converti ne s'écrit plus AAAA-MM-JJ : « 0000-01-01T00:00Z » y
 * deviendrait « 1-01-01 », « 9999-12-31T23:59-23:59 » « 10000-01-02 ».
 */
export function jourDuTitulaire(v: unknown, fuseau: string): string | undefined {
  const j = jourEcrit(v);
  if (j === undefined || j === v) return j;
  const converti = new Intl.DateTimeFormat("en-CA", { timeZone: fuseau, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Date.parse(v as string)));
  return jourVrai(converti) ? converti : undefined;
}
/** Un slug : lettres, chiffres, « - » et « _ », 200 signes au plus (WordPress le repasse par sanitize_title). */
const SLUG: Forme = (v) => typeof v === "string" && /^[\p{L}\p{N}_-]{1,200}$/u.test(v);
/** Un booléen, jamais sa chaîne. */
const BOOLEEN: Forme = (v) => typeof v === "boolean";

/**
 * Les identifiants d'un document à signer PandaDoc (W11, choix de Julien du 12.12.2026), écrits ici, jamais dans la table des
 * gestes ; le fichier de PandaDoc les nomme comme formes fermées (commun/identifiants.ts, FORMES_NOMMEES) :
 * - un modèle, un document, un dossier, un contact ou un destinataire : 16 à 32 lettres ou chiffres ; un lien collé par le
 *   titulaire porte l'identifiant tel quel, que le contrôle des valeurs tapées y reconnaît ;
 * - l'adresse d'un destinataire ou d'un contact : une adresse e-mail simple ;
 * - le rôle d'un destinataire dans le modèle : 1 à 64 lettres, chiffres, espaces, « . », « _ », « - » ou apostrophes, une
 *   lettre ou un chiffre à chaque bout.
 */
export const DOCUMENT_PANDADOC = /^[A-Za-z0-9]{16,32}$/;
export const DESTINATAIRE_PANDADOC = /^(?=.{3,254}$)[A-Za-z0-9._%+-]{1,64}@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}$/;
export const ROLE_PANDADOC = /^(?=.{1,64}$)[\p{L}\p{N}](?:[\p{L}\p{N} ._'’-]*[\p{L}\p{N}])?$/u;
const ID_PANDADOC: Forme = (v) => typeof v === "string" && DOCUMENT_PANDADOC.test(v);
/** Les destinataires d'un rappel : au plus 50 identifiants. */
const IDS_PANDADOC: Forme = (v) => Array.isArray(v) && v.length <= 50 && v.every(ID_PANDADOC);
const COURRIEL: Forme = (v) => typeof v === "string" && DESTINATAIRE_PANDADOC.test(v);
const ROLE: Forme = (v) => typeof v === "string" && ROLE_PANDADOC.test(v);
/** Un numéro de téléphone : « + » au début, des chiffres (trois au moins), des espaces, « ( ) . / - » ; 32 signes au plus. */
const TELEPHONE: Forme = (v) => typeof v === "string" && /^(?=(?:\D*\d){3})\+?[0-9 ().\/-]{3,32}$/.test(v);
/** L'ordre de signature d'un destinataire : un entier de 1 à 1 000. */
const ORDRE: Forme = (v) => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 1000;
/**
 * Les formes du lot N2 du plan 29 (décisions de Julien du 14.12.2026), relevées dans les paquets installés :
 * - des adresses e-mail, une à vingt (folk, create_person_ai : « emails », 20 au plus, la première principale) ;
 * - des identifiants écrits en chiffres, un à cent, chacun de 1 à 20 chiffres sans zéro en tête (MailerLite,
 *   create_campaign_draft : « group_ids », que le paquet passe en texte, String().trim()) ;
 * - le nom d'expéditeur montré aux destinataires : 1 à 100 lettres, chiffres, espaces ou « . _ ' ’ - & , », une lettre ou un
 *   chiffre à chaque bout (MailerLite, create_campaign_draft : « from_name ») ; jamais une balise, un lien, une adresse ni un
 *   nom de domaine : un point n'est jamais entre deux lettres ou chiffres (« exemple.ch », « 1.2.3.4 ») ; la même expression
 *   juge l'entrée au lancement (NOM_EXPEDITEUR_MAILERLITE, forme nommée de commun/identifiants.ts) ;
 * - un lead Close : « lead_ » puis des lettres et des chiffres (le paquet, closeId : lead_ et /^[A-Za-z0-9_-]+$/) ;
 * - une fiche folk : « per_ », « com_ » ou « obj_ », puis des lettres, des chiffres et « - » (le paquet : /^(per|com|obj)_/).
 */
const COURRIELS: Forme = (v) => Array.isArray(v) && v.length >= 1 && v.length <= 20 && v.every(COURRIEL);
const IDENTIFIANTS_CHIFFRES: Forme = (v) => Array.isArray(v) && v.length >= 1 && v.length <= 100 && v.every((x) => typeof x === "string" && /^[1-9][0-9]{0,19}$/.test(x));
export const NOM_EXPEDITEUR_MAILERLITE = /^(?=.{1,100}$)(?!.*[\p{L}\p{N}]\.[\p{L}\p{N}])[\p{L}\p{N}](?:[\p{L}\p{N} ._'’&,-]*[\p{L}\p{N}])?$/u;
const NOM_EXPEDITEUR: Forme = (v) => typeof v === "string" && NOM_EXPEDITEUR_MAILERLITE.test(v);
const LEAD_CLOSE: Forme = (v) => typeof v === "string" && /^lead_[A-Za-z0-9]{1,100}$/.test(v);
const FICHE_FOLK: Forme = (v) => typeof v === "string" && /^(?:per|com|obj)_[A-Za-z0-9-]{1,100}$/.test(v);
/**
 * Les formes du lot A1 du plan 29, relevées dans @activepieces/piece-coda 0.3.7 (un document : /^[A-Za-z0-9_-]+$/) et dans
 * la documentation publique de l'API de Coda (une page : « canvas- » puis son identifiant) : un document Coda, une page Coda.
 */
const DOC_CODA: Forme = (v) => typeof v === "string" && /^[A-Za-z0-9_-]{4,32}$/.test(v);
const PAGE_CODA: Forme = (v) => typeof v === "string" && /^canvas-[A-Za-z0-9_-]{1,32}$/.test(v);
/** Une table et une ligne de Coda (W15) : les bornes du lancement (tables_coda, lignes_coda, dans le fichier de Coda). */
const TABLE_CODA: Forme = (v) => typeof v === "string" && /^(?:grid|table)-[A-Za-z0-9_-]{1,32}$/.test(v);
const LIGNE_CODA: Forme = (v) => typeof v === "string" && /^i-[A-Za-z0-9_-]{1,32}$/.test(v);

/**
 * Les formes du lot P2 du plan 29 (Pipedrive, 17.12.2026) : un identifiant de Pipedrive (une affaire, une personne, une
 * organisation), un entier positif ou les chiffres qui l'écrivent, sans zéro en tête, quinze au plus (le pont pose une fiche
 * lue en chiffres) ; un nombre fini (le montant d'une affaire) ; une devise, trois lettres capitales (le code ISO 4217, que la
 * documentation de Pipedrive donne pour ses devises, sans le dire du champ d'une affaire).
 */
const ID_PIPEDRIVE: Forme = (v) => (Number.isSafeInteger(v) && (v as number) > 0) || (typeof v === "string" && /^[1-9][0-9]{0,14}$/.test(v));
const NOMBRE: Forme = (v) => typeof v === "number" && Number.isFinite(v);
const DEVISE: Forme = (v) => typeof v === "string" && /^[A-Z]{3}$/.test(v);

/**
 * Les formes qu'un fichier d'application peut nommer (« champs_fermes ») ; une liste de valeurs s'y écrit
 * `{ "choix": [...] }` (CHOIX).
 */
export const FORMES = Object.freeze({
  identifiant: IDENTIFIANT,
  rang: RANG,
  identifiants: IDENTIFIANTS,
  date: DATE,
  jour: JOUR,
  slug: SLUG,
  booleen: BOOLEEN,
  id_pandadoc: ID_PANDADOC,
  ids_pandadoc: IDS_PANDADOC,
  courriel: COURRIEL,
  role: ROLE,
  telephone: TELEPHONE,
  ordre: ORDRE,
  courriels: COURRIELS,
  identifiants_chiffres: IDENTIFIANTS_CHIFFRES,
  nom_expediteur: NOM_EXPEDITEUR,
  lead_close: LEAD_CLOSE,
  fiche_folk: FICHE_FOLK,
  doc_coda: DOC_CODA,
  page_coda: PAGE_CODA,
  table_coda: TABLE_CODA,
  ligne_coda: LIGNE_CODA,
  id_pipedrive: ID_PIPEDRIVE,
  nombre: NOMBRE,
  devise: DEVISE,
  // Le bloc G : l'adresse d'un classeur ou d'un document Google, dont l'identifiant s'extrait (extractionsDe).
  classeur_google: (v: unknown) => typeof v === "string" && ADRESSES_GOOGLE.classeur_google.test(v),
  document_google: (v: unknown) => typeof v === "string" && ADRESSES_GOOGLE.document_google.test(v),
});
/**
 * Les formes d'une liste (lot N2) : un champ fermé de l'une d'elles se remplit, dans la table des gestes, par son premier
 * élément (« emails.0 »), que le pont pose dans une liste à un élément. Une liste fermée : jamais une autre forme.
 */
const LISTES: ReadonlySet<Forme> = new Set([IDENTIFIANTS, IDS_PANDADOC, COURRIELS, IDENTIFIANTS_CHIFFRES]);
/** La forme nommée par un fichier, ou le refus à son lieu. */
function formeNommee(f: FormeNommee, ...ou: Parameters<typeof lieu>): Forme {
  if (typeof f !== "string") return CHOIX(...f.choix);
  if (!Object.hasOwn(FORMES, f)) throw new ApplicationsInvalides(`${lieu(...ou)} : forme « ${f} » inconnue`);
  return FORMES[f as keyof typeof FORMES];
}

/**
 * Les champs qui partent sans conversion, par outil (W11) : relevés dans les pieces (@activepieces/piece-wordpress 0.9.6,
 * contentProps, postOnlyProps, pageOnlyProps, buildContentBody ; @activepieces/piece-pandadoc 0.3.6, create_document_from_template,
 * send_document, send_document_reminder, create_contact, update_contact) et, pour WordPress, dans le schéma de son API REST,
 * qui relit chacun (« enum », « integer », « date-time », sanitize_title pour le slug). Chaque outil de la table y est. Ni
 * l'auteur d'un article, ni l'expéditeur d'un document (`sender_email`) : refusés. Écrits dans le fichier de leur application
 * (S2a, atelier/gabarits/catalogue/_applications/<application>.json, « champs_fermes »), chacun par le nom de sa forme
 * (FORMES).
 *
 * Un article et une page WordPress créés ont leurs champs communs (la piece, contentProps), hors des textes convertis : une
 * création seulement, un brouillon ou un article en attente de relecture (« status »), jamais publié ni planifié par un appel
 * (choix de Julien du 12.12.2026) ; ni un auteur choisi par le modèle. Aucune modification n'est offerte : sur un article
 * déjà publié, elle mettrait le nouveau texte en ligne, quel que soit son statut. Un article seul (la piece, postOnlyProps)
 * n'a pas « acf » ; une page seule a les siens (pageOnlyProps). Un contact PandaDoc : son téléphone, et son adresse e-mail
 * avec sa forme. Une tâche Pipedrive (applications/sources/pipedrive/src/actions.ts) : sa date d'échéance, et l'affaire liée posée par une fiche lue ; son type
 * est posé par l'action, et aucune heure ne part. Une personne créée : son adresse e-mail, à sa forme.
 */
export function tableChampsFermes(applications: readonly FichierApplication[]): Readonly<Record<string, Readonly<Record<string, Readonly<Record<string, Forme>>>>>> {
  return parApplication(applications, "champs_fermes", (o, app) =>
    parOutil(o, (champs, outil) => Object.freeze(Object.fromEntries(Object.entries(champs).map(([c, f]) => [c, formeNommee(f, app, "champs_fermes", outil, c)])))),
  );
}
export const CHAMPS_FERMES: Readonly<Record<string, Readonly<Record<string, Readonly<Record<string, Forme>>>>>> = tableChampsFermes(APPLICATIONS);

/** Les champs fermés d'un outil, ou undefined s'il n'est pas fermé. */
export function champsFermes(application: string, outil: string): Readonly<Record<string, Forme>> | undefined {
  if (!Object.hasOwn(CHAMPS_FERMES, application)) return undefined;
  const a = CHAMPS_FERMES[application];
  return Object.hasOwn(a, outil) ? a[outil] : undefined;
}

/**
 * Les champs d'un outil fermés à une adresse Google (bloc G, choix de Julien du 16.12.2026), avec sa forme : l'outil n'accepte
 * pas l'adresse, seulement l'identifiant qu'elle porte. Le pont d'un workflow l'extrait une fois, avant le sas, et garde la
 * paire (l'adresse jugée, l'identifiant qui partira) ; src/titulaire/tiers.ts, appeler, la relit et n'envoie que l'identifiant,
 * jamais pour un appel sans cette paire (un agent, un « oui »). Un outil qui accepte l'adresse entière n'est pas ici : elle
 * part telle quelle. Vide pour tout autre outil.
 */
export function extractionsDe(application: string, outil: string): Readonly<Record<string, FormeAdresseGoogle>> {
  if (!Object.hasOwn(CHAMPS_FERMES_BRUTS, application) || !Object.hasOwn(CHAMPS_FERMES_BRUTS[application], outil)) return {};
  return Object.fromEntries(Object.entries(CHAMPS_FERMES_BRUTS[application][outil]).filter((x): x is [string, FormeAdresseGoogle] => formeAdresseGoogle(x[1])));
}
const CHAMPS_FERMES_BRUTS: Readonly<Record<string, Readonly<Record<string, Readonly<Record<string, FormeNommee>>>>>> = parApplication(APPLICATIONS, "champs_fermes", (o) => o);

/**
 * Le premier élément d'un champ fermé d'une liste (LISTES), écrit « champ.0 » : vrai seulement pour un tel champ de cet outil.
 * Pour la table des gestes (commun/gestes.ts, lireGeste), qui refuse tout autre chemin profond vers un outil fermé.
 */
export function cheminFermeListe(application: string, outil: string, chemin: string): boolean {
  const m = /^([A-Za-z0-9_]+)\.0$/.exec(chemin);
  const f = champsFermes(application, outil);
  return !!m && !!f && Object.hasOwn(f, m[1]) && LISTES.has(f[m[1]]);
}

/** Une valeur fermée bien formée ; null et « » ne portent rien (les pieces les laissent de côté). */
export function valeurFermee(application: string, outil: string, champ: string, v: unknown): boolean {
  const f = champsFermes(application, outil);
  return !!f && Object.hasOwn(f, champ) && (v === null || v === "" || f[champ](v));
}

/**
 * Les écritures contrôlées de chaque application, écrites dans son fichier (S2a, « ecritures_controlees ») : par outil, chaque
 * champ de texte et sa conversion (CONVERSIONS). Un titre, un article ou une page WordPress : le titre, le corps et l'extrait.
 * L'objet de l'e-mail qu'envoie PandaDoc, sur une ligne ; son message, qui garde les siennes ; les textes d'un contact
 * PandaDoc (la piece : contactFields). Le sujet d'une tâche Pipedrive, sur une ligne ; sa note, qui garde les siennes ; le
 * prénom et le nom d'une personne créée, chacun sur une ligne. HubSpot, par le fournisseur de connexions : les mêmes textes,
 * convertis par le sas seul ; le sujet d'une tâche sur une ligne, son corps ; le prénom et le nom d'un contact créé, chacun
 * sur une ligne. Ses autres champs ne sont pas fermés.
 */
export function tableEcritures(applications: readonly FichierApplication[]): Readonly<Record<string, Readonly<Record<string, Readonly<Record<string, Conversion>>>>>> {
  return parApplication(applications, "ecritures_controlees", (o, app) =>
    parOutil(o, (champs, outil) => {
      for (const [c, v] of Object.entries(champs)) if (!CONVERSIONS.includes(v as Conversion)) throw new ApplicationsInvalides(`${lieu(app, "ecritures_controlees", outil, c)} : conversion « ${v} » inconnue`);
      return champs as Readonly<Record<string, Conversion>>;
    }),
  );
}
export const ECRITURES_CONTROLEES: Readonly<Record<string, Readonly<Record<string, Readonly<Record<string, Conversion>>>>>> = tableEcritures(APPLICATIONS);

/**
 * Les champs fermés qui portent un jour (JOUR) : un instant y devient, au sas, le jour qu'il est chez le titulaire
 * (jourDuTitulaire), avant toute proposition. La proposition montre ce jour, et c'est lui qui part : l'intégration ne lit
 * jamais une heure en UTC.
 */
const JOURS: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = parApplication(APPLICATIONS, "jours", (o) => o);
const jours = (application: string, outil: string): readonly string[] =>
  Object.hasOwn(JOURS, application) && Object.hasOwn(JOURS[application], outil) ? JOURS[application][outil] : [];

/**
 * Un destinataire d'un document (la piece : recipients) : ses textes convertis, le reste à sa forme. Toute autre clé fait
 * refuser l'appel (« champ »).
 */
const DESTINATAIRE: Readonly<Record<string, "texte" | Forme>> = Object.freeze({
  email: COURRIEL, phone: TELEPHONE, role: ROLE, signing_order: ORDRE, first_name: "texte", last_name: "texte",
});
/** Au plus 50 destinataires ; au plus 100 étiquettes ; des données de quatre niveaux et 500 valeurs au plus. */
const BORNES = { destinataires: 50, textes: 100, profondeur: 4, valeurs: 500 } as const;
/**
 * Les cellules d'une ligne au plus (« cellules », W15) : autant que les paires d'une correspondance (commun/gestes.ts,
 * CELLULES_MAX), que ce module ne lit pas pour ne pas dépendre de la table des gestes.
 */
export const CELLULES_CONTROLEES = 8;

/** Les champs contrôlés d'un outil, ou undefined si l'application ou l'outil n'est pas dans la table. */
export function champsControles(application: string, outil: string): Readonly<Record<string, Conversion>> | undefined {
  if (!Object.hasOwn(ECRITURES_CONTROLEES, application)) return undefined;
  const a = ECRITURES_CONTROLEES[application];
  return Object.hasOwn(a, outil) ? a[outil] : undefined;
}

/**
 * Les écritures qui modifient (W11) : un champ contrôlé laissé vide n'y change rien, l'intégration le dit (« Leave empty to
 * keep the current value ») ; sa description le dit aussi au modèle (descriptionControlee).
 */
const MODIFICATIONS: Readonly<Record<string, readonly string[]>> = parApplication(APPLICATIONS, "modifications", (l) => l);
const modifie = (application: string, outil: string) => Object.hasOwn(MODIFICATIONS, application) && MODIFICATIONS[application].includes(outil);

/**
 * Les seuls champs contrôlés qu'une valeur lue d'un geste (« lus », commun/gestes.ts, lireGeste) peut remplir : le prénom et
 * le nom d'une personne créée, tirés du mail d'un prospect (P1, décision de Julien du 13.12.2026), chacun en « ligne ». Une
 * liste fermée : ni un titre, ni un article, ni un message, ni le texte d'une autre application.
 */
const LUS_CONTROLES: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = parApplication(APPLICATIONS, "lus_controles", (o) => o);
/** Une valeur lue peut-elle remplir ce champ contrôlé (LUS_CONTROLES, converti en « ligne ») ? */
export function luControlePermis(application: string, outil: string, champ: string): boolean {
  const l = Object.hasOwn(LUS_CONTROLES, application) && Object.hasOwn(LUS_CONTROLES[application], outil) ? LUS_CONTROLES[application][outil] : [];
  return l.includes(champ) && champsControles(application, outil)?.[champ] === "ligne";
}
/**
 * Un prénom ou un nom (LUS_CONTROLES) fait d'espaces seulement : l'extraction d'un mail sans nom le rend ainsi. Vide, comme
 * une chaîne vide (troisième relecture de P1, 13.12.2026), au sas comme au Worker. Seulement l'espace : un autre blanc, une
 * fin de ligne restent jugés par la ligne.
 */
const nomBlanc = (application: string, outil: string, champ: string, v: unknown) => typeof v === "string" && /^ +$/.test(v) && luControlePermis(application, outil, champ);

/**
 * Les champs requis par l'intégration (W11), relevés dans les pieces (`required: true` : @activepieces/piece-wordpress
 * 0.9.6, contentProps en création ; @activepieces/piece-pandadoc 0.3.6, create_document_from_template) et dans les actions
 * de Pipedrive. Un champ contrôlé requis laissé vide (« » ou null) fait refuser l'appel (« vide ») ; un autre champ contrôlé
 * vide est retiré avant la conversion : la piece le laisserait de côté, et une modification n'y change rien. Un champ
 * contrôlé absent reste absent. Un champ fermé requis (la date d'échéance d'une tâche Pipedrive) fait refuser l'appel vide
 * comme absent : l'action échouerait après le « oui ». Le sujet et la date d'échéance d'une tâche Pipedrive (`required` dans
 * l'action).
 */
const REQUIS: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = parApplication(APPLICATIONS, "requis", (o) => o);
export const requisDe = (application: string, outil: string): readonly string[] =>
  Object.hasOwn(REQUIS, application) && Object.hasOwn(REQUIS[application], outil) ? REQUIS[application][outil] : [];
const requis = (application: string, outil: string, champ: string) => requisDe(application, outil).includes(champ);
/** Le premier champ fermé requis (REQUIS) absent ou vide, une liste vide comprise (Brevo, list_ids), ou undefined. */
const fermeRequisAbsent = (application: string, outil: string, args: Record<string, unknown>): string | undefined => {
  const fermes = champsFermes(application, outil);
  return fermes ? requisDe(application, outil).find((c) => Object.hasOwn(fermes, c) && (absent(args, c) || (Array.isArray(args[c]) && !args[c].length))) : undefined;
};

/**
 * Les champs fermés que le sas pose quand ils manquent (W11), avec leur valeur : le statut d'un article ou d'une page créés
 * WordPress, un brouillon. Sans lui, WordPress ou une extension choisirait ; posé avant la proposition, la carte montre ce
 * qui part. Le Worker d'applications refuse un appel qui ne le porte pas (ecritureSure).
 */
const POSES: Readonly<Record<string, Readonly<Record<string, Readonly<Record<string, unknown>>>>>> = parApplication(APPLICATIONS, "poses", (o) => o);
const poses = (application: string, outil: string): Readonly<Record<string, unknown>> =>
  Object.hasOwn(POSES, application) && Object.hasOwn(POSES[application], outil) ? POSES[application][outil] : {};
/** Un champ fermé absent, ou qui ne porte rien (null, « ») : la piece le laisse de côté. */
const absent = (args: Record<string, unknown>, champ: string) => !Object.hasOwn(args, champ) || args[champ] === null || args[champ] === undefined || args[champ] === "";

/**
 * Ce que la table fait d'un chemin d'une écriture contrôlée (« recipients.0.email »), pour la table des gestes : un texte
 * converti (« texte »), qui ne reçoit qu'un texte libre ; une valeur fermée (« forme », avec sa forme), qui n'en reçoit
 * jamais ; rien de permis (« hors »). undefined : le chemin n'est pas sous un champ contrôlé.
 */
export function cheminControle(application: string, outil: string, chemin: string): { genre: "texte" } | { genre: "forme"; forme: Forme } | { genre: "hors" } | undefined {
  const champs = champsControles(application, outil);
  const [tete, ...reste] = chemin.split(".");
  if (!champs || !Object.hasOwn(champs, tete)) return undefined;
  const c = champs[tete];
  if (!reste.length) return c === "titre" || c === "article" || c === "texte" || c === "ligne" ? { genre: "texte" } : { genre: "hors" };
  if (c === "destinataires" && reste.length === 2 && /^(?:0|[1-9][0-9]?)$/.test(reste[0]) && Object.hasOwn(DESTINATAIRE, reste[1])) {
    const s = DESTINATAIRE[reste[1]];
    return s === "texte" ? { genre: "texte" } : { genre: "forme", forme: s };
  }
  return { genre: "hors" };
}

type Refus = Readonly<{ refus: string; raison: string; champ: string }>;
export type EcritureControlee = Readonly<{ args: Record<string, unknown> }> | Refus;

const objet = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Un texte simple, ou son refus, avec son chemin ; `ligne` : sur une seule ligne (ligneSimple). */
function simple(v: unknown, titulaire: unknown, champ: string, ligne = false): { v: string } | Refus {
  if (typeof v !== "string") return { refus: "vide", raison: "texte vide", champ };
  const r = ligne ? ligneSimple(v, titulaire) : texteSimple(v, titulaire);
  return "refus" in r ? { refus: r.refus, raison: r.raison, champ } : { v: r.texte };
}

/** Une valeur qui part telle quelle, jamais réécrite en texte JSON : un texte, un nombre fini, un booléen, null. */
const scalaire = (y: unknown) => y === null || typeof y === "string" || typeof y === "boolean" || (typeof y === "number" && Number.isFinite(y));

/**
 * Les variables d'un modèle (« variables », `tokens` de PandaDoc) hors de leur forme : le chemin de la première, ou
 * undefined. La piece (tokenList, stringRecord) réécrit en texte JSON une valeur d'un objet qui n'est pas un texte, et fait un
 * texte (String) de celle d'une liste : le document affiche alors les noms et les textes qu'elle porte. Seules passent donc,
 * dans un objet, des valeurs scalaires (un texte, un nombre, un booléen, null) ; dans une liste, la forme de la piece, des
 * objets qui n'ont que « name », un texte, et « value », une valeur scalaire.
 */
function variablesHors(x: unknown, champ: string): string | undefined {
  if (Array.isArray(x)) {
    for (const [i, y] of x.entries()) {
      if (!objet(y) || typeof y.name !== "string" || Object.keys(y).some((k) => k !== "name" && k !== "value")) return `${champ}.${i}`;
      if (Object.hasOwn(y, "value") && !scalaire(y.value)) return `${champ}.${i}.value`;
    }
    return undefined;
  }
  if (!objet(x)) return champ;
  for (const [k, y] of Object.entries(x)) if (!scalaire(y)) return `${champ}.${k}`;
  return undefined;
}

/**
 * Des données (« donnees ») : chaque nom et chaque texte en texte simple, « » laissé tel quel ; un nombre fini, un booléen,
 * null passent ; quatre niveaux et 500 valeurs au plus. Un texte JSON est lu, converti, puis réécrit. `variables` : en plus,
 * la forme des variables d'un modèle (variablesHors).
 */
function donnees(v: unknown, titulaire: unknown, champ: string, variables = false): { v: unknown } | Refus {
  let valeur = v;
  if (typeof v === "string") {
    try {
      valeur = JSON.parse(v);
    } catch {
      return { refus: "forme", raison: "données illisibles", champ };
    }
  }
  let compte = 0;
  const forme = (chemin: string): Refus => ({ refus: "forme", raison: "données hors de leur forme", champ: chemin });
  const plat = variables ? variablesHors(valeur, champ) : undefined;
  if (plat !== undefined) return forme(plat);
  const lire = (x: unknown, chemin: string, niveau: number): { v: unknown } | Refus => {
    if (++compte > BORNES.valeurs || niveau > BORNES.profondeur) return forme(chemin);
    if (x === null || typeof x === "boolean" || (typeof x === "number" && Number.isFinite(x))) return { v: x };
    if (typeof x === "string") return x === "" ? { v: x } : simple(x, titulaire, chemin);
    if (Array.isArray(x)) {
      const l: unknown[] = [];
      for (const [i, y] of x.entries()) {
        const r = lire(y, `${chemin}.${i}`, niveau + 1);
        if ("refus" in r) return r;
        l.push(r.v);
      }
      return { v: l };
    }
    if (objet(x)) {
      const o: [string, unknown][] = [];
      // Deux noms qui ne diffèrent que par un invisible gardé (U+200D…) : la lecture (ecritureLue) n'en garderait qu'un, et
      // la valeur de l'autre partirait sans être lue. Refusés.
      const lus = new Set<string>();
      for (const [k, y] of Object.entries(x)) {
        const nom = k === "" ? { v: k } : simple(k, titulaire, `${chemin}.${k}`);
        if ("refus" in nom) return nom;
        const lu = sansInvisibles(nom.v);
        if (lus.has(lu)) return forme(`${chemin}.${k}`);
        lus.add(lu);
        const r = lire(y, `${chemin}.${k}`, niveau + 1);
        if ("refus" in r) return r;
        o.push([nom.v, r.v]);
      }
      return { v: Object.fromEntries(o) };
    }
    return forme(chemin);
  };
  const r = lire(valeur, champ, 0);
  if ("refus" in r) return r;
  return { v: typeof v === "string" ? JSON.stringify(r.v) : r.v };
}

/** Les destinataires d'un document (« destinataires ») : une liste d'objets de la sous-table DESTINATAIRE. */
function destinataires(v: unknown, titulaire: unknown, champ: string): { v: unknown } | Refus {
  if (!Array.isArray(v) || v.length > BORNES.destinataires) return { refus: "forme", raison: "destinataires hors de leur forme", champ };
  const l: Record<string, unknown>[] = [];
  for (const [i, d] of v.entries()) {
    if (!objet(d)) return { refus: "forme", raison: "destinataire hors de sa forme", champ: `${champ}.${i}` };
    const o: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(d)) {
      const chemin = `${champ}.${i}.${k}`;
      if (!Object.hasOwn(DESTINATAIRE, k)) return { refus: "champ", raison: "champ hors de la liste fermée", champ: chemin };
      const s = DESTINATAIRE[k];
      if (x === null || x === "") o[k] = x;
      else if (s === "texte") {
        const r = simple(x, titulaire, chemin);
        if ("refus" in r) return r;
        o[k] = r.v;
      } else if (s(x)) o[k] = x;
      else return { refus: "forme", raison: "valeur hors de sa forme", champ: chemin };
    }
    l.push(o);
  }
  return { v: l };
}

/** Une liste de textes simples (« textes »). */
function textes(v: unknown, titulaire: unknown, champ: string): { v: unknown } | Refus {
  if (!Array.isArray(v) || v.length > BORNES.textes) return { refus: "forme", raison: "liste hors de sa forme", champ };
  const l: string[] = [];
  for (const [i, x] of v.entries()) {
    const r = simple(x, titulaire, `${champ}.${i}`);
    if ("refus" in r) return r;
    l.push(r.v);
  }
  return { v: l };
}

/**
 * Le nom d'une cellule tel que l'application le lit : sans invisible (sansInvisibles), sans les blancs qui l'entourent (Coda
 * fait `column.trim()` avant de chercher la colonne). Deux noms qui donnent le même sont refusés : l'un écraserait l'autre.
 */
const nomDeCellule = (k: string): string => sansInvisibles(k).trim();

/**
 * Les cellules d'une ligne (« cellules », W15) : un objet, ou son texte JSON (le Worker d'applications décrit un champ JSON
 * comme un texte), d'une à CELLULES_CONTROLEES entrées ; chaque nom de colonne un texte simple sur une ligne, chaque valeur une
 * chaîne non vide convertie en texte simple. Ni null, ni « », ni nombre, ni objet, ni liste : rien n'est effacé, rien
 * n'est imbriqué. Deux noms que l'application confondrait (nomDeCellule : un invisible ou un blanc autour de plus) sont
 * refusés. Rendues dans la forme reçue : un texte JSON reste un texte JSON.
 */
function cellules(v: unknown, titulaire: unknown, champ: string): { v: unknown } | Refus {
  let valeur = v;
  if (typeof v === "string") {
    try {
      valeur = JSON.parse(v);
    } catch {
      return { refus: "forme", raison: "cellules illisibles", champ };
    }
  }
  const forme = (chemin: string): Refus => ({ refus: "forme", raison: "cellules hors de leur forme", champ: chemin });
  if (!objet(valeur)) return forme(champ);
  const entrees = Object.entries(valeur);
  if (!entrees.length || entrees.length > CELLULES_CONTROLEES) return forme(champ);
  const o: [string, string][] = [];
  const lus = new Set<string>();
  for (const [k, x] of entrees) {
    const chemin = `${champ}.${k}`;
    if (typeof x !== "string" || x === "") return forme(chemin);
    const nom = simple(k, titulaire, chemin, true);
    if ("refus" in nom) return nom;
    const lu = nomDeCellule(nom.v);
    if (!lu || lus.has(lu)) return forme(chemin);
    lus.add(lu);
    const r = simple(x, titulaire, chemin);
    if ("refus" in r) return r;
    o.push([nom.v, r.v]);
  }
  const sortie = Object.fromEntries(o);
  return { v: typeof v === "string" ? JSON.stringify(sortie) : sortie };
}

/** Des cellules (« cellules ») que le sas laisserait passer : le chemin de la première qui ne passe pas, ou undefined. */
function cellulesSures(v: unknown, champ: string): string | undefined {
  let valeur = v;
  if (typeof v === "string") {
    try {
      valeur = JSON.parse(v);
    } catch {
      return champ;
    }
  }
  if (!objet(valeur)) return champ;
  const entrees = Object.entries(valeur);
  if (!entrees.length || entrees.length > CELLULES_CONTROLEES) return champ;
  const lus = new Set<string>();
  for (const [k, x] of entrees) {
    const lu = nomDeCellule(k);
    if (!texteSimpleSur(k) || !surUneLigne(k) || !lu || lus.has(lu) || typeof x !== "string" || x === "" || !texteSimpleSur(x)) return `${champ}.${k}`;
    lus.add(lu);
  }
  return undefined;
}

/** Un champ converti, ou son refus. */
function convertir(conversion: Conversion, v: unknown, titulaire: unknown, champ: string): { v: unknown } | Refus {
  if (conversion === "texte") return simple(v, titulaire, champ);
  if (conversion === "ligne") return simple(v, titulaire, champ, true);
  if (conversion === "textes") return textes(v, titulaire, champ);
  if (conversion === "donnees" || conversion === "variables") return donnees(v, titulaire, champ, conversion === "variables");
  if (conversion === "destinataires") return destinataires(v, titulaire, champ);
  if (conversion === "cellules") return cellules(v, titulaire, champ);
  const r = conversion === "titre" ? titreEnHtml(v as string, titulaire) : articleEnHtml(v as string, titulaire);
  return "refus" in r ? { refus: r.refus, raison: r.raison, champ } : { v: r.html };
}

/**
 * Les champs fermés d'arguments d'une écriture de la table : le premier hors de la liste (« champ ») ou hors de sa forme
 * (« forme »), ou undefined. Les champs contrôlés ne sont pas lus ici.
 */
function hors(application: string, outil: string, champs: Readonly<Record<string, Conversion>>, args: Record<string, unknown>): Refus | undefined {
  const fermes = champsFermes(application, outil);
  if (!fermes) return undefined;
  for (const [champ, v] of Object.entries(args)) {
    if (Object.hasOwn(champs, champ)) continue;
    if (!Object.hasOwn(fermes, champ)) return { refus: "champ", raison: "champ hors de la liste fermée", champ };
    if (!valeurFermee(application, outil, champ, v)) return { refus: "forme", raison: "valeur hors de sa forme", champ };
  }
  return undefined;
}

/**
 * Les arguments d'un appel, leurs champs contrôlés convertis (W11), ou le refus du premier qui ne passe pas, avec son champ
 * (ou son chemin, « recipients.0.first_name »). Hors de la table, rien ne change. Un champ absent reste absent ; un champ
 * contrôlé vide (« » ou null) est retiré, sauf un champ requis (REQUIS), refusé (« vide »). Un champ texte qui n'est pas une
 * chaîne est refusé (« vide »). Un champ ni contrôlé ni fermé est refusé (« champ »), une valeur fermée mal formée aussi
 * (« forme »), avant toute conversion. Des arguments convertis plus longs que ARGUMENTS_MAX en JSON sont refusés (« long ») :
 * le relais les refuserait après le « oui ». Un champ fermé que le sas pose (POSES : le statut d'une création WordPress) est
 * posé à sa valeur s'il est absent ou vide.
 * `titulaire` : ce que le titulaire a écrit exactement (une chaîne, ou une liste de chaînes), seule source des liens
 * permis ; sans lui, tout lien fait refuser. Un champ d'un jour (JOURS) devient le jour qu'il est dans `fuseau`, celui du
 * titulaire (jourDuTitulaire) ; sans fuseau, le jour que l'instant écrit (jourEcrit). Les arguments reçus ne sont jamais
 * modifiés : un nouvel objet est rendu.
 */
export function ecritureControlee(application: string, outil: string, args: Record<string, unknown>, titulaire: unknown, fuseau?: string): EcritureControlee {
  const champs = champsControles(application, outil);
  if (!champs) return { args };
  const refuse = hors(application, outil, champs, args);
  if (refuse) return refuse;
  const manque = fermeRequisAbsent(application, outil, args);
  if (manque !== undefined) return { refus: "vide", raison: "champ requis vide", champ: manque };
  const sortie: Record<string, unknown> = { ...args };
  for (const [champ, v] of Object.entries(poses(application, outil))) if (absent(args, champ)) sortie[champ] = v;
  // Le jour d'une échéance : sa forme est déjà contrôlée (hors) ; le jour converti est relu (jourDuTitulaire).
  for (const champ of jours(application, outil)) {
    if (absent(args, champ)) continue;
    const jour = fuseau === undefined ? jourEcrit(args[champ]) : jourDuTitulaire(args[champ], fuseau);
    if (jour === undefined) return { refus: "forme", raison: "valeur hors de sa forme", champ };
    sortie[champ] = jour;
  }
  for (const [champ, conversion] of Object.entries(champs)) {
    if (!Object.hasOwn(args, champ)) continue;
    const v = args[champ];
    if (v === "" || v === null || nomBlanc(application, outil, champ, v)) {
      if (requis(application, outil, champ)) return { refus: "vide", raison: "champ requis vide", champ };
      delete sortie[champ];
      continue;
    }
    const r = convertir(conversion, v, titulaire, champ);
    if ("refus" in r) return r;
    sortie[champ] = r.v;
  }
  if (JSON.stringify(sortie).length > ARGUMENTS_MAX) {
    const presents = Object.keys(champs).filter((c) => Object.hasOwn(sortie, c));
    const champ = presents.sort((a, b) => JSON.stringify(sortie[b]).length - JSON.stringify(sortie[a]).length)[0] ?? "";
    return { refus: "long", raison: "arguments trop longs", champ };
  }
  return { args: sortie };
}

/** Nos échappements (commun/html-restreint.ts), défaits pour la lecture : ceux-là seuls. */
const LUS: Readonly<Record<string, string>> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&#91;": "[", "&#93;": "]" };

/** Une valeur sans aucun caractère invisible (sansInvisibles), à toute profondeur, noms des objets compris. */
function sansInvisiblesPartout(v: unknown): unknown {
  if (typeof v === "string") return sansInvisibles(v);
  if (Array.isArray(v)) return v.map(sansInvisiblesPartout);
  if (objet(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [sansInvisibles(k), sansInvisiblesPartout(x)]));
  return v;
}

/**
 * Les arguments d'un appel déjà converti, chaque titre et chaque article lus comme un texte (sans balise, nos échappements
 * défaits), et des données écrites en texte JSON lues comme un objet. Pour les règles du titulaire, le filtre des données et
 * le lecteur des liens, qui jugent aussi ce qu'il lirait (« l'offre », jamais « l&#39;offre ») : jamais envoyés. Chaque
 * texte d'un champ contrôlé y perd aussi tous ses invisibles, textes simples compris : le texte envoyé garde le joint, l'anti-
 * joint et les sélecteurs des émojis (commun/html-restreint.ts, INVISIBLES_RETIRES), mais un numéro coupé par l'un d'eux
 * (« CH93 », un joint, « 0076… ») se lit ici entier. Hors de la table : undefined.
 */
export function ecritureLue(application: string, outil: string, args: Record<string, unknown>): Record<string, unknown> | undefined {
  const champs = champsControles(application, outil);
  if (!champs) return undefined;
  const lue: Record<string, unknown> = { ...args };
  for (const [champ, conversion] of Object.entries(champs)) {
    if (!Object.hasOwn(lue, champ)) continue;
    let v = lue[champ];
    if (typeof v === "string" && (conversion === "titre" || conversion === "article")) v = v.replace(/<[^>]*>/g, " ").replace(/&(?:amp|lt|gt|quot|#39|#91|#93);/g, (x) => LUS[x]);
    else if (typeof v === "string" && (conversion === "donnees" || conversion === "variables" || conversion === "cellules"))
      try {
        v = JSON.parse(v);
      } catch {
        // Illisible : lu tel quel (la conversion l'aurait refusé).
      }
    lue[champ] = sansInvisiblesPartout(v);
  }
  return lue;
}

/**
 * Un texte d'une écriture contrôlée, avec son chemin ; `nom` : le nom posé directement sous un champ de données
 * (« tokens.Client.Company » : le nom « Client.Company »), jamais sa valeur ni un nom plus profond.
 */
export type TexteControle = { champ: string; texte: string; nom?: true };

/**
 * Chaque texte d'une valeur, noms des objets compris, avec son chemin. `noms` : les noms de cet objet-ci sont marqués
 * (`nom`) ; ceux qu'il porte plus bas, jamais.
 */
function chaque(v: unknown, chemin: string, l: TexteControle[], noms = false): void {
  if (typeof v === "string") l.push({ champ: chemin, texte: v });
  else if (Array.isArray(v)) v.forEach((x, i) => chaque(x, `${chemin}.${i}`, l));
  else if (objet(v))
    for (const [k, x] of Object.entries(v)) {
      l.push({ champ: `${chemin}.${k}`, texte: k, ...(noms ? { nom: true as const } : {}) });
      chaque(x, `${chemin}.${k}`, l);
    }
}

/**
 * Les textes des champs contrôlés d'une écriture déjà convertie, tels qu'on les lit (ecritureLue), chacun avec son chemin :
 * pour le sas, qui y cherche les liens avec le lecteur des bornes (src/titulaire/tiers.ts, ecritureDuSas). Seul le nom posé
 * directement sous un champ de données (« donnees », « variables » : `fields`, `tokens`, `metadata`, chemin « champ.nom »)
 * est marqué (`nom`) : les destinataires d'un document ne lisent pas le nom d'une variable. Un nom plus profond est lu comme
 * tout texte : la piece réécrit une valeur qui n'est pas un texte en texte JSON (stringRecord), ses noms compris. Hors de la
 * table : aucun.
 */
export function textesControles(application: string, outil: string, args: Record<string, unknown>): TexteControle[] {
  const champs = champsControles(application, outil);
  const lue = ecritureLue(application, outil, args);
  const l: TexteControle[] = [];
  if (champs && lue)
    for (const [champ, conversion] of Object.entries(champs))
      if (Object.hasOwn(lue, champ)) chaque(lue[champ], champ, l, conversion === "donnees" || conversion === "variables" || conversion === "cellules");
  return l;
}

/**
 * Une valeur de données (« donnees », « variables ») que le sas laisserait passer : le chemin de la première qui ne passe
 * pas, ou undefined. `variables` : en plus, la forme des variables d'un modèle (variablesHors).
 */
function donneesSures(v: unknown, champ: string, variables = false): string | undefined {
  let valeur = v;
  if (typeof v === "string") {
    try {
      valeur = JSON.parse(v);
    } catch {
      return champ;
    }
  }
  const plat = variables ? variablesHors(valeur, champ) : undefined;
  if (plat !== undefined) return plat;
  let compte = 0;
  const lire = (x: unknown, chemin: string, niveau: number): string | undefined => {
    if (++compte > BORNES.valeurs || niveau > BORNES.profondeur) return chemin;
    if (x === null || typeof x === "boolean" || (typeof x === "number" && Number.isFinite(x)) || x === "") return undefined;
    if (typeof x === "string") return texteSimpleSur(x) ? undefined : chemin;
    if (Array.isArray(x)) {
      for (const [i, y] of x.entries()) {
        const r = lire(y, `${chemin}.${i}`, niveau + 1);
        if (r !== undefined) return r;
      }
      return undefined;
    }
    if (objet(x)) {
      // Comme au sas : deux noms que la lecture confondrait sont refusés.
      const lus = new Set<string>();
      for (const [k, y] of Object.entries(x)) {
        if (k !== "" && !texteSimpleSur(k)) return `${chemin}.${k}`;
        const lu = sansInvisibles(k);
        if (lus.has(lu)) return `${chemin}.${k}`;
        lus.add(lu);
        const r = lire(y, `${chemin}.${k}`, niveau + 1);
        if (r !== undefined) return r;
      }
      return undefined;
    }
    return chemin;
  };
  return lire(valeur, champ, 0);
}

/** Nos échappements défaits, une fois : le texte qu'affiche un titre ou un article tel que la conversion l'écrit. */
const affiche = (html: string) => html.replace(/&(?:amp|lt|gt|quot|#39|#91|#93);/g, (x) => LUS[x]);

/**
 * Le second contrôle, dans le Worker d'applications (W11) : une écriture de la table telle qu'elle arrive (les données déjà
 * lues de leur texte JSON), avant l'appel. Ses champs fermés comme dans le sas : un champ hors de la liste fermée, une
 * valeur hors de sa forme, un champ que le sas pose et qui manque (POSES : le statut d'une création WordPress). Chaque champ
 * contrôlé à la forme que le sas écrit : un champ requis jamais vide ; un article n'a que les balises que la conversion écrit
 * et aucun « [ » brut, un titre ni « < » ni « [ », et ni l'un ni l'autre de code court une fois nos échappements défaits
 * (« &#91;gallery&#93; ») ; un texte simple est une chaîne non vide sans balise, sur une ligne pour « ligne » ; une liste de
 * textes, des destinataires et des données, à la forme et dans les bornes du sas, chaque texte simple (noms compris) sans
 * balise, et chaque variable d'un modèle scalaire (variablesHors). Le chemin du premier refusé, ou undefined. Le Worker n'a pas les textes du titulaire : les liens restent au sas.
 */
export function ecritureSure(application: string, outil: string, args: Record<string, unknown>): string | undefined {
  const champs = champsControles(application, outil);
  if (!champs) return undefined;
  const refuse = hors(application, outil, champs, args);
  if (refuse) return refuse.champ;
  const manque = fermeRequisAbsent(application, outil, args);
  if (manque !== undefined) return manque;
  for (const champ of Object.keys(poses(application, outil))) if (absent(args, champ)) return champ;
  for (const [champ, conversion] of Object.entries(champs)) {
    if (!Object.hasOwn(args, champ) || args[champ] === undefined) continue;
    const v = args[champ];
    if (v === null || v === "" || nomBlanc(application, outil, champ, v)) {
      if (requis(application, outil, champ)) return champ;
      continue;
    }
    if (conversion === "article" || conversion === "titre") {
      if (typeof v !== "string") return champ;
      if (conversion === "article" ? !htmlDeLArticle(v) || porteUnCodeCourt(affiche(v.replace(/<[^>]*>/g, ""))) : /[<[]/.test(v) || porteUnCodeCourt(affiche(v))) return champ;
      continue;
    }
    if (conversion === "texte" || conversion === "ligne") {
      if (!texteSimpleSur(v) || (conversion === "ligne" && !surUneLigne(v as string))) return champ;
      continue;
    }
    if (conversion === "textes") {
      if (!Array.isArray(v) || v.length > BORNES.textes) return champ;
      const i = v.findIndex((x) => !texteSimpleSur(x));
      if (i !== -1) return `${champ}.${i}`;
      continue;
    }
    if (conversion === "destinataires") {
      if (!Array.isArray(v) || v.length > BORNES.destinataires) return champ;
      for (const [i, d] of v.entries()) {
        if (!objet(d)) return `${champ}.${i}`;
        for (const [k, x] of Object.entries(d)) {
          if (!Object.hasOwn(DESTINATAIRE, k)) return `${champ}.${i}.${k}`;
          const s = DESTINATAIRE[k];
          if (x !== null && x !== "" && (s === "texte" ? !texteSimpleSur(x) : !s(x))) return `${champ}.${i}.${k}`;
        }
      }
      continue;
    }
    if (conversion === "cellules") {
      const c = cellulesSures(v, champ);
      if (c !== undefined) return c;
      continue;
    }
    const d = donneesSures(v, champ, conversion === "variables");
    if (d !== undefined) return d;
  }
  return undefined;
}

/**
 * La conversion d'un texte contrôlé, par son chemin (« title », « recipients.0.first_name ») : la valeur convertie, ou le
 * refus. Pour le lancement d'un workflow (src/titulaire/workflows.ts, lancer), qui y passe chaque champ de son entrée repris
 * tel quel vers un texte contrôlé, avant toute étape payante : la même conversion que le sas, avec les mêmes textes du
 * titulaire. « » ou null : retiré par le sas, sauf un champ requis (« vide »). undefined : le chemin n'est pas un texte
 * contrôlé. `lu` : le texte converti tel qu'on le lit (ecritureLue), pour le lecteur des bornes.
 */
export function texteControle(application: string, outil: string, chemin: string, v: unknown, titulaire: unknown): { v: unknown; lu: unknown } | Refus | undefined {
  const champs = champsControles(application, outil);
  if (cheminControle(application, outil, chemin)?.genre !== "texte" || !champs) return undefined;
  const conversion: Conversion = Object.hasOwn(champs, chemin) ? champs[chemin] : "texte";
  if (v === "" || v === null) return requis(application, outil, chemin) ? { refus: "vide", raison: "champ requis vide", champ: chemin } : { v, lu: v };
  const r = convertir(conversion, v, titulaire, chemin);
  if ("refus" in r) return r;
  const lue = Object.hasOwn(champs, chemin) ? ecritureLue(application, outil, { [chemin]: r.v })![chemin] : sansInvisiblesPartout(r.v);
  return { v: r.v, lu: lue };
}

/**
 * Les champs fermés d'une écriture de la table qui portent l'adresse d'un destinataire (W11) : l'adresse e-mail d'un contact
 * PandaDoc, créé ou modifié, à qui PandaDoc écrira.
 */
const ADRESSES_DESTINATAIRES: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = parApplication(APPLICATIONS, "adresses_destinataires", (o) => o);

/**
 * Les adresses des destinataires d'une écriture de la table (W11), que le sas lit comme celles d'un e-mail
 * (src/titulaire/tiers.ts, destinatairesCle) : l'adresse de chaque destinataire d'un champ « destinataires » (les signataires
 * d'un document), une vide pour un destinataire sans adresse, donc inconnue ; l'adresse d'un contact (ADRESSES_DESTINATAIRES),
 * quand elle part. undefined pour une écriture qui n'a ni l'un ni l'autre.
 */
export function destinatairesDe(application: string, outil: string, args: Record<string, unknown>): string[] | undefined {
  const champs = champsControles(application, outil);
  const avec = champs ? Object.keys(champs).filter((k) => champs[k] === "destinataires") : [];
  const adresses = Object.hasOwn(ADRESSES_DESTINATAIRES, application) && Object.hasOwn(ADRESSES_DESTINATAIRES[application], outil) ? ADRESSES_DESTINATAIRES[application][outil] : [];
  if (!avec.length && !adresses.length) return undefined;
  const signataires = avec.flatMap((k) => {
    const l = args[k];
    if (!Array.isArray(l)) return [];
    return l.map((d) => (objet(d) && typeof d.email === "string" ? d.email : ""));
  });
  // Une adresse absente ou vide ne part pas (la piece la laisse de côté) ; toute autre valeur part, inconnue si ce n'est pas une adresse.
  const contacts = adresses.flatMap((k) => (absent(args, k) ? [] : [typeof args[k] === "string" ? (args[k] as string) : ""]));
  return [...signataires, ...contacts];
}

// --- Les descriptions des champs contrôlés ---

/** Ce que chaque conversion accepte, pour le modèle (en anglais). */
const REGLES: Readonly<Record<Conversion, string>> = {
  article:
    "Simple Markdown: paragraphs, ## and ### headings, - or 1. lists, **bold**, *italic*, and [text](address) links only to an address the user wrote, copied exactly. HTML shows as text. In square brackets, only numbers ([1], [1, 2]) or an ellipsis ([...]).",
  titre: "Plain text on one line: no Markdown, no HTML. In square brackets, only numbers ([1], [1, 2]) or an ellipsis ([...]). An address only if the user wrote it, copied exactly.",
  texte: "Plain text: no Markdown, no HTML tag. An address only if the user wrote it, copied exactly.",
  ligne: "Plain text on one line: no line break, no Markdown, no HTML tag. An address only if the user wrote it, copied exactly.",
  textes: "Each in plain text: no HTML tag. An address only if the user wrote it, copied exactly.",
  donnees: "As JSON text; each name and value in plain text: no HTML tag, an address only if the user wrote it, copied exactly.",
  variables:
    "As a JSON object; each name in plain text, each value a plain text, a number or a boolean, never an object or a list: no HTML tag, an address only if the user wrote it, copied exactly.",
  destinataires:
    "Each with an email and a role from the template, an optional phone and signing_order, optional first_name and last_name in plain text: no HTML tag, an address only if the user wrote it, copied exactly.",
  cellules:
    "A JSON object of at most 8 cells: each column name on one line, each value a non-empty plain text: no HTML tag, an address only if the user wrote it, copied exactly.",
};
/** Le sens d'un champ, quand son nom ne le dit pas : écrit dans le fichier de son application (S2a, « sens »). */
const SENS: Readonly<Record<string, Readonly<Record<string, string>>>> = parApplication(APPLICATIONS, "sens", (o) => o);

/**
 * La description d'un champ contrôlé (W11), en anglais, 300 signes au plus : elle remplace celle de l'intégration, qui dirait
 * d'écrire du HTML, dans le Worker d'applications (applications/src/moteur.ts, outils) comme dans l'instance
 * (src/titulaire/tiers.ts, garder), où elle ne passe pas par la coupe à 100 signes des textes d'un serveur. Son sens, ce que
 * sa conversion accepte, et pour une modification « Leave empty to keep the current value ». undefined hors de la table.
 */
export function descriptionControlee(application: string, outil: string, champ: string): string | undefined {
  const champs = champsControles(application, outil);
  if (!champs || !Object.hasOwn(champs, champ)) return undefined;
  const sens = Object.hasOwn(SENS, application) && Object.hasOwn(SENS[application], champ) ? SENS[application][champ] : "";
  // Un champ « current_… » (P2, Pipedrive) porte la valeur lue, comparée avant d'écrire (choix 5) : jamais une nouvelle valeur.
  const garde = modifie(application, outil) && !champ.startsWith("current_");
  return [sens, REGLES[champs[champ]], garde ? "Leave empty to keep the current value." : ""].filter(Boolean).join(" ");
}

/**
 * Les sections d'écriture d'un fichier d'application se tiennent (S2a) : chaque outil des champs fermés, des jours, des
 * valeurs lues, des requis, des champs posés, des adresses et des modifications est une écriture contrôlée de la même
 * application ; un jour est un champ fermé de forme « jour », une adresse un champ fermé de forme « courriel », un champ posé
 * un champ fermé dont la forme accepte la valeur ; une valeur lue ne remplit qu'un champ contrôlé en « ligne », un requis est
 * un champ contrôlé ou fermé de l'outil, et chaque sens décrit un champ contrôlé de l'application. Sinon le clone, le relais
 * et le Worker d'applications ne démarrent pas.
 */
export function ecrituresValides(applications: readonly FichierApplication[]): void {
  for (const f of applications) {
    const app = f.application;
    const ecr = f.ecritures_controlees ?? {};
    const fermes = f.champs_fermes ?? {};
    const refus = (section: string, motif: string, ...cles: string[]): never => {
      throw new ApplicationsInvalides(`${lieu(app, section, ...cles)} : ${motif}`);
    };
    const outilVu = (section: string, outil: string) => {
      if (!Object.hasOwn(ecr, outil)) refus(section, "outil sans écriture contrôlée", outil);
    };
    // Un outil sans écriture contrôlée n'a de champs fermés qu'à une adresse Google (bloc G, extractionsDe) ; une écriture
    // contrôlée n'en a jamais (l'identifiant ne s'y extrait pas). Une application à clé non plus : l'extraction n'est relue que
    // sur la voie du bouton (src/titulaire/tiers.ts, appeler).
    for (const [o, champs] of Object.entries(fermes)) {
      const adresses = Object.values(champs).filter(formeAdresseGoogle).length;
      if (Object.hasOwn(ecr, o) ? adresses > 0 : adresses !== Object.keys(champs).length) refus("champs_fermes", Object.hasOwn(ecr, o) ? "adresse Google dans une écriture contrôlée" : "outil sans écriture contrôlée", o);
      if (adresses > 0 && f.cle !== undefined) refus("champs_fermes", "adresse Google dans une application à clé", o);
    }
    for (const o of f.modifications ?? []) outilVu("modifications", o);
    const forme = (section: string, outil: string, champ: string, attendue?: string) => {
      const x = Object.hasOwn(fermes, outil) && Object.hasOwn(fermes[outil], champ) ? fermes[outil][champ] : undefined;
      if (x === undefined || (attendue !== undefined && x !== attendue)) refus(section, attendue ? `champ fermé de forme « ${attendue} » attendu` : "champ fermé attendu", outil, champ);
      return x!;
    };
    for (const [o, l] of Object.entries(f.jours ?? {})) {
      outilVu("jours", o);
      for (const c of l) forme("jours", o, c, "jour");
    }
    for (const [o, l] of Object.entries(f.adresses_destinataires ?? {})) {
      outilVu("adresses_destinataires", o);
      for (const c of l) forme("adresses_destinataires", o, c, "courriel");
    }
    for (const [o, p] of Object.entries(f.poses ?? {})) {
      outilVu("poses", o);
      for (const [c, v] of Object.entries(p)) if (!formeNommee(forme("poses", o, c), app, "poses", o, c)(v)) refus("poses", "valeur hors de sa forme", o, c);
    }
    for (const [o, l] of Object.entries(f.lus_controles ?? {})) {
      outilVu("lus_controles", o);
      for (const c of l) if (ecr[o][c] !== "ligne") refus("lus_controles", "champ contrôlé en « ligne » attendu", o, c);
    }
    for (const [o, l] of Object.entries(f.requis ?? {})) {
      // Une lecture d'application à clé, coupée par son fichier (lot A1 : get_page_content de Coda), peut avoir ses requis :
      // seulement contrôlés au lancement (src/titulaire/workflows.ts, requisPresents), jamais au sas, qui ne lit que les écritures.
      // Un outil fermé ou posé sans écriture contrôlée est refusé plus haut ; les noms de ses requis, eux, ne se lisent qu'à
      // l'essai (test/workflows-a1-documents.test.ts : chacun est un champ de la correspondance).
      if (!Object.hasOwn(ecr, o) && Object.values(f.coupes ?? {}).some((x) => x.outil === o && x.cle === true)) continue;
      outilVu("requis", o);
      for (const c of l) if (!Object.hasOwn(ecr[o], c) && !(Object.hasOwn(fermes, o) && Object.hasOwn(fermes[o], c))) refus("requis", "champ ni contrôlé ni fermé", o, c);
    }
    for (const c of Object.keys(f.sens ?? {})) if (!Object.values(ecr).some((champs) => Object.hasOwn(champs, c))) refus("sens", "champ contrôlé attendu", c);
  }
}
ecrituresValides(APPLICATIONS);
