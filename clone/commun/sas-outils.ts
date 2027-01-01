// Les règles du sas sur les outils d'un serveur tiers (docs/clone-agent/19-plan-c4-6.md) : le genre d'un outil, le plancher, la
// comparaison d'une liste gardée et de la liste relue, son empreinte. Elles ne lisent aucune base : un titulaire
// (src/titulaire/tiers.ts) et un agent d'entreprise s'en servent.

import { auPlancherDeclare } from "./applications";
import { GENRES, type Genre, type SortieEntreprise } from "./autonomie";
import { lectureDeclaree } from "./gestes";
import type { Connu } from "./modele";
import { filtreEntreprise, motsDuNom } from "./sas-arguments";
import type { OutilTiers, ServeurCatalogue } from "./tiers";

/**
 * Les outils d'un serveur tiers sont-ils permis à ce niveau ? Pour un titulaire, jamais en « strict ». Pour une entreprise,
 * toujours : « strict » n'y parle que des modèles. Le profil s'écrit à chaque appel, sans défaut.
 */
export const outilsTiersPermis = (niveau: string, profil: "titulaire" | "entreprise"): boolean => profil === "entreprise" || niveau !== "strict";

/** Un outil gardé : son nom pour le modèle, son nom chez le serveur, ce que le modèle en lit, son genre. */
export interface OutilGarde {
  modele: string;
  nom: string;
  description: string;
  schema: Record<string, unknown>;
  genre: Genre;
}

/** Une application Composio dans la table des serveurs : « c-<application> ». */
export const COMPOSIO = "c-";
export const estComposio = (id: string) => id.startsWith(COMPOSIO);

/** Une application à clé dans la table des serveurs : « k-<application> ». */
export const CLE = "k-";
export const estCle = (id: string) => id.startsWith(CLE);

/**
 * Le genre d'un outil : celui que MEGGA lui a donné dans son catalogue ; sinon « engager », toujours proposé. Les annotations
 * du serveur ne font jamais monter l'autonomie (un serveur peut dire « lecture seule » d'un outil qui efface tout) : un outil
 * qu'elles disent destructif reste « engager » même si le catalogue en dit moins.
 */
export function genreTiers(o: OutilTiers, c?: ServeurCatalogue): Genre {
  const connu = c?.genres?.[o.nom];
  if (o.annotations?.destructiveHint === true) return "engager";
  // Une action qu'une application à clé déclare au plancher (W11, actionsAuPlancher de commun/applications.ts) : « engager »,
  // quoi que disent son classement et sa description.
  if (c?.cle && estCle(c.id) && auPlancherDeclare(c.id.slice(CLE.length), o.nom)) return "engager";
  // Une action qu'une application du bouton met au plancher par son fichier (bloc G, au_plancher) : la même règle.
  if (c?.composio && estComposio(c.id) && auPlancherDeclare(c.id.slice(COMPOSIO.length), o.nom)) return "engager";
  // Composio (lot C4.6c) : une lecture quand Composio la dit « lecture seule » (choix de Julien du 25.11.2026), et jamais sur
  // cette seule marque (relecture du plan 26, F1, 01.12.2026) : son nom doit aussi dire une lecture, et le plancher ne doit
  // le retenir pour rien d'autre que ce qu'il lit (lectureComposio).
  // Une application à clé (sous-lot 26.4) : la même règle, sur le classement que son intégration déclare (lecture,
  // recherche), figé avec le code de nos Workers d'applications.
  if ((c?.composio || c?.cle) && o.annotations?.readOnlyHint === true && lectureComposio(o)) return "lire";
  // Une lecture déclarée par MEGGA (W5, LECTURES_DECLAREES de commun/gestes.ts) : l'outil nommé, de l'application nommée du
  // fournisseur de connexions seulement, « lecture seule » chez lui ; le plancher passe avant (un nom ou une description qui
  // paie, signe, supprime... reste « engager »).
  if (c?.composio && estComposio(c.id) && o.annotations?.readOnlyHint === true && !auPlancher(o) && lectureDeclaree(c.id.slice(COMPOSIO.length), o.nom))
    return "lire";
  // Une lecture déclarée pour une application à clé (W8, LECTURES_DECLAREES_CLE de commun/gestes.ts, choix de Julien du
  // 11.12.2026) : l'outil nommé, du seul serveur « k-<application> », « lecture seule » selon le classement de son intégration.
  // Le plancher passe avant, sur son nom entier et sur sa description, dont seuls les remboursements énumérés parmi les totaux
  // comptés sont retirés (REMBOURSEMENTS_COMPTES) : un verbe, une autre somme d'argent, supprimer, un moyen de paiement, un mot
  // de passe, un compte en banque ou un document d'identité la retiennent toujours.
  if (c?.cle && estCle(c.id) && o.annotations?.readOnlyHint === true && !auPlancher(o, "declaree") && lectureDeclaree(c.id.slice(CLE.length), o.nom, true))
    return "lire";
  if (connu === "lire") return "lire";
  // Le plancher de MEGGA (décision de Thomas du 26.11.2026, question 1 du plan de C4) : payer, signer, supprimer, changer un mot
  // de passe ou un moyen de paiement, partager un document d'identité restent à valider, quoi que dise le catalogue.
  if (auPlancher(o)) return "engager";
  return connu ?? "engager";
}

