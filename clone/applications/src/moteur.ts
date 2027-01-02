// Le moteur d'un Worker d'applications (sous-lot 26.4, docs/clone-agent/27-applications-a-cle.md) : il fait tourner des
// intégrations libres (licence MIT, applications/LICENCES.md) et celles que MEGGA écrit (applications/sources/pipedrive,
// applications/sources/agence), avec la clé que le relais lui passe pour un seul appel. Il ne garde rien : ni la clé, ni ce que l'application rend. Il ne
// connaît aucun titulaire.

import { actionPermise, champsExclusDe, descriptionDe, IDENTIFIANT_OUI, lectureDecrite, listeOuverte, modelePermis, relusDe, type ApplicationCle, type Cle, depotPermis, type DepotFichier, IDENTIFIANT_FICHIER, type IssueDepot } from "../../commun/applications";
import { champRefuse, operationOdoo, sansChampsSecrets, texteSansSecret } from "../../commun/odoo";
import type { OutilTiers, ReponseTiers } from "../../commun/tiers";
import { descriptionControlee, ecritureSure } from "../../commun/ecritures";
import { champsLus, lectureDesChamps, valeursRefusees, type ChampsModele } from "./valeurs";

/** Ce qu'une intégration expose, au plus juste : ses actions et sa connexion. */
interface Prop {
  type: string;
  displayName?: string;
  description?: string;
  required?: boolean;
  options?: { options?: { label?: unknown; value?: unknown }[] };
  properties?: Record<string, Prop>;
}
interface Action {
  name: string;
  displayName?: string;
  description?: string;
  props?: Record<string, Prop>;
  audience?: string;
  classification?: string;
  aiMetadata?: { description?: string };
  run(ctx: unknown): Promise<unknown>;
}
interface Auth {
  type: string;
  validate?: (d: { auth: unknown; server?: unknown }) => Promise<{ valid: boolean; error?: string }>;
}
export interface Integration {
  actions(): Record<string, Action>;
  auth?: Auth | Auth[];
  /**
   * Déposer un fichier chez l'application, avant l'écriture qui le rattache (ApplicationCle.depots) : son identifiant, ou
   * pourquoi elle n'en veut pas. Une erreur porte le statut de la réponse (`status`) ; sans statut, aucune réponse.
   */
  deposer?(d: { auth: Cle; type: string; octets: Uint8Array }): Promise<IssueDepot>;
}

/**
 * Le texte rendu au plus long par le Worker, en octets UTF-8 : un million, comme une réponse d'un serveur MCP (relais/src/mcp.ts,
 * REPONSE_MAX). Le Worker ne coupe jamais : le relais cherche les secrets sur tout le texte, et sur ce qu'il donne à lire s'il
 * est en JSON, ce qu'un JSON coupé ne permet plus ; puis il le coupe à sa borne (relais/src/borne.ts) et le dit (`tronque`).
 * Un texte plus long est refusé, comme une réponse que la sortie trouve trop grande (src/sortie.ts) : tropGrande.
 */
const TEXTE_MAX = 1_000_000;
/** Plus long que TEXTE_MAX en octets UTF-8 (un signe en fait au moins un). */
const tropLong = (t: string) => t.length > TEXTE_MAX || new TextEncoder().encode(t).byteLength > TEXTE_MAX;
/**
 * Une réponse trop grande pour être lue : une lecture, ou une action qui n'est pas faite, le dit au modèle, qui peut la
 * refaire plus étroite ; une écriture faite l'est, son résultat illisible.
 */
const tropGrande = (lue: boolean, faite: boolean): ReponseTiers =>
  lue || !faite ? { texte: "response too large: narrow the request", erreur: true } : { texte: "done (result too large to read)", erreur: false };
/**
 * Le délai d'un appel : une action qui ne répond pas en une minute a pu se faire ; une vérification, 20 secondes. À ce
 * délai, le Worker (src/creer.ts) annule aussi toute requête de l'appel encore en route (src/sortie.ts).
 */
export const DELAI_ACTION = 60_000;
export const DELAI_VERIFICATION = 20_000;
/** Les noms d'action que le sas accepte. */
const NOM = /^[A-Za-z0-9_-]{1,100}$/;
/**
 * Les actions jamais offertes, pour toute application : un appel HTTP libre vers l'application (n'importe quelle méthode,
 * n'importe quel chemin). Chaque application peut en exclure d'autres (ApplicationCle.actionsExclues).
 */
const EXCLUES = new Set(["custom_api_call"]);

/** Exclue pour cette application : partout (EXCLUES), ou dans sa liste fermée (ApplicationCle.actionsExclues). */
const exclue = (a: ApplicationCle, nom: string) => EXCLUES.has(nom) || (a.actionsExclues ?? []).includes(nom);

/**
 * Une vérification de la clé restée sans réponse sur la question posée : levée par notre sonde (src/sondes.ts) pour un
 * statut qui ne dit rien de la clé (un 429 de PandaDoc, toute réponse de WordPress autre que 2xx, 401 ou 403). `verifier`
 * la rend « application : injoignable », jamais un refus.
 */
