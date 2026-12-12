// Le client MCP du relais (lot C4.6a) : parler à un serveur d'outils tiers, en HTTP « Streamable » (JSON-RPC 2.0), et rien
// d'autre. Le relais ne garde rien entre deux appels ; il ne voit ni la base ni la clé du titulaire, seulement l'adresse
// du serveur, un jeton éventuel et les arguments déjà contrôlés par l'instance. Le journal ne contient que des genres et
// des nombres.

import { CATALOGUE, CATALOGUE_ESSAI, type OutilTiers, type ReponseTiers } from "../../commun/tiers";
import { reponseBornee, valeurJson } from "./borne";

const DELAI = 15_000;
/** Une réponse plus grande est refusée : un serveur ne remplit pas la mémoire du relais. */
const REPONSE_MAX = 1_000_000;
/** Les outils gardés d'un serveur, au plus (sous-lot 26.2), comme pour une application. */
const OUTILS_MAX = 1000;
const VERSION_MCP = "2025-06-18";

/**
 * L'adresse d'un serveur : en HTTPS, un nom de domaine (jamais une adresse IP), sans identifiants ni port inhabituel,
 * jamais une machine du réseau local. Une adresse qui ne passe pas est refusée avant tout appel.
 */
export function adresseServeur(brut: string): URL {
  let u: URL;
  try {
    u = new URL(brut);
  } catch {
    throw new Error("adresse du serveur invalide");
  }
  const hote = u.hostname.toLowerCase();
  const interdit =
    u.protocol !== "https:" ||
    !!u.username ||
    !!u.password ||
    (u.port !== "" && u.port !== "443") ||
    !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(hote) ||
    /(^|\.)(localhost|local|internal|intranet|lan|home|corp)$/.test(hote) ||
    brut.length > 500;
  if (interdit) throw new Error("adresse du serveur invalide");
  u.hash = "";
  // Le relais ne parle qu'aux adresses de sa liste : le catalogue de MEGGA (le serveur des essais est sur un domaine qui ne
  // mène nulle part en ligne). L'ouverture à tout serveur (lot C4.6d) passera par une décision de Julien.
  const permises = [...CATALOGUE, ...CATALOGUE_ESSAI].map((c) => c.url);
  if (!permises.includes(`${u.origin}${u.pathname}`)) throw new Error("adresse du serveur invalide");
  return u;
}

/** Le corps d'une réponse, lu par morceaux : au-delà de la limite, la lecture s'arrête et la réponse est refusée. */
export async function lireBorne(r: Response): Promise<string> {
  const longueur = Number(r.headers.get("content-length"));
  if (Number.isFinite(longueur) && longueur > REPONSE_MAX) {
    await r.body?.cancel();
    throw new Error("réponse du serveur trop grande");
  }
  if (!r.body) return "";
  const lecteur = r.body.getReader();
  const morceaux: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await lecteur.read();
    if (done) break;
    total += value.byteLength;
    if (total > REPONSE_MAX) {
      await lecteur.cancel();
      throw new Error("réponse du serveur trop grande");
    }
    morceaux.push(value);
  }
  const tout = new Uint8Array(total);
  let i = 0;
  for (const m of morceaux) {
    tout.set(m, i);
    i += m.byteLength;
  }
  return new TextDecoder().decode(tout);
}

type Message = { jsonrpc?: string; id?: number | string; result?: unknown; error?: { code?: number; message?: string } };

/** La réponse d'un serveur : du JSON, ou un flux d'événements (« data: … ») dont on garde le message attendu. */
async function lireReponse(r: Response, id: number): Promise<Message | null> {
  const texte = await lireBorne(r);
  const type = r.headers.get("content-type") ?? "";
  const messages: Message[] = [];
  if (type.includes("text/event-stream")) {
    for (const bloc of texte.split(/\r?\n\r?\n/)) {
      const donnees = bloc
        .split(/\r?\n/)
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).trimStart())
        .join("\n");
      if (!donnees) continue;
      try {
        messages.push(JSON.parse(donnees) as Message);
      } catch {
        // Un événement illisible : ignoré.
      }
    }
  } else if (texte.trim()) {
    try {
      const v = JSON.parse(texte) as Message | Message[];
      messages.push(...(Array.isArray(v) ? v : [v]));
    } catch {
      throw new Error("réponse du serveur illisible");
    }
  }
  return messages.find((m) => m && m.id === id) ?? null;
}

