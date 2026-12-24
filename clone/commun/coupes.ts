// Les coupes fermées des réponses lues (W10, plan 26.9, choix de Julien du 11.12.2026) : pour un seul outil d'une application
// du fournisseur de connexions, ou (lot N1 du plan 29, `cle`) une seule action d'une application à clé, la liste des chemins
// gardés de sa réponse. Écrites dans le fichier de leur application (atelier/gabarits/catalogue/_applications/, S2a), jamais
// dans la table JSON des gestes, qui ne fait que les nommer (commun/gestes.ts, « coupe » d'une correspondance, contrôlée au
// chargement). Un fichier à part : le relais l'importe sans la table des gestes ni le catalogue des spécialistes.
//
// Le besoin. La demande de fusion GitHub rend des empreintes de commit de 40 signes (head.sha, base.sha, merge_commit_sha),
// que la recherche des secrets prend pour des jetons ; les blocs d'une page Notion portent, dans un bloc d'image ou de fichier,
// des adresses signées dont la signature dépasse 40 signes. Sans coupe, la réponse entière est vidée (relais/src/borne.ts).
//
// Le relais applique la coupe à la réponse réussie de l'outil, avant la recherche des secrets et la borne (appelerComposio) :
// il construit une valeur neuve avec les seuls chemins listés, rien d'autre n'est copié. La recherche des secrets court
// ensuite sur ce qui reste, à la borne, comme sur toute réponse JSON : sur la réponse coupée en JSON, et sur ce qu'elle donne
// à lire (lectureReponse, relevé du 11.12.2026 : les textes lus de W10, et plus). Un champ gardé qui porte un jeton vide
// toujours la réponse entière (échec fermé, assumé). Une réponse qui n'a pas la forme attendue fait échouer l'appel, jamais
// passer la réponse entière. Une réponse en erreur (« successful » faux) n'est pas coupée : elle reste traitée comme avant W10.
//
// La coupe ne joue que quand l'instance la demande, pour la lecture d'un workflow dont la correspondance la nomme
// (src/titulaire/workflows.ts, pont), et seulement pour l'outil qu'elle vise : le relais refuse toute autre demande. Aucun
// modèle ne la choisit, elle vient de la table seule. Sans coupe demandée, aucun appel ne change.
//
// W13 (choix de Julien du 12.12.2026) : les lignes d'une table Airtable (« airtable_lignes »), dont les noms de colonnes sont
// libres. Un chemin ne peut pas les nommer : le segment « * » garde chaque clé d'un objet dont la valeur est simple (une
// chaîne, un nombre fini, un booléen) et écarte en silence toutes les autres (un objet, une liste, null), jamais copiées. Les
// pièces jointes et leurs adresses signées, les collaborateurs et leur e-mail, les lignes liées et les choix multiples partent
// ainsi avec les objets et les listes. Une colonne dont le nom porte un invisible ou un signe de contrôle, vide, ou
// « __proto__ », est écartée entière, son nom et sa valeur (cleEtoile, relecture du 12.12.2026) ; la lecture continue avec
// les autres. Les textes lus d'un tel objet comptent aussi chaque colonne avec sa valeur (« Mot de passe : tournesol »), comme
// le modèle les lit : textesLus les tire de l'arbre de la coupe, jamais de l'identité d'un objet.

import { empreinte } from "./empreinte";
import { enForme } from "./formes-unicode";
import { APPLICATIONS, parCle } from "./tables-applications";

/** Une erreur dans une coupe : le clone et le relais ne démarrent pas, jamais en silence. */
export class CoupeInvalide extends Error {}

/**
 * Une coupe : son application et son outil (le relais compare l'outil, le chargeur des gestes les deux), les chemins gardés,
 * le plafond de chaque liste traversée, et les clés que la réponse porte toujours à sa racine.
 *
 * Un chemin : des segments séparés par des points. Un segment est une clé (« login »), ou une clé suivie de « [] » (chaque
 * élément de la liste à cette clé), ou de « [cle=valeur] » (seulement les éléments de cette liste dont la clé `cle` vaut
 * exactement la chaîne `valeur`, ou le booléen qu'elle écrit, « true » ou « false » : « results[type=paragraph] »,
 * « conversations[private=false] »). Le dernier segment désigne une valeur simple : une chaîne, un
 * nombre, un booléen ou null ; un objet ou une liste à sa place fait échouer la coupe, jamais une branche entière copiée. Une
 * clé absente de la réponse reste absente ; null, là où un objet ou une liste est attendu, reste null.
 *
 * Le dernier segment peut aussi être « * » (W13) : l'objet à ce chemin, dont chaque clé est gardée si sa valeur est une
 * chaîne, un nombre fini ou un booléen ; une autre valeur (un objet, une liste, null) est écartée, jamais copiée ; une clé que
 * cleEtoile refuse l'est aussi, avec sa valeur. « * » n'est jamais le premier segment, ni suivi d'un autre, et il est le seul chemin de
 * son objet (« fields.* » et « fields.Nom » ensemble sont refusés) ; à sa place, un objet est attendu, null reste null, toute
 * autre valeur fait échouer la coupe.
 *
 * Au milieu d'un chemin, « *[cle=valeur] » (W15, Notion) : chaque clé de l'objet à ce chemin dont la valeur est un objet qui
 * porte `cle` égale à la chaîne `valeur` ; le reste du chemin se lit dans cet objet. Les autres clés sont écartées avec leur
 * valeur, jamais copiées, comme une clé que cleEtoile refuse ; la clé gardée est un nom écrit par le titulaire (la colonne
 * titre d'une base Notion, « Nom »), lue par la recherche des secrets (textesLus). Un « * » au milieu sans condition reste
 * refusé ; le segment n'est jamais le premier ni le dernier, et il est le seul de son objet, avec une seule condition.
 *
 * `plafond` : le nombre d'éléments au plus de chaque liste traversée, présent si et seulement si un chemin traverse une liste.
 * Une liste plus longue fait échouer l'appel, jamais coupée en silence. `exiges` : des clés de la racine, gardées par un chemin,
 * que la réponse porte toujours, non nulles ; sans l'une d'elles, l'appel échoue (`{}` n'est jamais une réponse lue).
 */
export type CoupeReponseDef = Readonly<{
  application: string;
  outil: string;
  chemins: readonly string[];
  plafond?: number;
  exiges: readonly string[];
  /**
   * Une coupe d'une application à clé (lot N1 du plan 29) : faite par le relais sur la réponse du Worker d'applications
   * (relais/src/applications.ts, appelerApplication), jamais sur la voie du fournisseur de connexions (coupeReponseDe la
   * refuse), et l'inverse (coupeReponseCle). L'outil est le nom de l'action de l'intégration.
   */
  cle?: true;
  /**
   * Les règles nommées qui écartent, en plus, des valeurs gardées par « * » (A7, choix de Julien du 16.12.2026) : une clé et
   * sa valeur partent ensemble, comme une clé que cleEtoile refuse. Une seule règle aujourd'hui, « coordonnees » (ECARTEES).
   * Seulement dans une coupe qui a un « * » ; absente, rien ne change.
   */
  ecarte?: readonly string[];
}>;