export class Injoignable extends Error {
  constructor(readonly statut: number) {
    super("vérification sans réponse");
  }
}

/**
 * Une erreur levée avant toute écriture, dont l'intégration écrite ici sait que rien n'est parti (Pipedrive : la recherche
 * d'avant une création a échoué). `executer` la rend comme une erreur ordinaire, jamais incertaine. Seule une instance de
 * cette classe le dit : une pièce tierce qui poserait un champ du même sens sur son erreur reste incertaine. Son statut, s'il
 * y en a un, garde les règles du 401 et du 403.
 */
export class RienEnvoye extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

const texte = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** Le schéma d'un champ, en JSON Schema ; null : un champ que le modèle ne peut pas remplir (une liste lue chez l'éditeur, un fichier). */
function schemaChamp(p: Prop, profondeur = 0): Record<string, unknown> | null {
  const description = texte(p.description || p.displayName, 300);
  const d = description ? { description } : {};
  switch (p.type) {
    case "SHORT_TEXT":
    case "LONG_TEXT":
      return { type: "string", ...d };
    case "DATE_TIME":
      return { type: "string", description: `${description} (ISO 8601 date and time)`.trim() };
    case "NUMBER":
      return { type: "number", ...d };
    case "CHECKBOX":
      return { type: "boolean", ...d };
    case "STATIC_DROPDOWN":
    case "STATIC_MULTI_SELECT_DROPDOWN": {
      const valeurs = (p.options?.options ?? []).map((o) => o.value).filter((v): v is string | number => typeof v === "string" || typeof v === "number");
      const un = valeurs.length ? { type: typeof valeurs[0] === "number" ? "number" : "string", enum: valeurs } : { type: "string" };
      return p.type === "STATIC_DROPDOWN" ? { ...un, ...d } : { type: "array", items: un, ...d };
    }
    // Du JSON : un texte, relu ici avant l'appel. Le sas n'a pas à deviner une forme libre.
    case "JSON":
    case "OBJECT":
      return { type: "string", description: `${description} (JSON text)`.trim() };
    case "ARRAY": {
      if (!p.properties || profondeur > 0) return { type: "array", items: { type: "string" }, ...d };
      const items = schemaObjet(p.properties, profondeur + 1);
      return items ? { type: "array", items, ...d } : null;
    }
    default:
      return null;
  }
}

function schemaObjet(props: Record<string, Prop>, profondeur = 0): Record<string, unknown> | null {
  const properties: Record<string, unknown> = {};
  const required: string[] = [];
  for (const [k, p] of Object.entries(props)) {
    // Un texte d'aide à l'écran : rien à remplir.
    if (p.type === "MARKDOWN") continue;
    const s = schemaChamp(p, profondeur);
    if (!s) {
      // Un champ obligatoire que le modèle ne peut pas remplir : l'action n'est pas offerte.
      if (p.required) return null;
      continue;
    }
    properties[k] = s;
    if (p.required) required.push(k);
  }
  return { type: "object", properties, required, additionalProperties: false };
}

/**
 * Les actions d'une intégration, prêtes pour le sas du clone. Celles faites pour un agent quand l'intégration en a (champs
 * simples, sans liste lue chez l'éditeur) ; sinon toutes celles que le modèle peut remplir. S'y ajoutent les seules actions
 * « both » de la liste fermée de l'application (ApplicationCle.actionsAjoutees), et s'en retirent ses exclues
 * (ApplicationCle.actionsExclues) et, pour une application fermée, les écritures hors de ses listes (actionPermise, W11).
 * Leur classement (lecture, recherche, écriture, destruction) devient les marques que le sas lit, comme celles d'un serveur
 * MCP : jamais une garantie seule (genreTiers, clone/src/titulaire/tiers.ts). La même liste sert à `executer` : le Worker ne
 * fait rien qu'il n'offre. Les champs exclus d'une action (ApplicationCle.champsExclus) sortent de son schéma. Un champ d'une
 * écriture contrôlée (W11) porte notre description (commun/ecritures.ts, descriptionControlee), jamais celle de
 * l'intégration, qui dirait d'y écrire du HTML ; un champ de ApplicationCle.descriptions aussi (le domaine, la méthode et
 * ses arguments d'Odoo, choix de Julien du 13.12.2026), telle quelle : elle tient en cent signes, forme JSON comprise.
 */
