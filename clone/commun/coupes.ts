// Les coupes fermées des réponses lues (W10, plan 26.9, choix de Julien du 11.12.2026) : pour un seul outil d'une application
// du fournisseur de connexions, la liste des chemins gardés de sa réponse. Écrites ici, jamais dans la table JSON des gestes,
// qui ne fait que les nommer (commun/gestes.ts, « coupe » d'une correspondance, contrôlée au chargement). Un fichier à part :
// le relais l'importe sans la table des gestes ni le catalogue des spécialistes.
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

/** Une erreur dans une coupe écrite ici : le clone et le relais ne démarrent pas, jamais en silence. */
export class CoupeInvalide extends Error {}

/**
 * Une coupe : son application et son outil (le relais compare l'outil, le chargeur des gestes les deux), les chemins gardés,
 * le plafond de chaque liste traversée, et les clés que la réponse porte toujours à sa racine.
 *
 * Un chemin : des segments séparés par des points. Un segment est une clé (« login »), ou une clé suivie de « [] » (chaque
 * élément de la liste à cette clé), ou de « [cle=valeur] » (seulement les éléments de cette liste dont la clé `cle` vaut
 * exactement la chaîne `valeur` : « results[type=paragraph] »). Le dernier segment désigne une valeur simple : une chaîne, un
 * nombre, un booléen ou null ; un objet ou une liste à sa place fait échouer la coupe, jamais une branche entière copiée. Une
 * clé absente de la réponse reste absente ; null, là où un objet ou une liste est attendu, reste null.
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
}>;

/**
 * Les dix types de blocs de texte d'une page Notion dont le texte est gardé (W10) : leur « <type>.rich_text[].plain_text »,
 * et la case cochée d'une tâche. Un bloc d'un autre type (une image, un fichier, une page enfant, un tableau) ne garde que son
 * type et s'il a des blocs sous lui.
 */
export const TEXTES_NOTION = Object.freeze([
  "paragraph", "heading_1", "heading_2", "heading_3", "bulleted_list_item", "numbered_list_item", "to_do", "quote", "callout", "toggle",
] as const);

export const COUPES_REPONSE = Object.freeze({
  /**
   * Une demande de fusion GitHub (« GITHUB_GET_A_PULL_REQUEST », relevé du 08.12.2026, version 20261208_00) : son numéro, son
   * titre, sa description, son état, son auteur, ses branches, ses compteurs et son lien. Ni empreinte de commit, ni nom de
   * fichier, ni dépôt d'origine.
   */
  github_pr: Object.freeze({
    application: "github",
    outil: "GITHUB_GET_A_PULL_REQUEST",
    chemins: Object.freeze([
      "number", "title", "body", "state", "draft", "merged", "user.login", "base.ref", "head.ref", "commits", "additions", "deletions", "changed_files", "comments",
      "review_comments", "html_url",
    ]),
    exiges: Object.freeze(["html_url"]),
  }),
  /**
   * Les blocs du premier niveau d'une page Notion (« NOTION_FETCH_BLOCK_CONTENTS », relevé du 08.12.2026, version
   * 20261208_00), à la racine de la réponse d'après le schéma de sortie relevé : « has_more », et pour chaque bloc son type,
   * s'il a des blocs sous lui, et pour un bloc de texte son texte brut. Aucun « id », aucun « href », aucune adresse, aucun
   * « next_cursor ». Cent blocs au plus : la taille de page que la table pose (« page_size »), et la longueur la plus grande
   * d'un texte riche chez Notion.
   */
  notion_blocs: Object.freeze({
    application: "notion",
    outil: "NOTION_FETCH_BLOCK_CONTENTS",
    chemins: Object.freeze([
      "has_more",
      "results[].type",
      "results[].has_children",
      ...TEXTES_NOTION.map((t) => `results[type=${t}].${t}.rich_text[].plain_text`),
      "results[type=to_do].to_do.checked",
    ]),
    plafond: 100,
    exiges: Object.freeze(["results", "has_more"]),
  }),
}) satisfies Readonly<Record<string, CoupeReponseDef>>;
export type CoupeReponse = keyof typeof COUPES_REPONSE;

/** La coupe de ce nom, si elle vise exactement cet outil : une clé propre de la table, jamais une du prototype. */
export function coupeReponseDe(nom: unknown, outil: unknown): CoupeReponseDef | undefined {
  if (typeof nom !== "string" || !Object.hasOwn(COUPES_REPONSE, nom)) return undefined;
  const d = (COUPES_REPONSE as Readonly<Record<string, CoupeReponseDef>>)[nom];
  return d.outil === outil ? d : undefined;
}

// ---------- La lecture des chemins, une fois au chargement ----------

type Feuille = { readonly genre: "feuille" };
type Objet = { readonly genre: "objet"; readonly cles: ReadonlyMap<string, Noeud> };
/** Une liste : son élément, et pour une liste lue « selon » une clé, l'élément de chaque valeur de cette clé. */
type Liste = { readonly genre: "liste"; readonly element: Noeud; readonly selon?: Readonly<{ cle: string; cas: ReadonlyMap<string, Objet> }> };
type Noeud = Feuille | Objet | Liste;
type Segment = { cle: string; liste: boolean; si?: { cle: string; valeur: string } };