/** Une session avec un serveur : l'initialisation, puis les requêtes, avec son identifiant de session s'il en donne un. */
class Session {
  private session: string | null = null;
  private suivant = 1;
  constructor(
    private readonly url: URL,
    private readonly jeton?: string,
  ) {}

  private async envoyer(corps: unknown): Promise<Response> {
    const r = await fetch(this.url, {
      method: "POST",
      redirect: "manual",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": VERSION_MCP,
        ...(this.session ? { "mcp-session-id": this.session } : {}),
        ...(this.jeton ? { authorization: `Bearer ${this.jeton}` } : {}),
      },
      body: JSON.stringify(corps),
      signal: AbortSignal.timeout(DELAI),
    }).catch(() => {
      throw new Error("serveur d'outils injoignable");
    });
    console.log(JSON.stringify({ relais: "outils-tiers", statut: r.status }));
    // Une redirection n'est jamais suivie : le serveur ne choisit pas où le relais va.
    if (r.status >= 300 && r.status < 400) throw new Error("serveur d'outils : redirection refusée");
    // 401 : le jeton n'est plus bon (l'instance le renouvelle) ; 403 : un accès que le jeton n'a pas, une erreur ordinaire.
    if (r.status === 401) throw new Error("serveur d'outils : accès refusé");
    if (r.status === 403) throw new Error("serveur d'outils : accès interdit");
    if (!r.ok && r.status !== 202) throw new Error(`serveur d'outils indisponible (${r.status})`);
    return r;
  }

  async demander(methode: string, params: Record<string, unknown>): Promise<unknown> {
    const id = this.suivant++;
    let m: Message | null;
    try {
      const r = await this.envoyer({ jsonrpc: "2.0", id, method: methode, params });
      const s = r.headers.get("mcp-session-id");
      if (s && /^[\x21-\x7e]{1,200}$/.test(s)) this.session = s;
      m = await lireReponse(r, id);
    } catch (x) {
      // Un appel parti sans réponse a pu se faire chez le serveur : le modèle ne le refait pas, et le dit au titulaire.
      // De même après une panne (5xx d'une passerelle devant le serveur) ou une réponse illisible ou trop grande : l'outil a pu
      // tourner avant (relecture de l'audit, 25.11.2026 ; comme Composio en C4.6c).
      if (methode === "tools/call" && (x as Error).message === "serveur d'outils injoignable") throw new Error("incertain : le serveur d'outils n'a pas répondu");
      if (methode === "tools/call" && (x as Error).name === "TimeoutError") throw new Error("incertain : le serveur d'outils n'a pas répondu");
      if (methode === "tools/call" && /^serveur d'outils indisponible \(5\d\d\)$|^réponse du serveur (trop grande|illisible)$/.test((x as Error).message))
        throw new Error("incertain : le serveur d'outils n'a pas répondu clairement");
      throw x;
    }
    if (!m && methode === "tools/call") throw new Error("incertain : le serveur d'outils n'a pas répondu clairement");
    if (!m) throw new Error("serveur d'outils : pas de réponse");
    if (m.error) throw new Error("serveur d'outils : demande refusée");
    return m.result;
  }

  async ouvrir(): Promise<void> {
    await this.demander("initialize", { protocolVersion: VERSION_MCP, capabilities: {}, clientInfo: { name: "MEGGA", version: "1" } });
    const r = await this.envoyer({ jsonrpc: "2.0", method: "notifications/initialized" });
    await r.body?.cancel();
  }
}

/** La profondeur d'un schéma, comptée jusqu'à une limite : un schéma sans fond est écarté, jamais parcouru. */
function profond(v: unknown, limite: number): boolean {
  if (!v || typeof v !== "object") return false;
  if (limite <= 0) return true;
  return Object.values(v as object).some((w) => profond(w, limite - 1));
}

const texteBorne = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

