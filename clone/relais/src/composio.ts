// Composio (lot C4.6c, docs/clone-agent/19-plan-c4-6.md) : des centaines d'applications par une seule API (v3.1). Le relais
// seul lui parle, avec la clé du projet de MEGGA. Chaque titulaire n'y est qu'un identifiant opaque (« u_… »), jamais son nom
// ni son adresse ; il branche ses applications lui-même par le lien de Composio. Rien n'est gardé ici ; le journal ne
// contient que des statuts.

import type { OutilTiers, ReponseTiers } from "../../commun/tiers";
import { outilDesWorkflows } from "../../commun/applications";
import { coupeReponseDe, couperReponse, PROFONDEUR_REPONSE, textesLus } from "../../commun/coupes";
import { contientSecretEnLigne } from "../../commun/secrets";
import { enForme } from "../../commun/formes-unicode";
import { nommeFournisseur } from "../../commun/fournisseur";
import { reponseBornee } from "./borne";
import { controlerEmpreinte } from "./coupe";
import { lireBorne } from "./mcp";
import { nonConfigure } from "./journal";

export interface EnvComposio {
  /** La clé du projet Composio de MEGGA (secret) ; sans elle, Composio est fermé. */
  COMPOSIO_API_KEY?: string;
  /** https://backend.composio.dev/api/v3.1 en ligne. */
  COMPOSIO_URL?: string;
  OUTILS_RETOUR: string;
}

const DELAI = 20_000;
/** Un outil peut agir longtemps chez l'éditeur : au-delà, l'appel est dit incertain, jamais refait. */
const DELAI_APPEL = 60_000;
/** Les outils gardés d'une application, au plus (sous-lot 26.2) : toute sa liste, cinq pages de 200. */
export const OUTILS_MAX = 1000;

/** Une application : des mots en minuscules liés par un seul « _ », 40 caractères au plus (jamais « __ », qui sépare le
 * service de l'outil dans le nom que voit le modèle). */
const SLUG = /^(?=.{1,40}$)[a-z0-9]+(?:_[a-z0-9]+)*$/;
const OUTIL = /^[A-Za-z0-9_]{1,100}$/;
const COMPTE = /^ca_[A-Za-z0-9_-]{1,100}$/;
const UTILISATEUR = /^u_[A-Za-z0-9_-]{8,64}$/;
/** La version d'une application (« 20261208_00 ») : une pour tous ses outils. « latest » n'en est pas une (toute casse) : elle
 * suivrait la plus récente, jamais celle que le sas a jugée. */
const VERSION = /^[A-Za-z0-9._-]{1,40}$/;
const versionValide = (v: unknown): v is string => typeof v === "string" && VERSION.test(v) && v.toLowerCase() !== "latest";

/** Le type d'une application, en liste blanche : absent ou « api » (toute casse). Un serveur MCP chez lui (« mcp ») ou un type
 * inconnu reste hors du lancement : jamais proposé, jamais branché. */
const typeAccepte = (t: unknown) => t === undefined || t === null || (typeof t === "string" && t.toLowerCase() === "api");

type Corps = Record<string, unknown>;

/**
 * Un appel à Composio : la clé du projet, jamais une redirection, une réponse lue bornée. Ses erreurs ne le nomment pas
 * (sous-lot 26.1) : elles vont jusqu'au modèle et à l'écran.
 */