/**
 * Les verbes d'un nom d'outil, en listes fermées de MEGGA (relecture du plan 26, F1) : un nom qui porte un verbe d'écriture
 * n'est jamais une lecture, quoi que dise la marque du fournisseur ; un nom sans verbe de lecture non plus. En anglais, la
 * langue des catalogues, et en français. Pas de mot qui est aussi un nom courant (MESSAGE, COMMENT, EMAIL, CALL) : il ferait
 * d'une vraie lecture (« GET_MESSAGE ») une proposition.
 */
const VERBES_LECTURE = new Set([
  "LIST", "GET", "FETCH", "SEARCH", "FIND", "READ", "RETRIEVE", "COUNT", "CHECK", "VIEW", "SHOW", "DESCRIBE", "LOOKUP", "QUERY",
  "LIRE", "LISTER", "CHERCHER", "TROUVER", "OBTENIR", "VOIR", "AFFICHER", "CONSULTER", "COMPTER", "CONTROLER",
]);
const VERBES_ECRITURE = new Set([
  "SEND", "CREATE", "UPDATE", "DELETE", "REMOVE", "PUT", "ADD", "INVITE", "SHARE", "PUBLISH", "EXECUTE", "ARCHIVE", "MOVE",
  "UPLOAD", "FORWARD", "CANCEL", "CLOSE", "APPROVE", "REJECT", "ASSIGN", "GRANT", "REVOKE", "ENABLE", "DISABLE", "START", "STOP",
  "RESET", "RENAME", "RESTORE", "SUBMIT", "PAY", "SIGN", "BAN", "KICK", "FOLLOW", "UNLOCK", "DEPLOY", "INSTALL", "GENERATE",
  "CONVERT", "SYNC", "WRITE", "INSERT", "UPSERT", "REPLACE", "CLEAR", "EMPTY", "PURGE", "DROP", "ERASE", "DESTROY", "TRASH",
  "LEAVE", "JOIN", "ACCEPT", "DECLINE", "COMPLETE", "REOPEN", "DUPLICATE", "RERUN", "RETRY", "MODIFY", "EDIT", "BULK", "BUY",
  "WIRE", "REMIT", "DISBURSE", "WIPE", "TERMINATE", "ESCALATE", "NOTIFY", "DIAL", "TWEET", "REACT", "SUBSCRIBE", "UNSUBSCRIBE",
  "ACTIVATE", "DEACTIVATE", "SUSPEND",
  "ECRIRE", "EFFACER", "SUPPRIMER", "ENVOYER", "CREER", "MODIFIER", "AJOUTER", "PAYER", "SIGNER", "PARTAGER", "PUBLIER",
  "ANNULER", "VIRER", "RETIRER", "VIDER", "REPONDRE", "TRANSFERER", "INVITER", "BLOQUER", "INSCRIRE", "DEPLACER", "RENOMMER",
]);
/**
 * Des mots d'écriture qui sont aussi des noms courants (« GET_POST », « RETRIEVE_BLOCK », « GET_A_WORKFLOW_RUN »,
 * « GET_MERGE_REQUEST », « GET_REFUND ») : un verbe seulement avant le verbe de lecture, ou juste après AND, THEN, ET, PUIS
 * (« RUN_AND_GET_RESULT », « LIST_AND_POST ») ; après lui, l'objet qu'il lit (relecture de la PR 331).
 */
