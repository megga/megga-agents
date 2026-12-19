import { auClone, auCloneFormulaire, RefusPorte } from "@/lib/clone";
import { BORNES_PIECES, CODES_PIECES, type CodePiece, estCodePiece, statutDuRefus, texteDuRefus, tientAuMessage, verifierPieces } from "@/lib/clone-pieces";
import { cartesDuFil } from "@/lib/clone-routines";
import { TC } from "@/lib/textes-clone";

// Un message du titulaire, au clone (/messages) ou à l'un de ses agents (/agents/:id/messages) : du JSON { texte }, ou un
// formulaire multipart (lot H) avec ses pièces jointes. Les pièces sont bornées ici avant de partir (taille, nombre, total,
// type), puis remises au clone telles quelles, sous le type que le moteur reçoit ; la console n'en lit ni n'en garde rien, et
// le moteur reste juge. Seule la réponse revient (ni la route ni le détail des actions), avec ses cartes relues : les
// applications à connecter (lib/clone-outils.ts) et les routines proposées (lib/clone-routines.ts). Un tour peut prendre du
// temps : 2 minutes au plus.
//
// L'envoi rejouable (lot 2 de solidité du moteur, titulaire/envois.ts) : l'écran tire un identifiant par envoi (`?envoi=`) et le
// garde pour réessayer le même texte. Il part avec le message ; le moteur rend alors ce qui est déjà écrit au lieu de relancer
// une tâche. Après une coupure ou une panne, la route relit ce qu'est devenu l'envoi (GET /envoi) : sa réponse s'il est fini ;
// 202 et son état (« en_cours », « inconnu ») s'il ne l'est pas, pour que l'écran guette la conversation sans dire d'erreur.

const SANS_CACHE = { "cache-control": "no-store" };
const DELAI_MS = 120_000;

export const refus = (statut: number, erreur: string = TC.erreurGenerale) => Response.json({ erreur }, { status: statut, headers: SANS_CACHE });

/** Un refus propre aux pièces : son texte, son code (CODES_PIECES), son statut (celui du moteur), et le rang de la pièce en cause quand on le sait. */
const refusPiece = (code: CodePiece, piece?: number) =>
  Response.json({ erreur: texteDuRefus(code), code, ...(piece === undefined ? {} : { piece }) }, { status: statutDuRefus(code), headers: SANS_CACHE });

/** Le corps d'un formulaire au plus : les pièces ensemble, le texte et l'enveloppe du multipart. */
export const CORPS_MAX = BORNES_PIECES.total + 64 * 1024;

/** Les parties d'un formulaire au plus : une par pièce, et le texte. */
export const PARTIES_MAX = BORNES_PIECES.nombre + 1;

/**
 * Les envois avec pièces en cours, par titulaire, dans ce processus : chacun garde son corps en mémoire le temps d'être relu
 * et remis au clone. Au-delà, refusé (429), comme à la porte du clone.
 */
export const ENVOIS_SIMULTANES = 2;
const envoisEnCours = new Map<string, number>();

export type Message = { texte: string } | { formulaire: FormData };

/** La forme d'un identifiant d'envoi, celle que le moteur admet (titulaire/envois.ts). */
export const FORME_ENVOI = /^[\w-]{8,64}$/;

/** L'identifiant d'envoi de la requête (`?envoi=`) : absent, undefined ; mal formé, null (refusé). */
export function envoiDe(requete: Request): string | undefined | null {
  const v = new URL(requete.url).searchParams.get("envoi");
  if (v === null) return undefined;
  return FORME_ENVOI.test(v) ? v : null;
}

/** Ce qu'un envoi déjà reçu par le moteur est devenu, quand ce n'est pas une réponse : 202, sans cache. */
const pasFini = (etat: "en_cours" | "inconnu") => Response.json({ etat }, { status: 202, headers: SANS_CACHE });

const estFormulaire = (entete: string) => entete.split(";")[0].trim().toLowerCase() === "multipart/form-data";