async function composio(env: EnvComposio, methode: string, chemin: string, corps?: Corps, delai = DELAI): Promise<{ statut: number; c: Corps; illisible?: true }> {
  // Un secret absent du relais : une panne de MEGGA, jamais un refus (plan 29, lot S9, commun/mesures.ts).
  if (!env.COMPOSIO_API_KEY || !env.COMPOSIO_URL) throw nonConfigure("connexions");
  const r = await fetch(`${env.COMPOSIO_URL}${chemin}`, {
    method: methode,
    redirect: "manual",
    headers: { "x-api-key": env.COMPOSIO_API_KEY, accept: "application/json", ...(corps ? { "content-type": "application/json" } : {}) },
    ...(corps ? { body: JSON.stringify(corps) } : {}),
    signal: AbortSignal.timeout(delai),
  }).catch((x: Error) => {
    throw new Error(x.name === "TimeoutError" ? "incertain : l'application n'a pas répondu" : "application : service injoignable");
  });
  console.log(JSON.stringify({ relais: "composio", statut: r.status }));
  let c: Corps = {};
  try {
    const t = await lireBorne(r);
    c = t ? ((JSON.parse(t) as Corps) ?? {}) : {};
  } catch (x) {
    if ((x as Error).name === "TimeoutError") throw new Error("incertain : l'application n'a pas répondu");
    // Une réponse trop grande ou illisible : l'appelant dit ce qu'elle vaut (pour un appel d'outil, il a pu se faire).
    return { statut: r.status, c, illisible: true };
  }
  return { statut: r.status, c };
}

const texte = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

/** Le catalogue des applications de Composio, cherché ; les plus utilisées d'abord. */
export async function applicationsComposio(env: EnvComposio, d: { recherche?: string; curseur?: string }) {
  const q = new URLSearchParams({ limit: "50", sort_by: "usage", include_deprecated: "false" });
  if (d.recherche) q.set("search", d.recherche.slice(0, 100));
  if (d.curseur && /^[A-Za-z0-9+/=_-]{1,500}$/.test(d.curseur)) q.set("cursor", d.curseur);
  const { statut, c } = await composio(env, "GET", `/toolkits?${q}`);
  if (statut === 401) throw new Error("application : clé de MEGGA refusée");
  if (statut !== 200) throw new Error(`application : service indisponible (${statut})`);
  const items = Array.isArray(c.items) ? (c.items as Corps[]) : [];
  return {
    // Jamais son logo : l'instance donne sa copie sur notre domaine (sous-lot 26.1). Ses propres applications et son nom dans
    // un nom ou une description sont écartés ou masqués par l'instance, à la sortie (tiers.ts, applications).
    // Seules les applications de type « api » (ou sans type) sont proposées (typeAccepte) : l'API ne filtre pas ce type
    // (aucun paramètre pour lui), elles sont triées ici, à la lecture.
    applications: items
      .filter((x) => typeof x.slug === "string" && SLUG.test(x.slug) && typeAccepte(x.toolkit_type))
      .map((x) => {
        const meta = (x.meta ?? {}) as Corps;
        return {
          slug: x.slug as string,
          nom: texte(x.name, 80) || (x.slug as string),
          description: texte(meta.description, 200),
        };
      }),
    ...(typeof c.next_cursor === "string" && c.next_cursor ? { suivant: c.next_cursor } : {}),
  };
}

/**
 * Le lien de connexion de Composio pour une application, au nom d'un titulaire opaque. La configuration d'accès gérée par
 * Composio est reprise si elle existe, créée sinon ; une application sans connexion gérée par Composio est refusée.
 */