const VERBES_OU_NOMS = new Set([
  "POST", "PATCH", "SET", "MERGE", "EXPORT", "IMPORT", "RUN", "TRIGGER", "MARK", "COPY", "REPLY", "SCHEDULE", "TRANSFER", "REFUND",
  "CHARGE", "BLOCK", "LIKE", "STAR", "PIN", "LOCK", "CLONE", "FORK", "DISPATCH", "BATCH", "PURCHASE", "CHECKOUT",
]);
const LIENS = new Set(["AND", "THEN", "ET", "PUIS", "OR", "OU"]);

/** Le nom porte-t-il une écriture ? Un verbe d'écriture partout ; un mot à double sens avant la lecture ou après un lien. */
function ecritParLeNom(mots: string[]): boolean {
  let lu = false;
  return mots.some((m, i) => {
    if (VERBES_LECTURE.has(m)) lu = true;
    return VERBES_ECRITURE.has(m) || (VERBES_OU_NOMS.has(m) && (!lu || LIENS.has(mots[i - 1] ?? "")));
  });
}

/**
 * Ce qu'une lecture a le droit de lire sans que le plancher la retienne : les relevés d'argent, jamais un moyen de payer (le
 * mot qui suit le dit). Dans le nom, tous ; dans la description, seulement ceux qui ne sont jamais un verbe : « refunds »,
 * « charges », « transfers », « purchases » y disent souvent ce que l'outil fait (relecture de la PR 331).
 */
const MOYEN_DE_PAYER = "(?! (methods?|cards?|sources?|details?|info|information|profiles?|instruments?|accounts?|settings?|credentials?|tokens?))";
const OBJETS_LUS_NOM = new RegExp(`\\b(payments?|payouts?|paiements?|invoices?|refunds?|charges?|subscriptions?|billing|transfers?|purchases?|signatures?|envelopes?)\\b${MOYEN_DE_PAYER}`, "g");
const OBJETS_LUS_DESCRIPTION = new RegExp(`\\b(payments?|payouts?|paiements?|invoices?|subscriptions?|billing|signatures?|envelopes?)\\b${MOYEN_DE_PAYER}`, "g");
/**
 * Les remboursements comptés par une lecture déclarée pour une application à clé (W8, relecture) : « refunds » seul, élément
 * d'une énumération (entre une parenthèse ou une virgule et une virgule ou une parenthèse), comme dans « (gross and net
 * sales, …, shipping, refunds, discounts) » du rapport des ventes. Un verbe (« Refunds the order ») ou un objet suivi d'autre
 * chose (« refunds the customer ») n'en est pas un, et le plancher le retient.
 */
const REMBOURSEMENTS_COMPTES = /([(,]\s*)refunds?(?=\s*[,)])/g;

/**
 * Une lecture d'une application du fournisseur, par trois conditions ensemble (relecture du plan 26, F1) : la marque « lecture
 * seule » (vérifiée par genreTiers, sans marque destructive) ; le nom porte un verbe de lecture et aucun verbe d'écriture ; le
 * plancher ne la retient pour rien d'autre que ce qu'elle lit (« LIST_PAYMENTS » lit des paiements, « GET_PASSWORD » ou
 * « GET_BANK_ACCOUNT » restent au plancher).
 */