export async function listerOutilsTiers(d: { url: string; jeton?: string }): Promise<{ outils: OutilTiers[]; ecart?: number }> {
  const s = new Session(adresseServeur(d.url), d.jeton);
  await s.ouvrir();
  let outils: OutilTiers[] = [];
  let curseur: string | undefined;
  const vus = new Set<string>();
  // Cinq pages au plus : un serveur ne déroule pas une liste sans fin.
  for (let page = 0; page < 5; page++) {
    const r = (await s.demander("tools/list", curseur ? { cursor: curseur } : {})) as { tools?: unknown[]; nextCursor?: unknown };
    // Une page qui ne redonne que des noms déjà lus (un serveur qui tourne en rond) : la lecture s'arrête. Une page vide, ou
    // dont les outils sont écartés, ne l'arrête pas.
    const noms = (Array.isArray(r?.tools) ? r.tools : []).map((o) => (o as { name?: unknown })?.name).filter((n): n is string => typeof n === "string" && !!n);
    if (noms.length && noms.every((n) => vus.has(n))) {
      curseur = undefined;
      break;
    }
    for (const n of noms) vus.add(n);
    for (const o of Array.isArray(r?.tools) ? r.tools : []) {
      const x = o as { name?: unknown; description?: unknown; inputSchema?: unknown; annotations?: unknown };
      if (typeof x.name !== "string" || !x.name || profond(x.inputSchema, 12)) continue;
      const a = (x.annotations && typeof x.annotations === "object" ? x.annotations : {}) as Record<string, unknown>;
      const indice = (k: string) => (typeof a[k] === "boolean" ? { [k]: a[k] as boolean } : {});
      outils.push({
        nom: x.name.slice(0, 128),
        description: texteBorne(x.description, 2000),
        schema: x.inputSchema && typeof x.inputSchema === "object" && !Array.isArray(x.inputSchema) ? (x.inputSchema as Record<string, unknown>) : { type: "object" },
        annotations: { ...indice("readOnlyHint"), ...indice("destructiveHint"), ...indice("idempotentHint"), ...indice("openWorldHint") },
      });
    }
    curseur = typeof r?.nextCursor === "string" && r.nextCursor ? r.nextCursor : undefined;
    if (!curseur) break;
  }
  // Les 1 000 premiers dans l'ordre de leur nom (sous-lot 26.2) : la même liste, la même coupe. L'écart est rendu en nombre
  // (une page de plus restée à lire compte pour un).
  outils.sort((a, b) => (a.nom < b.nom ? -1 : a.nom > b.nom ? 1 : 0));
  const ecart = Math.max(0, outils.length - OUTILS_MAX) + (curseur ? 1 : 0);
  outils = outils.slice(0, OUTILS_MAX);
  return { outils, ...(ecart ? { ecart } : {}) };
}

export async function appelerOutilTiers(d: { url: string; jeton?: string; outil: string; arguments: Record<string, unknown> }): Promise<ReponseTiers> {
  if (!d.outil || d.outil.length > 128 || !d.arguments || typeof d.arguments !== "object" || Array.isArray(d.arguments)) throw new Error("demande invalide");
  if (JSON.stringify(d.arguments).length > 50_000) throw new Error("demande invalide");
  const s = new Session(adresseServeur(d.url), d.jeton);
  await s.ouvrir();
  const r = (await s.demander("tools/call", { name: d.outil, arguments: d.arguments })) as { content?: unknown[]; isError?: unknown; structuredContent?: unknown };
  // Seulement le texte : ni image, ni lien vers une ressource, ni fichier.
  // Les textes entiers (la réponse est déjà bornée à REPONSE_MAX), puis les secrets et la borne, dite par un drapeau (borne.ts).
  // Chaque texte en JSON est lu à part, comme une réponse (relevé du 11.12.2026, choix de Julien).
  const textes = (Array.isArray(r?.content) ? r.content : [])
    .map((c) => (c && typeof c === "object" && (c as { type?: unknown }).type === "text" && typeof (c as { text?: unknown }).text === "string" ? ((c as { text: string }).text) : ""))
    .filter(Boolean);
  const lues = textes.map(valeurJson);
  if (!textes.length && r?.structuredContent && typeof r.structuredContent === "object") {
    textes.push(JSON.stringify(r.structuredContent));
    lues.push(r.structuredContent);
  }
  return reponseBornee(textes.join("\n"), r?.isError === true, lues);
}
