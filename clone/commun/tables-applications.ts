// Les fichiers des applications (lot S2a du plan 29, docs/clone-agent/29-plan-80-workflows.md, « Un fichier par
// application ») : ce qui est déclaratif pour une application, écrit et relu par MEGGA dans
// atelier/gabarits/catalogue/_applications/<application>.json, livré avec le code. Chaque fichier porte la part de son
// application dans les tables d'avant S2a (ses textes libres, ses lectures déclarées, ses coupes de réponse, ses écritures
// contrôlées…), chacune dans sa section ; jamais une expression régulière, jamais une fonction. Un fichier invalide empêche
// le clone, le relais et le Worker d'applications de démarrer, jamais en silence.
//
// Ce module n'importe que les fichiers JSON : il lit chacun, sur le modèle de lireGeste (commun/gestes.ts), clés exactes à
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
  }>;
  /**
   * Les conversions des montants en micros d'une lecture (S2c, CONVERSIONS_MICROS), par nom : la conversion choisie par son nom
   * (commun/gestes.ts, COMPORTEMENTS_MICROS), l'outil, la liste des lignes, les chemins des montants et la réponse vide reconnue.
   */
  conversions_micros?: Readonly<Record<string, Readonly<{ comportement: string; outil: string; lignes: string; chemins: readonly Liste[]; vide: Liste; vide_avec: string }>>>;
  depassements?: Readonly<Record<string, Readonly<{ conversion: string; depense: Liste; budget: Liste; fuseau: Readonly<{ requete: string; chemin: Liste }>; plafond: number }>>>;
  coupes_dites?: Readonly<Record<string, Readonly<{ conversion: string; plafond: number }>>>;
  coupes?: Readonly<Record<string, Readonly<{ outil: string; cle?: true; chemins: Liste; plafond?: number; exiges: Liste }>>>;
  champs_fermes?: ParOutil<Readonly<Record<string, FormeNommee>>>;
  ecritures_controlees?: ParOutil<Readonly<Record<string, string>>>;
  jours?: ParOutil<Liste>;
  modifications?: Liste;
  lus_controles?: ParOutil<Liste>;
  requis?: ParOutil<Liste>;
  poses?: ParOutil<Readonly<Record<string, Scalaire>>>;
  adresses_destinataires?: ParOutil<Liste>;
  sens?: Readonly<Record<string, string>>;
}>;

/** Les sections d'un fichier, dans l'ordre où elles s'écrivent. */
export const SECTIONS = Object.freeze([
  "identifiants", "identites", "textes_libres", "etiquettes_lues", "lectures_declarees", "lectures_declarees_cle", "cles_refusees", "liens_exiges", "commentaires_controles",
  "filtres", "cellules", "conversions_micros", "depassements", "coupes_dites", "coupes", "champs_fermes", "ecritures_controlees", "jours", "modifications", "lus_controles", "requis", "poses", "adresses_destinataires", "sens",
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
const BORNES = { nom: 64, liste: 100, texte: 300, chemin: 5, section: 50 };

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
  const s = "identifiants";
  const genre = objet(x) ? x.genre : undefined;
  if (genre === "uuid") {
    l.objet(x, s, c, ["genre"]);
    return Object.freeze({ genre });
  }
  if (genre === "nommee") {
    const d = l.objet(x, s, c, ["genre", "nom"]);
    return Object.freeze({ genre, nom: l.nom(d.nom, NOM, s, [...c, "nom"]) });
  }
  if (genre !== "signes") return l.refus(s, objet(x) ? [...c, "genre"] : c, objet(x) ? `genre inconnu « ${String(genre)} »` : "objet attendu");
  const d = l.objet(x, s, c, ["genre", "alphabet", "longueur"], ["signes", "prefixes", "debut", "refuses"]);
  const longueur = d.longueur;
  if (!Array.isArray(longueur) || longueur.length !== 2) l.refus(s, [...c, "longueur"], "deux bornes attendues");
  const [min, max] = (longueur as unknown[]).map((n, i) => l.entier(n, s, [...c, "longueur", String(i)], 1, BORNES_IDENTIFIANT.longueur));
  /** Une liste de 1 à `n` chaînes, sans doublon, chacune à sa forme. */
  const chaines = (v: unknown, k: string, re: RegExp, n: number): Liste => {
    if (!Array.isArray(v) || !v.length || v.length > n) return l.refus(s, [...c, k], "liste invalide");
    return l.liste(v, s, [...c, k], re);
  };
  const refuses = (v: unknown): Liste => {
    if (!Array.isArray(v) || !v.length || v.length > BORNES_IDENTIFIANT.refuses) return l.refus(s, [...c, "refuses"], "liste invalide");
    v.forEach((r, i) => {
      if (typeof r !== "string" || !r.length || r.length > BORNES_IDENTIFIANT.longueur) l.refus(s, [...c, "refuses", String(i)], "valeur invalide");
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
  });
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
    const d = l.objet(v, s, [], ["outil", "chemin", "liste", "ligne", "formes", "colonne"], ["lecture"]);
    const lecture = d.lecture === undefined ? undefined : l.objet(d.lecture, s, ["lecture"], ["outil", "coupe", "constantes"]);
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
    });
  });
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
      const d = l.objet(x, s, c, ["outil", "chemins", "exiges"], ["cle", "plafond"]);
      if (d.cle !== undefined && d.cle !== true) l.refus(s, [...c, "cle"], "voie invalide");
      return Object.freeze({
        outil: l.nom(d.outil, OUTIL, s, [...c, "outil"]),
        ...(d.cle === true ? { cle: true as const } : {}),
        chemins: l.chemins(d.chemins, s, [...c, "chemins"]),
        ...(d.plafond !== undefined ? { plafond: l.entier(d.plafond, s, [...c, "plafond"], 1, 1000) } : {}),
        exiges: l.liste(d.exiges, s, [...c, "exiges"], CHAMP),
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
  return Object.freeze(o) as FichierApplication;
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
