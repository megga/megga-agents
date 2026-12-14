// Les champs d'Odoo relus avant tout appel (choix de Julien du 13.12.2026, docs/clone-agent/27-applications-a-cle.md) : un
// domaine, un tri, une méthode et ses arguments, les champs demandés, les noms de champs d'une écriture. Des contrôles purs, appelés par le Worker d'applications
// (applications/src/moteur.ts, arguments_) et par l'instance (src/titulaire/tiers.ts, ecritureDuSas), sur la même règle.
// Les valeurs d'une écriture se relisent avec les champs du modèle, lus chez l'éditeur : par le Worker seul
// (applications/src/valeurs.ts). Dans le doute, refuser.

import { relusDe, type ApplicationCle, type Relu } from "./applications";
import { RETIRE } from "./secrets";

/** Les chaînes qui lient les conditions d'un domaine. */
const LIENS = new Set(["&", "|", "!"]);
/** Les seuls opérateurs permis dans un domaine, en égalité exacte (ni minuscules ni blancs ôtés). */
const OPERATEURS = new Set(["=", "!=", "<", "<=", ">", ">=", "=?", "=like", "=ilike", "like", "not like", "ilike", "not ilike", "in", "not in", "not =like", "not =ilike"]);

/**
 * Un nom de champ secret (choix de Julien du 13.12.2026), en minuscules : il commence par « signup_ », contient « password »,
 * « passwd », « secret », « api_key », « apikey » ou « private_key », ou finit par « token ». Jamais demandé, filtré, trié
 * ni écrit ; retiré des réponses (sansChampsSecrets).
 */
export function champSecret(nom: string): boolean {
  const n = nom.toLowerCase();
  return n.startsWith("signup_") || /password|passwd|secret|api_key|apikey|private_key/.test(n) || n.endsWith("token");
}

/** Un texte JSON lu, ou la valeur telle quelle ; undefined pour un texte illisible. */
function lu(v: unknown): { v: unknown } | undefined {
  if (typeof v !== "string") return { v };
  try {
    return { v: JSON.parse(v) };
  } catch {
    return undefined;
  }
}

/** Vide : absent, null ou une chaîne vide. L'intégration n'envoie alors rien. */
const vide = (v: unknown) => v === undefined || v === null || v === "";

/**
 * Un domaine : une liste de conditions [champ, opérateur, valeur] et de liens « & », « | », « ! », en texte JSON ou en
 * liste. Le champ est un texte sans « . », hors des champs secrets : une condition ne porte que sur un champ du modèle
 * lui-même. L'opérateur est l'un d'OPERATEURS, tel quel. Vide, il passe ; illisible, ou toute autre forme, il est refusé.
 */
export function domaineSur(v: unknown): boolean {
  if (vide(v)) return true;
  const d = lu(v);
  if (!d || !Array.isArray(d.v)) return false;
  return d.v.every(
    (c) =>
      (typeof c === "string" && LIENS.has(c)) ||
      (Array.isArray(c) &&
        c.length === 3 &&
        typeof c[0] === "string" &&
        !c[0].includes(".") &&
        !champSecret(c[0]) &&
        typeof c[1] === "string" &&
        OPERATEURS.has(c[1])),
  );
}

/**
 * Un tri : un texte sans « . », dont chaque terme (« nom [asc|desc] », séparés par des virgules) ne nomme pas un champ
 * secret. Vide, il passe ; tout autre type est refusé.
 */
export const triSur = (v: unknown): boolean =>
  vide(v) || (typeof v === "string" && !v.includes(".") && v.split(",").every((t) => !champSecret(t.trim().split(/\s+/)[0] ?? "")));

/**
 * Les champs demandés (fields, field_names) : une liste de textes, ou un texte séparé par des virgules, sans champ secret
 * (seuls les lettres, les chiffres et « _ » de chaque nom comptent). Vide, il passe ; toute autre forme est refusée.
 */
export function champsDemandesSurs(v: unknown): boolean {
  if (vide(v)) return true;
  const noms = typeof v === "string" ? v.split(",") : Array.isArray(v) ? v : null;
  return noms !== null && noms.every((n) => typeof n === "string" && !champSecret(n.replace(/[^A-Za-z0-9_]/g, "")));
}

/** La profondeur la plus grande lue dans des valeurs ; au-delà, refusé. */
const PROFONDEUR_CLES = 64;
/** Aucune clé d'objet au nom secret, à toute profondeur (listes et lignes comprises) ; trop profond, refusé. */
function sansCleSecrete(v: unknown, profondeur = 0): boolean {
  if (profondeur > PROFONDEUR_CLES) return false;
  if (Array.isArray(v)) return v.every((x) => sansCleSecrete(x, profondeur + 1));
  if (typeof v === "object" && v !== null) return Object.entries(v).every(([k, x]) => !champSecret(k) && sansCleSecrete(x, profondeur + 1));
  return true;
}

/**
 * Les valeurs d'une écriture, sans Odoo : aucun champ secret, à tout niveau. Illisibles, elles sont refusées. Le reste se
 * relit avec les champs du modèle, dans le Worker (applications/src/valeurs.ts).
 */
export function valeursSansSecret(v: unknown): boolean {
  if (vide(v)) return true;
  const x = lu(v);
  return x !== undefined && sansCleSecrete(x.v);
}

