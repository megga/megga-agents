import { auClone, auCloneFormulaire, RefusPorte } from "@/lib/clone";
import { BORNES_PIECES, CODES_PIECES, type CodePiece, estCodePiece, statutDuRefus, texteDuRefus, tientAuMessage, verifierPieces } from "@/lib/clone-pieces";
import { cartesConnexion } from "@/lib/clone-outils";
import { TC } from "@/lib/textes-clone";

// Un message du titulaire, au clone (/messages) ou à l'un de ses agents (/agents/:id/messages) : du JSON { texte }, ou un
// formulaire multipart (lot H) avec ses pièces jointes. Les pièces sont bornées ici avant de partir (taille, nombre, total,
// type), puis remises au clone telles quelles, sous le type que le moteur reçoit ; la console n'en lit ni n'en garde rien, et
// le moteur reste juge. Seule la réponse revient (ni la route ni le détail des actions), avec ses cartes d'applications à
// connecter, relues (lib/clone-outils.ts). Un tour peut prendre du temps : 2 minutes au plus.

const SANS_CACHE = { "cache-control": "no-store" };
const DELAI_MS = 120_000;

export const refus = (statut: number, erreur: string = TC.erreurGenerale) => Response.json({ erreur }, { status: statut, headers: SANS_CACHE });

/** Un refus propre aux pièces : son texte, son code (CODES_PIECES), son statut (celui du moteur), et le rang de la pièce en cause quand on le sait. */
const refusPiece = (code: CodePiece, piece?: number) =>
  Response.json({ erreur: texteDuRefus(code), code, ...(piece === undefined ? {} : { piece }) }, { status: statutDuRefus(code), headers: SANS_CACHE });

/** Le corps d'un formulaire au plus : les pièces ensemble, le texte et l'enveloppe du multipart. */
export const CORPS_MAX = BORNES_PIECES.total + 64 * 1024;

export type Message = { texte: string } | { formulaire: FormData };

/** Le corps lu, jamais au-delà de `max` octets ; « trop » sinon, null s'il est illisible. */
async function lireBorne(requete: Request, max: number): Promise<Blob | "trop" | null> {
  if (!requete.body) return null;
  const lecteur = requete.body.getReader();
  const morceaux: Uint8Array<ArrayBuffer>[] = [];
  let n = 0;
  try {
    for (;;) {
      const { done, value } = await lecteur.read();
      if (done) break;
      n += value.byteLength;
      if (n > max) {
        await lecteur.cancel().catch(() => {});
        return "trop";
      }
      morceaux.push(value as Uint8Array<ArrayBuffer>);
    }
  } catch {
    return null;
  }
  return new Blob(morceaux);
}

/**
 * Le message envoyé par l'écran, relu avant de partir : { texte } (JSON, comme avant le lot H), ou le formulaire à remettre
 * au clone (un champ « texte », 4 000 signes au plus, vide seulement s'il y a une pièce ; un champ « pieces » par pièce). Sinon,
 * la réponse de refus, rien n'étant parti.
 */
export async function messageDe(requete: Request): Promise<Message | Response> {
  const entete = requete.headers.get("content-type") ?? "";
  if (entete.split(";")[0].trim().toLowerCase() !== "multipart/form-data") {
    const c = (await requete.json().catch(() => null)) as { texte?: unknown } | null;
    const texte = typeof c?.texte === "string" ? c.texte.trim() : "";
    if (!texte || texte.length > BORNES_PIECES.texte) return refus(400, TC.erreurChamps);
    return { texte };
  }
  // Annoncé trop lourd, il n'est pas lu ; lu, jamais au-delà de la borne.
  if (Number(requete.headers.get("content-length") ?? 0) > CORPS_MAX) return refusPiece(CODES_PIECES.total);
  const corps = await lireBorne(requete, CORPS_MAX);
  if (corps === "trop") return refusPiece(CODES_PIECES.total);
  const lu = corps ? await new Response(corps, { headers: { "content-type": entete } }).formData().catch(() => null) : null;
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
 * Le message au clone (`chemin` : /messages, ou /agents/:id/messages), et sa réponse relue. Les refus : une pièce (son code et
 * son statut), trop de messages (429), un message refusé (400) ; pour un agent, introuvable (404) ou indisponible (409) ; une
 * panne sinon.
 */
export async function envoyerAuClone(titulaire: string, chemin: string, m: Message, o: { agent?: boolean } = {}): Promise<Response> {
  try {
    type Reponse = { reponse?: string; cartes?: unknown; attente?: unknown };
    const r =
      "formulaire" in m
        ? await auCloneFormulaire<Reponse>(titulaire, chemin, m.formulaire, process.env, DELAI_MS)
        : await auClone<Reponse>(titulaire, chemin, { texte: m.texte }, process.env, DELAI_MS);
    const cartes = cartesConnexion(r.cartes).map((c) => ({ genre: "connexion" as const, ...c }));
    // Le clone qui attend (lot 3 de l'audit, 3.5) : l'écran se relit, l'avis de l'argent en tête et sans saisie.
    const attente = typeof r.attente === "string" && /^[a-z]{1,20}$/.test(r.attente) ? { attente: r.attente } : {};
    return Response.json({ reponse: typeof r.reponse === "string" ? r.reponse : "", ...(cartes.length ? { cartes } : {}), ...attente }, { headers: SANS_CACHE });
  } catch (e) {
    const statut = e instanceof RefusPorte ? e.statut : 503;
    console.error(o.agent ? "message à un agent :" : "message au clone :", statut);
    const piece = refusDePiece(e, "formulaire" in m);
    if (piece) return piece;
    if (statut === 429) return refus(429, TC.erreurTropVite);
    if (o.agent && (statut === 404 || statut === 409)) return refus(statut);
    return statut === 400 ? refus(400) : refus(503);
  }
}