export function outils(i: Integration, app: ApplicationCle): OutilTiers[] {
  const toutes = Object.values(i.actions()).filter(
    (a) => NOM.test(a.name) && !exclue(app, a.name) && actionPermise(app, a.name, a.classification === "READ" || a.classification === "SEARCH"),
  );
  const pourAgent = toutes.filter((a) => a.audience === "ai");
  const ajoutees = toutes.filter((a) => a.audience === "both" && (app.actionsAjoutees ?? []).includes(a.name));
  const base = pourAgent.length ? pourAgent : toutes;
  const l: OutilTiers[] = [];
  for (const a of [...base, ...ajoutees.filter((x) => !base.includes(x))]) {
    const props = a.props ?? {};
    // Un champ exclu de l'application n'est jamais offert. Obligatoire, l'action ne l'est pas non plus : son schéma sans lui
    // serait faux.
    const exclus = champsExclusDe(app, a.name);
    if (exclus.some((k) => Object.hasOwn(props, k) && props[k]?.required)) continue;
    const schema = schemaObjet(exclus.length ? Object.fromEntries(Object.entries(props).filter(([k]) => !exclus.includes(k))) : props);
    if (!schema) continue;
    const proprietes = schema.properties as Record<string, Record<string, unknown>>;
    // Une liste lue chez l'éditeur, ouverte par sa déclaration (lot N2, listeOuverte : Brevo, list_ids) : une liste de son
    // type, jamais une autre forme. Toujours facultative ici : requise, schemaObjet n'aurait pas offert l'action.
    for (const [k, p] of Object.entries(props)) {
      const type = p?.type === "MULTI_SELECT_DROPDOWN" && !exclus.includes(k) ? listeOuverte(app, a.name, k) : undefined;
      if (type) proprietes[k] = { type: "array", items: { type }, ...(texte(p.description || p.displayName, 300) ? { description: texte(p.description || p.displayName, 300) } : {}) };
    }
    for (const k of Object.keys(proprietes)) {
      const description = descriptionControlee(app.id, a.name, k) ?? descriptionDe(app, a.name, k);
      if (description) proprietes[k] = { ...proprietes[k], description };
    }
    const c = a.classification;
    // W15 : notre description d'une lecture (lecturesDecrites), jamais d'une écriture.
    const decrite = c === "READ" || c === "SEARCH" ? lectureDecrite(app, a.name) : undefined;
    l.push({
      nom: a.name,
      description: texte(decrite ?? (a.aiMetadata?.description || a.description || a.displayName), 2000),
      schema,
      annotations: { readOnlyHint: c === "READ" || c === "SEARCH", destructiveHint: c === "DESTRUCTIVE" },
    });
  }
  return l.sort((a, b) => (a.nom < b.nom ? -1 : 1));
}

/** La connexion de l'intégration qui prend ce genre de clé. */
function authDe(i: Integration, a: ApplicationCle): Auth | undefined {
  return (Array.isArray(i.auth) ? i.auth : i.auth ? [i.auth] : []).find((x) => x.type === a.genreCle);
}

/** La clé telle qu'une action la lit (context.auth). */
function valeurAuth(a: ApplicationCle, cle: Cle): unknown {
  return a.genreCle === "SECRET_TEXT" ? { type: "SECRET_TEXT", secret_text: cle[a.champs[0].nom] } : { type: "CUSTOM_AUTH", props: { ...cle } };
}

/** La clé telle que la vérification de l'intégration la lit : le secret seul, ou ses champs. */
const valeurVerifiee = (a: ApplicationCle, cle: Cle): unknown => (a.genreCle === "SECRET_TEXT" ? cle[a.champs[0].nom] : { ...cle });

/** Le base64 d'un texte en lettres sûres (cleValide), sans le « = » final : il se retrouve aussi dans la forme complétée. */
const base64 = (t: string) => btoa(t).replace(/=+$/, "");

/**
 * Les formes sous lesquelles la clé peut revenir : chaque valeur secrète telle quelle et encodée pour une adresse (le « : »
 * d'une clé DeepL y devient « %3A ») ; pour une application qui l'envoie en Basic (ApplicationCle.basic), le base64 de
 * « utilisateur:mot de passe » tel que l'intégration le pose (« clé: » sans mot de passe, « clé:X » avec le mot de passe écrit
 * tel quel de Freshservice, lot A3), et encodé pour une adresse. Un
 * champ à choix (le plan DeepL) n'est pas secret, ni masqué.
 */
function formesDeLaCle(cle: Cle, a: ApplicationCle): string[] {
  const l: string[] = [];
  for (const c of a.champs) {
    const v = cle[c.nom];
    if (c.secret && typeof v === "string" && v.length >= 8) l.push(v, encodeURIComponent(v));
  }
  if (a.basic) {
    const u = cle[a.basic.utilisateur] ?? "";
    const mdp = a.basic.motDePasse ? (cle[a.basic.motDePasse] ?? "") : (a.basic.motDePasseLitteral ?? "");
    const b = base64(`${u}:${mdp}`);
    if (b.length >= 8) l.push(b, encodeURIComponent(b));
  }
  return [...new Set(l)];
}

/** Le plus court morceau de la clé masqué : la longueur la plus courte d'un champ secret (cleValide). */
const MORCEAU = 8;

/**
 * Les parties d'une valeur secrète, coupées à « _ . - : » : « rk_live_<secret> » donne « rk », « live » et le secret ; un
 * JWT, son en-tête, son contenu et sa signature. Un morceau masqué est pris dans une seule partie, jamais à cheval : un
 * préfixe public (« rk_live_ ») ne sert pas d'appui pour deviner la suite caractère par caractère, en glissant des essais
 * dans les données du titulaire et en regardant lequel revient masqué. Une partie secrète demande ses MORCEAU caractères
 * d'un coup ; une partie publique (l'en-tête d'un JWT) ne dit rien qu'on ne sache déjà.
 */
