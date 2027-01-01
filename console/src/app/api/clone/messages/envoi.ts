import { auClone, auCloneFormulaire, RefusPorte } from "@/lib/clone";
import { BORNES_PIECES, CODES_PIECES, type CodePiece, estCodePiece, nomEnvoye, statutDuRefus, texteDuRefus, tientAuMessage, verifierPieces } from "@/lib/clone-pieces";
import { lirePhotos, lirePhotosDuFormulaire, PHOTOS_PERDUES } from "@/lib/clone-photos";
import { cartesDuFil } from "@/lib/clone-routines";
import { corpsDuMessage, lireTransmis, lireTransmisDuFormulaire } from "@/lib/clone-transmis";
import { type Delais, jsonBorne, type Morceaux, morceauxAuRythme } from "@/lib/corps-borne";
import { avecPlace, ENVOI_MAX } from "@/lib/corps-en-vol";
import { TC } from "@/lib/textes-clone";

// Un message du titulaire, au clone (/messages) ou à l'un de ses agents (/agents/:id/messages) : du JSON { texte }, ou un
// formulaire multipart (lot H) avec ses pièces jointes. Il peut déclarer les textes qu'un agent y a transmis (le champ
// « transmis », lib/clone-transmis.ts) : relus et bornés ici comme à la porte, puis relayés ; sans eux, rien ne change. Les pièces sont bornées ici avant de partir (taille, nombre, total,
// type), puis remises au clone telles quelles, sous le type que le moteur reçoit ; la console n'en lit ni n'en garde rien, et
// le moteur reste juge. Il peut aussi porter des photos d'une annonce, déjà déposées (agents/[id]/photos) : leurs identifiants
// seuls (lib/clone-photos.ts) ; son texte peut alors être vide. Seule la réponse revient (ni la route ni le détail des actions), avec ses cartes relues : les
// tâches confiées à un agent (lib/clone-confiee.ts), les applications à connecter (lib/clone-outils.ts) et les routines proposées (lib/clone-routines.ts). Un tour peut prendre du
// temps : 2 minutes au plus.

const SANS_CACHE = { "cache-control": "no-store" };
const DELAI_MS = 120_000;

export const refus = (statut: number, erreur: string = TC.erreurGenerale) => Response.json({ erreur }, { status: statut, headers: SANS_CACHE });

/** Un refus propre aux pièces : son texte, son code (CODES_PIECES), son statut (celui du moteur), et le rang de la pièce en cause quand on le sait. */
const refusPiece = (code: CodePiece, piece?: number) =>
  Response.json({ erreur: texteDuRefus(code), code, ...(piece === undefined ? {} : { piece }) }, { status: statutDuRefus(code), headers: SANS_CACHE });

/** Le corps d'un formulaire au plus : les pièces ensemble, le texte et l'enveloppe du multipart. */
export const CORPS_MAX = ENVOI_MAX;

/** Les parties d'un formulaire au plus : une par pièce, le texte, les textes transmis, et les identifiants des photos. */
export const PARTIES_MAX = BORNES_PIECES.nombre + 3;

/** L'en-tête d'une partie au plus, en octets : un nom de pièce de 64 Ko y tient, à trois octets par signe. Bien plus qu'un vrai. */
export const EN_TETE_MAX = 200 * 1024;

/**
 * Les envois avec pièces en cours, par titulaire, dans ce processus, petits ou gros. Au-delà, refusé (429), comme à la porte
 * du clone. Un gros envoi tient aussi une place en octets, parmi ceux de tous les titulaires (lib/corps-en-vol.ts, « envois »).
 */
export const ENVOIS_SIMULTANES = 2;
const envoisEnCours = new Map<string, number>();

export type Message = { texte: string; transmis?: string[]; photos?: string[] } | { formulaire: FormData };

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