/** Le texte qui remplace une valeur secrète dans une réponse. */
const MASQUE = RETIRE.en;
/** Un paramètre d'adresse : « ?nom=valeur » ou « &nom=valeur » (« &amp; » compris). */
const PARAMETRE = /([?&](?:amp;)?)([^=&#?\s"'<>]+)=([^&#\s"'<>]*)/g;
function nomDecode(n: string): string {
  try {
    return decodeURIComponent(n);
  } catch {
    return n;
  }
}
/** Un texte dont la valeur de chaque paramètre d'adresse au nom secret est masquée. */
export const texteSansSecret = (t: string): string => t.replace(PARAMETRE, (tout, avant: string, nom: string) => (champSecret(nomDecode(nom)) ? `${avant}${nom}=${MASQUE}` : tout));

/**
 * Une réponse d'Odoo sans secret (choix de Julien du 13.12.2026) : les clés d'objet au nom secret retirées à toute
 * profondeur, et dans chaque texte la valeur d'un paramètre d'adresse au nom secret masquée. Au-delà de la profondeur lue,
 * la valeur est remplacée par le masque.
 */
export function sansChampsSecrets(v: unknown, profondeur = 0): unknown {
  if (typeof v === "string") return texteSansSecret(v);
  if (typeof v !== "object" || v === null) return v;
  if (profondeur > PROFONDEUR_CLES) return MASQUE;
  if (Array.isArray(v)) return v.map((x) => sansChampsSecrets(x, profondeur + 1));
  const r: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v)) if (!champSecret(k)) r[texteSansSecret(k)] = sansChampsSecrets(x, profondeur + 1);
  return r;
}

/** Les méthodes d'un bouton : action_ ou button_, puis des minuscules, des chiffres et « _ ». */
const BOUTON = /^(action|button)_[a-z0-9_]+$/;
/** Les seules autres méthodes permises. */
const METHODES = new Set(["message_subscribe", "message_unsubscribe", "toggle_active"]);
/** Les méthodes de bouton refusées. */
const METHODES_REFUSEES = new Set(["action_create_payments", "action_signup_prepare", "action_reset_password"]);

/** Une méthode appelée : exactement un bouton (BOUTON) ou l'une de METHODES, sans blanc autour, hors de METHODES_REFUSEES. */
export const methodeSure = (v: unknown): boolean => typeof v === "string" && (BOUTON.test(v) || METHODES.has(v)) && !METHODES_REFUSEES.has(v);

/** Vide, en texte JSON ou tel quel : absent, null, une chaîne vide, une liste vide ou un objet sans clé. */
function videJson(v: unknown): boolean {
  if (vide(v)) return true;
  const x = lu(v);
  if (!x) return false;
  return vide(x.v) || (Array.isArray(x.v) && x.v.length === 0) || (typeof x.v === "object" && x.v !== null && !Array.isArray(x.v) && Object.keys(x.v).length === 0);
}

/** Les arguments positionnels d'une méthode permise : toujours vides. */
export const argumentsSurs = (v: unknown): boolean => videJson(v);

/** Les seuls arguments nommés permis, par méthode : les abonnés d'un suivi. Toute autre méthode n'en prend aucun. */
const OPTIONS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  message_subscribe: ["partner_ids", "subtype_ids"],
  message_unsubscribe: ["partner_ids"],
});
/** Une liste d'identifiants : des entiers sûrs, positifs. */
const identifiants = (v: unknown) => Array.isArray(v) && v.every((x) => typeof x === "number" && Number.isSafeInteger(x) && x > 0);

/**
 * Les arguments nommés de la méthode `methode` : vides pour un bouton et toggle_active ; pour message_subscribe, seulement
 * partner_ids et subtype_ids, pour message_unsubscribe seulement partner_ids, chacun une liste d'identifiants. Un objet, en
 * texte JSON ou tel quel ; illisible ou d'une autre forme, il est refusé.
 */
export function optionsSures(v: unknown, methode: unknown): boolean {
  if (videJson(v)) return true;
  const permises = typeof methode === "string" && Object.hasOwn(OPTIONS, methode) ? OPTIONS[methode] : [];
  const o = lu(v);
  if (!o || typeof o.v !== "object" || o.v === null || Array.isArray(o.v)) return false;
  return Object.entries(o.v).every(([k, x]) => permises.includes(k) && identifiants(x));
}

/**
 * Une valeur permise pour sa règle ; `methode` : la méthode appelée, que les arguments nommés lisent avec eux. Les valeurs
 * d'une écriture (« valeurs ») ne se relisent ici que pour leurs noms de champs ; le reste, avec Odoo, dans le Worker.
 */
export function reluSur(regle: Relu, v: unknown, methode: unknown): boolean {
  switch (regle) {
    case "domaine":
      return domaineSur(v);
    case "tri":
      return triSur(v);
    case "methode":
      return methodeSure(v);
    case "arguments":
      return argumentsSurs(v);
    case "options":
      return optionsSures(v, methode);
    case "champs":
      return champsDemandesSurs(v);
    case "valeurs":
      return valeursSansSecret(v);
  }
}

/**
 * Le premier champ relu d'une action (ApplicationCle.relus) dont la valeur donnée est refusée ; undefined sinon. Les
 * arguments d'une méthode se lisent avec elle : la valeur du champ de règle « methode ».
 */