const parties = (v: string) => v.split(/[_.:-]/).filter((x) => x.length >= MORCEAU);

/**
 * Aucun morceau de la clé ne revient : ni dans un message d'erreur, ni dans une réponse. D'abord chaque forme entière
 * (formesDeLaCle : telle quelle, encodée, en Basic), cherchée telle quelle, un texte, jamais une expression régulière.
 * Puis tout morceau de MORCEAU caractères pris dans une partie d'une valeur secrète (parties), comme la fin qu'un éditeur
 * recopie dans son erreur : les morceaux qui se touchent ou se chevauchent sont masqués d'un seul bloc. Le texte n'est
 * jamais coupé, ni allongé : chaque bloc masqué a au moins MORCEAU caractères, et « [clé] » six octets.
 */
function sansCle(t: string, cle: Cle, a: ApplicationCle): string {
  const formes = formesDeLaCle(cle, a).sort((x, y) => y.length - x.length);
  let x = t;
  for (const f of formes) x = x.split(f).join("[clé]");
  const morceaux = new Set<string>();
  for (const c of a.champs) {
    const v = cle[c.nom];
    if (!c.secret || typeof v !== "string") continue;
    for (const p of parties(v)) for (let i = 0; i + MORCEAU <= p.length; i++) morceaux.add(p.slice(i, i + MORCEAU));
  }
  if (!morceaux.size) return x;
  const masque = new Uint8Array(x.length);
  for (let i = 0; i + MORCEAU <= x.length; i++) if (morceaux.has(x.slice(i, i + MORCEAU))) masque.fill(1, i, i + MORCEAU);
  let r = "";
  let debut = 0;
  for (let i = 0; i < x.length; ) {
    if (!masque[i]) {
      i++;
      continue;
    }
    r += `${x.slice(debut, i)}[clé]`;
    while (i < x.length && masque[i]) i++;
    debut = i;
  }
  return r + x.slice(debut);
}

/**
 * La clé est-elle acceptée ? Une panne n'est pas un refus : sans réponse, ou une erreur de serveur chez l'éditeur, la
 * vérification lève « application : injoignable ». Brevo, MailerLite et DeepL n'ont pas de vérification : la nôtre
 * (src/sondes.ts) la fait ; elle remplace celle de WooCommerce, PandaDoc et WordPress, et lève Injoignable sur un statut qui
 * ne dit rien de la clé (un 429 de PandaDoc). Limite : Stripe et Notion attrapent eux-mêmes l'erreur de leur
 * vérification et rendent « non valide » (applications/sources/notion/src/lib/auth.ts, non modifié) ; c'est la sortie du
 * Worker (src/creer.ts) qui voit alors la panne.
 */
export async function verifier(i: Integration, a: ApplicationCle, cle: Cle, fin: AbortSignal = AbortSignal.timeout(DELAI_VERIFICATION)): Promise<boolean> {
  const auth = authDe(i, a);
  if (!auth?.validate) throw new Error("application : vérification impossible");
  try {
    return (await avecDelai(auth.validate({ auth: valeurVerifiee(a, cle), server: SERVEUR }), fin)).valid === true;
  } catch (x) {
    if (x instanceof Injoignable) throw new Error("application : injoignable");
    const statut = statutDe(x);
    // Une redirection (3xx) n'est pas un refus de la clé : la sortie ne la suit pas, l'éditeur n'a pas répondu à la question.
    if ((x as Error)?.message === "délai" || (statut === undefined && coupure(x)) || (statut !== undefined && (statut >= 500 || (statut >= 300 && statut < 400)))) throw new Error("application : injoignable");
    return false;
  }
}

/** Une exception sans réponse de l'éditeur : le réseau coupé, la connexion perdue, le délai passé. */
function coupure(x: unknown): boolean {
  if (x instanceof TypeError) return true;
  const m = (x as Error)?.message ?? String(x);
  return /network|fetch failed|connection|socket|ECONN|reset|timed out/i.test(m);
}

/** Le statut HTTP d'une erreur d'intégration : son client (pieces-common) ou le SDK de l'éditeur. */
function statutDe(x: unknown): number | undefined {
  const e = x as { response?: { status?: unknown }; statusCode?: unknown; status?: unknown };
  const s = e?.response?.status ?? e?.statusCode ?? e?.status;
  return typeof s === "number" ? s : undefined;
}

/**
 * Un fichier déposé, ou refusé. Rien n'y est rattaché : sans réponse, un délai, ou une application occupée (408, 429, 5xx),
 * « injoignable », et il se redépose. La clé refusée (401), à rebrancher ; tout autre statut, un accès refusé.
 */