/**
 * Les dix types de blocs de texte d'une page Notion dont le texte est gardé (W10) : leur « <type>.rich_text[].plain_text »,
 * et la case cochée d'une tâche. Un bloc d'un autre type (une image, un fichier, une page enfant, un tableau) ne garde que son
 * type et s'il a des blocs sous lui.
 */
export const TEXTES_NOTION = Object.freeze([
  "paragraph", "heading_1", "heading_2", "heading_3", "bulleted_list_item", "numbered_list_item", "to_do", "quote", "callout", "toggle",
] as const);

/**
 * Les coupes, écrites dans le fichier de leur application (S2a, atelier/gabarits/catalogue/_applications/<application>.json,
 * « coupes »), jamais dans la table des gestes ; rebâties ici dans l'ordre des fichiers (commun/tables-applications.ts),
 * chacune lue par lireCoupe au chargement. Chaque chemin y est écrit en entier (les dix textes de TEXTES_NOTION pour
 * « notion_blocs »).
 *
 * « github_pr » : une demande de fusion GitHub (« GITHUB_GET_A_PULL_REQUEST », relevé du 08.12.2026, version 20261208_00) : son
 * numéro, son titre, sa description, son état, son auteur, ses branches, ses compteurs et son lien. Ni empreinte de commit, ni
 * nom de fichier, ni dépôt d'origine.
 *
 * « notion_blocs » : les blocs du premier niveau d'une page Notion (« NOTION_FETCH_BLOCK_CONTENTS », relevé du 08.12.2026,
 * version 20261208_00), à la racine de la réponse d'après le schéma de sortie relevé : « has_more », et pour chaque bloc son
 * type, s'il a des blocs sous lui, et pour un bloc de texte son texte brut. Aucun « id », aucun « href », aucune adresse, aucun
 * « next_cursor ». Cent blocs au plus : la taille de page que la table pose (« page_size »), et la longueur la plus grande d'un
 * texte riche chez Notion.
 *
 * « airtable_lignes » : les lignes d'une table Airtable (« AIRTABLE_LIST_RECORDS », relevé du 12.12.2026, version 20261116_00),
 * à la racine de la réponse d'après le schéma de sortie relevé (W13) : pour chaque ligne, sa date de création et ses valeurs
 * simples, sous le nom de leur colonne. Ni « id » de ligne, ni « offset » (le curseur de la page suivante), ni
 * « commentCount » ; aucune pièce jointe, aucun collaborateur, aucune ligne liée, aucun choix multiple, aucun calcul en erreur
 * (des objets ou des listes). Cent lignes au plus : la taille de page et le nombre de lignes que la table pose (« pageSize »,
 * « maxRecords »).
 *
 * Les lectures des applications à clé (lot N1 du plan 29) : aucune n'est confrontée à une vraie réponse (aucun compte
 * d'essai) : chaque chemin vient du code de l'action dans le paquet installé, quand elle remodèle la réponse, sinon de la
 * documentation publique de l'éditeur. Ni identifiant, ni adresse, ni contenu HTML, ni texte libre écrit par d'autres (notes,
 * descriptions) : les noms, sujets, dates, montants, statuts et compteurs que le texte du workflow demande.
 *
 * « brevo_campagnes » : les dernières campagnes envoyées de Brevo (« list_email_campaigns », @activepieces/piece-sendinblue
 * 0.6.2, qui rend le corps de GET /v3/emailCampaigns tel quel ; sa forme d'après la documentation de Brevo) : nom, sujet,
 * statut, date d'envoi et les compteurs de « statistics.globalStats ». Ni contenu HTML, ni lien de partage, ni expéditeur, ni
 * listes.
 *
 * « mailerlite_campagnes » : les dernières campagnes envoyées de MailerLite (« list_campaigns »,
 * @activepieces/piece-mailer-lite 0.10.4, qui rend le corps de GET /api/campaigns tel quel ; sa forme d'après la documentation
 * de MailerLite, où chaque taux est un objet { float, string }) : nom, statut, type, fin de l'envoi, sujet de chaque e-mail,
 * compteurs et taux en nombre ; le total de « meta ». Ni adresse d'aperçu ou de capture, ni expéditeur, ni texte de l'e-mail.
 *
 * « close_contacts » : les contacts trouvés dans Close (« search_contacts », @activepieces/piece-close 0.3.3, dont le code
 * remodèle la réponse : { items, count, hasMore, nextCursor }, chaque contact par sa fonction « contact ») : nom, fonction,
 * e-mail principal, dates. Ni identifiant (« cont_… », « lead_… », plus de 40 signes), ni curseur, ni téléphone, ni champ
 * personnalisé.
 *
 * « close_affaires » : les affaires en cours de Close (« list_opportunities », même paquet, réponse remodelée : { items, count,
 * hasMore, nextSkip }, chaque affaire par sa fonction « opportunity ») : le nom du prospect, le responsable, l'étape, le
 * pipeline, le montant en centimes, sa devise et sa période, la confiance, les dates. Ni identifiant, ni note, ni champ
 * personnalisé.
 *
 * « folk_personnes » : les personnes trouvées dans folk (« search_people », @activepieces/piece-folk 0.2.2, dont le code rend {
 * items, count, hasMore, nextCursor }, les personnes telles que GET /v1/people les rend ; leurs champs d'après la description
 * de sortie du paquet) : nom, fonction, e-mails (des chaînes), noms des entreprises, date de création. Ni identifiant
 * (« per_… »), ni curseur, ni description, ni champ personnalisé. Le plafond vaut pour chaque liste : la recherche en demande 5
 * (sa constante « limit »), une personne peut porter plus d'e-mails ou d'entreprises.
 *
 * « invoiceninja_factures » : les factures impayées d'Invoice Ninja (« list_invoices », @activepieces/piece-invoiceninja 0.5.4,
 * dont le code remodèle la réponse : { items, page, perPage, total, hasMore }, chaque facture telle que l'API la rend ; ses
 * champs d'après le transformateur public d'Invoice Ninja, InvoiceTransformer) : numéro, statut, dates, montant, solde, payé,
 * acompte. Ni identifiant, ni invitation (son lien porte une clé), ni note, ni ligne. L'API ne rend pas la devise sur la
 * facture. Des montants en unités, sans devise : le texte de point-paiements le dit (13.12.2026).
 *
 * « odoo_factures » : les factures d'Odoo (« odoo_find_invoices », @activepieces/piece-odoo 0.3.5, dont le code rend { model,
 * count, offset, limit, has_more, next_offset, records }, chaque facture réduite aux champs de son modèle, une relation en
 * « <champ> » et « <champ>_name ») : numéro, état, état du paiement, nom du client, dates, total, reste dû, nom de la devise.
 * Ni identifiant, ni référence de paiement, ni document d'origine. Les champs secrets sont déjà retirés par le Worker
 * (commun/odoo.ts, sansChampsSecrets), avant la coupe.
 */