export function champRefuse(a: ApplicationCle, action: string, args: Readonly<Record<string, unknown>>): string | undefined {
  const relus = Object.entries(relusDe(a, action));
  const champMethode = relus.find(([, regle]) => regle === "methode")?.[0];
  const methode = champMethode !== undefined && Object.hasOwn(args, champMethode) ? args[champMethode] : undefined;
  return relus.find(([k, regle]) => Object.hasOwn(args, k) && !reluSur(regle, args[k], methode))?.[0];
}


// Le plancher d'Odoo, en liste fermée (choix de Julien du 14.12.2026, docs/clone-agent/27-applications-a-cle.md) : une
// écriture se fait sans preuve d'identité récente seulement si elle tient dans ECRITURES_LIBRES, des modèles et des champs
// courants, sans e-mail à des tiers, sans argent, sans identité ni droits, sans suppression. Tout le reste est au plancher.
// La même fonction pour l'instance, avant le « oui » (auPlancherOdoo, src/titulaire/tiers.ts), et pour le Worker
// d'applications, qui relit une écriture dite libre avec les champs lus chez Odoo (ecritureLibreOdoo,
// applications/src/valeurs.ts). Les listes de refus plus bas (MODELES_AU_PLANCHER, CHAMPS_AU_PLANCHER) ne décident plus du
// plancher : elles restent des gardes du Worker, en plus.

/** Une écriture : une création, ou une mise à jour d'enregistrements existants. */
export type OperationOdoo = "creation" | "miseAJour";

/** L'opération d'une action générique d'écriture ; undefined pour toute autre action. */
export const operationOdoo = (action: string): OperationOdoo | undefined =>
  action === "odoo_create_record" ? "creation" : action === "odoo_update_records" ? "miseAJour" : undefined;

/**
 * Un champ de la liste fermée : simple (un texte, un nombre, un booléen), un many2one vers un modèle (un identifiant), ou un
 * many2many vers un modèle (des commandes). Le Worker vérifie avec Odoo que le champ a bien ce type et cette relation.
 */
export type ChampLibre = Readonly<{ genre: "simple" } | { genre: "many2one"; vers: string } | { genre: "many2many"; vers: string }>;
type ChampsLibres = Readonly<Record<string, ChampLibre>>;

const SIMPLE: ChampLibre = Object.freeze({ genre: "simple" });
const many2one = (vers: string): ChampLibre => Object.freeze({ genre: "many2one", vers });
const many2many = (vers: string): ChampLibre => Object.freeze({ genre: "many2many", vers });
/** Des champs simples, par leurs noms. */
const simples = (...noms: string[]): Record<string, ChampLibre> => Object.fromEntries(noms.map((n) => [n, SIMPLE]));
/** Les mêmes champs pour la création et la mise à jour. */
const lesDeux = (champs: Record<string, ChampLibre>) => Object.freeze({ creation: Object.freeze({ ...champs }), miseAJour: Object.freeze({ ...champs }) });

/** L'adresse d'un contact. */
const ADRESSE = ["street", "street2", "city", "zip", "country_id", "state_id"];
/** Une étiquette : son nom et sa couleur. */
const ETIQUETTE = simples("name", "color");
/** Un produit, à la création comme à la mise à jour ; son prix de revient et sa catégorie n'y sont pas (argent). */
const PRODUIT = simples("name", "description", "description_sale", "default_code", "barcode", "list_price", "sale_ok", "purchase_ok");
/**
 * Le genre d'un produit, à la création seulement : odoo_create_product l'écrit toujours (type, ou detailed_type, ou
 * is_storable selon la version d'Odoo). Changé sur un produit qui a du stock, il touche la valorisation : au plancher.
 */
const GENRE_PRODUIT = simples("type", "detailed_type", "is_storable");

/**
 * Les écritures sans preuve, par modèle et par opération (choix de Julien du 14.12.2026). Une clé absente : au plancher.
 * - res.partner : une fiche existante peut être celle d'un utilisateur (res.users hérite de res.partner, sa langue comprise)
 *   ou de l'entreprise ; seuls la fonction, le titre, la note, les étiquettes et le commercial s'y changent.
 * - crm.lead : l'e-mail et le téléphone d'une piste liée à un contact s'écrivent aussi sur le contact (Odoo les recopie) ;
 *   ils ne sont libres qu'à la création d'une piste sans contact (CONDITIONS).
 * - project.task : ni projet, ni étape, ni client, ni ligne de commande, ni tâche parente (une sous-tâche prend le projet de
 *   sa parente, et son étape peut écrire au client).
 * - helpdesk.ticket : ni client, ni équipe, ni étape.
 * - calendar.event : à la création, sans participants ; à la mise à jour, ni l'heure ni les participants.
 * - account.analytic.line (les feuilles de temps) : le temps passé sur un projet ou une tâche, rien d'autre.
 */