export function lectureComposio(o: { nom: string; description?: string }): boolean {
  const mots = motsDuNom(o.nom);
  if (!mots.some((m) => VERBES_LECTURE.has(m)) || ecritParLeNom(mots)) return false;
  return !auPlancher(o, true);
}

/**
 * Les mots d'un outil qui le mettent au plancher, cherchés dans son nom (« GMAIL_DELETE_MESSAGE », « payInvoice »,
 * « HTTPDelete ») et sa description : payer, signer, supprimer, un mot de passe, un moyen de paiement, un document d'identité.
 */
const PLANCHER = new RegExp(
  "\\b(" +
    [
      // Payer, l'argent.
      "pay|pays|paying|payment|payments|payout|paiement|paiements|payer|virement|virements|transfer|transfers|wire|refund|refunds|rembourser|remboursement|charge|charges|purchase|purchases|checkout|buy|money|funds|billing|subscription|subscriptions|invoice|invoices",
      // Signer.
      "sign|signs|signature|signatures|esignature|signer|docusign|envelope|envelopes",
      // Supprimer, détruire.
      "delete|deletes|deleting|supprimer|suppression|purge|erase|destroy|drop|trash|remove user|remove member|remove account",
      // Mots de passe, accès.
      "password|passwords|passwd|pwd|passcode|credential|credentials|mot de passe|revoke",
      // Moyens de paiement, comptes.
      "credit card|debit card|payment card|payment method|carte bancaire|card number|iban|bank account|bank",
      // Documents d'identité.
      "passport|passeport|identity document|piece d'identite|id card",
    ].join("|") +
    ")\\b",
);

/** Des tournures qui contiennent un de ces mots sans en être : se connecter, s'inscrire, « en charge de ». */
const FAUX_AMIS = /\b(sign in|sign up|sign out|signin|signup|in charge|charge of)\b/g;

/**
 * `lecture` : une lecture marquée par le fournisseur, dont les relevés lus ne retiennent ni le nom ni la description (OBJETS_LUS_NOM,
 * OBJETS_LUS_DESCRIPTION) ; « declaree », une lecture déclarée pour une application à clé (genreTiers, W8) : son nom passe
 * tel quel, et sa description perd seulement les remboursements qu'elle compte (REMBOURSEMENTS_COMPTES).
 */
export function auPlancher(o: { nom: string; description?: string }, lecture: boolean | "declaree" = false): boolean {
  const mots = (t: string) =>
    t
      // « payInvoice » : pay invoice ; « HTTPDelete » : http delete ; « IBANUpdate » : iban update.
      .replace(/([a-z\d])([A-Z])/g, "$1 $2")
      .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .replace(/[_\-./]+/g, " ")
      .replace(FAUX_AMIS, " ");
  // Une lecture (lectureComposio) : les relevés qu'elle lit ne la retiennent pas ; un moyen de payer, si.
  const nom = lecture === true ? mots(o.nom).replace(OBJETS_LUS_NOM, " ") : mots(o.nom);
  const description =
    lecture === "declaree" ? mots(o.description ?? "").replace(REMBOURSEMENTS_COMPTES, "$1 ")
    : lecture ? mots(o.description ?? "").replace(OBJETS_LUS_DESCRIPTION, " ")
    : mots(o.description ?? "");
  return PLANCHER.test(nom) || PLANCHER.test(description);
}

/**
 * La liste relue ne diffère de la liste gardée que par des genres plus stricts : les règles de MEGGA ont changé (une nouvelle
 * version du sas), pas le serveur. Elle se met à jour sans pause ni accord (relecture de la PR 331) ; un genre moins strict,
 * un outil de plus ou de moins, un texte changé demandent toujours l'accord du titulaire.
 */
export function seulementPlusStricte(gardee: OutilGarde[], relue: OutilGarde[]): boolean {
  return gardee.length === relue.length && couvre(gardee, relue);
}