export const COUPES_REPONSE: Readonly<Record<string, CoupeReponseDef>> = parCle(APPLICATIONS, "coupes", (d, application) => ({ application, ...d }));
export type CoupeReponse = string;

/** Les empreintes déjà calculées : la table est figée au chargement, chaque définition n'est hachée qu'une fois. */
const EMPREINTES_COUPES = new Map<string, Promise<string>>();

/**
 * L'empreinte d'une coupe (plan 29, lot S2d, commun/empreinte.ts) : celle de sa définition entière (application, outil,
 * chemins, plafond, exiges, cle, ecarte) ; undefined si la table n'a pas de coupe de ce nom (une clé propre, jamais une du prototype).
 * L'instance l'envoie avec la coupe qu'elle demande ; le relais la compare à la sienne avant tout appel.
 */
export function empreinteCoupe(nom: string): Promise<string | undefined> {
  if (typeof nom !== "string" || !Object.hasOwn(COUPES_REPONSE, nom)) return Promise.resolve(undefined);
  let e = EMPREINTES_COUPES.get(nom);
  if (!e) {
    EMPREINTES_COUPES.set(nom, (e = empreinte(COUPES_REPONSE[nom])));
    // Un calcul en échec ne reste pas en cache : le suivant le refait.
    e.catch(() => EMPREINTES_COUPES.delete(nom));
  }
  return e;
}

/**
 * La coupe de ce nom, si elle vise exactement cet outil, sur la voie du fournisseur de connexions : une clé propre de la table,
 * jamais une du prototype, jamais une coupe d'application à clé (`cle`).
 */
export function coupeReponseDe(nom: unknown, outil: unknown): CoupeReponseDef | undefined {
  if (typeof nom !== "string" || !Object.hasOwn(COUPES_REPONSE, nom)) return undefined;
  const d = COUPES_REPONSE[nom];
  return d.outil === outil && d.cle !== true ? d : undefined;
}

/**
 * La coupe de ce nom pour une application à clé (lot N1) : une coupe marquée `cle`, écrite pour exactement cette application
 * et cette action ; rien d'autre.
 */
export function coupeReponseCle(nom: unknown, application: unknown, outil: unknown): CoupeReponseDef | undefined {
  if (typeof nom !== "string" || !Object.hasOwn(COUPES_REPONSE, nom)) return undefined;
  const d = COUPES_REPONSE[nom];
  return d.cle === true && d.application === application && d.outil === outil ? d : undefined;
}

// ---------- La lecture des chemins, une fois au chargement ----------

type Feuille = { readonly genre: "feuille" };
type Objet = { readonly genre: "objet"; readonly cles: ReadonlyMap<string, Noeud> };
/** Une liste : son élément, et pour une liste lue « selon » une clé, l'élément de chaque valeur de cette clé. */
type Liste = { readonly genre: "liste"; readonly element: Noeud; readonly selon?: Readonly<{ cle: string; cas: ReadonlyMap<string, Objet> }> };
/** Un objet lu par « * » (W13) : chacune de ses clés, sa valeur simple seulement. */
type Etoile = { readonly genre: "etoile" };
/** Un objet lu par « *[cle=valeur] » au milieu d'un chemin (W15) : chacune de ses clés dont l'objet porte la condition, lu par `element`. */
type Chaque = { readonly genre: "chaque"; readonly si: Readonly<{ cle: string; valeur: string }>; readonly element: Objet };
type Noeud = Feuille | Objet | Liste | Etoile | Chaque;
type Segment = { cle: string; liste: boolean; etoile?: true; chaque?: true; si?: { cle: string; valeur: string } };

const NOM = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const SEGMENT = /^([A-Za-z_][A-Za-z0-9_]{0,63})(?:\[(?:([A-Za-z_][A-Za-z0-9_]{0,63})=([A-Za-z0-9_]{1,64}))?\])?$/;
/** « *[cle=valeur] », au milieu d'un chemin (W15). */
const CHAQUE = /^\*\[([A-Za-z_][A-Za-z0-9_]{0,63})=([A-Za-z0-9_]{1,64})\]$/;
const INTERDITS = new Set(["__proto__", "prototype", "constructor"]);
const APPLICATION = /^[a-z0-9]+(?:_[a-z0-9]+)*$/;
const OUTIL = /^[A-Za-z0-9_]{1,100}$/;
const CHEMINS_MAX = 50;
const SEGMENTS_MAX = 8;
const PLAFOND_MAX = 1000;
const FEUILLE: Feuille = Object.freeze({ genre: "feuille" });
const ETOILE: Etoile = Object.freeze({ genre: "etoile" });
/**
 * Une clé gardée par « * » (W13) : une chaîne non vide, sans aucun invisible (tout signe ignorable par défaut, tout \p{Cf}, le
 * blanc braille U+2800, comme INVISIBLES_AIRTABLE de commun/gestes.ts), sans signe de contrôle (\p{Cc} : fin de ligne,
 * tabulation), et jamais « __proto__ ». Une autre clé est écartée avec sa valeur, jamais copiée (relecture du 12.12.2026) :
 * un nom de colonne coupé par un invisible ne cache ni un mot ni un secret au relais, et la lecture garde les autres colonnes.
 * Un émoji composé (U+200D) ou suivi de son sélecteur de variante (U+FE0F) porte un invisible : sa colonne est écartée.
 * « constructor » et « prototype » sont des colonnes comme les autres : l'objet gardé n'a pas de prototype.
 */
const CLE_ETOILE_REFUSEE = /[\p{Default_Ignorable_Code_Point}\p{Cf}\p{Cc}\u2800]/u;
export const cleEtoile = (k: string): boolean => k !== "" && k !== "__proto__" && !CLE_ETOILE_REFUSEE.test(k);

