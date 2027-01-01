// Les sorties des entreprises (plan 26.E, E3) : le serveur de gestes d'une entreprise, sa route des signaux et l'API de Meta, rien
// d'autre. L'instance signe et bâtit le corps ; le relais lit l'adresse dans sa liste (liste.ts), jamais dans la demande, et envoie ce
// corps octet pour octet. Un refus se rend, il ne se lève pas. Le journal ne contient que des genres et des nombres.
//
// Le contrat du serveur joint : docs/clone-agent/32-contrat-gestes.md.

import { ENTETE_ENVELOPPE, ENTETE_SIGNATURE, lireEnveloppe } from "../../commun/enveloppe";
import type { AppelSigne, CanalMeta, GesteAnnonce, RefusSortie } from "../../commun/relais";
import { secretDansReponse } from "../../commun/secrets";
import { TEXTE_MAX, valeurJson } from "./borne";
import { type EntrepriseListee, lireListe, ROUTE_SIGNAUX } from "./liste";
import { DELAI, lireBorne, lireOutil, lireReponse, OUTILS_MAX, profond, VERSION_MCP } from "./mcp";

export interface EnvEntreprises {
  /** La liste fermée (liste.ts). Absente, ou en faute : aucune sortie. */
  ENTREPRISES_RELAIS?: string;
}

const HOTES_META: Record<CanalMeta, string> = { whatsapp: "graph.facebook.com", instagram: "graph.instagram.com" };
/** Celle du noyau (noyau/config.py, `version_graph`). */
const VERSION_META = "v26.0";
/** Un corps signé : les arguments d'un geste tiennent dans 50 000 signes, comme pour un titulaire, de quatre octets au plus. */
const CORPS_MAX = 200_000;

type Objet = Record<string, unknown>;
const objet = (v: unknown): v is Objet => !!v && typeof v === "object" && !Array.isArray(v);

class Refus extends Error {
  constructor(readonly motif: RefusSortie) {
    super(motif);
  }
}

// La liste, lue une fois par valeur du secret (il ne change qu'avec une nouvelle version du Worker).
let lue: { brut: string; entreprises: EntrepriseListee[] } | null = null;

function trouver(env: EnvEntreprises, empreinte: unknown): EntrepriseListee {
  const brut = env.ENTREPRISES_RELAIS;
  if (brut && lue?.brut !== brut) {
    const l = lireListe(brut);
    if ("faute" in l) console.log(JSON.stringify({ relais: "entreprises", issue: "liste-en-faute" }));
    lue = { brut, entreprises: "faute" in l ? [] : l.entreprises };
  }
  const e = brut ? lue?.entreprises.find((x) => x.empreintes.includes(empreinte as string)) : undefined;
  if (!e) throw new Refus("liste");
  return e;
}

/** Un appel, son refus rendu et sa ligne de journal ; jamais une adresse, une empreinte, un nom de geste ni une personne. */
async function sortir<T>(appel: "liste" | "geste" | "signal" | "meta", faire: (statut: (s: number) => void) => Promise<T>): Promise<T | { refus: RefusSortie }> {
  const debut = Date.now();
  let statut: number | undefined;
  const ligne = (issue: string) => console.log(JSON.stringify({ relais: "entreprises", appel, issue, statut, duree_ms: Date.now() - debut }));
  try {
    const r = await faire((s) => (statut = s));
    ligne("ok");
    return r;
  } catch (x) {
    // Une réponse trop profonde pour être lue lève aussi : elle est illisible.
    const refus = x instanceof Refus ? x.motif : (x as Error)?.name === "TimeoutError" ? "delai" : (x as Error)?.message === "réponse du serveur trop grande" ? "trop_grande" : "illisible";
    ligne(refus);
    return { refus };
  }
}

