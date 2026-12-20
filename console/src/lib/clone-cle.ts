// Les applications à clé (sous-lot 26.8, toile Main et Applications, cx-fen) : les champs que la fenêtre demande, tels que le
// clone les décrit (GET /outils), leur nom à l'écran, leur forme vérifiée avant l'envoi, et le genre d'un refus du clone.
// Le clone reste juge (clone/commun/applications.ts, cleValide et adresseSure) : ce contrôle évite seulement un aller-retour
// pour une faute de frappe. Un module pur, lu par les routes comme par la fenêtre.

import { batirForme, type DeclarationForme } from "./clone-formes";
import { TC } from "./textes-clone";

/**
 * Un champ de la clé : son nom chez l'intégration, masqué ou non, sa sorte, et sa valeur de départ (jamais pour un secret).
 * espaces : un identifiant qui admet des espaces intérieures (celui de WordPress, « Jean Dupont »). forme : la déclaration de
 * sa forme rendue par le clone (lot S2e), du JSON dont champValide bâtit l'expression (clone-formes.ts) ; sans elle, un champ
 * secret suit la forme commune.
 */
export type ChampCle = { nom: string; secret: boolean; sorte?: "adresse" | "identifiant"; sansEspaces?: true; espaces?: true; defaut?: string; forme?: DeclarationForme };

/** Les applications qui passent par leur page d'accord (WordPress, WooCommerce) : la fenêtre ne demande que l'adresse. */
export const APPLICATIONS_ACCORD: readonly string[] = ["wordpress", "woocommerce"];

/** Le nom court d'une application à clé, tiré de son serveur (« k-wordpress ») ; null pour tout autre serveur. */
export function applicationDe(id: string): string | null {
  const a = id.startsWith("k-") ? id.slice(2) : "";
  return /^[a-z0-9_]{1,40}$/.test(a) ? a : null;
}

const NOM_CHAMP = /^[A-Za-z0-9_]{1,40}$/;

/** Les champs d'un serveur rendus par le clone, bien formés ; l'ancienne forme (des noms seuls) se lit comme des secrets. */
export function champsVus(v: unknown): ChampCle[] | undefined {
  if (!Array.isArray(v) || !v.length) return undefined;
  const l: ChampCle[] = [];
  for (const x of v.slice(0, 10)) {
    if (typeof x === "string") {
      if (NOM_CHAMP.test(x)) l.push({ nom: x, secret: true });
      continue;
    }
    const c = (x ?? {}) as Record<string, unknown>;
    if (typeof c.nom !== "string" || !NOM_CHAMP.test(c.nom) || l.some((y) => y.nom === c.nom)) continue;
    const sorte = c.sorte === "adresse" || c.sorte === "identifiant" ? c.sorte : undefined;
    // Un champ secret n'est jamais prérempli ; une adresse ou un identifiant peut l'être.
    const secret = c.secret !== false;
    const defaut = !secret && typeof c.defaut === "string" && c.defaut.length <= 300 ? c.defaut : undefined;
    l.push({
      nom: c.nom,
      secret: sorte ? false : secret,
      ...(sorte ? { sorte } : {}),
      ...(c.sansEspaces === true ? { sansEspaces: true as const } : {}),
      // Les espaces intérieures, pour un identifiant seulement.
      ...(c.espaces === true && sorte === "identifiant" ? { espaces: true as const } : {}),
      ...(defaut ? { defaut } : {}),
      // La forme d'une clé seulement : une adresse et un identifiant ont leur règle à eux.
      ...(!sorte && declarationLue(c.forme) ? { forme: declarationLue(c.forme) } : {}),
    });
  }
  return l.length ? l : undefined;
}

const refus = (motif: string): never => {
  throw new Error(motif);
};
const objet = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const NOM_CLASSE = /^[a-z0-9]+(?:_[a-z0-9]+)*$/;
const entier = (v: unknown, max: number) => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= max;
const paire = (v: unknown, max: number) => Array.isArray(v) && v.length === 2 && entier(v[0], max) && entier(v[1], max);
const chaines = (v: unknown, n: number, re: RegExp) =>
  Array.isArray(v) && v.length >= 1 && v.length <= n && v.every((x) => typeof x === "string" && re.test(x)) && new Set(v).size === v.length;