const ECRITURES_LIBRES: Readonly<Record<string, Readonly<Record<OperationOdoo, ChampsLibres>>>> = Object.freeze({
  "res.partner": Object.freeze({
    creation: Object.freeze({
      ...simples("name", "email", "phone", "mobile", "function", "street", "street2", "city", "zip", "website", "comment", "is_company", "lang"),
      title: many2one("res.partner.title"),
      country_id: many2one("res.country"),
      state_id: many2one("res.country.state"),
      category_id: many2many("res.partner.category"),
      parent_id: many2one("res.partner"),
      user_id: many2one("res.users"),
    }),
    miseAJour: Object.freeze({ ...simples("function", "comment"), title: many2one("res.partner.title"), category_id: many2many("res.partner.category"), user_id: many2one("res.users") }),
  }),
  "res.partner.category": lesDeux({ ...ETIQUETTE, parent_id: many2one("res.partner.category") }),
  "crm.tag": lesDeux(ETIQUETTE),
  "project.tags": lesDeux(ETIQUETTE),
  "helpdesk.tag": lesDeux(ETIQUETTE),
  "crm.lead": Object.freeze({
    creation: Object.freeze({
      ...simples("name", "type", "contact_name", "partner_name", "email_from", "phone", "description", "expected_revenue", "probability", "priority", "date_deadline"),
      partner_id: many2one("res.partner"),
      tag_ids: many2many("crm.tag"),
      user_id: many2one("res.users"),
      stage_id: many2one("crm.stage"),
    }),
    miseAJour: Object.freeze({
      ...simples("name", "contact_name", "partner_name", "description", "expected_revenue", "probability", "priority", "date_deadline"),
      partner_id: many2one("res.partner"),
      tag_ids: many2many("crm.tag"),
      user_id: many2one("res.users"),
      stage_id: many2one("crm.stage"),
    }),
  }),
  "project.task": lesDeux({ ...simples("name", "description", "date_deadline", "priority", "allocated_hours"), user_ids: many2many("res.users"), tag_ids: many2many("project.tags") }),
  "helpdesk.ticket": lesDeux({ ...simples("name", "description", "priority"), tag_ids: many2many("helpdesk.tag"), user_id: many2one("res.users") }),
  "calendar.event": Object.freeze({
    creation: Object.freeze(simples("name", "description", "location", "start", "stop", "allday", "duration")),
    miseAJour: Object.freeze(simples("name", "description", "location")),
  }),
  "account.analytic.line": lesDeux({ ...simples("name", "date", "unit_amount"), project_id: many2one("project.project"), task_id: many2one("project.task") }),
  "product.template": Object.freeze({ creation: Object.freeze({ ...PRODUIT, ...GENRE_PRODUIT }), miseAJour: Object.freeze(PRODUIT) }),
  "product.product": Object.freeze({ creation: Object.freeze({ ...PRODUIT, ...GENRE_PRODUIT }), miseAJour: Object.freeze(PRODUIT) }),
});

/** Les champs libres d'un modèle pour l'opération, son nom tel quel ; undefined pour un modèle hors de la liste. */
function champsLibresDe(modele: unknown, operation: OperationOdoo): ChampsLibres | undefined {
  return typeof modele === "string" && Object.hasOwn(ECRITURES_LIBRES, modele) ? ECRITURES_LIBRES[modele][operation] : undefined;
}

/**
 * Un champ de la liste fermée (ECRITURES_LIBRES), noms tels quels ; undefined hors de la liste. Le Worker le compare au
 * champ qu'Odoo décrit, au bout d'un champ lié compris (applications/src/valeurs.ts).
 */
export function champLibreOdoo(modele: string, champ: string, operation: OperationOdoo): ChampLibre | undefined {
  const champs = champsLibresDe(modele, operation);
  return champs && Object.hasOwn(champs, champ) ? champs[champ] : undefined;
}

/** Un objet, ni null ni une liste. */
const objet = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
/** Un identifiant d'enregistrement : un entier sûr, positif. */
const identifiant = (v: unknown) => typeof v === "number" && Number.isSafeInteger(v) && v > 0;
/** La place vide d'une commande : 0, false ou null. */
const zero = (v: unknown) => v === 0 || v === false || v === null;
/** Une valeur posée : ni absente, ni null, ni false. */
const pose = (v: unknown) => v !== undefined && v !== null && v !== false;

/**
 * Les conditions entre champs d'une écriture libre (choix de Julien du 14.12.2026) :
 * - un contact créé sous une société (parent_id) ne porte pas d'adresse : Odoo recopie l'adresse du premier contact sur une
 *   société qui n'en a pas, l'entreprise comprise ;
 * - une piste créée avec un contact (partner_id) ne porte ni e-mail ni téléphone : Odoo les recopie sur le contact.
 */
function conditionsLibres(modele: string, operation: OperationOdoo, v: Record<string, unknown>): boolean {
  if (modele === "res.partner" && operation === "creation" && pose(v.parent_id)) return !ADRESSE.some((k) => Object.hasOwn(v, k));
  if (modele === "crm.lead" && operation === "creation" && pose(v.partner_id)) return !Object.hasOwn(v, "email_from") && !Object.hasOwn(v, "phone");
  return true;
}

/** La profondeur la plus grande des lignes dans les lignes d'une écriture libre ; au-delà, au plancher. */
const PROFONDEUR_LIBRE = 4;

/** Des valeurs libres sur `modele` pour l'opération : un objet dont chaque clé est un champ de la liste, de la bonne forme. */
function valeursLibres(modele: string, v: unknown, operation: OperationOdoo, profondeur: number): boolean {
  const champs = champsLibresDe(modele, operation);
  if (!champs || !objet(v) || profondeur > PROFONDEUR_LIBRE || !conditionsLibres(modele, operation, v)) return false;
  return Object.entries(v).every(([k, x]) => Object.hasOwn(champs, k) && valeurLibre(champs[k], x, profondeur));
}

/**
 * Une valeur libre pour son champ : simple, un texte, un nombre fini, un booléen ou null ; un many2one, un identifiant, false
 * ou null ; un many2many, une liste de commandes libres (commandeLibre).
 */