export async function lienComposio(env: EnvComposio, d: { toolkit: string; utilisateur: string; etat: string }): Promise<{ url: string; compte: string; nom: string }> {
  if (!SLUG.test(d.toolkit) || !UTILISATEUR.test(d.utilisateur) || !/^[A-Za-z0-9_-]{32,128}$/.test(d.etat)) throw new Error("demande invalide");
  // Ses propres applications (son nom y est) ne se branchent pas (sous-lot 26.1).
  if (nommeFournisseur(d.toolkit)) throw new Error("application inconnue");
  const t = await composio(env, "GET", `/toolkits/${d.toolkit}`);
  if (t.statut === 401) throw new Error("application : clé de MEGGA refusée");
  if (t.statut === 404) throw new Error("application inconnue");
  if (t.statut !== 200) throw new Error(`application : service indisponible (${t.statut})`);
  // Une application d'un autre type que « api » (un serveur MCP chez lui, un type inconnu) : jamais branchée.
  if (!typeAccepte(t.c.toolkit_type)) throw new Error("application : connexion non prise en charge");
  const gerees = Array.isArray(t.c.composio_managed_auth_schemes) ? t.c.composio_managed_auth_schemes : [];
  if (!gerees.length) throw new Error("application : connexion non prise en charge");
  const liste = await composio(env, "GET", `/auth_configs?${new URLSearchParams({ toolkit_slug: d.toolkit, is_composio_managed: "true", limit: "20" })}`);
  if (liste.statut !== 200) throw new Error(`application : service indisponible (${liste.statut})`);
  const existante = (Array.isArray(liste.c.items) ? (liste.c.items as Corps[]) : []).find((x) => x.status === "ENABLED" && typeof x.id === "string");
  let config = existante?.id as string | undefined;
  if (!config) {
    const cree = await composio(env, "POST", "/auth_configs", { toolkit: { slug: d.toolkit }, auth_config: { type: "use_composio_managed_auth", name: `MEGGA ${d.toolkit}` } });
    const id = (cree.c.auth_config as Corps | undefined)?.id;
    if (cree.statut !== 201 && cree.statut !== 200) throw new Error("application : connexion non prise en charge");
    if (typeof id !== "string") throw new Error("application : connexion non prise en charge");
    config = id;
  }
  // L'adresse de retour, que le titulaire voit : un paramètre au nom neutre (sous-lot 26.1). La console lit encore l'ancien
  // (« composio ») pour les liens ouverts avant.
  const retour = `${env.OUTILS_RETOUR}?${new URLSearchParams({ application: d.etat })}`;
  const l = await composio(env, "POST", "/connected_accounts/link", { auth_config_id: config, user_id: d.utilisateur, callback_url: retour });
  const url = texte(l.c.redirect_url, 2000);
  const compte = texte(l.c.connected_account_id, 120);
  if ((l.statut !== 201 && l.statut !== 200) || !url.startsWith("https://") || !COMPTE.test(compte)) throw new Error("application : connexion refusée");
  return { url, compte, nom: texte(t.c.name, 80) || d.toolkit };
}

/** Un compte branché chez Composio : son statut, son application, et le titulaire opaque à qui il est (s'il est encore dit). */
export async function compteComposio(env: EnvComposio, d: { compte: string }): Promise<{ statut: string; toolkit: string; utilisateur?: string }> {
  if (!COMPTE.test(d.compte)) throw new Error("demande invalide");
  const { statut, c } = await composio(env, "GET", `/connected_accounts/${d.compte}`);
  if (statut === 404) throw new Error("application : connexion refusée");
  if (statut !== 200) throw new Error(`application : service indisponible (${statut})`);
  const u = texte(c.user_id, 100);
  return { statut: texte(c.status, 30), toolkit: texte((c.toolkit as Corps | undefined)?.slug, 60), ...(u ? { utilisateur: u } : {}) };
}

/** Retirer un compte branché chez Composio : ses jetons n'y restent pas. Vrai s'il n'y est plus. */
export async function supprimerCompteComposio(env: EnvComposio, d: { compte: string }): Promise<boolean> {
  if (!COMPTE.test(d.compte)) return false;
  // L'accès donné chez l'éditeur est retiré aussi, pas seulement le compte chez Composio.
  const { statut } = await composio(env, "DELETE", `/connected_accounts/${d.compte}?revoke_on_delete=true`);
  return statut === 200 || statut === 204 || statut === 404;
}

/**
 * Les outils d'une application. Les indications de Composio (lecture seule, destructif) sont rendues comme des annotations :
 * l'instance n'en fait une lecture que si Composio dit « lecture seule » et rien de destructif (choix de Julien du 25.11.2026).
 */
