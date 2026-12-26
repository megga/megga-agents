// Les noms vus (sous-lot 26.6 du plan 26, choix de Julien du 08.12.2026) : la file « À valider » montre des noms, jamais
// des codes. Un appel tiers proposé garde ses arguments exacts (c'est ce qui partira) ; à côté, pour un argument dont la
// valeur est un identifiant que la même tâche a lu dans le même service, le nom lu avec lui.
//
// Un programme relève les paires, jamais un modèle : dans le JSON rendu par une lecture tierce faite dans la tâche, un objet
// qui porte une clé d'identifiant et une clé de nom en donne une. Les paires restent dans la tâche (sa boucle, l'état figé
// d'une reprise ou d'un workflow, chiffrés avec eux) ; seules celles qu'une proposition nomme sont gardées avec elle,
// chiffrées, jusqu'à ce qu'elle soit close. Elles ne vont jamais au modèle ni dans les consignes, et ne décident rien : ni le
// sas, ni le genre, ni le plancher ne les lisent.
//
// Un nom montré doit être sûr pour le titulaire qui valide ; dans le doute, aucun nom (relecture du 08.12.2026) :
// - seul un résultat qui se lit en entier comme un JSON donne des paires : rien d'un texte libre, où un tiers glisserait
//   la sienne ;
// - une paire porte la sorte de l'objet (un pipeline, un contact), tirée de sa clé parente ou du nom de l'outil qui l'a lu ;
//   un argument n'est nommé que par une paire de la sorte que dit sa clé d'identifiant (« pipeline_id » : un pipeline) ;
// - un identifiant lu avec deux noms, ou un nom porté par deux identifiants de la même sorte, n'en donne aucun ;
// - jamais un nom qui a la forme d'une adresse e-mail, d'un lien ou d'un numéro de téléphone.

import { enForme } from "../../commun/formes-unicode";
import { texteDuResultat, texteVu } from "./tiers";

/** Une paire vue : la sorte de l'objet, son identifiant, son nom (null : il n'en a aucun de sûr). */
export type Vu = [sorte: string, id: string, nom: string | null];

/** Par service, les paires vues, distinctes, dans l'ordre où elles ont été lues. */
export type NomsVus = Map<string, Vu[]>;

/** Les mêmes, tels qu'une reprise ou un workflow les fige (EtatBoucle.vus, workflows.Etat.vus) : par service, les paires. */
export type NomsFiges = [string, Vu[]][];

/** Les noms d'un aperçu, par argument : un nom, ou pour un tableau, un nom par élément (null : aucun). */
export type Noms = Record<string, string | (string | null)[]>;

export const BORNES_NOMS = {
  /** Signes d'un nom, au plus. */
  nom: 60,
  /** Signes d'un identifiant, au plus. */
  id: 100,
  /** Signes d'une sorte, au plus. */
  sorte: 60,
  /** Paires par service et par tâche. */
  parService: 200,
  /** Services par tâche. */
  services: 20,
  /** Profondeur parcourue dans un résultat. */
  profondeur: 8,
  /** Objets parcourus dans un résultat. */
  objets: 2000,
  /** Éléments d'un tableau d'arguments. */
  elements: 200,
};

/** Une clé d'identifiant : « id », « ids », ou finie par « _id », « Id » (« pipeline_id », « pipelineId »), ou « idList ». */
const cleId = (k: string) => /^ids?$|_ids?$|[a-z0-9]Ids?$|^id[A-Z]/.test(k);

/** Le radical d'une clé d'identifiant, sans « _id », « Id », « _ids », « Ids » (« pipeline_ids » : « pipeline ») ; sinon null. */
const radical = (k: string) => /^(.+?)(?:_ids?|Ids?)$/.exec(k)?.[1] ?? null;

/** Les clés de nom, dans l'ordre où elles comptent. */
const CLES_NOM = ["name", "title", "label", "display_name", "displayName", "full_name", "fullName", "subject", "nom", "titre"];

/**
 * Un mot ramené à sa sorte : en minuscules, sans accent ni séparateur, au singulier (« pipelines », « pipeline » et
 * « Pipeline » donnent la même ; « categories » et « category » aussi). Le même calcul des deux côtés : une sorte se
 * compare toujours à une sorte. Un pluriel qu'il ne sait pas ramener ne rencontre rien, et ne donne alors aucun nom.
 */
