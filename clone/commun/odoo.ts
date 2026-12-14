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

/** Les actions d'Odoo dont le plancher se lit dans les arguments (auPlancherOdoo). */
const ACTIONS_AU_PLANCHER = new Set(["odoo_call_method", "odoo_create_record", "odoo_update_records"]);
/**
 * Les modèles au plancher, pour toute création, mise à jour ou méthode (choix de Julien du 13.12.2026) : la comptabilité, les
 * commandes de vente et d'achat, les transferts et les mouvements de stock, avec leurs lignes et leurs assistants, et les
 * comptes bancaires des contacts, le point de vente (ventes en caisse, paiements, sessions), la valorisation du stock, les
 * devises et leurs taux de change, et la fiche de l'entreprise (choix de Julien du 14.12.2026). Une entrée finie par « * »
 * vaut un préfixe.
 */
const MODELES_AU_PLANCHER = ["account.*", "sale.order*", "purchase.order*", "stock.picking*", "stock.move*", "stock.return.picking*", "res.partner.bank*", "pos.*", "stock.valuation.layer*", "res.currency*", "res.company*"];
/**
 * Les modèles qu'un préfixe de MODELES_AU_PLANCHER couvre et qui en sortent : les feuilles de temps (les lignes
 * analytiques), saisies au quotidien sans pièce ni argent (choix de Julien du 14.12.2026). Leurs méthodes restent au
 * plancher, comme sur tout modèle.
 */
const HORS_DU_PLANCHER = ["account.analytic.line"];
/**
 * Les seules méthodes d'odoo_call_method hors du plancher, sans effet comptable ni commercial, et seulement hors des modèles
 * au plancher : archiver, désarchiver, suivre ou ne plus suivre, sur tout modèle (choix de Julien du 13.12.2026). Suivre ne
 * l'est que pour soi : message_subscribe sans autre argument nommé que subtype_ids (choix de Julien du 14.12.2026,
 * abonnementPourSoi).
 */
const METHODES_HORS_PLANCHER = ["action_archive", "action_unarchive", "toggle_active", "message_subscribe", "message_unsubscribe"];
/** Les méthodes hors du plancher sur un seul modèle : une piste gagnée ou perdue. */
const METHODES_HORS_PLANCHER_DU_MODELE: Readonly<Record<string, readonly string[]>> = Object.freeze({ "crm.lead": ["action_set_won", "action_set_lost"] });

/** Un nom de modèle ou de méthode lu comme Odoo le lit : en minuscules, sans aucun blanc ; un autre type, rien. */
const nomLu = (v: unknown): string => (typeof v === "string" ? v.replace(/\s+/g, "").toLowerCase() : "");
/** Un nom dans une liste : exact, ou par le début pour une entrée finie par « * ». */
const nomDans = (liste: readonly string[], n: string) => n !== "" && liste.some((r) => (r.endsWith("*") ? n.startsWith(r.slice(0, -1)) : n === r));

/**
 * Un modèle au plancher (MODELES_AU_PLANCHER), son nom lu comme Odoo le lit : la même règle pour le modèle d'un appel
 * (auPlancherOdoo) et pour les modèles qu'une écriture touche par ses valeurs (applications/src/valeurs.ts).
 */
export const modeleAuPlancherOdoo = (modele: unknown): boolean => {
  const n = nomLu(modele);
  return nomDans(MODELES_AU_PLANCHER, n) && !nomDans(HORS_DU_PLANCHER, n);
};

/**
 * Les champs d'une écriture qui font partir des e-mails vers des tiers ou passent une écriture comptable, par modèle (choix
 * de Julien du 14.12.2026) : les participants d'un événement d'agenda (des invitations), l'étape d'une tâche ou d'un ticket
 * (un e-mail ou une demande d'évaluation au client), le prix de revient et la catégorie d'un produit, la méthode de coût et
 * la valorisation d'une catégorie de produits. « * » : tout champ du modèle, ici un participant d'agenda. La même liste pour l'instance
 * (ecritureAuPlancherOdoo) et pour le Worker (applications/src/valeurs.ts, champAuPlancherOdoo).
 */
const CHAMPS_AU_PLANCHER: Readonly<Record<string, readonly string[]>> = Object.freeze({
  "calendar.event": ["partner_ids", "attendee_ids"],
  "calendar.attendee": ["*"],
  "project.task": ["stage_id"],
  "helpdesk.ticket": ["stage_id"],
  // Le prix de revient et la valorisation du stock (choix de Julien du 14.12.2026) : en valorisation permanente, Odoo passe
  // une écriture comptable quand ils changent.
  "product.template": ["standard_price", "categ_id"],
  "product.product": ["standard_price", "categ_id"],
  "product.category": ["property_cost_method", "property_valuation"],
});
/** Les champs au plancher du modèle (CHAMPS_AU_PLANCHER), son nom lu comme Odoo le lit ; aucun pour un autre modèle. */
const champsAuPlancherDe = (modele: unknown): readonly string[] => {
  const m = nomLu(modele);
  return Object.hasOwn(CHAMPS_AU_PLANCHER, m) ? CHAMPS_AU_PLANCHER[m] : [];
};
/**
 * Les modèles qu'un many2many venu d'un autre modèle n'atteint pas hors d'une écriture au plancher : un événement d'agenda,
 * dont la table de liaison avec les contacts est celle de ses participants (choix de Julien du 14.12.2026).
 */