/**
 * Chaque outil gardé est dans la liste relue, au même texte, au même genre ou plus strict : la liste relue n'ajoute que des
 * outils (et des genres plus stricts). Sous-lot 26.2, choix de Julien (« ajouts en attente ») : le serveur reste actif.
 */
export function couvre(gardee: OutilGarde[], relue: OutilGarde[]): boolean {
  const rang = (g: Genre) => GENRES.indexOf(g);
  const apres = new Map(relue.map((o) => [o.modele, o]));
  return gardee.every((g) => {
    const n = apres.get(g.modele);
    return !!n && canonique({ ...g, genre: "" }) === canonique({ ...n, genre: "" }) && rang(n.genre) >= rang(g.genre);
  });
}

/** Un JSON écrit toujours de la même façon (clés triées) : la même liste donne la même empreinte. */
function canonique(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonique).join(",")}]`;
  if (v && typeof v === "object")
    return `{${Object.keys(v as object)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonique((v as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  return JSON.stringify(v ?? null);
}

/**
 * L'empreinte d'une liste d'outils gardés : ce que le modèle en voit et leur genre. Un changement qui la touche se montre
 * au titulaire outil par outil ; le reste n'arrive jamais au modèle.
 */
export async function empreinte(outils: OutilGarde[]): Promise<string> {
  const l = [...outils].sort((a, b) => (a.modele < b.modele ? -1 : 1));
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonique(l))));
  return Array.from(h, (o) => o.toString(16).padStart(2, "0")).join("");
}

// ---------- Le profil « entreprise » ----------
// Une entreprise n'a personne pour dire « oui » : un geste part, ou ne part pas. MEGGA nomme les lectures une par une, au moment
// de l'accord ; la liste relue avant chaque appel se compare par les mêmes fonctions que pour un titulaire (couvre, empreinte).
// Le code d'un titulaire ne nomme rien de ce qui suit (test/sas-profils.test.ts).

/** Un geste nommé, dans une liste seulement : une chaîne se comparerait par morceaux. */
const nomme = (lectures: readonly string[], nom: string): boolean => Array.isArray(lectures) && lectures.includes(nom);
/** Deux gestes d'une liste portent-ils le même nom pour le modèle ? */
const enDouble = (l: readonly OutilGarde[]): boolean => new Set(l.map((o) => o.modele)).size !== l.length;
/**
 * Un argument suit-il le schéma gardé ? À toute profondeur : seulement ses champs, leur type, leur liste de valeurs. Un schéma
 * absent, ou qui ne dit pas ses champs, ne laisse rien passer. `null` ne porte rien.
 */
function suitLeSchema(v: unknown, schema: unknown): boolean {
  if (v === null) return true;
  if (!schema || typeof schema !== "object") return false;
  const s = schema as { type?: unknown; enum?: unknown; items?: unknown; properties?: unknown };
  if (Array.isArray(s.enum) && !s.enum.includes(v)) return false;
  if (Array.isArray(v)) return s.type === "array" && v.every((x) => suitLeSchema(x, s.items));
  if (typeof v === "object") {
    const champs = s.properties;
    return s.type === "object" && Object.entries(v!).every(([k, w]) => !!champs && typeof champs === "object" && Object.hasOwn(champs, k) && suitLeSchema(w, (champs as Record<string, unknown>)[k]));
  }
  if (s.type === "integer") return Number.isInteger(v);
  return typeof v === s.type;
}