/**
 * La frontière du formulaire (RFC 2046 : 70 caractères au plus, parmi ceux qu'elle admet) ; null sinon. Elle est redonnée telle
 * quelle à l'analyse du corps : le comptage des parties et l'analyse lisent les mêmes délimiteurs.
 */
function frontiere(entete: string): string | null {
  const m = entete.match(/;\s*boundary=(?:"([^"\r\n]{1,70})"|([^\s;"]{1,70}))/i);
  const b = m ? (m[1] ?? m[2]) : null;
  return b && /^[0-9A-Za-z'()+_,\-./:=? ]*[0-9A-Za-z'()+_,\-./:=?]$/.test(b) ? b : null;
}

/** Les débuts du motif dans `o` (qui commence par un saut de ligne, absent du reste du motif : la recherche reste linéaire). */
function compter(o: Uint8Array, motif: Uint8Array, debutsAvant = o.length): number {
  let n = 0;
  for (let i = o.indexOf(0x0a); i >= 0 && i < debutsAvant && i <= o.length - motif.length; i = o.indexOf(0x0a, i + 1)) {
    let j = 1;
    while (j < motif.length && o[i + j] === motif[j]) j++;
    if (j === motif.length) n++;
  }
  return n;
}

/**
 * Les délimiteurs du corps, comptés au fil des morceaux, sans rien découper : « --frontière » en tête du corps ou après un saut
 * de ligne (CRLF, ou LF seul). Un délimiteur à cheval sur deux morceaux compte une fois.
 */
function compteurDeDelimiteurs(b: string): (morceau: Uint8Array) => number {
  const motif = new TextEncoder().encode(`\n--${b}`);
  // Le corps commence comme après un saut de ligne : son premier délimiteur compte aussi.
  let reste: Uint8Array = Uint8Array.of(0x0a);
  let n = 0;
  return (morceau) => {
    const jonction = new Uint8Array(reste.length + Math.min(morceau.length, motif.length - 1));
    jonction.set(reste);
    jonction.set(morceau.subarray(0, motif.length - 1), reste.length);
    n += compter(jonction, motif, reste.length) + compter(morceau, motif);
    const fin = new Uint8Array(reste.length + morceau.length > motif.length - 1 ? motif.length - 1 : reste.length + morceau.length);
    if (morceau.length >= fin.length) fin.set(morceau.subarray(morceau.length - fin.length));
    else {
      fin.set(reste.subarray(reste.length - (fin.length - morceau.length)));
      fin.set(morceau, fin.length - morceau.length);
    }
    reste = fin;
    return n;
  };
}

/**
 * Le corps lu en morceaux, jamais au-delà de `max` octets ni de PARTIES_MAX parties (le dernier délimiteur ferme le corps) :
 * « trop » ou « parties » sinon, dès que la borne est passée ; null s'il est illisible.
 */
async function lireBorne(requete: Request, max: number, b: string): Promise<Uint8Array<ArrayBuffer>[] | "trop" | "parties" | null> {
  if (!requete.body) return null;
  const lecteur = requete.body.getReader();
  const delimiteurs = compteurDeDelimiteurs(b);
  const morceaux: Uint8Array<ArrayBuffer>[] = [];
  let n = 0;
  try {
    for (;;) {
      const { done, value } = await lecteur.read();
      if (done) break;
      n += value.byteLength;
      const trop = n > max ? "trop" : delimiteurs(value) - 1 > PARTIES_MAX ? "parties" : null;
      if (trop) {
        await lecteur.cancel().catch(() => {});
        return trop;
      }
      morceaux.push(value as Uint8Array<ArrayBuffer>);
    }
  } catch {
    return null;
  }
  return morceaux;
}

/** Les morceaux lus, rendus en flux : chacun est lâché dès qu'il est passé (le corps n'est pas recopié d'un bloc). */
function fluxDe(morceaux: Uint8Array<ArrayBuffer>[]): ReadableStream<Uint8Array<ArrayBuffer>> {
  return new ReadableStream({
    pull(c) {
      const m = morceaux.shift();
      if (m) c.enqueue(m);
      else c.close();
    },
  });
}