const MANY2MANY_AU_PLANCHER = ["calendar.event"];
/** Un modèle qu'un many2many venu d'ailleurs n'atteint qu'au plancher (MANY2MANY_AU_PLANCHER). */
export const many2manyAuPlancherOdoo = (modele: unknown): boolean => nomDans(MANY2MANY_AU_PLANCHER, nomLu(modele));
/** Un modèle dont tout champ est au plancher (CHAMPS_AU_PLANCHER, « * »). */
export const toutChampAuPlancherOdoo = (modele: unknown): boolean => champsAuPlancherDe(modele).includes("*");
/** Un champ au plancher sur son modèle (CHAMPS_AU_PLANCHER) ; les deux noms lus comme Odoo les lit. */
export const champAuPlancherOdoo = (modele: unknown, champ: unknown): boolean => {
  const l = champsAuPlancherDe(modele);
  return l.includes("*") || (nomLu(champ) !== "" && l.includes(nomLu(champ)));
};

/**
 * Une création ou une mise à jour au plancher : sur un modèle au plancher (modeleAuPlancherOdoo), ou dont les valeurs, en
 * texte JSON ou telles quelles, portent un champ au plancher du modèle (champAuPlancherOdoo) ; sur un modèle dont tout champ
 * est au plancher, toujours. Sur un modèle qui a des champs au plancher, des valeurs illisibles ou d'une autre forme qu'un
 * objet y sont ; vides, non. Le même jugement pour l'instance (auPlancherOdoo) et pour le Worker (applications/src/valeurs.ts).
 */
export function ecritureAuPlancherOdoo(modele: unknown, valeurs: unknown): boolean {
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

/**
 * Les arguments nommés d'un message_subscribe hors du plancher : vides (videJson), ou un objet, en texte JSON ou tel quel,
 * dont la seule clé est subtype_ids. Toute autre clé, partner_ids compris même vide, ou une forme illisible : au plancher.
 */
function abonnementPourSoi(kwargs: unknown): boolean {
  if (videJson(kwargs)) return true;
  const o = lu(kwargs);
  return o !== undefined && typeof o.v === "object" && o.v !== null && !Array.isArray(o.v) && Object.keys(o.v).every((k) => k === "subtype_ids");
}

/**
 * Une méthode d'odoo_call_method hors du plancher : un modèle nommé, hors des modèles au plancher, et une méthode de
 * METHODES_HORS_PLANCHER, ou de METHODES_HORS_PLANCHER_DU_MODELE pour ce modèle ; les deux noms lus comme Odoo les lit.
 * message_subscribe, seulement avec les arguments nommés d'abonnementPourSoi.
 */
function methodeHorsPlancher(modele: unknown, methode: unknown, kwargs: unknown): boolean {
  const m = nomLu(modele);
  if (m === "" || modeleAuPlancherOdoo(m)) return false;
  const propres = Object.hasOwn(METHODES_HORS_PLANCHER_DU_MODELE, m) ? METHODES_HORS_PLANCHER_DU_MODELE[m] : [];
  const n = nomLu(methode);
  return nomDans([...METHODES_HORS_PLANCHER, ...propres], n) && (n !== "message_subscribe" || abonnementPourSoi(kwargs));
}

/**
 * Un appel d'Odoo au plancher par ses arguments (choix de Julien du 13.12.2026) : une création ou une mise à jour sur un
 * modèle au plancher (MODELES_AU_PLANCHER) ou qui écrit un champ au plancher (CHAMPS_AU_PLANCHER, ecritureAuPlancherOdoo) ; toute méthode (odoo_call_method), quel que soit le modèle, sauf celles de la
 * liste fermée hors des modèles au plancher (methodeHorsPlancher) ; une méthode sans arguments lus y est. Le même jugement
 * pour la carte d'À valider et pour la preuve d'un « oui » (src/titulaire/tiers.ts, auPlancherModele). Une lecture n'y est
 * jamais. `application` : l'application à clé, sans préfixe ; une autre qu'Odoo, jamais.
 */
export function auPlancherOdoo(application: string, action: string, args: Readonly<Record<string, unknown>> | undefined): boolean {
  if (application !== "odoo" || !ACTIONS_AU_PLANCHER.has(action)) return false;
  if (action === "odoo_call_method") return !args || !methodeHorsPlancher(args.model, args.method, args.kwargs);
  return args !== undefined && ecritureAuPlancherOdoo(args.model, args.values);
}