function valeurLibre(c: ChampLibre, x: unknown, profondeur: number): boolean {
  switch (c.genre) {
    case "simple":
      return x === null || typeof x === "string" || typeof x === "boolean" || (typeof x === "number" && Number.isFinite(x));
    case "many2one":
      return x === false || x === null || identifiant(x);
    case "many2many":
      return Array.isArray(x) && x.every((commande) => commandeLibre(c.vers, commande, profondeur));
  }
}

/**
 * Une commande libre sur un many2many vers `vers` : lier [4, id], détacher [3, id], remplacer [6, _, ids] ; créer [0, _,
 * valeurs] ou modifier [1, id, valeurs] seulement vers un modèle de la liste, ses valeurs relues de même (création pour 0,
 * mise à jour pour 1). Supprimer [2, id], vider [5] ou toute autre forme : au plancher.
 */
function commandeLibre(vers: string, x: unknown, profondeur: number): boolean {
  if (!Array.isArray(x)) return false;
  const [genre, a, b] = x;
  switch (genre) {
    case 0:
      return x.length === 3 && zero(a) && valeursLibres(vers, b, "creation", profondeur + 1);
    case 1:
      return x.length === 3 && identifiant(a) && valeursLibres(vers, b, "miseAJour", profondeur + 1);
    case 3:
    case 4:
      return identifiant(a) && (x.length === 2 || (x.length === 3 && zero(b)));
    case 6:
      return x.length === 3 && zero(a) && Array.isArray(b) && b.every(identifiant);
    default:
      return false;
  }
}

/**
 * Une écriture sans preuve (choix de Julien du 14.12.2026) : `modele`, tel quel, est dans la liste fermée pour l'opération,
 * et ses valeurs, en texte JSON ou telles quelles, ne portent que des champs de la liste, de la bonne forme, à tout niveau
 * (valeursLibres). Vides, elles le sont sur un modèle de la liste. Illisibles, d'une autre forme qu'un objet, un modèle ou un
 * champ hors de la liste : au plancher. La même fonction pour l'instance (auPlancherOdoo) et pour le Worker
 * (applications/src/valeurs.ts, valeursRefusees).
 */
export function ecritureLibreOdoo(modele: unknown, valeurs: unknown, operation: OperationOdoo): boolean {
  if (typeof modele !== "string" || !champsLibresDe(modele, operation)) return false;
  if (vide(valeurs)) return true;
  const x = lu(valeurs);
  return x !== undefined && valeursLibres(modele, x.v, operation, 0);
}

/**
 * Les méthodes d'odoo_call_method sans preuve, sur un modèle de la liste fermée seulement : archiver, désarchiver, suivre
 * pour soi ou ne plus suivre (choix de Julien des 13 et 14.12.2026), et, sur une piste, la gagner ou la perdre. Un
 * événement d'agenda ne s'archive pas sans preuve : ses participants peuvent l'apprendre.
 */
const METHODES_LIBRES = ["action_archive", "action_unarchive", "toggle_active", "message_subscribe", "message_unsubscribe"];
const METHODES_LIBRES_DU_MODELE: Readonly<Record<string, readonly string[]>> = Object.freeze({
  "crm.lead": [...METHODES_LIBRES, "action_set_won", "action_set_lost"],
  "calendar.event": ["message_subscribe", "message_unsubscribe"],
});

/**
 * Les arguments nommés d'un message_subscribe sans preuve : vides (videJson), ou un objet, en texte JSON ou tel quel, dont la
 * seule clé est subtype_ids. Toute autre clé, partner_ids compris même vide, ou une forme illisible : au plancher.
 */
function abonnementPourSoi(kwargs: unknown): boolean {
  if (videJson(kwargs)) return true;
  const o = lu(kwargs);
  return o !== undefined && typeof o.v === "object" && o.v !== null && !Array.isArray(o.v) && Object.keys(o.v).every((k) => k === "subtype_ids");
}

/**
 * Une méthode sans preuve : un modèle de la liste fermée (ECRITURES_LIBRES) et l'une de ses méthodes libres, les deux noms
 * tels quels ; message_subscribe, seulement pour soi (abonnementPourSoi). La même règle pour odoo_call_method et pour
 * odoo_mark_lead_won et odoo_mark_lead_lost.
 */
function methodeLibreOdoo(modele: unknown, methode: unknown, kwargs?: unknown): boolean {
  if (typeof modele !== "string" || !Object.hasOwn(ECRITURES_LIBRES, modele) || typeof methode !== "string") return false;
  const permises = Object.hasOwn(METHODES_LIBRES_DU_MODELE, modele) ? METHODES_LIBRES_DU_MODELE[modele] : METHODES_LIBRES;
  return permises.includes(methode) && (methode !== "message_subscribe" || abonnementPourSoi(kwargs));
}

/** Un argument que l'action n'écrit pas : absent, null, ou un texte blanc (comme l'intégration le lit). */
const absent = (v: unknown) => v === undefined || v === null || (typeof v === "string" && v.trim() === "");
/** Un identifiant comme l'intégration le lit : un nombre, ou son texte ; NaN sinon, qui n'est pas libre. */
const idLu = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" ? Number(v.trim()) : NaN);
/** Une liste d'identifiants écrite par l'action en remplacement : [[6, 0, ids]] ; d'une autre forme, NaN, pas libre. */
const remplacement = (v: unknown) => (Array.isArray(v) ? (v.length ? [[6, 0, v.map(idLu)]] : undefined) : NaN);