export async function deposer(i: Integration, a: ApplicationCle, d: DepotFichier, fin: AbortSignal): Promise<IssueDepot> {
  if (!i.deposer || !depotPermis(a, d)) throw new Error("demande invalide");
  let r: IssueDepot;
  try {
    r = await avecDelai(i.deposer({ auth: d.cle, type: d.type, octets: d.octets }), fin);
  } catch (x) {
    const statut = statutDe(x);
    if (statut === 401) throw new Error("application : connexion à refaire");
    if (statut === undefined || statut === 408 || statut === 429 || statut >= 500) throw new Error("application : injoignable");
    throw new Error("application : accès refusé");
  }
  if ("fichier" in r && !IDENTIFIANT_FICHIER.test(r.fichier)) throw new Error("application : injoignable");
  return r;
}

/** Le résultat, ou « délai » à la fin de l'appel (son signal) : une intégration qui ne rend jamais la main ne le retient pas. */
async function avecDelai<T>(p: Promise<T>, fin: AbortSignal): Promise<T> {
  let arreter = () => {};
  try {
    return await Promise.race([
      p,
      new Promise<never>((_, non) => {
        arreter = () => non(new Error("délai"));
        if (fin.aborted) arreter();
        else fin.addEventListener("abort", arreter, { once: true });
      }),
    ]);
  } finally {
    fin.removeEventListener("abort", arreter);
  }
}

/** Un identifiant chez l'éditeur : des lettres, des chiffres, « _ » et « - ». Les intégrations le mettent dans le chemin. */
const IDENTIFIANT = /^[A-Za-z0-9_-]+$/;
/** Un champ d'identifiant : « id », « …_id », ou en camelCase « …Id » (workspaceId) ; au pluriel, une liste d'identifiants. */
const CHAMP_ID = /^id$|_id$|[a-z0-9]Id$/;
const CHAMP_IDS = /^ids$|_ids$|[a-z0-9]Ids$/;
/**
 * Un identifiant : un texte qui en a la forme, ou un entier sûr, positif ou nul (« 42 », jamais « 1.5 », « 1e-7 », « -5 »,
 * ni au-delà de 2^53 - 1, que JSON ne garde plus exact).
 */
const identifiant = (v: unknown) => (typeof v === "string" && IDENTIFIANT.test(v)) || (typeof v === "number" && Number.isSafeInteger(v) && v >= 0);
/**
 * Un texte qui, collé dans un chemin, en remonterait : « . » ou « .. », blancs ôtés (folk ôte les blancs avant de l'y
 * coller). encodeURIComponent les laisse tels quels.
 */
const remonte = (v: unknown) => typeof v === "string" && (v.trim() === "." || v.trim() === "..");

/*
 * Les deux formes d'un identifiant hors du chemin, en texte, 255 signes au plus, jamais « .. » (relectures du 13.12.2026).
 * Des lettres non accentuées, des chiffres et quelques signes seulement : jamais « / », « \ », « ? », « # », « % », « & »,
 * « + » ni blanc. Une valeur gardée chez l'éditeur, un autre logiciel peut la relire et la coller à un chemin ou à une
 * requête ; « .. » y remonterait, même entouré de signes qu'un nettoyage
 * ôte (« <..> »). Une lettre ou un chiffre en tête, ou juste après « < » : « @A1 », qu'un tableur lirait comme une formule à l'export, ne passe
 * pas (« -A1 » passe par la règle commune, comme avant). Un nombre, ou un texte de la règle commune, passe toujours.
 */
/** Un Message-ID, entre chevrons ou sans : « <201798300811.5787683@relay.domain.com> ». Les chevrons, seulement ici. */
const MESSAGE_ID = Object.freeze(/^(?=.{3,255}$)(?!.*\.\.)(?:<[A-Za-z0-9][A-Za-z0-9_.-]*@[A-Za-z0-9][A-Za-z0-9.-]*>|[A-Za-z0-9][A-Za-z0-9_.-]*@[A-Za-z0-9][A-Za-z0-9.-]*)$/);
/**
 * Une référence gardée chez l'éditeur : des lettres, des chiffres et « _ - . @ » (« crm.contact-42@exemple.ch »), jamais « . »
 * ni « @ » en dernier signe : « rapport. » et « rapport » sont un même fichier sous Windows.
 */
const REFERENCE = Object.freeze(/^(?=.{1,255}$)(?!.*\.\.)[A-Za-z0-9](?:[A-Za-z0-9_.@-]*[A-Za-z0-9_-])?$/);

/** Un champ hors du chemin : sa forme, et la raison relue dans le paquet de l'intégration. */
type HorsChemin = Readonly<{ forme: RegExp; raison: string }>;

/**
 * Les champs d'identifiant qui ne vont jamais dans un chemin, par application, action et champ, chacun avec sa forme et la
 * raison relue dans le paquet de l'intégration (relecture du 13.12.2026). Leur valeur légitime porte « . » ou « @ »
 * (l'identifiant d'un contact dans un autre logiciel), et « < » « > » pour un Message-ID. Seulement des actions offertes.
 */