const NOM = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const SEGMENT = /^([A-Za-z_][A-Za-z0-9_]{0,63})(?:\[(?:([A-Za-z_][A-Za-z0-9_]{0,63})=([A-Za-z0-9_]{1,64}))?\])?$/;
const INTERDITS = new Set(["__proto__", "prototype", "constructor"]);
const APPLICATION = /^[a-z0-9]+(?:_[a-z0-9]+)*$/;
const OUTIL = /^[A-Za-z0-9_]{1,100}$/;
const CHEMINS_MAX = 50;
const SEGMENTS_MAX = 8;
const PLAFOND_MAX = 1000;
const FEUILLE: Feuille = Object.freeze({ genre: "feuille" });

function segments(nom: string, chemin: unknown): Segment[] {
  if (typeof chemin !== "string") throw new CoupeInvalide(`${nom} : chemin invalide`);
  const s = chemin.split(".");
  if (s.length > SEGMENTS_MAX) throw new CoupeInvalide(`${nom} : chemin « ${chemin} » trop long`);
  return s.map((x) => {
    const m = SEGMENT.exec(x);
    if (!m || INTERDITS.has(m[1]) || (m[2] !== undefined && INTERDITS.has(m[2]))) throw new CoupeInvalide(`${nom} : chemin « ${chemin} » invalide`);
    return { cle: m[1], liste: x.endsWith("]"), ...(m[2] !== undefined ? { si: { cle: m[2], valeur: m[3] } } : {}) };
  });
}

/**
 * Les chemins d'un même objet, en un arbre : une clé est une feuille, un objet ou une liste, jamais deux à la fois ; un
 * chemin repris est refusé ; une liste lue selon une clé ne l'est que selon celle-là, et chaque cas y garde aussi les chemins
 * « [] » de cette liste. `listes` compte les listes traversées.
 */
function objetDe(nom: string, chemins: Segment[][], listes: { n: number }): Objet {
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
    for (const valeur of new Set(conditions.map((c) => c[0].si!.valeur)))
      cas.set(valeur, objetDe(nom, [...simples, ...conditions.filter((c) => c[0].si!.valeur === valeur).map((c) => c.slice(1))], listes));
    cles.set(cle, { genre: "liste", element, selon: { cle: selon, cas } });
  }
  return { genre: "objet", cles };
}

/**
 * Une coupe, vérifiée et lue : son application et son outil de la bonne forme, de 1 à CHEMINS_MAX chemins, un plafond
 * entier de 1 à PLAFOND_MAX si et seulement si un chemin traverse une liste, une clé exigée au moins, chacune une clé de la
 * racine que la coupe garde.
 */
export function lireCoupe(nom: string, d: CoupeReponseDef): { racine: Objet; plafond: number } {
  if (!d || typeof d !== "object" || !APPLICATION.test(String(d.application)) || !OUTIL.test(String(d.outil))) throw new CoupeInvalide(`${nom} : outil invalide`);
  if (!Array.isArray(d.chemins) || !d.chemins.length || d.chemins.length > CHEMINS_MAX) throw new CoupeInvalide(`${nom} : chemins invalides`);
  const listes = { n: 0 };
  const racine = objetDe(nom, d.chemins.map((c) => segments(nom, c)), listes);
  if (listes.n ? !(Number.isInteger(d.plafond) && d.plafond! >= 1 && d.plafond! <= PLAFOND_MAX) : d.plafond !== undefined) throw new CoupeInvalide(`${nom} : plafond invalide`);
  if (!Array.isArray(d.exiges) || !d.exiges.length || d.exiges.some((k) => typeof k !== "string" || !NOM.test(k) || !racine.cles.has(k)) || new Set(d.exiges).size !== d.exiges.length)
    throw new CoupeInvalide(`${nom} : clés exigées invalides`);
  return { racine, plafond: d.plafond ?? 0 };
}

/** Les coupes livrées, lues au chargement : une coupe invalide empêche le clone et le relais de démarrer. */
const LUES: ReadonlyMap<string, { racine: Objet; plafond: number }> = new Map(
  Object.entries(COUPES_REPONSE as Readonly<Record<string, CoupeReponseDef>>).map(([n, d]): [string, { racine: Objet; plafond: number }] => [n, lireCoupe(n, d)]),
);

// ---------- La coupe d'une réponse ----------