/**
 * Le message envoyé par l'écran, relu avant de partir : { texte } (JSON, comme avant le lot H), ou le formulaire à remettre
 * au clone (un champ « texte », 4 000 signes au plus, vide seulement s'il y a une pièce ; un champ « pieces » par pièce). Sinon,
 * la réponse de refus, rien n'étant parti. Les parties sont comptées dans les octets, avant l'analyse du formulaire.
 */
export async function messageDe(requete: Request): Promise<Message | Response> {
  const entete = requete.headers.get("content-type") ?? "";
  if (!estFormulaire(entete)) {
    const c = (await requete.json().catch(() => null)) as { texte?: unknown } | null;
    const texte = typeof c?.texte === "string" ? c.texte.trim() : "";
    if (!texte || texte.length > BORNES_PIECES.texte) return refus(400, TC.erreurChamps);
    return { texte };
  }
  const b = frontiere(entete);
  if (!b) return refus(400, TC.erreurChamps);
  // Annoncé trop lourd, il n'est pas lu ; lu, jamais au-delà des bornes.
  if (Number(requete.headers.get("content-length") ?? 0) > CORPS_MAX) return refusPiece(CODES_PIECES.total);
  const corps = await lireBorne(requete, CORPS_MAX, b);
  if (corps === "trop") return refusPiece(CODES_PIECES.total);
  if (corps === "parties") return refusPiece(CODES_PIECES.nombre);
  const lu = corps ? await new Response(fluxDe(corps), { headers: { "content-type": `multipart/form-data; boundary="${b}"` } }).formData().catch(() => null) : null;
  if (!lu) return refus(400, TC.erreurChamps);
  const textes = lu.getAll("texte");
  const fichiers = lu.getAll("pieces");
  if (textes.length > 1 || typeof (textes[0] ?? "") !== "string" || fichiers.some((f) => typeof f === "string")) return refus(400, TC.erreurChamps);
  const texte = String(textes[0] ?? "").trim();
  if (texte.length > BORNES_PIECES.texte) return refus(400, TC.erreurChamps);
  const pieces = fichiers as File[];
  const v = verifierPieces(pieces.map((f) => ({ nom: f.name, taille: f.size, type: f.type })));
  if ("code" in v) return refusPiece(v.code, v.piece);
  if (!v.pieces.length) return texte ? { texte } : refus(400, TC.erreurChamps);
  // Rien d'autre ne part que le texte et les pièces : leurs octets tels quels, leur nom relu, le type que reçoit le moteur.
  const formulaire = new FormData();
  formulaire.set("texte", texte);
  v.pieces.forEach((p, i) => formulaire.append("pieces", new File([pieces[i]], p.nom, { type: p.type })));
  return { formulaire };
}

/**
 * Faute d'un code de CODES_PIECES, le refus du moteur pour un message avec pièces se reconnaît à son statut : trop lourd
 * (413), type refusé (415), rien à lire (422).
 */
const PAR_STATUT: Readonly<Record<number, CodePiece>> = { 413: CODES_PIECES.tropLourde, 415: CODES_PIECES.type, 422: CODES_PIECES.illisible };

function refusDePiece(e: unknown, avecPieces: boolean): Response | null {
  if (!(e instanceof RefusPorte) || !avecPieces) return null;
  const code = estCodePiece(e.code) ? e.code : PAR_STATUT[e.statut];
  if (!code) return null;
  // Les documents pleins, le plafond du jour, le modèle de vision en panne : aucune pièce n'en porte la marque.
  return refusPiece(code, !tientAuMessage(code) && e.piece !== undefined && e.piece < BORNES_PIECES.nombre ? e.piece : undefined);
}

/**
 * Le message de la requête, relu puis remis au clone (`chemin` : /messages, ou /agents/:id/messages). Un envoi avec pièces
 * prend une place parmi les ENVOIS_SIMULTANES du titulaire avant que son corps ne soit lu, et la rend à la fin.
 */