export const IDENTIFIANTS_HORS_CHEMIN: Readonly<Record<string, Readonly<Record<string, Readonly<Record<string, HorsChemin>>>>>> = Object.freeze({
  brevo: Object.freeze({
    list_transactional_email_events: Object.freeze({
      message_id: Object.freeze({
        forme: MESSAGE_ID,
        raison: "Paquet 0.6.2 : GET /smtp/statistics/events, un chemin fixe. La valeur part en paramètre de requête messageId, encodé (URLSearchParams.append), et n'est pas gardée.",
      }),
    }),
    // update_contact (ext_id) n'est plus offerte depuis N2 : Brevo n'offre que ses lectures et ses écritures contrôlées.
  }),
  klaviyo: Object.freeze({
    createProfile: Object.freeze({
      external_id: Object.freeze({
        forme: REFERENCE,
        raison: "Paquet 0.2.4 : dans le corps JSON (data.attributes.external_id). Le chemin est fixe, POST /profiles, avec une seule requête fixe (additional-fields[profile]).",
      }),
    }),
  }),
});

/** La forme de ce champ s'il est hors du chemin ; undefined sinon. Seulement des clés propres de la liste, jamais une du prototype. */
function formeHorsChemin(application: string, action: string, champ: string): RegExp | undefined {
  if (!Object.hasOwn(IDENTIFIANTS_HORS_CHEMIN, application)) return undefined;
  const actions = IDENTIFIANTS_HORS_CHEMIN[application];
  if (!Object.hasOwn(actions, action)) return undefined;
  const champs = actions[action];
  return Object.hasOwn(champs, champ) ? champs[champ].forme : undefined;
}

/**
 * Les arguments relus avant l'appel : seulement les champs déclarés par l'action elle-même (jamais un nom hérité : un champ
 * « __proto__ » changerait le prototype des arguments relus, et l'intégration y lirait des champs jamais contrôlés), le
 * JSON lu. Un identifiant (champ « id », « …_id » ou « …Id », et chaque élément d'une liste « ids », « …_ids » ou « …Ids »)
 * n'a que des lettres, des chiffres, « _ » et « - » : certaines actions le collent dans le chemin sans l'encoder
 * (notion_query_database, Clockify), et « ../comments# » y changerait la requête. Quel que soit le type déclaré du champ,
 * un identifiant donné est un texte de cette forme ou un entier sûr, positif ou nul (relecture du 13.12.2026) : un tableau
 * y deviendrait son texte (« ["../user"] »), et Brevo colle tel quel un identifiant déclaré en nombre. null passe : dans un
 * chemin, il ne s'écrit que « null ». Une liste d'identifiants écrite en un seul texte (Brevo, entity_ids, encodé dans la
 * requête) n'est pas relue. Vide, un identifiant facultatif ne part pas (Close : sans leadId, un nouveau lead) ; requis,
 * il est refusé. Un champ d'IDENTIFIANTS_HORS_CHEMIN accepte en plus, en texte, sa propre forme (MESSAGE_ID ou
 * REFERENCE) ; vide, en nombre, en tableau ou en objet, il suit la règle commune. Les essais vérifient, avec les options par défaut de chaque action, que
 * sa valeur part hors du chemin ; une nouvelle version d'intégration se relit contre cette liste. Dans tout champ, quel
 * que soit son nom, un texte « . » ou « .. » (blancs ôtés), seul ou dans une liste, est refusé : collé au chemin après
 * encodeURIComponent, il le remonterait (folk objectType, Brevo identifier). Un nom de
 * modèle libre (ApplicationCle.modeles, Odoo) n'est jamais un modèle qui garde des secrets ou la configuration du serveur,
 * quelle que soit l'action ; un modèle en lecture seule n'y sert qu'à une action marquée lecture ou recherche, la règle de
 * la lecture seule d'une application (executer). Un champ exclu (ApplicationCle.champsExclus) que l'action déclare fait
 * refuser l'appel avant tout le reste, quelle qu'en soit la valeur, vide et null compris. Un champ relu
 * (ApplicationCle.relus : le domaine, le tri, la méthode d'Odoo et ses arguments, choix de Julien du 13.12.2026) suit sa
 * règle (commun/odoo.ts, champRefuse), une fois tous les champs lus : la même que dans l'instance ; les valeurs d'une
 * écriture se relisent ensuite, avec Odoo (executer).
 */
function arguments_(a: Action, nom: string, app: ApplicationCle, e: Record<string, unknown>): Record<string, unknown> {
  const props = a.props ?? {};
  const exclus = champsExclusDe(app, nom);
  for (const k of Object.keys(e)) if (Object.hasOwn(props, k) && exclus.includes(k)) throw new Error(`champ ${k} : non offert`);
  const r: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(e)) {
    if (!Object.hasOwn(props, k)) continue;
    const p = props[k];
    if (!p) continue;
    if (app.modeles?.champ === k && !modelePermis(app, v, a.classification === "READ" || a.classification === "SEARCH")) throw new Error("model not allowed");
    if (CHAMP_ID.test(k) && v !== undefined && v !== null) {
      if (v === "" && !p.required) continue;
      const forme = typeof v === "string" ? formeHorsChemin(app.id, nom, k) : undefined;
      const valide = identifiant(v) || (forme !== undefined && forme.test(v as string));
      if (!valide) throw new Error(`champ ${k} : identifiant invalide`);
    }
    if (CHAMP_IDS.test(k) && Array.isArray(v) && !v.every(identifiant)) throw new Error(`champ ${k} : identifiant invalide`);
    if ((p.type === "JSON" || p.type === "OBJECT") && typeof v === "string") {
      try {
        r[k] = JSON.parse(v);
      } catch {
        throw new Error(`champ ${k} : JSON illisible`);
      }
    } else r[k] = v;
    const x = r[k];
    if (remonte(x) || (Array.isArray(x) && x.some(remonte))) throw new Error(`champ ${k} : valeur invalide`);
  }
  const relu = champRefuse(app, nom, r);
  if (relu !== undefined) throw new Error(`${relu} not allowed`);
  return r;
}