/** Le nom d'une colonne qui dit une coordonnée : un e-mail ou un téléphone (« verifiedEmail », « e-mail », « Téléphone »). */
const NOM_COORDONNEE = /e[\s_.-]?mail|courriel|phone|t[ée]l[ée]phone/i;
/** Une adresse e-mail, n'importe où dans la chaîne, cherchée autour de son « @ » : dit qu'il y en a une, sans la lire en entier. */
const EN_EMAIL = /[^\s@]@[^\s@]+\.[^\s@]/;
/** Une chaîne faite d'un numéro seul : un « + » au plus en tête, des chiffres et des séparateurs. */
const EN_NUMERO = /^\+?[\d\s().\/-]+$/;
/** Une date écrite en chiffres (« 2026-12-10 », « 2026/12/10 », « 10.12.2026 ») : jamais prise pour un numéro. */
const EN_DATE = /^(\d{4}[./-]\d{1,2}[./-]\d{1,2}|\d{1,2}[./-]\d{1,2}[./-]\d{2,4})$/;
/** Un numéro de téléphone : de 7 à 15 chiffres (E.164 en compte 15 au plus), une chaîne ou un entier. */
function enTelephone(w: unknown): boolean {
  const t = typeof w === "number" ? (Number.isInteger(w) ? String(Math.abs(w)) : "") : typeof w === "string" ? w.trim() : "";
  if (!EN_NUMERO.test(t) || EN_DATE.test(t)) return false;
  const chiffres = t.replace(/\D/g, "").length;
  return chiffres >= 7 && chiffres <= 15;
}
/**
 * Les règles nommées d'une coupe (CoupeReponseDef.ecarte) : chacune dit si une clé gardée par « * », avec sa valeur, part.
 *
 * « coordonnees » (A7, Formbricks, choix de Julien du 16.12.2026) : une clé dont le nom dit un e-mail ou un téléphone
 * (NOM_COORDONNEE : « verifiedEmail », un champ caché « email ») ; une chaîne qui porte une adresse e-mail, où qu'elle soit ;
 * une chaîne faite d'un numéro seul, ou un entier, de 7 à 15 chiffres, sauf une date écrite en chiffres. Un avis qui cite un
 * numéro au milieu d'une phrase reste : seule la valeur entière compte pour un numéro.
 */
const ECARTEES: Readonly<Record<string, (k: string, w: unknown) => boolean>> = Object.freeze({
  // Jugée sur les formes simples (NFKC), celles que le modèle lira (texteNettoye, src/titulaire/tiers.ts) : « ＠ », « ﹫ »,
  // « ． » ou des chiffres pleine largeur ne la contournent pas.
  coordonnees: (k: string, w: unknown) => {
    const v = typeof w === "string" ? enForme(w, "NFKC") : w;
    return NOM_COORDONNEE.test(enForme(k, "NFKC")) || (typeof v === "string" && EN_EMAIL.test(v)) || enTelephone(v);
  },
});
/** Les règles d'une coupe, lues : une clé part si l'une d'elles l'écarte. */
type Ecarte = (k: string, w: unknown) => boolean;
const RIEN_ECARTE: Ecarte = () => false;

function segments(nom: string, chemin: unknown): Segment[] {
  if (typeof chemin !== "string") throw new CoupeInvalide(`${nom} : chemin invalide`);
  const s = chemin.split(".");
  if (s.length > SEGMENTS_MAX) throw new CoupeInvalide(`${nom} : chemin « ${chemin} » trop long`);
  return s.map((x, i) => {
    // « * » (W13) : le dernier segment, jamais le premier.
    if (x === "*") {
      if (i === 0 || i !== s.length - 1) throw new CoupeInvalide(`${nom} : chemin « ${chemin} » invalide`);
      return { cle: x, liste: false, etoile: true };
    }
    // « *[cle=valeur] » (W15) : ni le premier, ni le dernier.
    const c = CHAQUE.exec(x);
    if (c) {
      if (i === 0 || i === s.length - 1 || INTERDITS.has(c[1])) throw new CoupeInvalide(`${nom} : chemin « ${chemin} » invalide`);
      return { cle: "*", liste: false, chaque: true, si: { cle: c[1], valeur: c[2] } };
    }
    const m = SEGMENT.exec(x);
    if (!m || INTERDITS.has(m[1]) || (m[2] !== undefined && INTERDITS.has(m[2]))) throw new CoupeInvalide(`${nom} : chemin « ${chemin} » invalide`);
    return { cle: m[1], liste: x.endsWith("]"), ...(m[2] !== undefined ? { si: { cle: m[2], valeur: m[3] } } : {}) };
  });
}

/**
 * Les chemins d'un même objet, en un arbre : une clé est une feuille, un objet ou une liste, jamais deux à la fois ; un
 * chemin repris est refusé ; une liste lue selon une clé ne l'est que selon celle-là, et chaque cas y garde aussi les chemins
 * « [] » de cette liste. `listes` compte les listes traversées. Un objet lu par « * » (W13) n'a que ce chemin.
 */
function objetDe(nom: string, chemins: Segment[][], listes: { n: number; etoiles: number }): Objet | Etoile | Chaque {
  if (chemins.some((c) => c[0]?.etoile)) {
    if (chemins.length !== 1 || chemins[0].length !== 1) throw new CoupeInvalide(`${nom} : « * » repris ou à côté d'une autre clé`);
    listes.etoiles++;
    return ETOILE;
  }
  if (chemins.some((c) => c[0]?.chaque)) {
    const si = chemins[0][0].si;
    if (!si || chemins.some((c) => !c[0].chaque || c[0].si?.cle !== si.cle || c[0].si?.valeur !== si.valeur))
      throw new CoupeInvalide(`${nom} : « *[…] » à côté d'une autre clé ou d'une autre condition`);
    const element = objetDe(nom, chemins.map((c) => c.slice(1)), listes);
    if (element.genre !== "objet") throw new CoupeInvalide(`${nom} : « *[…] » suivi d'un autre « * »`);
    return { genre: "chaque", si: { cle: si.cle, valeur: si.valeur }, element };
  }
  const parCle = new Map<string, Segment[][]>();
  for (const c of chemins) {
    if (!c.length) throw new CoupeInvalide(`${nom} : chemin vide`);
    parCle.set(c[0].cle, [...(parCle.get(c[0].cle) ?? []), c]);
  }
  const cles = new Map<string, Noeud>();
  for (const [cle, groupe] of parCle) {
    const enListe = groupe.filter((c) => c[0].liste).length;
    if (enListe && enListe !== groupe.length) throw new CoupeInvalide(`${nom} : « ${cle} » à la fois liste et non`);
    const restes = groupe.map((c) => c.slice(1));
    if (!enListe) {
      const finis = restes.filter((r) => !r.length).length;
      if (finis && (finis > 1 || groupe.length > 1)) throw new CoupeInvalide(`${nom} : « ${cle} » repris ou à la fois feuille et objet`);
      cles.set(cle, finis ? FEUILLE : objetDe(nom, restes, listes));
      continue;
    }
    listes.n++;
    const simples = groupe.filter((c) => !c[0].si).map((c) => c.slice(1));
    const conditions = groupe.filter((c) => c[0].si);
    const finis = simples.filter((r) => !r.length).length;
    if (finis) {
      // Une liste de valeurs simples : un seul chemin, sans condition.
      if (finis > 1 || groupe.length > 1) throw new CoupeInvalide(`${nom} : liste « ${cle} » reprise`);
      cles.set(cle, { genre: "liste", element: FEUILLE });
      continue;
    }
    const element = objetDe(nom, simples, listes);
    if (!conditions.length) {
      cles.set(cle, { genre: "liste", element });
      continue;
    }
    const selon = conditions[0][0].si!.cle;
    if (conditions.some((c) => c[0].si!.cle !== selon || c.length < 2)) throw new CoupeInvalide(`${nom} : liste « ${cle} » lue selon plusieurs clés, ou sans chemin`);
    const cas = new Map<string, Objet>();
    for (const valeur of new Set(conditions.map((c) => c[0].si!.valeur))) {
      const o = objetDe(nom, [...simples, ...conditions.filter((c) => c[0].si!.valeur === valeur).map((c) => c.slice(1))], listes);
      if (o.genre !== "objet") throw new CoupeInvalide(`${nom} : liste « ${cle} » lue selon une clé avec « * »`);
      cas.set(valeur, o);
    }
    cles.set(cle, { genre: "liste", element, selon: { cle: selon, cas } });
  }
  return { genre: "objet", cles };
}