export function sorte(mot: string): string | null {
  let s = enForme(mot, "NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .slice(0, BORNES_NOMS.sorte);
  if (s.endsWith("ies")) s = `${s.slice(0, -3)}y`;
  else if (s.endsWith("es") && !s.endsWith("ues")) s = s.slice(0, -2);
  else if (s.endsWith("s") && !s.endsWith("ss") && !s.endsWith("us")) s = s.slice(0, -1);
  if (s.length > 2 && s.endsWith("e")) s = s.slice(0, -1);
  if (s.endsWith("i")) s = `${s.slice(0, -1)}y`;
  return s.length >= 2 ? s : null;
}

/** Les clés qui enveloppent sans dire de quoi (« data », « results ») : l'objet prend la sorte de la clé au-dessus. */
const GENERIQUES = new Set(
  [
    "data", "results", "result", "items", "records", "values", "list", "entries", "objects", "response", "body", "rows",
    "nodes", "edges", "payload", "content", "hits", "matches", "output", "page", "collection", "elements", "attributes",
    "properties", "fields", "donnees", "resultats", "liste", "valeurs",
  ].map((m) => sorte(m)),
);

/**
 * Les mots d'un nom d'outil qui ne disent pas la sorte (« get_pipeline_by_id », un outil nommé « search ») : passés, de la
 * fin vers le début.
 */
const MOTS_VIDES = new Set([
  "id", "ids", "by", "all", "details", "detail", "info", "paged", "paginated", "batch", "bulk", "from", "for", "of", "with", "in",
  "to", "and", "or", "et", "ou", "par", "du", "de", "des", "la", "le", "les", "un", "une",
  "get", "fetch", "search", "find", "read", "retrieve", "query", "lookup", "view", "show", "describe", "lire", "lister", "chercher",
  "trouver", "obtenir", "voir", "afficher", "consulter",
]);

/**
 * La sorte que dit le nom d'un outil : son dernier mot qui en dit une (« list_pipelines », « HUBSPOT_UPDATE_DEAL »,
 * « t_essai__creer_affaire »), après le préfixe du service ; null si aucun. Pour un outil tiers, les appelants passent son
 * nom chez le serveur (OutilGarde.nom, tiers.nomBrut) : un nom pour le modèle coupé (W7, nomTiers) finit par une empreinte
 * et perd des mots.
 */
export function sorteDeLOutil(outil: string): string | null {
  const nom = outil.includes("__") ? outil.slice(outil.lastIndexOf("__") + 2) : outil;
  const mots = nom
    .slice(0, 200)
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .split(/[^A-Za-z0-9À-ɏ]+/)
    .filter(Boolean)
    .map((m) => m.toLowerCase());
  for (let i = mots.length - 1; i >= 0; i--) {
    if (MOTS_VIDES.has(mots[i]) || /^v\d+$/.test(mots[i])) continue;
    const s = sorte(mots[i]);
    if (s && !GENERIQUES.has(s)) return s;
  }
  return null;
}

/** Une valeur d'identifiant : un texte court, ou un nombre fini, en texte ; null pour tout le reste. */
function valeurId(v: unknown): string | null {
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : null;
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t && t.length <= BORNES_NOMS.id ? t : null;
}

/**
 * Un nom qui a la forme d'une adresse e-mail, d'un lien (« schéma:// », « www. ») ou d'un numéro de téléphone (neuf
 * chiffres de suite au moins, ou six après un « + ») : jamais montré, il ferait croire au titulaire qu'une adresse part.
 * Des motifs sans quantificateur imbriqué ambigu, sur un texte de 60 signes au plus.
 */
const formeDeContact = (n: string) =>
  /[^\s@]@[^\s@]+\.[^\s@]/.test(n) || /[a-z][a-z0-9+.-]*:\/\//i.test(n) || /www\./i.test(n) || /\+\s?\d(?:[\s().-]?\d){5}/.test(n) || /\d(?:[\s().-]?\d){8}/.test(n);

/**
 * La paire d'un objet de cette sorte : son identifiant (« id », sinon sa seule clé d'identifiant, à condition que son radical
 * soit la même sorte : « pipelineId » dans un pipeline) et son nom, nettoyé et borné.
 */
function paire(o: Record<string, unknown>, s: string): [string, string] | null {
  const ids =
    "id" in o
      ? [valeurId(o.id)]
      : Object.keys(o)
          .filter((k) => cleId(k) && !/s$/.test(k))
          .map((k) => (sorte(radical(k) ?? "") === s ? valeurId(o[k]) : null));
  const id = ids.length === 1 ? ids[0] : null;
  if (!id) return null;
  const cle = CLES_NOM.find((k) => typeof o[k] === "string" && (o[k] as string).trim());
  // Le nom tel qu'il sort vers l'écran : sans caractère de contrôle ni invisible, sans le nom du fournisseur, borné.
  const nom = cle ? texteVu(o[cle] as string, BORNES_NOMS.nom) : "";
  return nom && !formeDeContact(nom) ? [id, nom] : null;
}

/** Le JSON d'un texte rendu, lu en entier ; ce qui ne se lit pas en entier (un texte libre, deux blocs mis bout à bout) ne donne rien. */
function json(texte: string): unknown {
  try {
    return JSON.parse(texte);
  } catch {
    return undefined;
  }
}

/**
 * Une paire de plus pour un service, distincte, bornée. La borne atteinte, une paire nouvelle n'entre pas, mais celles
 * qu'elle contredit (le même identifiant, ou le même nom, de la même sorte) perdent leur nom : rien de ce qui est écarté ne
 * laisse un nom douteux derrière lui.
 */
function noter(vus: NomsVus, service: string, v: Vu): void {
  let l = vus.get(service);
  if (!l) {
    if (vus.size >= BORNES_NOMS.services) return;
    l = [];
    vus.set(service, l);
  }
  if (l.some((x) => x[0] === v[0] && x[1] === v[1] && x[2] === v[2])) return;
  if (l.length < BORNES_NOMS.parService) {
    l.push(v);
    return;
  }
  for (const x of l) if (x[0] === v[0] && (x[1] === v[1] || (v[2] !== null && x[2] === v[2]))) x[2] = null;
}

/**
 * Relever les paires d'un résultat de lecture tierce rendu au modèle (moteur.ts, la lecture faite dans la tâche) ; `outil`,
 * l'outil qui a lu, dont le nom donne la sorte d'un objet qu'aucune clé ne dit.
 */
export function relever(vus: NomsVus, service: string, outil: string, contenu: string): void {
  const texte = texteDuResultat(contenu);
  if (!texte) return;
  const racine = json(texte);
  if (!racine || typeof racine !== "object") return;
  const parDefaut = sorteDeLOutil(outil);
  // En largeur, dans l'ordre du texte : la file ne garde que des objets, chacun avec la sorte que dit sa clé parente la plus
  // proche qui n'est pas une enveloppe (null : aucune encore), et s'arrête à la borne.
  const file: [object, number, string | null][] = [[racine, 0, null]];
  for (let i = 0; i < file.length && i < BORNES_NOMS.objets; i++) {
    const [v, p, s] = file[i];
    if (p > BORNES_NOMS.profondeur) continue;
    if (!Array.isArray(v)) {
      const so = s ?? parDefaut;
      const x = so ? paire(v as Record<string, unknown>, so) : null;
      if (x) noter(vus, service, [so!, x[0], x[1]]);
    }
    const enfants: [unknown, string | null][] = Array.isArray(v)
      ? v.map((e) => [e, s])
      : Object.entries(v).map(([k, e]) => {
          const sk = sorte(k);
          return [e, sk && !GENERIQUES.has(sk) ? sk : s];
        });
    for (const [e, se] of enfants) if (e && typeof e === "object" && file.length < BORNES_NOMS.objets) file.push([e, p + 1, se]);
  }
}

/**
 * Le nom sûr d'un identifiant de cette sorte : lu avec un seul nom, et ce nom n'est porté par aucun autre identifiant de la
 * même sorte (un tiers qui partage un dossier homonyme n'en fait nommer aucun).
 */
function nomSur(paires: Vu[], s: string, id: string): string | null {
  let nom: string | null = null;
  for (const [so, i, n] of paires) {
    if (so !== s || i !== id) continue;
    if (n === null || (nom !== null && n !== nom)) return null;
    nom = n;
  }
  if (nom === null) return null;
  for (const [so, i, n] of paires) if (so === s && n === nom && i !== id) return null;
  return nom;
}

/**
 * La sorte qu'un argument désigne : celle du radical de sa clé d'identifiant (« pipeline_id », « pipelineIds ») ; pour
 * « id » ou « ids » seuls, celle que dit le nom de l'outil proposé (« update_pipeline ») ; sinon aucune.
 */
function sorteDeLArgument(cle: string, outil: string): string | null {
  if (!cleId(cle)) return null;
  if (/^ids?$/.test(cle)) return sorteDeLOutil(outil);
  const r = radical(cle);
  return r ? sorte(r) : null;
}

/** Le nom d'une valeur d'argument de cette sorte : un texte ou un nombre, lu comme identifiant. */
function nomDe(paires: Vu[], s: string, v: unknown): string | null {
  const id = valeurId(v);
  return id ? nomSur(paires, s, id) : null;
}

/**
 * Les noms d'arguments à partir des paires d'un service : à plat, ou dans un tableau de premier niveau ; rien si aucun
 * n'est nommé. `outil` : l'outil proposé (son nom donne la sorte d'un argument « id »).
 */
export function nommer(paires: Vu[], args: Record<string, unknown>, outil: string): Noms | undefined {
  const noms: Noms = {};
  for (const [k, v] of Object.entries(args)) {
    const s = sorteDeLArgument(k, outil);
    if (!s) continue;
    if (Array.isArray(v)) {
      if (v.length > BORNES_NOMS.elements) continue;
      const l = v.map((x) => nomDe(paires, s, x));
      if (l.some((x) => x !== null)) noms[k] = l;
    } else {
      const n = nomDe(paires, s, v);
      if (n) noms[k] = n;
    }
  }
  return Object.keys(noms).length ? noms : undefined;
}

/**
 * Les paires du service qu'une proposition nomme vraiment, à garder avec elle : seulement celles de ses arguments, sûres.
 * Relues seules (validation.ts), elles nomment les mêmes arguments.
 */
export function pairesPour(vus: NomsVus, service: string, args: Record<string, unknown>, outil: string): Vu[] {
  const l = vus.get(service);
  if (!l) return [];
  const gardees = new Map<string, Vu>();
  for (const [k, v] of Object.entries(args)) {
    const s = sorteDeLArgument(k, outil);
    if (!s || (Array.isArray(v) && v.length > BORNES_NOMS.elements)) continue;
    for (const x of Array.isArray(v) ? v : [v]) {
      const id = valeurId(x);
      const n = id ? nomSur(l, s, id) : null;
      if (n) gardees.set(JSON.stringify([s, id]), [s, id!, n]);
    }
  }
  return [...gardees.values()];
}

/** Une paire relue d'un état figé ou d'une proposition : seulement ce qui a sa forme, dans ses bornes. */
const estVu = (p: unknown): p is Vu =>
  Array.isArray(p) &&
  p.length === 3 &&
  typeof p[0] === "string" &&
  sorte(p[0]) !== null &&
  p[0].length <= BORNES_NOMS.sorte &&
  valeurId(p[1]) === p[1] &&
  (p[2] === null || (typeof p[2] === "string" && p[2].length > 0 && p[2].length <= BORNES_NOMS.nom && !formeDeContact(p[2])));

/** Les paires gardées avec une proposition, relues (validation.ts) ; aucune pour ce qui n'a pas leur forme. */
export const pairesRelues = (x: unknown): Vu[] => (Array.isArray(x) ? x.filter(estVu).slice(0, BORNES_NOMS.parService) : []);

/** Les paires figées par une reprise ou un workflow, relues : seulement ce qui a leur forme, dans leurs bornes. */
export function depuisEtat(x: unknown): NomsVus {
  const vus: NomsVus = new Map();
  if (!Array.isArray(x)) return vus;
  for (const s of x) {
    if (!Array.isArray(s) || typeof s[0] !== "string" || !Array.isArray(s[1])) continue;
    for (const p of s[1] as unknown[]) if (estVu(p)) noter(vus, s[0], [p[0], p[1], p[2]]);
  }
  return vus;
}

/** Les paires d'une tâche, telles qu'une reprise ou un workflow les fige. */
export const versEtat = (vus: NomsVus): NomsFiges => [...vus].map(([s, l]) => [s, l.map((v) => [...v] as Vu)]);