/** Comment un argument d'une action dédiée devient une valeur écrite : texte, nombre, identifiant, liste, ou un autre champ. */
type Lecture = "texte" | "nombre" | "id" | "ids" | "oui" | "booleen" | ((v: unknown) => Record<string, unknown>);
const ecrit = (lecture: Lecture, champ: string, v: unknown): Record<string, unknown> => {
  if (typeof lecture === "function") return lecture(v);
  if (lecture === "oui") return v === true ? { [champ]: true } : {};
  if (lecture === "booleen") return typeof v === "boolean" ? { [champ]: v } : {};
  if (absent(v)) return {};
  if (lecture === "texte") return { [champ]: typeof v === "object" ? v : String(v) };
  if (lecture === "nombre") return { [champ]: typeof v === "number" ? v : typeof v === "string" ? Number(v.trim()) : NaN };
  if (lecture === "id") return { [champ]: idLu(v) };
  const r = remplacement(v);
  return r === undefined ? {} : { [champ]: r };
};

/**
 * Les actions d'écriture dédiées d'Odoo, ramenées au modèle et aux champs qu'elles écrivent (l'intégration d'Odoo, version 0.3.5,
 * lue le 14.12.2026) : chaque argument, le champ qu'il devient et comment ; `toujours`, ce que l'action écrit quels que
 * soient les arguments. Un argument hors de la liste : l'action ne se ramène pas, au plancher.
 */
const ACTIONS_DEDIEES: Readonly<Record<string, { modele: string; args: Readonly<Record<string, readonly [Lecture, string]>>; toujours: (args: Readonly<Record<string, unknown>>) => Record<string, unknown> }>> =
  Object.freeze({
    odoo_create_partner: {
      modele: "res.partner",
      args: {
        name: ["texte", "name"], is_company: ["oui", "is_company"], parent_id: ["id", "parent_id"], email: ["texte", "email"], phone: ["texte", "phone"],
        function: ["texte", "function"], website: ["texte", "website"], vat: ["texte", "vat"], ref: ["texte", "ref"], street: ["texte", "street"],
        street2: ["texte", "street2"], city: ["texte", "city"], zip: ["texte", "zip"], customer_rank: ["nombre", "customer_rank"], supplier_rank: ["nombre", "supplier_rank"],
        // Le pays par son code : l'action cherche le pays et écrit son identifiant.
        country_code: [(v) => (absent(v) ? {} : { country_id: 1 }), "country_id"],
      },
      toujours: () => ({}),
    },
    odoo_create_lead: {
      modele: "crm.lead",
      args: {
        name: ["texte", "name"], type: [() => ({}), "type"], partner_id: ["id", "partner_id"], contact_name: ["texte", "contact_name"], partner_name: ["texte", "partner_name"],
        email_from: ["texte", "email_from"], phone: ["texte", "phone"], expected_revenue: ["nombre", "expected_revenue"], probability: ["nombre", "probability"],
        stage_id: ["id", "stage_id"], user_id: ["id", "user_id"], team_id: ["id", "team_id"], tag_ids: ["ids", "tag_ids"], priority: ["texte", "priority"],
        date_deadline: ["texte", "date_deadline"], description: ["texte", "description"],
      },
      // Le genre de la piste, toujours écrit : « lead » ou « opportunity ».
      toujours: () => ({ type: "opportunity" }),
    },
    odoo_create_task: {
      modele: "project.task",
      args: {
        project_id: ["id", "project_id"], name: ["texte", "name"], description: ["texte", "description"], user_ids: ["ids", "user_ids"], date_deadline: ["texte", "date_deadline"],
        tag_ids: ["ids", "tag_ids"], priority: ["texte", "priority"], partner_id: ["id", "partner_id"], parent_id: ["id", "parent_id"],
      },
      // Le projet, toujours écrit (obligatoire) : la tâche prend une étape du projet, qui peut écrire au client.
      toujours: (a) => ({ project_id: idLu(a.project_id) }),
    },
    odoo_create_product: {
      modele: "product.template",
      args: {
        name: ["texte", "name"], kind: [() => ({}), "type"], list_price: ["nombre", "list_price"], standard_price: ["nombre", "standard_price"],
        default_code: ["texte", "default_code"], barcode: ["texte", "barcode"], sale_ok: ["booleen", "sale_ok"], purchase_ok: ["booleen", "purchase_ok"],
      },
      // Le genre du produit, toujours écrit (type, detailed_type ou is_storable selon la version d'Odoo).
      toujours: (a) => (a.kind === "service" ? { type: "service" } : a.kind === "storable" ? { type: "consu", is_storable: true } : { type: "consu" }),
    },
  });

/**
 * Les valeurs qu'une action dédiée écrit, et son modèle ; undefined pour une autre action, ou pour un argument qu'elle ne
 * connaît pas. Les arguments absents ne sont pas écrits, comme l'intégration les lit.
 */
function ecritureDediee(action: string, args: Readonly<Record<string, unknown>>): { modele: string; valeurs: Record<string, unknown> } | undefined {
  if (!Object.hasOwn(ACTIONS_DEDIEES, action)) return undefined;
  const a = ACTIONS_DEDIEES[action];
  const valeurs: Record<string, unknown> = { ...a.toujours(args) };
  for (const [k, v] of Object.entries(args)) {
    if (!Object.hasOwn(a.args, k)) return undefined;
    const [lecture, champ] = a.args[k];
    Object.assign(valeurs, ecrit(lecture, champ, v));
  }
  return { modele: a.modele, valeurs };
}