const clesExactes = (v: Record<string, unknown>, requises: readonly string[], facultatives: readonly string[]) =>
  requises.every((k) => Object.hasOwn(v, k)) && Object.keys(v).every((k) => requises.includes(k) || facultatives.includes(k));

/**
 * La déclaration d'une forme de clé rendue par le clone, contrôlée comme le clone la lit (clone/commun/tables-applications.ts,
 * la section « cle ») : clés exactes de son genre, types et bornes (2 000 signes, 8 morceaux), puis bâtie par la copie du
 * constructeur ; undefined si elle ne passe pas. Rendue telle quelle, en JSON.
 */
function declarationLue(v: unknown): DeclarationForme | undefined {
  if (!objet(v)) return undefined;
  let bonne = false;
  if (v.genre === "uuid")
    bonne = clesExactes(v, ["genre"], ["tirets", "suffixes"]) && (v.tirets === undefined || v.tirets === true) && (v.suffixes === undefined || chaines(v.suffixes, 8, /^[A-Za-z0-9_:.-]{1,16}$/));
  else if (v.genre === "signes") {
    const m = v.morceaux;
    bonne =
      clesExactes(v, ["genre", "alphabet", "longueur"], ["signes", "prefixes", "debut", "refuses", "total", "morceaux"]) &&
      chaines(v.alphabet, 100, NOM_CLASSE) &&
      paire(v.longueur, 2000) &&
      (v.signes === undefined || chaines(v.signes, 100, /^[!-~]$/)) &&
      (v.prefixes === undefined || chaines(v.prefixes, 8, /^[A-Za-z0-9_-]{1,16}$/)) &&
      (v.debut === undefined || chaines(v.debut, 100, NOM_CLASSE)) &&
      (v.refuses === undefined || chaines(v.refuses, 8, /^[^]{1,2000}$/)) &&
      (v.total === undefined || paire(v.total, 2000)) &&
      (m === undefined || (objet(m) && clesExactes(m, ["separateur", "nombre"], []) && typeof m.separateur === "string" && /^[!-~]$/.test(m.separateur) && paire(m.nombre, 8)));
  }
  if (!bonne) return undefined;
  try {
    batirForme(v as DeclarationForme, true, refus);
    return v as DeclarationForme;
  } catch {
    return undefined;
  }
}

/** Les expressions déjà bâties, par déclaration écrite. */
const BATIES = new Map<string, RegExp | null>();
const expressionDe = (d: DeclarationForme): RegExp | null => {
  const k = JSON.stringify(d);
  if (!BATIES.has(k)) {
    const lue = declarationLue(d);
    BATIES.set(k, lue ? batirForme(lue, true, refus) : null);
  }
  return BATIES.get(k) ?? null;
};

/** Le nom d'un champ à l'écran (dans le champ, et pour les lecteurs d'écran). */
const NOMS: Record<string, Record<string, string>> = {
  invoiceninja: { base_url: TC.champsCle.adresse, access_token: TC.champsCle.jeton },
  odoo: { base_url: TC.champsCle.adresse, database: TC.champsCle.base, username: TC.champsCle.identifiant, api_key: TC.champsCle.cleApi },
  woocommerce: { baseUrl: TC.champsCle.adresseBoutique, consumerKey: TC.champsCle.cleClient, consumerSecret: TC.champsCle.secretClient },
  wordpress: { website_url: TC.champsCle.adresseSite, username: TC.champsCle.identifiant, password: TC.champsCle.motDePasseApplication },
};
export function nomDuChamp(application: string, c: ChampCle): string {
  return NOMS[application]?.[c.nom] ?? (c.sorte === "adresse" ? TC.champsCle.adresse : c.sorte === "identifiant" ? TC.champsCle.identifiant : TC.champsCle.cleApi);
}

/** Une adresse qui s'écrit sans « https:// » (WordPress, WooCommerce) : ajouté avant le contrôle et l'envoi ; http reste refusé. */
export const avecHttps = (v: string) => (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(v) ? v : `https://${v}`);
const sansHttps = (application: string, c: ChampCle) => c.sorte === "adresse" && APPLICATIONS_ACCORD.includes(application);