export async function envoyerMessage(requete: Request, titulaire: string, chemin: string, o: { agent?: boolean } = {}): Promise<Response> {
  const envoi = envoiDe(requete);
  if (envoi === null) return refus(400, TC.erreurChamps);
  const avecPieces = estFormulaire(requete.headers.get("content-type") ?? "");
  if (avecPieces) {
    const n = envoisEnCours.get(titulaire) ?? 0;
    if (n >= ENVOIS_SIMULTANES) return refus(429, TC.erreurTropVite);
    envoisEnCours.set(titulaire, n + 1);
  }
  try {
    const m = await messageDe(requete);
    return m instanceof Response ? m : await envoyerAuClone(titulaire, chemin, m, { ...o, ...(envoi ? { envoi } : {}) });
  } finally {
    if (avecPieces) {
      const n = (envoisEnCours.get(titulaire) ?? 1) - 1;
      if (n > 0) envoisEnCours.set(titulaire, n);
      else envoisEnCours.delete(titulaire);
    }
  }
}

type Reponse = { reponse?: string; cartes?: unknown; attente?: unknown; rejoue?: unknown };

/** La réponse du moteur rendue à l'écran ; un envoi rejoué qui n'est pas fini : 202 et son état. */
function rendre(r: Reponse): Response {
  if (r.rejoue === "en_cours" || r.rejoue === "inconnu") return pasFini(r.rejoue);
  const cartes = cartesDuFil(r.cartes);
  // Le clone qui attend (lot 3 de l'audit, 3.5) : l'écran se relit, l'avis de l'argent en tête et sans saisie.
  const attente = typeof r.attente === "string" && /^[a-z]{1,20}$/.test(r.attente) ? { attente: r.attente } : {};
  return Response.json({ reponse: typeof r.reponse === "string" ? r.reponse : "", ...(cartes.length ? { cartes } : {}), ...attente }, { headers: SANS_CACHE });
}

/** 5 secondes pour relire un envoi après une coupure : la réponse de l'écran n'attend presque pas plus. */
const RELIRE_MS = 5_000;

/**
 * Ce qu'est devenu un envoi que la console a perdu de vue (coupure, panne) : rendu comme une réponse, ou null quand le moteur
 * ne le connaît pas, l'a vu tomber en panne, ou ne répond pas (la panne d'avant reste).
 */
async function relireEnvoi(titulaire: string, envoi: string): Promise<Response | null> {
  const r = await auClone<Reponse>(titulaire, `/envoi?envoi=${envoi}`, undefined, process.env, RELIRE_MS).catch(() => null);
  if (!r || (r.rejoue !== "fini" && r.rejoue !== "en_cours" && r.rejoue !== "inconnu")) return null;
  return rendre(r);
}

/**
 * Le message au clone (`chemin` : /messages, ou /agents/:id/messages), et sa réponse relue. Les refus : une pièce (son code et
 * son statut), trop de messages (429), un message refusé (400) ; pour un agent, introuvable (404) ou indisponible (409) ; une
 * panne sinon, sauf quand l'envoi relu (`envoi`) dit mieux.
 */
export async function envoyerAuClone(titulaire: string, chemin: string, m: Message, o: { agent?: boolean; envoi?: string } = {}): Promise<Response> {
  const vers = o.envoi ? `${chemin}?envoi=${o.envoi}` : chemin;
  try {
    const r =
      "formulaire" in m
        ? await auCloneFormulaire<Reponse>(titulaire, vers, m.formulaire, process.env, DELAI_MS)
        : await auClone<Reponse>(titulaire, vers, { texte: m.texte }, process.env, DELAI_MS);
    return rendre(r);
  } catch (e) {
    const statut = e instanceof RefusPorte ? e.statut : 503;
    console.error(o.agent ? "message à un agent :" : "message au clone :", statut);
    const piece = refusDePiece(e, "formulaire" in m);
    if (piece) return piece;
    if (statut === 429) return refus(429, TC.erreurTropVite);
    if (o.agent && (statut === 404 || statut === 409)) return refus(statut);
    if (statut === 400) return refus(400);
    // Coupée ou en panne : la tâche a pu partir et aller au bout. L'envoi relu le dit.
    return (o.envoi ? await relireEnvoi(titulaire, o.envoi) : null) ?? refus(503);
  }
}