/** Une adresse de serveur que les actions ne doivent jamais joindre : elles ne tournent pas dans la plateforme d'origine. */
const SERVEUR = { apiUrl: "https://invalide.example/", publicUrl: "https://invalide.example/", token: "" };

/**
 * Le contexte d'une action, au plus juste : sa clé, ses champs, une mémoire le temps d'un appel, aucun fichier. `oui` :
 * l'identifiant du « oui » du titulaire, pour une écriture d'une application qui l'exige (ApplicationCle.exigeOui).
 */
function contexte(auth: unknown, propsValue: Record<string, unknown>, oui?: string) {
  const memoire = new Map<string, unknown>();
  const refuse = async () => {
    throw new Error("non disponible");
  };
  return {
    auth,
    propsValue,
    ...(oui !== undefined ? { oui } : {}),
    store: { get: async (k: string) => memoire.get(k) ?? null, put: async (k: string, v: unknown) => (memoire.set(k, v), v), delete: async (k: string) => void memoire.delete(k) },
    files: { write: refuse },
    server: SERVEUR,
    run: { id: "1", stop: () => {}, pause: () => {} },
    connections: { get: async () => null },
    tags: { add: async () => {} },
    output: { update: async () => {} },
    executionType: "BEGIN",
    flows: { current: { id: "1", version: { id: "1" } } },
    project: { id: "1", externalId: async () => null },
    generateResumeUrl: () => "",
  };
}

/**
 * Les valeurs d'une écriture (ApplicationCle.relus, « valeurs » : odoo_create_record, odoo_update_records ; choix de Julien
 * du 13.12.2026), relues avec les champs de chaque modèle visé, lus par l'action de l'intégration nommée dans
 * ApplicationCle.modeles.champsDe (src/valeurs.ts, lectureDesChamps), avec la même clé, une fois par modèle et par appel,
 * dans le délai de l'appel. Le refus rendu au modèle, ou undefined. Une lecture qui échoue, tarde ou ne se lit pas fait
 * refuser l'appel : rien n'est écrit.
 */
async function valeursSures(i: Integration, a: ApplicationCle, nom: string, cle: Cle, props: Record<string, unknown>, fin: AbortSignal): Promise<string | undefined> {
  const champs = Object.entries(relusDe(a, nom)).filter(([k, regle]) => regle === "valeurs" && Object.hasOwn(props, k));
  if (!champs.length) return undefined;
  const modele = a.modeles ? props[a.modeles.champ] : undefined;
  const lecture = a.modeles?.champsDe ? i.actions()[a.modeles.champsDe] : undefined;
  if (typeof modele !== "string" || !lecture) return "values not checked: model fields not readable";
  const lus = new Map<string, Promise<ChampsModele>>();
  const lire = (m: string) => {
    let p = lus.get(m);
    if (!p) {
      p = avecDelai(lecture.run(contexte(valeurAuth(a, cle), lectureDesChamps(m))), fin).then(champsLus);
      lus.set(m, p);
    }
    return p;
  };
  for (const [k] of champs) {
    let refus: string | undefined;
    try {
      refus = await valeursRefusees(a, modele, props[k], lire, operationOdoo(nom));
    } catch {
      return "values not checked: model fields not readable";
    }
    if (refus !== undefined) return `${k} not allowed: ${refus.slice(0, 300)}`;
  }
  return undefined;
}

/** Le texte d'un résultat ; null s'il ne se lit pas en JSON (une boucle, un nombre trop grand). */
function lisible(r: unknown): string | null {
  try {
    return JSON.stringify(r ?? null) ?? "null";
  } catch {
    return null;
  }
}

/**
 * Ce que la sortie du Worker a vu pendant l'appel (src/sortie.ts) : une panne, le statut de la dernière réponse. Il complète
 * l'erreur d'une intégration qui perd le statut HTTP en la réécrivant (WooCommerce : « WooCommerce returned 401… »). Et la fin
 * de l'appel : son délai.
 */
export type VuSortie = { panne: boolean; statut?: number; fin?: AbortSignal; tropGrande?: boolean };