/** Une piste gagnée ou perdue par son action dédiée : la méthode qu'elle appelle sur crm.lead. */
const PISTES: Readonly<Record<string, { methode: string; args: readonly string[] }>> = Object.freeze({
  odoo_mark_lead_won: { methode: "action_set_won", args: ["lead_id"] },
  odoo_mark_lead_lost: { methode: "action_set_lost", args: ["lead_id", "lost_reason_id"] },
});

/**
 * Les actions d'Odoo qui ne font que lire (classées READ ou SEARCH par l'intégration) : hors de ce plancher. Toute autre
 * action d'Odoo, y compris une action que l'intégration ajouterait, est une écriture, au plancher sauf si elle tient dans la
 * liste fermée.
 */
const LECTURES_ODOO = new Set([
  "odoo_count_records", "odoo_download_attachment", "odoo_find_invoices", "odoo_find_leads", "odoo_find_partners", "odoo_find_products", "odoo_find_sale_orders",
  "odoo_find_tasks", "odoo_get_connection_info", "odoo_get_model_fields", "odoo_get_records", "odoo_list_crm_stages", "odoo_list_models", "odoo_list_projects",
  "odoo_list_record_attachments", "odoo_list_users", "odoo_name_search", "odoo_search_records",
]);

/** Une action d'Odoo qui écrit : toute action hors des lectures (LECTURES_ODOO). */
export const ecritureOdoo = (action: string): boolean => !LECTURES_ODOO.has(action);

/**
 * Une écriture d'Odoo sans preuve, par ses arguments (choix de Julien du 14.12.2026) : une création ou une mise à jour libre
 * (ecritureLibreOdoo) ; une méthode libre (methodeLibreOdoo) ; une action dédiée ramenée à une création libre
 * (ecritureDediee) ; une piste gagnée ou perdue par son identifiant. Toute autre écriture, ou sans arguments : non.
 */
function ecritureOdooLibre(action: string, args: Readonly<Record<string, unknown>> | undefined): boolean {
  if (!args) return false;
  if (action === "odoo_call_method") return methodeLibreOdoo(args.model, args.method, args.kwargs);
  const operation = operationOdoo(action);
  if (operation) return ecritureLibreOdoo(args.model, args.values, operation);
  if (Object.hasOwn(PISTES, action)) {
    const p = PISTES[action];
    return Object.keys(args).every((k) => p.args.includes(k)) && identifiant(idLu(args.lead_id)) && (absent(args.lost_reason_id) || identifiant(idLu(args.lost_reason_id)));
  }
  const d = ecritureDediee(action, args);
  return d !== undefined && ecritureLibreOdoo(d.modele, d.valeurs, "creation");
}

/**
 * Un appel d'Odoo au plancher par ses arguments (choix de Julien du 14.12.2026) : toute écriture d'Odoo (ecritureOdoo) qui
 * ne tient pas dans la liste fermée (ecritureOdooLibre), quelle que soit sa description. Le même jugement pour la carte
 * d'À valider et pour la preuve d'un « oui » (src/titulaire/tiers.ts, auPlancherModele). Une lecture n'y est jamais.
 * `application` : l'application à clé, sans préfixe ; une autre qu'Odoo, jamais.
 */
export function auPlancherOdoo(application: string, action: string, args: Readonly<Record<string, unknown>> | undefined): boolean {
  if (application !== "odoo" || !ecritureOdoo(action)) return false;
  return !ecritureOdooLibre(action, args);
}

// Les gardes du Worker, en plus de la liste fermée (choix de Julien des 13 et 14.12.2026) : elles ne décident plus du
// plancher, qui ne dépend que d'ECRITURES_LIBRES, et relisent toujours une écriture au plancher, preuve donnée.

/**
 * Les modèles au plancher dont le Worker garde les lignes (choix de Julien du 13.12.2026) : la comptabilité, les commandes de
 * vente et d'achat, les transferts et les mouvements de stock, avec leurs lignes et leurs assistants, et les comptes
 * bancaires des contacts, le point de vente (ventes en caisse, paiements, sessions), la valorisation du stock, les devises
 * et leurs taux de change, et la fiche de l'entreprise (choix de Julien du 14.12.2026). Une écriture qui ne les vise pas
 * elle-même ne les touche que par un many2one (applications/src/valeurs.ts). Une entrée finie par « * » vaut un préfixe.
 */
const MODELES_AU_PLANCHER = ["account.*", "sale.order*", "purchase.order*", "stock.picking*", "stock.move*", "stock.return.picking*", "res.partner.bank*", "pos.*", "stock.valuation.layer*", "res.currency*", "res.company*"];
/**
 * Les modèles qu'un préfixe de MODELES_AU_PLANCHER couvre et qui en sortent : les feuilles de temps (les lignes
 * analytiques), saisies au quotidien sans pièce ni argent (choix de Julien du 14.12.2026).
 */
const HORS_DU_PLANCHER = ["account.analytic.line"];