const HORS_FORME = Symbol("hors forme");
const simple = (v: unknown) => v === null || typeof v === "string" || typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v));
const objet = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** La valeur gardée d'après un nœud, dans des objets sans prototype ; HORS_FORME levé sur une forme inattendue. */
function garder(v: unknown, n: Noeud, plafond: number): unknown {
  if (n.genre === "feuille") {
    if (!simple(v)) throw HORS_FORME;
    return v;
  }
  if (v === null) return null;
  if (n.genre === "objet") {
    if (!objet(v)) throw HORS_FORME;
    const o = Object.create(null) as Record<string, unknown>;
    for (const [k, enfant] of n.cles) if (Object.hasOwn(v, k)) o[k] = garder(v[k], enfant, plafond);
    return o;
  }
  if (!Array.isArray(v) || v.length > plafond) throw HORS_FORME;
  return v.map((x) => {
    const choix = n.selon && objet(x) && Object.hasOwn(x, n.selon.cle) ? x[n.selon.cle] : undefined;
    const cas = typeof choix === "string" ? n.selon!.cas.get(choix) : undefined;
    return garder(x, cas ?? n.element, plafond);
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
    v = garder(data, c.racine, c.plafond) as Record<string, unknown>;
  } catch (x) {
    if (x === HORS_FORME) return null;
    throw x;
  }
  const d = (COUPES_REPONSE as Readonly<Record<string, CoupeReponseDef>>)[nom];
  return d.exiges.every((k) => Object.hasOwn(v, k) && v[k] !== null) ? v : null;
}

// ---------- Ce qu'une réponse donne à lire ----------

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

/**
 * Ce qu'une réponse JSON donne à lire, en un seul parcours, à PROFONDEUR_REPONSE au plus. `riches` : dans chaque liste, les
 * morceaux de texte riche de ses objets (morceauDe) collés dans l'ordre, comme le modèle les lit, et ses messages (corpsDe)
 * chacun sur sa ligne ; `morceaux` : chaque morceau ;
 * `autres` : chaque autre chaîne ; `libelles` : dans un même objet, chaque chaîne hors d'un corps de texte (CORPS) qui finit
 * comme un libellé (FIN_DE_LIBELLE), et la chaîne qui la suit. Les clés, les nombres et les booléens n'y sont pas.
 */
function lire(v: unknown) {
  const riches: string[] = [];
  const morceaux: string[] = [];
  const autres: string[] = [];
  const libelles: [string, string][] = [];
  const profondeur = (p: number) => {
    if (p >= PROFONDEUR_REPONSE) throw new Error("incertain : réponse trop profonde");
  };
  const valeur = (x: unknown, p: number): void => {
    if (typeof x === "string") autres.push(x);
    else if (Array.isArray(x)) liste(x, p);
    else if (objet(x)) champs(x, p);
  };
  const liste = (x: unknown[], p: number) => {
    profondeur(p);
    const joints: { texte: string; ou: string }[] = [];
    const messages: string[] = [];
    for (const e of x) {
      const m = objet(e) ? morceauDe(e) : undefined;
      if (!m) {
        const c = objet(e) ? corpsDe(e) : undefined;
        if (c !== undefined) messages.push(c);
        valeur(e, p + 1);
      } else {
        joints.push({ texte: m.texte, ou: m.sous ? `${m.cle}.${m.sous}` : m.cle });
        morceaux.push(m.texte);
        champs(e as Record<string, unknown>, p + 1, m.cle, m.sous);
      }
    }
    // Les messages d'un fil, chacun sur sa ligne, comme un lecteur les lit à la suite.
    if (messages.length > 1) riches.push(messages.join("\n"));
    if (!joints.length) return;
    riches.push(joints.map((j) => j.texte).join(""));
    // Une liste qui mêle plusieurs sortes de morceaux : chaque sorte jointe aussi à part, les « plain_text » comme en W10.
    const ous = new Set(joints.map((j) => j.ou));
    if (ous.size > 1) for (const ou of ous) riches.push(joints.filter((j) => j.ou === ou).map((j) => j.texte).join(""));
  };
  /** Les valeurs d'un objet, sauf le morceau déjà lu (à `sauf`, ou à `sauf`.`sous`) ; chaque libellé et la chaîne qui le suit. */
  const champs = (o: Record<string, unknown>, p: number, sauf?: string, sous?: string): void => {
    profondeur(p);
    let avant: string | undefined;
    for (const [k, w] of Object.entries(o)) {
      if (typeof w === "string") {
        if (avant !== undefined && FIN_DE_LIBELLE.test(avant)) libelles.push([avant, w]);
        avant = CORPS.has(k) ? undefined : w;
        if (k !== sauf) autres.push(w);
      } else if (k === sauf && sous !== undefined && objet(w)) champs(w, p + 1, sous);
      else valeur(w, p + 1);
    }
  };
  valeur(v, 0);
  return { riches, morceaux, autres, libelles };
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
 */
export function textesLus(v: unknown): string[] {
  return textesDe(lire(v));
}

/**
 * Ce qu'une réponse JSON donne à lire au relais (relevé du 11.12.2026, choix de Julien ; contientSecretLu, commun/secrets.ts) :
 * ses textes lus (textesLus), puis chaque morceau de texte riche seul, d'un seul parcours ; et, dans chaque objet, chaque
 * chaîne qui finit comme un libellé avec la chaîne qui la suit.
 */
export function lectureReponse(v: unknown): { textes: string[]; libelles: [string, string][] } {
  const l = lire(v);
  return { textes: [...textesDe(l), ...l.morceaux], libelles: l.libelles };
}