async function poster(url: string, headers: Record<string, string>, corps: Uint8Array, statut: (s: number) => void): Promise<Response> {
  const r = await fetch(url, { method: "POST", redirect: "manual", headers, body: corps as Uint8Array<ArrayBuffer>, signal: AbortSignal.timeout(DELAI) }).catch((x) => {
    throw new Refus((x as Error)?.name === "TimeoutError" ? "delai" : "injoignable");
  });
  statut(r.status);
  // Une redirection n'est jamais suivie : le serveur ne choisit pas où le relais va.
  if (r.status >= 300 && r.status < 400) {
    await r.body?.cancel();
    throw new Refus("redirection");
  }
  return r;
}

/** Le corps signé, lu comme un objet JSON ; il part tel qu'il a été reçu, jamais réécrit d'après cette lecture. */
function lireCorps(corps: unknown): Objet {
  let v: unknown;
  try {
    if (corps instanceof Uint8Array && corps.length <= CORPS_MAX) v = JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(corps));
  } catch {
    // Illisible : refusé ci-dessous.
  }
  if (!objet(v)) throw new Refus("enveloppe");
  return v;
}

/** Envoyer un appel signé à l'adresse de la liste, ou à sa route des signaux, si son enveloppe est faite pour elle. */
async function envoyerSigne(env: EnvEntreprises, d: AppelSigne, chemin: "" | typeof ROUTE_SIGNAUX, attendu: (corps: Objet, personne: string) => boolean, statut: (s: number) => void): Promise<Response> {
  const { adresse } = trouver(env, d?.entreprise);
  const url = adresse + chemin;
  const e = typeof d.enveloppe === "string" ? lireEnveloppe(d.enveloppe) : null;
  const bon =
    e !== null &&
    e.destinataire === adresse &&
    e.methode === "POST" &&
    e.chemin === new URL(url).pathname &&
    typeof d.signature === "string" && /^v1=[0-9a-f]{64}$/.test(d.signature) &&
    typeof d.cle === "string" && /^[A-Za-z0-9_-]{20,200}$/.test(d.cle) &&
    attendu(lireCorps(d.corps), e.personne);
  if (!bon) throw new Refus("enveloppe");
  const r = await poster(
    url,
    {
      [ENTETE_ENVELOPPE]: d.enveloppe,
      [ENTETE_SIGNATURE]: d.signature,
      authorization: `Bearer ${d.cle}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": VERSION_MCP,
    },
    d.corps,
    statut,
  );
  if (!r.ok) {
    await r.body?.cancel();
    throw new Refus(r.status === 401 || r.status === 403 ? "acces" : "statut");
  }
  return r;
}

/** Une demande au serveur de gestes, sans session : un appel, une réponse. */
async function demander(env: EnvEntreprises, d: AppelSigne, methode: "tools/list" | "tools/call", attendu: (params: Objet, personne: string) => boolean, statut: (s: number) => void): Promise<Objet> {
  let id: number | string = "";
  const r = await envoyerSigne(env, d, "", (c, personne) => {
    id = c.id as number | string;
    return c.jsonrpc === "2.0" && (typeof id === "string" || Number.isSafeInteger(id)) && c.method === methode && attendu(objet(c.params) ? c.params : {}, personne);
  }, statut);
  const m = await lireReponse(r, id);
  if (m?.error) throw new Refus("demande");
  if (!objet(m?.result)) throw new Refus("illisible");
  return m.result;
}

/** Une clé dans un texte, telle quelle ou derrière des échappements JSON. */
const porte = (texte: string, cle: string) => texte.includes(cle) || (JSON.stringify(valeurJson(texte)) ?? "").includes(cle);

export async function destination(env: EnvEntreprises, d: { entreprise: string }): Promise<{ adresse: string } | { refus: "liste" }> {
  try {
    return { adresse: trouver(env, d?.entreprise).adresse };
  } catch {
    return { refus: "liste" };
  }
}

export const listerGestes = (env: EnvEntreprises, d: AppelSigne): Promise<{ gestes: GesteAnnonce[] } | { refus: RefusSortie }> =>
  sortir("liste", async (statut) => {
    const r = await demander(env, d, "tools/list", (p) => p.cursor === undefined, statut);
    // Une suite annoncée : la liste reçue n'est pas entière, et l'empreinte que l'instance en garde serait fausse.
    if (!Array.isArray(r.tools) || (r.nextCursor !== undefined && r.nextCursor !== null)) throw new Refus("illisible");
    if (r.tools.length > OUTILS_MAX) throw new Refus("trop_grande");
    if (porte(JSON.stringify(r.tools), d.cle)) throw new Refus("secret");
    // Un geste mal formé refuse la liste : écarté sans rien dire, il passerait pour un geste retiré.
    const gestes = r.tools.map((o: unknown): GesteAnnonce => {
      const geste = objet(o) && objet(o.inputSchema) && typeof o.name === "string" && o.name.length <= 128 ? lireOutil(o) : null;
      const sortie = (o as Objet | null)?.outputSchema;
      if (!geste || (sortie !== undefined && (!objet(sortie) || profond(sortie, 12)))) throw new Refus("illisible");
      return { ...geste, ...(sortie ? { sortie } : {}) };
    });
    gestes.sort((a, b) => (a.nom < b.nom ? -1 : 1));
    if (gestes.some((g, i) => i > 0 && g.nom === gestes[i - 1].nom)) throw new Refus("illisible");
    return { gestes };
  });

export const appelerGeste = (env: EnvEntreprises, d: AppelSigne): Promise<{ contenu: string; erreur: boolean } | { refus: RefusSortie }> =>
  sortir("geste", async (statut) => {
    const r = await demander(env, d, "tools/call", (p, personne) => typeof p.name === "string" && !!p.name && objet(p.arguments) && !!personne, statut);
    const erreur = r.isError === true;
    // Le texte libre de la réponse n'est jamais rendu. Un geste qui échoue peut n'avoir que lui : son échec se dit sans contenu.
    const lu = r.structuredContent === undefined && erreur ? {} : r.structuredContent;
    if (!objet(lu)) throw new Refus("illisible");
    const contenu = JSON.stringify(lu);
    if (contenu.length > TEXTE_MAX) throw new Refus("trop_grande");
    if (contenu.includes(d.cle) || secretDansReponse(contenu, [lu])) throw new Refus("secret");
    return { contenu, erreur };
  });

export const remettreSignal = (env: EnvEntreprises, d: AppelSigne): Promise<{ remis: true } | { refus: RefusSortie }> =>
  sortir("signal", async (statut) => {
    const r = await envoyerSigne(env, d, ROUTE_SIGNAUX, () => true, statut);
    await r.body?.cancel();
    return { remis: true };
  });

/** L'adresse est-elle chez Meta, sur l'hôte de ce canal exactement ? Relue juste avant l'envoi : un jeton de canal ne part que là. */
export function hoteDeMeta(adresse: string, canal: CanalMeta): boolean {
  const u = URL.canParse(adresse) ? new URL(adresse) : null;
  return u?.protocol === "https:" && u.host === HOTES_META[canal];
}

export const envoyerMeta = (env: EnvEntreprises, d: { entreprise: string; canal: CanalMeta; compte: string; jeton: string; corps: Uint8Array }): Promise<{ statut: number; reponse: string } | { refus: RefusSortie }> =>
  sortir("meta", async (statut) => {
    const e = trouver(env, d?.entreprise);
    if (!Object.hasOwn(HOTES_META, d.canal) || !e[d.canal].includes(d.compte)) throw new Refus("liste");
    lireCorps(d.corps);
    if (typeof d.jeton !== "string" || !/^[A-Za-z0-9._|-]{20,1000}$/.test(d.jeton)) throw new Refus("enveloppe");
    const url = `https://${HOTES_META[d.canal]}/${VERSION_META}/${d.compte}/messages`;
    if (!hoteDeMeta(url, d.canal)) throw new Refus("enveloppe");
    const r = await poster(url, { authorization: `Bearer ${d.jeton}`, "content-type": "application/json" }, d.corps, statut);
    // Le statut est rendu tel quel, refus compris : l'instance y lit la raison de Meta.
    const reponse = await lireBorne(r);
    if (reponse.length > TEXTE_MAX) throw new Refus("trop_grande");
    if (porte(reponse, d.jeton)) throw new Refus("secret");
    return { statut: r.status, reponse };
  });