/**
 * Une coupe, vérifiée et lue : son application et son outil de la bonne forme, de 1 à CHEMINS_MAX chemins, un plafond
 * entier de 1 à PLAFOND_MAX si et seulement si un chemin traverse une liste, une clé exigée au moins, chacune une clé de la
 * racine que la coupe garde ; des règles `ecarte`, chacune nommée dans ECARTEES, sans doublon, seulement avec un « * ».
 */
export function lireCoupe(nom: string, d: CoupeReponseDef): Lue {
  if (!d || typeof d !== "object" || !APPLICATION.test(String(d.application)) || !OUTIL.test(String(d.outil))) throw new CoupeInvalide(`${nom} : outil invalide`);
  if (d.cle !== undefined && d.cle !== true) throw new CoupeInvalide(`${nom} : voie invalide`);
  if (!Array.isArray(d.chemins) || !d.chemins.length || d.chemins.length > CHEMINS_MAX) throw new CoupeInvalide(`${nom} : chemins invalides`);
  const listes = { n: 0, etoiles: 0 };
  const racine = objetDe(nom, d.chemins.map((c) => segments(nom, c)), listes);
  if (racine.genre !== "objet") throw new CoupeInvalide(`${nom} : chemins invalides`);
  if (listes.n ? !(Number.isInteger(d.plafond) && d.plafond! >= 1 && d.plafond! <= PLAFOND_MAX) : d.plafond !== undefined) throw new CoupeInvalide(`${nom} : plafond invalide`);
  if (!Array.isArray(d.exiges) || !d.exiges.length || d.exiges.some((k) => typeof k !== "string" || !NOM.test(k) || !racine.cles.has(k)) || new Set(d.exiges).size !== d.exiges.length)
    throw new CoupeInvalide(`${nom} : clés exigées invalides`);
  if (d.ecarte !== undefined) {
    const e = d.ecarte;
    if (!Array.isArray(e) || !e.length || new Set(e).size !== e.length || e.some((r) => typeof r !== "string" || !Object.hasOwn(ECARTEES, r)) || !listes.etoiles)
      throw new CoupeInvalide(`${nom} : règles écartées invalides`);
  }
  const regles = (d.ecarte ?? []).map((r) => ECARTEES[r]);
  return { racine, plafond: d.plafond ?? 0, ecarte: regles.length ? (k, w) => regles.some((r) => r(k, w)) : RIEN_ECARTE };
}

/** Une coupe lue : l'arbre de ses chemins, son plafond, et ce que ses règles écartent sous « * ». */
type Lue = { racine: Objet; plafond: number; ecarte: Ecarte };

/** Les coupes livrées, lues au chargement : une coupe invalide empêche le clone et le relais de démarrer. */
const LUES: ReadonlyMap<string, Lue> = new Map(Object.entries(COUPES_REPONSE).map(([n, d]): [string, Lue] => [n, lireCoupe(n, d)]));

// ---------- La coupe d'une réponse ----------

const HORS_FORME = Symbol("hors forme");
const simple = (v: unknown) => v === null || typeof v === "string" || typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v));
/** Une valeur gardée par « * » (W13) : une chaîne, un nombre fini ou un booléen ; jamais null. */
const simpleEtoile = (v: unknown) => typeof v === "string" || typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v));
const objet = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * La valeur gardée d'après un nœud, dans des objets sans prototype ; HORS_FORME levé sur une forme inattendue. `ecarte` : les
 * règles de la coupe, pour chaque clé gardée par « * ».
 */
function garder(v: unknown, n: Noeud, plafond: number, ecarte: Ecarte): unknown {
  if (n.genre === "feuille") {
    if (!simple(v)) throw HORS_FORME;
    return v;
  }
  if (v === null) return null;
  if (n.genre === "etoile") {
    if (!objet(v)) throw HORS_FORME;
    const o = Object.create(null) as Record<string, unknown>;
    for (const [k, w] of Object.entries(v)) if (cleEtoile(k) && simpleEtoile(w) && !ecarte(k, w)) o[k] = w;
    return o;
  }
  if (n.genre === "chaque") {
    if (!objet(v)) throw HORS_FORME;
    const o = Object.create(null) as Record<string, unknown>;
    for (const [k, w] of Object.entries(v)) if (cleEtoile(k) && objet(w) && w[n.si.cle] === n.si.valeur) o[k] = garder(w, n.element, plafond, ecarte);
    return o;
  }
  if (n.genre === "objet") {
    if (!objet(v)) throw HORS_FORME;
    const o = Object.create(null) as Record<string, unknown>;
    for (const [k, enfant] of n.cles) if (Object.hasOwn(v, k)) o[k] = garder(v[k], enfant, plafond, ecarte);
    return o;
  }
  if (!Array.isArray(v) || v.length > plafond) throw HORS_FORME;
  return v.map((x) => {
    const choix = n.selon && objet(x) && Object.hasOwn(x, n.selon.cle) ? x[n.selon.cle] : undefined;
    const cas = typeof choix === "string" || typeof choix === "boolean" ? n.selon!.cas.get(String(choix)) : undefined;
    return garder(x, cas ?? n.element, plafond, ecarte);
  });
}