export async function outilsComposio(env: EnvComposio, d: { toolkit: string }): Promise<{ outils: OutilTiers[]; ecart?: number; version?: string }> {
  if (!SLUG.test(d.toolkit)) throw new Error("demande invalide");
  // Toute la liste, page par page (cinq au plus), dans l'ordre de leur nom, 1 000 au plus (sous-lot 26.2) : la même liste donne
  // la même empreinte, quel que soit l'ordre où Composio la rend. Au-delà, les 1 000 premiers par leur nom ; l'écart est rendu
  // en nombre (une page de plus restée à lire compte pour un). Une page illisible ou trop grande : rien n'est rendu, jamais
  // une liste vide prise pour vraie.
  const lus: Corps[] = [];
  let curseur: string | undefined;
  for (let page = 0; page < 5; page++) {
    const q = new URLSearchParams({ toolkit_slug: d.toolkit, limit: "200", include_deprecated: "false", ...(curseur ? { cursor: curseur } : {}) });
    const { statut, c, illisible } = await composio(env, "GET", `/tools?${q}`);
    if (statut === 401) throw new Error("application : clé de MEGGA refusée");
    if (statut !== 200 || illisible) throw new Error(`application : service indisponible (${statut})`);
    lus.push(...(Array.isArray(c.items) ? (c.items as Corps[]) : []));
    curseur = typeof c.next_cursor === "string" && /^[A-Za-z0-9+/=_-]{1,500}$/.test(c.next_cursor) ? c.next_cursor : undefined;
    if (!curseur) break;
  }
  const outils: OutilTiers[] = [];
  const items = lus.filter((x) => typeof x.slug === "string").sort((a, b) => ((a.slug as string) < (b.slug as string) ? -1 : 1));
  let ecart = curseur ? 1 : 0;
  // La version de l'application (sous-lot 26.0b) : une seule pour tous ses outils. Elle part avec la liste jusqu'à l'instance,
  // qui la garde avec l'empreinte et la renvoie à chaque appel : l'outil exécuté est celui que le sas a jugé. Une liste
  // incohérente (plusieurs versions, ou des outils sans elle à côté d'outils qui l'ont, souvent une version publiée pendant
  // la lecture) : refusée comme une panne passagère, jamais une liste amputée qui mettrait l'application en pause. Aucune
  // version nulle part : rien n'est épinglé, comme avant.
  const versionDe = (x: Corps) => (versionValide(x.version) ? x.version : "");
  // Un outil qui porte son nom (ses outils à lui) est écarté par l'instance (tiers.ts, garder), qui décide de tout.
  const valides = items.filter((x) => OUTIL.test(x.slug as string) && x.is_deprecated !== true);
  const versions = [...new Set(valides.map(versionDe))];
  if (versions.length > 1) throw new Error("application : service indisponible (versions mêlées)");
  const version = versions[0] ?? "";
  for (const x of valides) {
    const tags = Array.isArray(x.tags) ? x.tags.filter((t): t is string => typeof t === "string") : [];
    const schema = x.input_parameters && typeof x.input_parameters === "object" && !Array.isArray(x.input_parameters) ? (x.input_parameters as Corps) : { type: "object" };
    if (outils.length >= OUTILS_MAX) {
      ecart++;
      continue;
    }
    // La marque « important » : un tag, ou un booléen sur l'outil. Son nom exact chez Composio est à vérifier en 26.0 ; rien
    // d'autre n'en est supposé (elle ne choisit que les outils montrés d'abord).
    const important = tags.some((t) => t.toLowerCase() === "important") || x.important === true || x.is_important === true;
    outils.push({
      nom: x.slug as string,
      // Brute : le sas de l'instance (genre, plancher) la lit telle quelle ; le masque ne joue qu'à la sortie (sous-lot 26.1).
      description: texte(x.description, 2000),
      schema,
      // « Lecture seule » seulement sans indication qui la contredit (créer, modifier, détruire).
      annotations: {
        ...(tags.includes("readOnlyHint") && !tags.some((t) => ["createHint", "updateHint", "destructiveHint"].includes(t)) ? { readOnlyHint: true } : {}),
        ...(tags.includes("destructiveHint") ? { destructiveHint: true } : {}),
      },
      ...(important ? { important: true } : {}),
    });
  }
  return { outils, ...(ecart ? { ecart } : {}), ...(version ? { version } : {}) };
}