/** Un nom de modèle ou de champ lu comme Odoo le lit : en minuscules, sans aucun blanc ; un autre type, rien. */
const nomLu = (v: unknown): string => (typeof v === "string" ? v.replace(/\s+/g, "").toLowerCase() : "");
/** Un nom dans une liste : exact, ou par le début pour une entrée finie par « * ». */
const nomDans = (liste: readonly string[], n: string) => n !== "" && liste.some((r) => (r.endsWith("*") ? n.startsWith(r.slice(0, -1)) : n === r));

/** Un modèle au plancher (MODELES_AU_PLANCHER), son nom lu comme Odoo le lit : la garde des lignes du Worker. */
export const modeleAuPlancherOdoo = (modele: unknown): boolean => {
  const n = nomLu(modele);
  return nomDans(MODELES_AU_PLANCHER, n) && !nomDans(HORS_DU_PLANCHER, n);
};

/**
 * Les champs qu'une écriture ne pose que sur leur modèle même, par modèle (choix de Julien du 14.12.2026) : les participants
 * d'un événement d'agenda (des invitations), l'étape d'une tâche ou d'un ticket (un e-mail ou une demande d'évaluation au
 * client), le prix de revient et la catégorie d'un produit, la méthode de coût et la valorisation d'une catégorie de
 * produits. « * » : tout champ du modèle, ici un participant d'agenda. Aucun n'est dans la liste fermée : une écriture qui
 * les porte est au plancher. Le Worker les refuse dans une ligne ou au bout d'un champ lié d'une écriture qui ne les vise
 * pas (applications/src/valeurs.ts, champAuPlancherOdoo).
 */
const CHAMPS_AU_PLANCHER: Readonly<Record<string, readonly string[]>> = Object.freeze({
  "calendar.event": ["partner_ids", "attendee_ids"],
  "calendar.attendee": ["*"],
  "project.task": ["stage_id"],
  "helpdesk.ticket": ["stage_id"],
  // Le prix de revient et la valorisation du stock : en valorisation permanente, Odoo passe une écriture comptable quand ils
  // changent.
  "product.template": ["standard_price", "categ_id"],
  "product.product": ["standard_price", "categ_id"],
  "product.category": ["property_cost_method", "property_valuation"],
});
/** Les champs gardés du modèle (CHAMPS_AU_PLANCHER), son nom lu comme Odoo le lit ; aucun pour un autre modèle. */
const champsAuPlancherDe = (modele: unknown): readonly string[] => {
  const m = nomLu(modele);
  return Object.hasOwn(CHAMPS_AU_PLANCHER, m) ? CHAMPS_AU_PLANCHER[m] : [];
};
/**
 * Les modèles qu'un many2many venu d'un autre modèle n'atteint pas : un événement d'agenda, dont la table de liaison avec
 * les contacts est celle de ses participants (choix de Julien du 14.12.2026).
 */
const MANY2MANY_AU_PLANCHER = ["calendar.event"];
/** Un modèle qu'un many2many venu d'ailleurs n'atteint pas (MANY2MANY_AU_PLANCHER). */
export const many2manyAuPlancherOdoo = (modele: unknown): boolean => nomDans(MANY2MANY_AU_PLANCHER, nomLu(modele));
/** Un modèle dont tout champ est gardé (CHAMPS_AU_PLANCHER, « * »). */
export const toutChampAuPlancherOdoo = (modele: unknown): boolean => champsAuPlancherDe(modele).includes("*");
/** Un champ gardé sur son modèle (CHAMPS_AU_PLANCHER) ; les deux noms lus comme Odoo les lit. */
export const champAuPlancherOdoo = (modele: unknown, champ: unknown): boolean => {
  const l = champsAuPlancherDe(modele);
  return l.includes("*") || (nomLu(champ) !== "" && l.includes(nomLu(champ)));
};

/**
 * Une écriture qui vise elle-même un modèle ou un champ gardé : sur un modèle au plancher (modeleAuPlancherOdoo), ou dont les
 * valeurs, en texte JSON ou telles quelles, portent un champ gardé du modèle (champAuPlancherOdoo) ; sur un modèle dont tout
 * champ est gardé, toujours. Des valeurs illisibles ou d'une autre forme qu'un objet, sur un modèle qui a des champs gardés,
 * aussi ; vides, non. Le Worker n'y garde pas les champs de CHAMPS_AU_PLANCHER (applications/src/valeurs.ts) ; ailleurs, si.
 */
export function ecritureGardeeOdoo(modele: unknown, valeurs: unknown): boolean {
  if (modeleAuPlancherOdoo(modele)) return true;
  if (champsAuPlancherDe(modele).length === 0) return false;
  if (toutChampAuPlancherOdoo(modele)) return true;
  if (vide(valeurs)) return false;
  const x = lu(valeurs);
  if (!x || typeof x.v !== "object" || x.v === null || Array.isArray(x.v)) return true;
  return Object.keys(x.v).some((k) => champAuPlancherOdoo(modele, k));
}

/**
 * Les réglages comptables qu'un autre modèle lie par un many2many sans toucher une pièce ni de l'argent : les taxes, les
 * comptes, les journaux, l'analytique (choix de Julien du 13.12.2026). Une écriture sur eux reste au plancher.
 */
const REGLAGES_LIABLES = ["account.tax", "account.account", "account.journal", "account.analytic*"];
/** Un réglage comptable qu'un many2many lie depuis un modèle hors du plancher (REGLAGES_LIABLES). */
export const reglageLiableOdoo = (modele: unknown): boolean => nomDans(REGLAGES_LIABLES, nomLu(modele));