/**
 * La réponse d'un outil coupée par la coupe nommée : une valeur neuve, faite des seuls chemins gardés ; null si la réponse n'a
 * pas la forme attendue (la racine n'est pas un objet ; un objet, une liste ou une valeur simple qui n'en est pas un à son
 * chemin ; une liste plus longue que le plafond ; une clé exigée absente ou nulle), ou si la coupe n'existe pas.
 */
export function couperReponse(data: unknown, nom: string): Record<string, unknown> | null {
  const c = Object.hasOwn(COUPES_REPONSE, nom) ? LUES.get(nom) : undefined;
  if (!c || !objet(data)) return null;
  let v: Record<string, unknown>;
  try {
    v = garder(data, c.racine, c.plafond, c.ecarte) as Record<string, unknown>;
  } catch (x) {
    if (x === HORS_FORME) return null;
    throw x;
  }
  const d = COUPES_REPONSE[nom];
  return d.exiges.every((k) => Object.hasOwn(v, k) && v[k] !== null) ? v : null;
}

// ---------- Ce qu'une réponse donne à lire ----------

/**
 * Les paires « clé : valeur » des objets « * » d'une réponse coupée, trouvés en suivant l'arbre de la coupe (W13) : pour
 * chacun, ses paires jointes une par ligne, puis chaque paire seule. Seules les valeurs simples comptent ; une valeur absente
 * ou d'une autre forme que l'arbre n'est pas suivie (couperReponse l'a déjà refusée). Sous « *[cle=valeur] » (W15), chaque
 * clé gardée, seule.
 */
function pairesEtoiles(v: unknown, n: Noeud, sortie: string[]): void {
  if (n.genre === "feuille" || v === null || v === undefined) return;
  if (n.genre === "etoile") {
    if (!objet(v)) return;
    const l = Object.entries(v).flatMap(([k, w]) => (simpleEtoile(w) ? [`${k} : ${String(w)}`] : []));
    if (l.length) sortie.push(l.join("\n"), ...(l.length > 1 ? l : []));
    return;
  }
  if (n.genre === "chaque") {
    // Chaque clé gardée (W15) : un nom écrit par le titulaire, lu comme un texte.
    if (!objet(v)) return;
    for (const [k, w] of Object.entries(v)) {
      sortie.push(k);
      pairesEtoiles(w, n.element, sortie);
    }
    return;
  }
  if (n.genre === "objet") {
    if (objet(v)) for (const [k, enfant] of n.cles) if (Object.hasOwn(v, k)) pairesEtoiles(v[k], enfant, sortie);
    return;
  }
  if (!Array.isArray(v)) return;
  for (const x of v) {
    const choix = n.selon && objet(x) && Object.hasOwn(x, n.selon.cle) ? x[n.selon.cle] : undefined;
    const cas = typeof choix === "string" || typeof choix === "boolean" ? n.selon!.cas.get(String(choix)) : undefined;
    pairesEtoiles(x, cas ?? n.element, sortie);
  }
}

/**
 * La profondeur lue au plus d'une réponse : celle du relais (sansMessageInterne, relais/src/composio.ts). Au-delà, la lecture
 * échoue, comme là-bas : une branche non lue ne passe jamais sans recherche.
 */
export const PROFONDEUR_REPONSE = 32;

/** Le genre d'un morceau de texte riche à « text » ou « content » (Slack, Jira et Confluence) ; un message entier n'en est pas un. */
const FRAGMENTS = new Set(["text", "link"]);

/**
 * Le morceau de texte riche d'un objet d'une liste (relevé du 11.12.2026, choix de Julien) : la chaîne à sa clé « plain_text » ;
 * à « text » ou « content » si son genre (« type ») est un morceau (FRAGMENTS) ; ou à « textRun.content » ou « text.content »
 * (Notion, Slack, Jira et Confluence, Google Docs), dans cet ordre. `cle` et `sous` disent où il est, pour ne pas le relire
 * comme une autre chaîne.
 */
function morceauDe(e: Record<string, unknown>): { texte: string; cle: string; sous?: string } | undefined {
  if (typeof e.plain_text === "string") return { texte: e.plain_text, cle: "plain_text" };
  if (typeof e.type === "string" && FRAGMENTS.has(e.type))
    for (const cle of ["text", "content"]) if (typeof e[cle] === "string") return { texte: e[cle] as string, cle };
  for (const cle of ["textRun", "text"]) {
    const o = e[cle];
    if (objet(o) && typeof o.content === "string") return { texte: o.content, cle, sous: "content" };
  }
  return undefined;
}

/** Le corps d'un objet qui n'est pas un morceau (un message d'un fil) : sa chaîne à « text » ou « content ». */
function corpsDe(e: Record<string, unknown>): string | undefined {
  for (const cle of ["text", "content"]) if (typeof e[cle] === "string") return e[cle] as string;
  return undefined;
}

/** La fin d'un libellé : « : » ou « = », puis des blancs au plus. */
const FIN_DE_LIBELLE = /[:=]\s*$/;
/** Les clés d'un corps de texte (un morceau, un message) : lues par les textes joints et les lignes, jamais comme un libellé. */
const CORPS = new Set(["plain_text", "text", "content"]);

/** Une chaîne, ou un nombre écrit en chiffres : ce qu'une valeur porte à côté d'un libellé (paires). */
const texteDe = (x: unknown) => (typeof x === "string" ? x : typeof x === "number" && Number.isFinite(x) ? String(x) : undefined);
/** Les clés d'un objet qui portent son texte, lues avec un libellé (paires). Jamais « type » ni un identifiant. */
const CORPS_VALEUR = ["plain_text", "text", "content", "value"] as const;
/** Les clés d'un objet qui nomment son champ, en minuscules (paires) ; la casse de la clé ne compte pas. */
const NOMS_DE_CHAMP = new Set(["label", "name", "key", "field", "title"]);
/** Les clés d'un tel objet qui portent sa valeur, en minuscules ; la casse de la clé ne compte pas. */
const VALEURS_DE_CHAMP = new Set(["value", "values", "text", "content", "plain_text"]);

/** Les morceaux de texte riche d'une liste (morceauDe), joints dans l'ordre ; rien sans aucun morceau. */
function morceauxJoints(x: unknown[]): string | undefined {
  let s: string | undefined;
  for (const e of x) {
    const m = objet(e) ? morceauDe(e) : undefined;
    if (m) s = (s ?? "") + m.texte;
  }
  return s;
}