/** Les débuts du motif dans `o`, avant `debutsAvant` (il commence par un saut de ligne, absent de sa suite : aucun n'en couvre un autre). */
function compter(o: Uint8Array, motif: Uint8Array, debutsAvant = o.length): number {
  const vue = Buffer.from(o.buffer, o.byteOffset, o.byteLength);
  let n = 0;
  for (let i = vue.indexOf(motif); i >= 0 && i < debutsAvant; i = vue.indexOf(motif, i + motif.length)) n++;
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
 * Les en-têtes des parties, mesurés au fil des morceaux : vrai dès que l'un dépasse EN_TETE_MAX, ou qu'il y en a trop. Un
 * en-tête va d'un délimiteur à la première ligne vide, comme l'analyse le lit ; le délimiteur qui ferme le corps n'en a pas, et
 * rien n'est lu après lui. Un corps admis a `parties` + 2 délimiteurs au plus : un par partie, celui qui le ferme, et le
 * premier quand il suit un préambule sans saut de ligne.
 */
function mesureDesEnTetes(b: string, parties: number): (morceau: Uint8Array) => boolean {
  const delimiteur = Buffer.from(`--${b}`);
  const ligneVide = Buffer.from("\r\n\r\n");
  let reste = Buffer.alloc(0); // la fin du morceau d'avant, où un motif peut commencer
  let lus = -1; // les octets déjà passés de l'en-tête en cours ; -1 hors d'un en-tête
  let vus = 0; // les délimiteurs passés
  let ferme = false;
  return (morceau) => {
    if (ferme) return false;
    let vue = Buffer.concat([reste, morceau]);
    for (;;) {
      if (lus < 0) {
        const d = vue.indexOf(delimiteur);
        if (d < 0) {
          reste = vue.subarray(Math.max(0, vue.length - delimiteur.length + 1));
          return false;
        }
        if (++vus > parties + 2) return true;
        vue = vue.subarray(d + delimiteur.length);
        lus = 0;
      }
      if (lus === 0 && vue[0] === 0x2d && vue[1] === 0x2d) {
        ferme = true;
        return false;
      }
      const fin = vue.indexOf(ligneVide);
      if (fin < 0) {
        const passes = Math.max(0, vue.length - ligneVide.length + 1);
        lus += passes;
        reste = vue.subarray(passes);
        return lus > EN_TETE_MAX;
      }
      if (lus + fin > EN_TETE_MAX) return true;
      vue = vue.subarray(fin + ligneVide.length);
      lus = -1;
    }
  };
}

/** Comment lire un formulaire : jamais au-delà de `max` octets ; s'il tient une place, dans ces délais. */
export type Lecture = { max: number; delais?: Delais };

/**
 * Le corps lu en blocs, jamais au-delà de `max` octets, de `parties` parties (le dernier délimiteur ferme le corps) ni
 * d'EN_TETE_MAX octets par en-tête : « trop », « parties » ou « entete » sinon, dès qu'une borne est passée ; null s'il est
 * illisible, ou hors de ses délais.
 */
function lireFormulaire(requete: Request, b: string, { max, delais }: Lecture, parties: number): Promise<Morceaux | "trop" | "parties" | "entete" | null> {
  const delimiteurs = compteurDeDelimiteurs(b);
  const enTeteTropLong = mesureDesEnTetes(b, parties);
  return morceauxAuRythme(requete, max, delais, (m) => (delimiteurs(m) - 1 > parties ? "parties" : enTeteTropLong(m) ? "entete" : null));
}

/** Les blocs lus, rendus en flux : chacun est lâché dès qu'il est passé (le corps n'est pas recopié en entier). */
function fluxDe(blocs: Morceaux): ReadableStream<Uint8Array<ArrayBuffer>> {
  return new ReadableStream({
    pull(c) {
      const b = blocs.shift();
      if (b) c.enqueue(b);
      else c.close();
    },
  });
}

/**
 * Un formulaire reçu, borné avant d'être analysé : ses octets, ses parties et leurs en-têtes. « trop » ou « parties » quand sa
 * borne est passée ; null s'il est illisible. Annoncé trop lourd, il n'est pas lu.
 */
export async function formulaireDe(requete: Request, lecture: Lecture, parties: number): Promise<FormData | "trop" | "parties" | null> {
  const b = frontiere(requete.headers.get("content-type") ?? "");
  const corps = b ? await lireFormulaire(requete, b, lecture, parties) : null;
  if (corps === "trop" || corps === "parties") return corps;
  if (!corps || corps === "entete") return null;
  return new Response(fluxDe(corps), { headers: { "content-type": `multipart/form-data; boundary="${b}"` } }).formData().catch(() => null);
}

/**
 * Le message envoyé par l'écran, relu avant de partir : { texte } (JSON, comme avant le lot H), ou le formulaire à remettre
 * au clone (un champ « texte », 4 000 signes au plus, vide seulement s'il y a une pièce ou une photo ; un champ « pieces » par pièce). Dans
 * l'un comme dans l'autre, « transmis » quand le message porte la réponse d'un agent : la liste relue, jamais vide. Sinon,
 * la réponse de refus, rien n'étant parti. Les parties sont comptées, et leurs en-têtes bornés, avant l'analyse du formulaire.
 */
export async function messageDe(requete: Request, lecture: Lecture = { max: CORPS_MAX }): Promise<Message | Response> {
  if (!estFormulaire(requete.headers.get("content-type") ?? "")) {
    const c = (await jsonBorne(requete)) as { texte?: unknown; transmis?: unknown; photos?: unknown } | null;
    const texte = typeof c?.texte === "string" ? c.texte.trim() : "";
    const transmis = lireTransmis(c?.transmis);
    const photos = lirePhotos(c?.photos);
    if (!photos || (!texte && !photos.length) || texte.length > BORNES_PIECES.texte || !transmis) return refus(400, TC.erreurChamps);
    return { texte, ...(transmis.length ? { transmis } : {}), ...(photos.length ? { photos } : {}) };
  }
  const lu = await formulaireDe(requete, lecture, PARTIES_MAX);
  if (lu === "trop") return refusPiece(CODES_PIECES.total);
  if (lu === "parties") return refusPiece(CODES_PIECES.nombre);
  if (!lu) return refus(400, TC.erreurChamps);
  const textes = lu.getAll("texte");
  const fichiers = lu.getAll("pieces");
  if (textes.length > 1 || typeof (textes[0] ?? "") !== "string" || fichiers.some((f) => typeof f === "string")) return refus(400, TC.erreurChamps);
  // Un formulaire porte ses fins de ligne en CRLF : remises comme la saisie les compte, un saut de ligne pèse une unité.
  // Borné avant : une fin de ligne y pèse deux unités au plus.
  const brut = String(textes[0] ?? "").trim();
  if (brut.length > 2 * BORNES_PIECES.texte) return refus(400, TC.erreurChamps);
  const texte = brut.replace(/\r\n?/g, "\n");
  const transmis = lireTransmisDuFormulaire(lu.getAll("transmis"));
  const photos = lirePhotosDuFormulaire(lu.getAll("photos"));
  if (texte.length > BORNES_PIECES.texte || !transmis || !photos) return refus(400, TC.erreurChamps);
  const pieces = fichiers as File[];
  const v = verifierPieces(pieces.map((f) => ({ nom: f.name, taille: f.size, type: f.type })));
  if ("code" in v) return refusPiece(v.code, v.piece);
  if (!v.pieces.length) return texte || photos.length ? { texte, ...(transmis.length ? { transmis } : {}), ...(photos.length ? { photos } : {}) } : refus(400, TC.erreurChamps);
  // Rien d'autre ne part que le texte, les textes transmis, les identifiants des photos et les pièces : leurs octets tels quels, leur nom relu, le type
  // que reçoit le moteur.
  const formulaire = new FormData();
  formulaire.set("texte", texte);
  if (transmis.length) formulaire.set("transmis", JSON.stringify(transmis));
  if (photos.length) formulaire.set("photos", JSON.stringify(photos));
  v.pieces.forEach((p, i) => formulaire.append("pieces", new File([pieces[i]], nomEnvoye(pieces[i].name), { type: p.type })));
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
 * Un envoi du titulaire (un formulaire), lu puis remis au clone : il prend une place parmi ses ENVOIS_SIMULTANES avant que son
 * corps ne soit lu, et la rend à la fin ; gros, une place en octets aussi, tenue jusqu'à la réponse du clone. Sans place, il
 * n'est pas lu (429).
 */
export async function avecUnEnvoi(titulaire: string, requete: Request, envoyer: (lecture: Lecture) => Promise<Response>): Promise<Response> {
  const n = envoisEnCours.get(titulaire) ?? 0;
  if (n >= ENVOIS_SIMULTANES) return refus(429, TC.erreurTropVite);
  envoisEnCours.set(titulaire, n + 1);
  try {
    return (await avecPlace("envois", titulaire, requete, envoyer)) ?? refus(429, TC.erreurTropVite);
  } finally {
    const reste = (envoisEnCours.get(titulaire) ?? 1) - 1;
    if (reste > 0) envoisEnCours.set(titulaire, reste);
    else envoisEnCours.delete(titulaire);
  }
}

/** Le message de la requête, relu puis remis au clone (`chemin` : /messages, ou /agents/:id/messages) ; en formulaire, c'est un envoi (avecUnEnvoi). */
export async function envoyerMessage(requete: Request, titulaire: string, chemin: string, o: { agent?: boolean } = {}): Promise<Response> {
  const envoyer = async (lecture?: Lecture) => {
    const m = await messageDe(requete, lecture);
    return m instanceof Response ? m : envoyerAuClone(titulaire, chemin, m, o);
  };
  return estFormulaire(requete.headers.get("content-type") ?? "") ? avecUnEnvoi(titulaire, requete, envoyer) : envoyer();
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
        : await auClone<Reponse>(titulaire, chemin, corpsDuMessage(m.texte, m.transmis ?? [], m.photos), process.env, DELAI_MS);
    const cartes = cartesDuFil(r.cartes);
    // Le clone qui attend (lot 3 de l'audit, 3.5) : l'écran se relit, l'avis de l'argent en tête et sans saisie.
    const attente = typeof r.attente === "string" && /^[a-z]{1,20}$/.test(r.attente) ? { attente: r.attente } : {};
    return Response.json({ reponse: typeof r.reponse === "string" ? r.reponse : "", ...(cartes.length ? { cartes } : {}), ...attente }, { headers: SANS_CACHE });
  } catch (e) {
    const statut = e instanceof RefusPorte ? e.statut : 503;
    console.error(o.agent ? "message à un agent :" : "message au clone :", statut);
    const piece = refusDePiece(e, "formulaire" in m);
    if (piece) return piece;
    if (statut === 429) return refus(429, TC.erreurTropVite);
    // Une photo déposée depuis trop longtemps n'est plus là : rien n'est parti, et l'écran la dépose de nouveau.
    if (statut === 404 && e instanceof RefusPorte && e.message === "photo introuvable") return Response.json({ erreur: TC.erreurGenerale, code: PHOTOS_PERDUES }, { status: 409, headers: SANS_CACHE });
    // L'agent supprimé ailleurs, ou son métier retiré du catalogue : le refus le dit, un nouvel essai échouerait de même.
    if (o.agent && statut === 404) return refus(404, TC.agents.introuvable);
    // Un agent en pause depuis l'envoi, ou archivé (lot M1 de la barre) : rien n'est parti ; `repos` dit lequel à l'écran.
    // En pause, un nouvel essai passe (un message lève la pause) ; archivé, il échouerait de même.
    if (o.agent && statut === 409 && e instanceof RefusPorte && e.message === "agent en pause") return Response.json({ erreur: TC.erreurGenerale, repos: "pause" }, { status: 409, headers: SANS_CACHE });
    if (o.agent && statut === 409 && e instanceof RefusPorte && e.message === "agent archivé") return Response.json({ erreur: TC.routine.agentIndisponible, repos: "archive" }, { status: 409, headers: SANS_CACHE });
    if (o.agent && statut === 409) return refus(409, TC.routine.agentIndisponible);
    return statut === 400 ? refus(400) : refus(503);
  }
}