/** Des verbes d'écriture en tête d'un nom de geste, qui sont ailleurs des noms courants ou absents des listes d'un titulaire. */
const VERBES_EN_TETE = new Set([
  "POST", "PATCH", "MERGE", "TRIGGER", "REPLY", "DISPATCH", "BOOK", "RESERVE", "RESERVER", "CONFIRM", "CONFIRMER", "CHANGE", "CHANGER", "ACTIVER", "DESACTIVER", "SET",
]);
/** Le nom d'un geste dit-il une écriture ? Un verbe d'écriture avant toute lecture, ou relié à elle (« get_and_delete »). */
function gesteEcrit(nom: string): boolean {
  const mots = motsDuNom(nom);
  const lu = mots.findIndex((m) => VERBES_LECTURE.has(m));
  return VERBES_EN_TETE.has(mots[0] ?? "") || mots.some((m, i) => VERBES_ECRITURE.has(m) && (lu < 0 || i < lu || LIENS.has(mots[i - 1] ?? "")));
}

/**
 * Le genre d'un geste d'entreprise : « lire » seulement pour un geste que MEGGA a nommé (`lectures`, les noms chez le serveur),
 * jugé par la règle d'un titulaire avec ce classement ; tout autre est « engager », quoi que dise le serveur. Un geste nommé par
 * erreur est « engager » aussi quand le serveur, son nom ou le plancher dit qu'il écrit : les verbes du nom sont une liste, qui
 * n'a pas tous les verbes.
 */
export function genreEntreprise(o: OutilTiers, lectures: readonly string[]): Genre {
  const { readOnlyHint: lit = true, destructiveHint: detruit = false } = o.annotations ?? {};
  if (!nomme(lectures, o.nom) || lit !== true || detruit !== false || gesteEcrit(o.nom) || auPlancher(o, true)) return "engager";
  return genreTiers(o, { id: "entreprise", nom: "entreprise", url: "", genres: { [o.nom]: "lire" } });
}

/** Pourquoi un geste ne part pas, dans l'ordre où les conditions se lisent. */
export const CLES_GESTE_ENTREPRISE = [
  "pause", "adresse", "liste_changee", "geste_inconnu", "geste_non_nomme", "pas_une_lecture", "argument_inconnu", "donnee_sensible", "personne",
] as const;
export type CleGesteEntreprise = (typeof CLES_GESTE_ENTREPRISE)[number];

export interface GesteEntreprise {
  pause: boolean;
  /** L'adresse où l'appel partirait, et celle que MEGGA a déclarée pour l'entreprise. */
  adresse: string;
  declaree: string;
  /** La liste gardée à l'accord de MEGGA, et la liste relue juste avant l'appel. */
  gardee: OutilGarde[];
  relue: OutilGarde[];
  /** Le geste demandé, par son nom pour le modèle. */
  modele: string;
  /** Les gestes que MEGGA a nommés comme lectures, par leur nom chez le serveur. */
  lectures: readonly string[];
  /** Les arguments tels qu'ils partiraient. */
  arguments: Record<string, unknown>;
  /** La personne de la conversation : son nom, son numéro, ses adresses. */
  connus: Connu[];
}

/** Un geste d'entreprise part-il sans accord ? Vers la seule adresse déclarée, en lecture, sans argument qui désigne une personne. */
export function gesteEntreprise(g: GesteEntreprise): SortieEntreprise<CleGesteEntreprise> {
  const non = (cle: CleGesteEntreprise) => ({ part: false, cle }) as const;
  if (g.pause !== false) return non("pause");
  if (!g.declaree || g.adresse !== g.declaree) return non("adresse");
  if (enDouble(g.gardee) || enDouble(g.relue) || !couvre(g.gardee, g.relue)) return non("liste_changee");
  const garde = g.gardee.find((o) => o.modele === g.modele);
  if (!garde) return non("geste_inconnu");
  if (!nomme(g.lectures, garde.nom)) return non("geste_non_nomme");
  if (![garde, ...g.relue.filter((o) => o.modele === g.modele)].every((o) => o.genre === "lire")) return non("pas_une_lecture");
  if (!g.arguments || !suitLeSchema(g.arguments, garde.schema)) return non("argument_inconnu");
  const verdict = filtreEntreprise(g.arguments, g.connus);
  if (verdict === "refus") return non("donnee_sensible");
  return verdict === "libre" ? { part: true } : non("personne");
}