/** Les chaînes d'un objet aux clés `cles` (texteDe), ajoutées à `r`. */
function textesAux(o: Record<string, unknown>, cles: readonly string[], r: string[]): void {
  for (const c of cles) {
    const s = Object.hasOwn(o, c) ? texteDe(o[c]) : undefined;
    if (s !== undefined) r.push(s);
  }
}
/** Les clés lues d'un objet que porte une valeur à son genre : son nom, sa chaîne, ses clés de corps. */
const CLES_DE_GENRE = ["name", "string", ...CORPS_VALEUR] as const;
/**
 * La valeur d'un objet à sa propre clé de genre (« type ») : « {"type": "number", "number": 482913} ». Une chaîne ou un
 * nombre ; d'un objet, ses chaînes aux clés CLES_DE_GENRE ; d'une liste, celles de chacun de ses objets qui n'est pas un
 * morceau de texte riche (déjà joints).
 */
function valeurDeGenre(o: Record<string, unknown>, r: string[]): void {
  if (typeof o.type !== "string" || o.type === "type" || !Object.hasOwn(o, o.type)) return;
  const y = o[o.type];
  const s = texteDe(y);
  if (s !== undefined) r.push(s);
  else if (objet(y)) textesAux(y, CLES_DE_GENRE, r);
  else if (Array.isArray(y)) for (const e of y) if (objet(e) && !morceauDe(e)) textesAux(e, CLES_DE_GENRE, r);
}

/**
 * Ce que porte un objet (porte) : les morceaux joints de chacune de ses listes (« rich_text », « title »), ses chaînes aux
 * clés de corps (CORPS_VALEUR) et, d'un objet à l'une d'elles, ses chaînes aux clés de corps, puis sa valeur de genre
 * (valeurDeGenre). Ajoutés à `r`.
 */
function porteObjet(w: Record<string, unknown>, r: string[]): void {
  for (const [k, x] of Object.entries(w)) {
    if (Array.isArray(x)) {
      const j = morceauxJoints(x);
      if (j !== undefined) r.push(j);
    } else if ((CORPS_VALEUR as readonly string[]).includes(k)) {
      const s = texteDe(x);
      if (s !== undefined) r.push(s);
      else if (objet(x)) textesAux(x, CORPS_VALEUR, r);
    }
  }
  valeurDeGenre(w, r);
}

/**
 * Ce qu'une valeur porte à côté d'un libellé (paires) : une chaîne ; d'un objet, ce qu'il porte (porteObjet) ; d'une liste,
 * chaque chaîne, ses morceaux de texte riche joints, et ce que porte chacun de ses autres objets, lu comme un objet seul.
 * Les nombres comptent comme des chaînes. Rien d'autre : le « type » d'un objet n'est pas une valeur. La valeur est lue
 * jusqu'à quatre niveaux sous un objet, un de plus sous une liste (le niveau de ses éléments) ; porte lit chaque nœud un
 * nombre borné de fois.
 */
function porte(w: unknown): string[] {
  const t = texteDe(w);
  if (t !== undefined) return [t];
  const r: string[] = [];
  if (Array.isArray(w)) {
    for (const e of w) {
      const s = texteDe(e);
      if (s !== undefined) r.push(s);
      else if (objet(e) && !morceauDe(e)) porteObjet(e, r);
    }
    const j = morceauxJoints(w);
    if (j !== undefined) r.push(j);
  } else if (objet(w)) porteObjet(w, r);
  return r;
}

/**
 * Ce qu'une réponse JSON donne à lire, en un seul parcours, à PROFONDEUR_REPONSE au plus. `riches` : dans chaque liste, les
 * morceaux de texte riche de ses objets (morceauDe) collés dans l'ordre, comme le modèle les lit, et ses messages (corpsDe)
 * chacun sur sa ligne ; `morceaux` : chaque morceau ;
 * `autres` : chaque autre chaîne ; `libelles` : dans un même objet, chaque chaîne hors d'un corps de texte (CORPS) qui finit
 * comme un libellé (FIN_DE_LIBELLE), et la chaîne qui la suit. Les clés, les nombres et les booléens ne sont dans aucune de
 * ces quatre lectures.
 *
 * Avec `libelleLu` (commun/secrets.ts), `paires` : chaque nom que cette fonction reconnaît, avec le libellé qu'elle en lit et
 * ce que porte sa valeur (porte) ; les clés et les nombres y sont. Le nom est une clé d'objet (la paire le dit) ; ou la chaîne
 * d'un objet à l'une des clés NOMS_DE_CHAMP (la première reconnue), avec chacune de ses clés VALEURS_DE_CHAMP ; ou, dans une
 * liste qui porte des listes (un tableau), une cellule (tableau). Chaque nom est reconnu une fois, chaque valeur lue un nombre
 * borné de fois : le parcours reste linéaire.
 */