export async function executer(i: Integration, a: ApplicationCle, nom: string, cle: Cle, e: Record<string, unknown>, vu?: VuSortie, oui?: string): Promise<ReponseTiers> {
  if (!NOM.test(nom) || exclue(a, nom)) throw new Error("outil tiers inconnu");
  // Seulement une action offerte au sas : la même règle que la liste, actions ajoutées et exclues de l'application comprises.
  if (!outils(i, a).some((o) => o.nom === nom)) throw new Error("outil tiers inconnu");
  const action = i.actions()[nom];
  const lue = action.classification === "READ" || action.classification === "SEARCH";
  // Une application en lecture seule (Stripe) : seulement une lecture ou une recherche, quoi que demande l'instance. Le
  // Worker tient la règle lui-même, en plus du sas.
  if (a.lectureSeule && action.classification !== "READ" && action.classification !== "SEARCH") throw new Error("outil tiers inconnu");
  // L'identifiant du « oui » (ApplicationCle.exigeOui) : exigé de chaque écriture de cette application, à sa forme ; jamais
  // pour une lecture, ni pour une application qui ne le demande pas. Rien n'est parti.
  if (a.exigeOui && !lue ? oui === undefined || !IDENTIFIANT_OUI.test(oui) : oui !== undefined) throw new Error("demande invalide");
  let props: Record<string, unknown>;
  try {
    props = arguments_(action, nom, a, e);
  } catch (x) {
    return { texte: (x as Error).message, erreur: true };
  }
  // Le second contrôle d'une écriture contrôlée (W11), après celui du sas : un article n'a que les balises que la conversion
  // écrit et aucun « [ » brut, un titre ni « < » ni « [ », un texte simple aucune balise. Rien ne part sinon.
  const refuse = ecritureSure(a.id, nom, props);
  if (refuse !== undefined) return { texte: `champ ${refuse} : texte refusé`, erreur: true };
  const fin = vu?.fin ?? AbortSignal.timeout(DELAI_ACTION);
  const valeurs = await valeursSures(i, a, nom, cle, props, fin);
  if (valeurs !== undefined) return { texte: valeurs, erreur: true };
  let r: unknown;
  try {
    r = await avecDelai(action.run(contexte(valeurAuth(a, cle), props, oui)), fin);
  } catch (x) {
    const propre = statutDe(x);
    // Une erreur sans statut : celui de la dernière réponse que la sortie a vue, s'il dit une erreur.
    const statut = propre ?? (vu?.statut !== undefined && vu.statut >= 400 ? vu.statut : undefined);
    const message = (x as Error)?.message ?? String(x);
    // Parti sans réponse (le délai, une coupure du réseau), ou une panne chez l'éditeur pendant l'appel : il a pu se faire.
    // Le modèle ne le refait pas. Une erreur levée avant l'envoi (un champ manquant) reste une erreur ordinaire. Une erreur
    // sans statut propre après une panne vue par la sortie : incertaine aussi.
    // Une réponse refusée parce que trop grande (src/sortie.ts) : l'éditeur a répondu. Une écriture acceptée (statut sous
    // 400) est faite (tropGrande).
    if (vu?.tropGrande && message !== "délai") return tropGrande(lue, vu.statut !== undefined && vu.statut < 400);
    // Une intégration écrite ici qui sait que rien n'est parti (Pipedrive : la recherche d'avant une création a échoué)
    // le dit (RienEnvoye, jamais un champ qu'une pièce tierce pourrait poser) : une erreur ordinaire, jamais incertaine. Le
    // délai de l'action reste incertain.
    const avant = x instanceof RienEnvoye && message !== "délai";
    if (!avant && (message === "délai" || (statut === undefined && coupure(x)) || statut === 408 || statut === 500 || statut === 502 || statut === 504 || (propre === undefined && vu?.panne)))
      throw new Error("incertain : l'application n'a pas répondu");
    // La clé n'est plus acceptée (retirée, expirée) : à rebrancher. Un accès que la clé n'a pas : refusé. Un 401 qui ne vient
    // que de la sortie (l'intégration a perdu le statut) après une écriture n'efface pas la clé : WooCommerce répond 401 à
    // une écriture faite avec une clé en lecture seule, toujours valable pour lire.
    if (statut === 401 && propre === undefined && !lue) throw new Error("application : accès refusé");
    if (statut === 401) throw new Error("application : connexion à refaire");
    if (statut === 403) throw new Error("application : accès refusé");
    const brut = message.replace(/\s+/g, " ").trim();
    const texte = a.modeles ? texteSansSecret(brut) : brut;
    return tropLong(texte) ? tropGrande(lue, false) : { texte: sansCle(texte, cle, a), erreur: true };
  }
  // Une application à modèle libre (Odoo) : la réponse rendue sans champ secret, ni valeur secrète dans une adresse (choix
  // de Julien du 13.12.2026, commun/odoo.ts, sansChampsSecrets), quelle que soit l'action.
  if (a.modeles) r = sansChampsSecrets(r);
  // L'action a réussi : un résultat illisible ne la rend pas ratée.
  const t = lisible(r);
  if (t === null) return { texte: "done (result not readable)", erreur: false };
  return tropLong(t) ? tropGrande(lue, true) : { texte: sansCle(t, cle, a), erreur: false };
}