/**
 * Appeler un outil, au nom du titulaire opaque, par son compte branché ; le résultat en texte, borné. `coupeReponse` (W10) : le
 * nom d'une coupe fermée de la réponse (commun/coupes.ts), qui doit viser exactement cet outil, sinon « demande invalide » avant
 * tout appel ; la réponse réussie est alors coupée avant la recherche des secrets et la borne, et la coupe faite est rendue
 * avec elle. Sans coupe, rien ne change. `empreinteCoupe` (S2d) : l'empreinte de la coupe dans la table de l'instance,
 * comparée à celle du relais avant tout appel (coupe.ts).
 */
export async function appelerComposio(
  env: EnvComposio,
  d: { outil: string; utilisateur: string; compte: string; arguments: Record<string, unknown>; version?: string; coupeReponse?: string; empreinteCoupe?: string },
): Promise<ReponseTiers> {
  if (!OUTIL.test(d.outil) || !UTILISATEUR.test(d.utilisateur) || !COMPTE.test(d.compte) || !d.arguments || typeof d.arguments !== "object" || Array.isArray(d.arguments)) throw new Error("demande invalide");
  if (d.version !== undefined && !versionValide(d.version)) throw new Error("demande invalide");
  // L'empreinte de la coupe (S2d) : contrôlée avant la coupe elle-même, une coupe que la table du relais n'a plus dit des tables
  // changées, jamais une demande invalide.
  await controlerEmpreinte(d);
  if (d.coupeReponse !== undefined && !coupeReponseDe(d.coupeReponse, d.outil)) throw new Error("demande invalide");
  // Un outil d'une application réservée aux workflows (« reservee_aux_workflows », choix de Julien du 16.12.2026 : Google
  // Business Profile) : jamais sans la coupe de sa réponse, contrôlée juste au-dessus pour exactement cet outil. Rien ne part.
  if (d.coupeReponse === undefined && outilDesWorkflows(d.outil)) throw new Error("demande invalide");
  if (JSON.stringify(d.arguments).length > 50_000) throw new Error("demande invalide");
  let r: { statut: number; c: Corps; illisible?: true };
  try {
    r = await composio(env, "POST", `/tools/execute/${d.outil}`, { user_id: d.utilisateur, connected_account_id: d.compte, arguments: d.arguments, ...(d.version ? { version: d.version } : {}) }, DELAI_APPEL);
  } catch (x) {
    // Parti sans réponse : il a pu se faire. Le modèle ne le refait pas.
    if ((x as Error).message === "application : service injoignable") throw new Error("incertain : l'application n'a pas répondu");
    throw x;
  }
  const { statut, c } = r;
  // Sans réponse, illisible, ou une panne chez l'éditeur pendant l'appel (500, 502) : il a pu se faire.
  if (statut === 408 || statut === 500 || statut === 502 || (statut === 200 && r.illisible)) throw new Error("incertain : l'application n'a pas répondu");
  // L'erreur nommée dans le corps d'abord (son slug, son code), le statut ensuite : un même 404 dit un compte disparu ou un
  // outil inconnu.
  if (statut !== 200) {
    const e = (c.error && typeof c.error === "object" ? c.error : {}) as Corps;
    const slug = typeof e.slug === "string" ? e.slug : "";
    const code = Number(e.code);
    // Un compte désactivé (1824) ou encore en cours de connexion (1706) : à rebrancher.
    if (slug === "ActionExecute_ConnectedAccountInactive" || code === 1824 || code === 1706) throw new Error("application : connexion à refaire");
    // Un compte disparu (1810) : l'instance le relit avant de le dire perdu.
    if (slug === "ActionExecute_ConnectedAccountNotFound" || code === 1810) throw new Error("application : compte introuvable");
    // Un compte qui n'est pas à ce titulaire (1812) : jamais une panne ; l'instance l'oublie sans le retirer.
    if (code === 1812) throw new Error("application : compte étranger");
    if (slug === "Tool_ToolNotFound") throw new Error("outil tiers inconnu");
  }
  // Un corps sans erreur nommée : le statut. Un compte qui n'est plus actif (retiré chez l'éditeur, expiré) : à rebrancher.
  if (statut === 422) throw new Error("application : connexion à refaire");
  if (statut === 404 || statut === 410) throw new Error("outil tiers inconnu");
  // 401 : la clé de MEGGA, pas le titulaire ; 403 : un accès que son compte n'a pas.
  if (statut === 401) throw new Error("application : clé de MEGGA refusée");
  if (statut === 403) throw new Error("application : accès refusé");
  if (statut !== 200) throw new Error(`application : service indisponible (${statut})`);
  const erreur = c.successful !== true;
  // Brut : les données du titulaire ne sont jamais réécrites ; l'instance masque seulement le texte d'une erreur (sous-lot 26.1).
  // Seul le message interne du fournisseur sur l'exécution est retiré (W3, choix de Julien du 08.12.2026) : il n'est pas une
  // donnée du titulaire et n'entre jamais dans une consigne.
  // Les secrets cherchés sur le texte entier et sur ce que la donnée déjà lue donne à lire, puis la borne, dite par un drapeau
  // (relais/src/borne.ts).
  if (erreur) return typeof c.error === "string" ? reponseBornee(c.error, true) : reponseBornee(JSON.stringify(c.error ?? ""), true, [c.error ?? ""]);
  if (d.coupeReponse === undefined) {
    const v = sansMessageInterne(c.data ?? null);
    return reponseBornee(JSON.stringify(v), false, [v]);
  }
  // La coupe fermée (W10) : une valeur neuve, faite des seuls chemins gardés. Une réponse hors de sa forme fait échouer l'appel,
  // jamais passer la réponse entière ; le journal ne dit que le nom de la coupe.
  const coupee = couperReponse(c.data ?? null, d.coupeReponse);
  if (coupee === null) {
    console.log(JSON.stringify({ relais: "coupe", nom: d.coupeReponse, resultat: "hors_forme" }));
    throw new Error("application : réponse hors de sa forme");
  }
  // Les secrets cherchés d'abord sur les textes tels que le modèle les lit (textesLus, relectures du 11.12.2026), avec les
  // paires « colonne : valeur » des objets « * » (W13), chacun lu comme une ligne d'un texte plus long, tel quel puis ramené à
  // ses formes simples. Puis la borne, sur la réponse coupée en JSON et sur ce que sa valeur donne à lire (contientSecretLu).
  // Un secret trouvé vide la réponse coupée, comme toute autre.
  if (textesLus(coupee, d.coupeReponse).some((t) => contientSecretEnLigne(t) || contientSecretEnLigne(enForme(t, "NFKC")))) return { texte: "", erreur: false, secret: true, coupeReponse: d.coupeReponse };
  const v = sansMessageInterne(coupee);
  return { ...reponseBornee(JSON.stringify(v), false, [v]), coupeReponse: d.coupeReponse };
}

/**
 * Le champ interne du fournisseur, à toute profondeur (bornée), dans les objets comme dans les listes. Au-delà de la borne, la
 * réponse entière est refusée : ni rendue sans filtre, ni réécrite (une branche coupée changerait les données du titulaire).
 */
const MESSAGE_INTERNE = "composio_execution_message";
export const PROFONDEUR_MAX = PROFONDEUR_REPONSE;
export function sansMessageInterne(v: unknown, profondeur = 0): unknown {
  if (!v || typeof v !== "object") return v;
  if (profondeur >= PROFONDEUR_MAX) throw new Error("incertain : réponse trop profonde");
  if (Array.isArray(v)) return v.map((x) => sansMessageInterne(x, profondeur + 1));
  // Sans prototype : une clé « __proto__ » des données reste une clé comme une autre.
  const o = Object.create(null) as Record<string, unknown>;
  for (const [k, x] of Object.entries(v)) if (k !== MESSAGE_INTERNE) o[k] = sansMessageInterne(x, profondeur + 1);
  return o;
}