const SUFFIXES_REFUSES = [
  "localhost", "local", "localdomain", "internal", "intranet", "private", "corp", "lan", "home", "arpa", "test", "example",
  "invalid", "onion", "megga.ai", "megga.dev", "megga.sh", "workers.dev",
];
const HOTE = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/**
 * L'adresse d'un service, la règle du clone (adresseSure) : https, un nom d'hôte public avec un point, jamais une adresse IP,
 * ni port, ni identifiants, ni requête ; rendue sans barre finale, ou null.
 */
export function adresseSure(v: string): string | null {
  if (v.length > 300) return null;
  const m = /^https:\/\/([A-Za-z0-9.-]+)((?:\/[A-Za-z0-9._~-]+)*)\/?$/.exec(v);
  if (!m) return null;
  const hote = m[1].toLowerCase();
  if (!HOTE.test(hote) || hote.split(".").some((e) => e.startsWith("xn--"))) return null;
  if (SUFFIXES_REFUSES.some((s) => hote === s || hote.endsWith(`.${s}`))) return null;
  if (m[2].split("/").some((s) => s === "." || s === "..")) return null;
  return `https://${hote}${m[2]}`;
}

const SURE = /^[A-Za-z0-9_.:-]{1,2000}$/;
const IDENTIFIANT = /^(?=.{1,254}$)[A-Za-z0-9._+-]+(@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+)?$/;
/**
 * Un identifiant qui admet des espaces (ChampCle.espaces, celui de WordPress) : le même, avec des espaces ASCII à l'intérieur
 * de la partie avant « @ », jamais au bord ; ni « : », ni caractère de contrôle ; 254 caractères au plus. La règle du clone.
 */
const IDENTIFIANT_ESPACES = /^(?=.{1,254}$)[A-Za-z0-9._+-]+( +[A-Za-z0-9._+-]+)*(@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+)?$/;
/**
 * La forme d'une clé dont l'éditeur ne publie pas la sienne (celle du clone, FORME_COMMUNE) : de 8 à 500 lettres, chiffres,
 * « _ » ou « - », bâtie par la même copie du constructeur.
 */
const FORME_COMMUNE = batirForme({ genre: "signes", alphabet: ["majuscules", "minuscules", "chiffres"], signes: ["_", "-"], longueur: [8, 500] }, true, refus);

/**
 * La valeur telle qu'elle part au clone : sans espaces au début ni à la fin ; sans aucune espace pour un champ qui le demande
 * (le mot de passe d'application de WordPress, en six groupes de quatre) ; avec « https:// » pour une adresse qui s'en passe.
 */
export function valeurEnvoyee(application: string, c: ChampCle, brute: string): string {
  const v = c.sansEspaces ? brute.trim().replace(/ /g, "") : brute.trim();
  return sansHttps(application, c) && v ? avecHttps(v) : v;
}

/** Un champ bien formé, la règle du clone (cleValide) : l'adresse, l'identifiant, sinon la forme de la clé. */
export function champValide(application: string, c: ChampCle, brute: string): boolean {
  const v = valeurEnvoyee(application, c, brute);
  if (c.sorte === "adresse") return adresseSure(v) !== null;
  if (c.sorte === "identifiant") return (c.espaces ? IDENTIFIANT_ESPACES : IDENTIFIANT).test(v);
  if (!SURE.test(v) || (c.secret && v.length < 8)) return false;
  return ((c.forme && expressionDe(c.forme)) || FORME_COMMUNE).test(v);
}

/**
 * Ce que la fenêtre fait d'un refus du clone : un avis sous les champs (refusee, essais, indispo, refus), les champs qui
 * tremblent (adresse, invalide), le secours de la page d'accord (secours), rien à dire (deja : la ligne relue le montre), ou
 * l'étape de l'adresse reprise sans avis (inconnu : l'état de la page d'accord échu ou déjà pris).
 */
export type GenreRefus = "refusee" | "essais" | "indispo" | "refus" | "secours" | "adresse" | "invalide" | "deja" | "inconnu";
export type AvisCle = "refusee" | "essais" | "indispo" | "refus";
export const AVIS_CLE: readonly AvisCle[] = ["refusee", "essais", "indispo", "refus"];