function lire(v: unknown, libelleLu?: (nom: string) => string | undefined) {
  const riches: string[] = [];
  const morceaux: string[] = [];
  const autres: string[] = [];
  const libelles: [string, string][] = [];
  const paires: Paire[] = [];
  const profondeur = (p: number) => {
    if (p >= PROFONDEUR_REPONSE) throw new Error("incertain : réponse trop profonde");
  };
  const valeur = (x: unknown, p: number): void => {
    if (typeof x === "string") autres.push(x);
    else if (Array.isArray(x)) liste(x, p);
    else if (objet(x)) champs(x, p);
  };
  /** Chaque chaîne que porte `w`, avec le nom `nom` et son libellé `lu` ; `cle` : le nom est une clé d'objet. */
  const avec = (lu: string, nom: string, w: unknown, cle = false) => {
    for (const s of porte(w)) paires.push([lu, nom, s, cle]);
  };
  /**
   * Une liste qui porte des listes (un tableau ; ses autres éléments sont sautés). Son en-tête est sa première ligne (une
   * liste) d'au moins deux cellules, et lui seul : ses cellules libellés nomment leur colonne. Dans chaque ligne qui le suit,
   * chaque cellule qui n'est pas un libellé, avec l'en-tête de sa colonne. Dans une ligne de deux cellules dont la première
   * est un libellé, l'en-tête compris, la seconde avec elle à la place. Une cellule libellé n'est jamais une valeur. Chaque
   * cellule est reconnue une fois et porte une paire au plus.
   */
  const tableau = (x: unknown[], lib: (nom: string) => string | undefined) => {
    let tetes: ([string, string] | undefined)[] | undefined;
    for (const r of x) {
      if (!Array.isArray(r)) continue;
      const lus = r.map((c): [string, string] | undefined => {
        const lu = typeof c === "string" ? lib(c) : undefined;
        return lu === undefined ? undefined : [lu, c as string];
      });
      const enTete = tetes === undefined && r.length >= 2;
      const gauche = r.length === 2 ? lus[0] : undefined;
      for (let j = 0; j < r.length; j++) {
        if (lus[j]) continue;
        if (j === 1 && gauche) avec(gauche[0], gauche[1], r[j]);
        else if (!enTete && tetes?.[j]) avec(tetes[j]![0], tetes[j]![1], r[j]);
      }
      if (enTete) tetes = lus;
    }
  };
  const liste = (x: unknown[], p: number) => {
    profondeur(p);
    if (libelleLu) tableau(x, libelleLu);
    const suite: { texte: string; ou: string }[] = [];
    const messages: string[] = [];
    for (const e of x) {
      const m = objet(e) ? morceauDe(e) : undefined;
      if (!m) {
        const c = objet(e) ? corpsDe(e) : undefined;
        if (c !== undefined) messages.push(c);
        valeur(e, p + 1);
      } else {
        suite.push({ texte: m.texte, ou: m.sous ? `${m.cle}.${m.sous}` : m.cle });
        morceaux.push(m.texte);
        champs(e as Record<string, unknown>, p + 1, m.cle, m.sous);
      }
    }
    // Les messages d'un fil, chacun sur sa ligne, comme un lecteur les lit à la suite.
    if (messages.length > 1) riches.push(messages.join("\n"));
    if (!suite.length) return;
    riches.push(suite.map((j) => j.texte).join(""));
    // Une liste qui mêle plusieurs sortes de morceaux : chaque sorte jointe aussi à part, les « plain_text » comme en W10.
    const ous = new Set(suite.map((j) => j.ou));
    if (ous.size > 1) for (const ou of ous) riches.push(suite.filter((j) => j.ou === ou).map((j) => j.texte).join(""));
  };
  /** Le nom d'un champ : la première chaîne reconnue à l'une des clés NOMS_DE_CHAMP, sans casse. */
  const nomDeChamp = (o: Record<string, unknown>, lib: (nom: string) => string | undefined): [string, string] | undefined => {
    for (const [k, w] of Object.entries(o)) {
      if (typeof w !== "string" || k.length > 5 || !NOMS_DE_CHAMP.has(k.toLowerCase())) continue;
      const lu = lib(w);
      if (lu !== undefined) return [lu, w];
    }
    return undefined;
  };
  /** Les valeurs d'un objet, sauf le morceau déjà lu (à `sauf`, ou à `sauf`.`sous`) ; chaque libellé et la chaîne qui le suit. */
  const champs = (o: Record<string, unknown>, p: number, sauf?: string, sous?: string): void => {
    profondeur(p);
    const champ = libelleLu && nomDeChamp(o, libelleLu);
    if (champ) for (const [k, w] of Object.entries(o)) if (k.length <= 10 && VALEURS_DE_CHAMP.has(k.toLowerCase())) avec(champ[0], champ[1], w);
    let avant: string | undefined;
    for (const [k, w] of Object.entries(o)) {
      const lu = libelleLu?.(k);
      if (lu !== undefined) avec(lu, k, w, true);
      if (typeof w === "string") {
        if (avant !== undefined && FIN_DE_LIBELLE.test(avant)) libelles.push([avant, w]);
        avant = CORPS.has(k) ? undefined : w;
        if (k !== sauf) autres.push(w);
      } else if (k === sauf && sous !== undefined && objet(w)) champs(w, p + 1, sous);
      else valeur(w, p + 1);
    }
  };
  valeur(v, 0);
  return { riches, morceaux, autres, libelles, paires };
}

/** Les textes lus : les textes riches joints, chaque liste sur sa ligne ; puis chaque ligne seule ; puis chaque autre chaîne. */
function textesDe(l: { riches: string[]; autres: string[] }): string[] {
  if (!l.riches.length) return l.autres;
  const joint = l.riches.join("\n");
  const lignes = joint.split("\n");
  return [joint, ...(lignes.length > 1 ? lignes : []), ...l.autres];
}

/**
 * Les textes d'une réponse tels que le modèle les lit (W10, relectures du 11.12.2026 ; généralisés le 11.12.2026 à tous les
 * textes riches, morceauDe), chacun cherché à part par la recherche des secrets. D'abord les textes riches joints : les
 * morceaux des objets d'une même liste collés, comme le modèle les lit, chaque liste sur sa ligne, les listes à la suite comme
 * sur la page. Puis chaque ligne de ce texte joint, seule. Puis chaque autre chaîne, seule, jamais collée aux textes riches ni
 * aux autres chaînes. Les clés, les nombres et les booléens n'y sont pas ; la réponse en JSON est cherchée aussi, par la borne.
 *
 * Sauf dans un objet gardé par « * » (W13) : ses clés sont des noms écrits par le titulaire ou ses collaborateurs (les colonnes
 * d'une table), lus par le modèle avec leur valeur. Pour chacun, à la fin : ses paires « clé : valeur » jointes, une par ligne,
 * puis chaque paire seule. Une colonne « Mot de passe » et sa valeur se lisent ensemble. Ces objets sont trouvés par l'arbre
 * de la coupe nommée (`nom`, relecture du 12.12.2026), jamais par l'identité de la valeur : une copie de la réponse coupée
 * (JSON relu) garde ses paires. Une coupe inconnue lève une erreur : rien n'est cherché à moitié.
 */
export function textesLus(v: unknown, nom: string): string[] {
  const c = Object.hasOwn(COUPES_REPONSE, nom) ? LUES.get(nom) : undefined;
  if (!c) throw new Error("coupe inconnue");
  const paires: string[] = [];
  pairesEtoiles(v, c.racine, paires);
  return [...textesDe(lire(v)), ...paires];
}

/**
 * Une paire lue (lire) : le libellé lu d'un nom, ce nom, une chaîne que porte sa valeur, et si le nom est une clé d'objet
 * (sinon, une cellule ou la chaîne d'un nom de champ).
 */
export type Paire = [libelle: string, nom: string, valeur: string, cle: boolean];

/**
 * Ce qu'une réponse JSON donne à lire au relais (relevé du 11.12.2026, choix de Julien ; contientSecretLu, commun/secrets.ts) :
 * ses textes lus (textesLus), puis chaque morceau de texte riche seul, d'un seul parcours ; et, dans chaque objet, chaque
 * chaîne qui finit comme un libellé avec la chaîne qui la suit. Avec `libelleLu`, ses paires aussi (lire) ; sans lui, rien
 * ne change.
 */
export function lectureReponse(
  v: unknown,
  libelleLu?: (nom: string) => string | undefined,
): { textes: string[]; libelles: [string, string][]; paires?: Paire[] } {
  const l = lire(v, libelleLu);
  return { textes: [...textesDe(l), ...l.morceaux], libelles: l.libelles, ...(libelleLu ? { paires: l.paires } : {}) };
}