export function genreDuRefus(statut: number, message: string): GenreRefus {
  if (statut === 429) return "essais";
  if (statut === 409 && /accord indisponible/.test(message)) return "secours";
  if (statut === 400 || statut === 409) {
    if (/refusée par l'application|clé refusée/.test(message)) return "refusee";
    if (/adresse/.test(message)) return "adresse";
    if (/déjà branché/.test(message)) return "deja";
    if (/état inconnu/.test(message)) return "inconnu";
    if (/invalide/.test(message)) return "invalide";
  }
  return "indispo";
}

/** Le texte d'un avis, au nom de l'application. */
export function texteAvis(avis: AvisCle, nom: string): string {
  return avis === "essais" ? TC.avisCle.essais : TC.avisCle[avis](nom);
}

/** Le même site : le même hôte, ou le même avec ou sans « www. ». */
const memeSite = (a: string, b: string) => a === b || a === `www.${b}` || b === `www.${a}`;

/** L'adresse de la page d'accord rendue par le clone, seulement en https et sur le site donné (une adresse sûre) ; sinon null. */
export function pageAccordAdmise(u: unknown, adresse: string): URL | null {
  if (typeof u !== "string" || u.length > 4000) return null;
  try {
    const x = new URL(u);
    return x.protocol === "https:" && !x.username && !x.password && !x.port && memeSite(x.hostname, new URL(adresse).hostname) ? x : null;
  } catch {
    return null;
  }
}

/** L'état d'une page d'accord, tel que le clone le tire : à usage unique, 10 minutes. */
export const ETAT_ACCORD = /^[A-Za-z0-9_-]{16,200}$/;

/**
 * L'avis laissé par la page de retour d'une page d'accord (sessionStorage, rien de la clé) : la fenêtre de cette application
 * se rouvre avec lui, dans la conversation ou les Réglages ; sans avis (null), elle reprend à l'étape de l'adresse.
 */
export const AVIS_RETOUR = "clone-cle-avis";
export type AvisRetour = { service: string; avis: AvisCle | null };

/**
 * L'avis d'un retour de page d'accord pour cette application : celui que la page de retour a gardé, lu seulement s'il est à
 * ce service, et toujours effacé à la lecture ; sans lui, ce que dit l'adresse (refuse : refus ; erreur : indispo). null :
 * rien à rouvrir (pas de retour), et rien n'est lu.
 */
export function lireAvisRetour(
  stockage: Pick<Storage, "getItem" | "removeItem"> | null,
  service: string,
  retour: "refuse" | "erreur" | null,
): { avis: AvisCle | null } | null {
  if (!retour || !applicationDe(service)) return null;
  let garde: AvisRetour | null = null;
  try {
    const brut = stockage?.getItem(AVIS_RETOUR) ?? null;
    stockage?.removeItem(AVIS_RETOUR);
    const v = JSON.parse(brut ?? "null") as { service?: unknown; avis?: unknown } | null;
    if (v && typeof v.service === "string" && (v.avis === null || AVIS_CLE.includes(v.avis as AvisCle))) garde = { service: v.service, avis: v.avis as AvisCle | null };
  } catch {
    // illisible : l'adresse seule
  }
  if (garde?.service === service) return { avis: garde.avis };
  return { avis: retour === "refuse" ? "refus" : "indispo" };
}

/**
 * Ce que la page de retour d'une page d'accord envoie à la console, tiré de son adresse. WordPress : site_url, user_login et
 * password, ou success=false (refusé). WooCommerce : success=1 (la clé est arrivée en attente par le rappel ; le titulaire la
 * confirme) ou success=0, avec user_id. L'état est celui que le clone a mis dans l'adresse de retour ; sans lui, null : rien
 * ne part.
 */
export function retourDe(q: URLSearchParams): Record<string, unknown> | null {
  const etat = q.get("etat") ?? "";
  if (!ETAT_ACCORD.test(etat)) return null;
  if (q.has("user_id")) return { application: "woocommerce", etat, ...(q.get("success") === "1" ? { confirme: true } : { refus: true }) };
  const password = q.get("password");
  if (password && q.get("success") !== "false") {
    return { application: "wordpress", etat, site_url: q.get("site_url") ?? "", user_login: q.get("user_login") ?? "", password };
  }
  return { application: "wordpress", etat, refus: true };
}
