// Les photos qu'un titulaire joint à un message pour une annonce (commun/photos.ts) : gardées chiffrées dans l'instance, sans
// leurs métadonnées (photo-propre.ts), jusqu'à ce que leur proposition soit close. Une photo est à un seul agent ; aucun autre ne
// la lit ni ne l'envoie. Aucun modèle ne la voit : il lit une ligne faite ici, leur nombre et leurs identifiants.
//
// Ce qui part vers le système de l'agence, après le « oui », est dans photos-envoi.ts.

import { refusPiece, type RefusPiece } from "../../commun/pieces";
import { BORNES_PHOTOS, type EnvoiPhotos, IDENTIFIANT_PHOTO, type PhotoRecue, type PhotosAValider, type RaisonPhoto, type VuePhoto } from "../../commun/photos";
import type { Message } from "../../commun/modele";
import { BORNES_DOCUMENTS, octetsDuCompte } from "./documents";
import type { Magasin } from "./magasin";
import { nettoyerPhoto, PhotoIllisible, type PhotoPropre } from "./photo-propre";

/** Le ménage des photos : une seule échéance, replanifiée tant qu'il en reste à effacer. */
export const MENAGE = "photos_menage";

type Ligne = { id: string; agent: number; type: string; taille: number; largeur: number; hauteur: number; vignette: number; echange: number | null; depuis: number; original: number };
const COLONNES = "id, agent, type, taille, largeur, hauteur, vignette, echange, depuis, original";

// L'agent et la photo sont dans les données associées : une petite image ou un morceau recopié ailleurs ne s'ouvre pas.
const ou = {
  vignette: (agent: number, photo: string) => `photos:vignette:${agent}:${photo}`,
  part: (agent: number, photo: string, rang: number) => `photos_parts:${agent}:${photo}:${rang}`,
};

const ligne = (m: Magasin, id: string): Ligne | undefined => (IDENTIFIANT_PHOTO.test(id) ? m.sql<Ligne>(`SELECT ${COLONNES} FROM photos WHERE id = ?`, id)[0] : undefined);
const vue = (l: Ligne): VuePhoto => ({ id: l.id, largeur: l.largeur, hauteur: l.hauteur });

/** « ph » et 24 lettres sans voyelle, tirées au hasard : ni un mot, ni un nombre, rien que les filtres du clone relèvent. */
function nouvelIdentifiant(): string {
  const lettres = "bcdfghjklmnpqrstvwxz";
  let id = "ph";
  while (id.length < 26) for (const x of crypto.getRandomValues(new Uint8Array(32))) if (x < 240 && id.length < 26) id += lettres[x % 20];
  return id;
}

// ---------- Déposer, lire, retirer ----------

/** La photo ôtée de ses métadonnées, ou son refus : vide, trop grande, d'un autre type, illisible. */
function propre(octets: Uint8Array, max: { octets: number; points: number; cote: number }): PhotoPropre | RefusPiece {
  if (!octets.length) return refusPiece("piece_vide");
  if (octets.length > max.octets) return refusPiece("piece_trop_grande");
  let p: PhotoPropre | null;
  try {
    p = nettoyerPhoto(octets);
  } catch (x) {
    if (x instanceof PhotoIllisible) return refusPiece("image_illisible");
    throw x;
  }
  if (!p) return refusPiece("type_refuse");
  if (p.octets.length > max.octets || p.largeur > max.cote || p.hauteur > max.cote || p.largeur * p.hauteur > max.points) return refusPiece("piece_trop_grande");
  return p;
}

/**
 * La petite image montre-t-elle la photo : les mêmes proportions, à un pixel près de chaque côté (l'arrondi du navigateur). Il
 * suit aussi l'orientation qu'un PNG porte, ôtée ici avec le reste : ses côtés peuvent y être échangés.
 */
function memesProportions(p: PhotoPropre, v: PhotoPropre): boolean {
  const memes = (largeur: number, hauteur: number) => (v.largeur - 1) * hauteur <= (v.hauteur + 1) * largeur && (v.hauteur - 1) * largeur <= (v.largeur + 1) * hauteur;
  return memes(p.largeur, p.hauteur) || (p.type === "image/png" && memes(p.hauteur, p.largeur));
}

/**
 * Déposer une photo chez un agent : ses métadonnées ôtées avant toute écriture, l'original et sa petite image chiffrés, écrits
 * ensemble ou pas du tout. La petite image vient du navigateur : contrôlée et nettoyée de même. Chez un agent supprimé entre-temps,
 * rien n'est écrit (null).
 */
export async function deposer(m: Magasin, agent: number, recue: PhotoRecue): Promise<{ photo: VuePhoto } | RefusPiece | null> {
  const p = propre(recue.photo, BORNES_PHOTOS);
  if ("erreur" in p) {
    m.compter("photos_refusees");
    return p;
  }
  const v = propre(recue.vignette, { octets: BORNES_PHOTOS.vignette, cote: BORNES_PHOTOS.coteVignette, points: BORNES_PHOTOS.coteVignette ** 2 });
  if ("erreur" in v || v.type !== "image/jpeg" || !memesProportions(p, v)) return refusPiece("corps_invalide");
  const place = () => m.compte("SELECT COUNT(*) AS n FROM photos") < BORNES_PHOTOS.compte && octetsDuCompte(m) + p.octets.length + v.octets.length <= BORNES_DOCUMENTS.titulaire;
  if (!place()) return refusPiece("trop_de_documents_compte");
  const id = nouvelIdentifiant();
  const petite = await m.cOctets(v.octets, ou.vignette(agent, id));
  const parts: Uint8Array<ArrayBuffer>[] = [];
  for (let i = 0, rang = 0; i < p.octets.length; i += BORNES_DOCUMENTS.part, rang++) parts.push(await m.cOctets(p.octets.slice(i, i + BORNES_DOCUMENTS.part), ou.part(agent, id, rang)));
  const ecrite = m.ctx.storage.transactionSync(() => {
    // Relus après le chiffrement, sans attente jusqu'à l'écriture : la place prise et l'agent supprimé entre-temps.
    if (!m.sql("SELECT 1 FROM agents WHERE id = ?", agent).length) return null;
    if (!place()) return false;
    m.sql(
      "INSERT INTO photos (id, agent, type, taille, largeur, hauteur, vignette, depuis, vignette_c) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      id, agent, p.type, p.octets.length, p.largeur, p.hauteur, v.octets.length, Date.now(), petite.buffer,
    );
    for (const [rang, x] of parts.entries()) m.sql("INSERT INTO photos_parts (photo, agent, rang, octets_c) VALUES (?, ?, ?, ?)", id, agent, rang, x.buffer);
    return true;
  });
  if (ecrite === null) return null;
  if (!ecrite) return refusPiece("trop_de_documents_compte");
  m.compter("photos_deposees");
  await planifierMenage(m);
  return { photo: { id, largeur: p.largeur, hauteur: p.hauteur } };
}

/** La petite image d'une photo ; null si la photo n'existe pas. */
export async function vignette(m: Magasin, id: string): Promise<Uint8Array | null> {
  const l = ligne(m, id);
  if (!l) return null;
  const v = m.sql<{ vignette_c: ArrayBuffer }>("SELECT vignette_c FROM photos WHERE id = ?", id)[0];
  return m.dOctets(new Uint8Array(v.vignette_c), ou.vignette(l.agent, id));
}

/** L'original d'une photo, recousu de ses morceaux ; null s'il n'existe plus. Avec `agent` : null aussi s'il est à un autre. */
export async function original(m: Magasin, id: string, agent?: number): Promise<{ type: string; octets: Uint8Array<ArrayBuffer> } | null> {
  const l = ligne(m, id);
  if (!l?.original || (agent !== undefined && l.agent !== agent)) return null;
  const octets = new Uint8Array(l.taille);
  for (let i = 0, rang = 0; i < l.taille; i += BORNES_DOCUMENTS.part, rang++) {
    const p = m.sql<{ octets_c: ArrayBuffer }>("SELECT octets_c FROM photos_parts WHERE photo = ? AND rang = ?", id, rang)[0];
    // Effacé entre deux morceaux : plus d'original.
    if (!p) return null;
    const clair = await m.dOctets(new Uint8Array(p.octets_c), ou.part(l.agent, id, rang));
    if (clair.length !== Math.min(BORNES_DOCUMENTS.part, l.taille - i)) throw new Error("photo illisible");
    octets.set(clair, i);
  }
  return { type: l.type, octets };
}

/** Effacer des photos entières, leur petite image comprise. */
function effacer(m: Magasin, ids: readonly string[]): void {
  for (const id of ids) {
    m.sql("DELETE FROM photos_parts WHERE photo = ?", id);
    m.sql("DELETE FROM photos WHERE id = ?", id);
  }
}

/** Retirer une photo qu'aucun message ne porte ; « portee » sinon, et pendant sa demande ; null si elle n'existe pas. */
export function retirer(m: Magasin, id: string): "retiree" | "portee" | null {
  const l = ligne(m, id);
  if (!l) return null;
  if (l.echange !== null) return "portee";
  m.ctx.storage.transactionSync(() => effacer(m, [id]));
  return "retiree";
}

// ---------- Le message ----------

/** Des photos utilisables pour un agent : 1 à 20, sans doublon, à lui, l'original encore là ; null sinon. */
function utilisables(m: Magasin, agent: number, ids: unknown): Ligne[] | null {
  if (!Array.isArray(ids) || !ids.length || ids.length > BORNES_PHOTOS.nombre || new Set(ids).size !== ids.length) return null;
  const l = ids.map((id) => (typeof id === "string" ? ligne(m, id) : undefined));
  return l.every((x): x is Ligne => !!x?.original && x.agent === agent) ? l : null;
}

/**
 * Réserver les photos d'un message pour la durée de sa demande : plus retirables, et proposables avant que le message ne soit
 * écrit. Faux si l'une d'elles n'est pas à cet agent ou n'est plus là. Une photo d'un message d'avant se joint de nouveau.
 */
export function reserver(m: Magasin, agent: number, ids: readonly string[]): boolean {
  if (!utilisables(m, agent, [...ids])) return false;
  for (const id of ids) m.sql("UPDATE photos SET echange = 0 WHERE id = ? AND echange IS NULL", id);
  return true;
}

/** Rendre des photos réservées dont le message ne s'est pas écrit. */
export function rendre(m: Magasin, ids: readonly string[] = []): void {
  for (const id of ids) m.sql("UPDATE photos SET echange = NULL WHERE id = ? AND echange = 0", id);
}

/** Le message vient d'être écrit : il porte ces photos, et leurs délais repartent de lui. Dans la même suite sans attente. */
export function porter(m: Magasin, ids: readonly string[] | undefined, echange: number, le: number): void {
  for (const id of ids ?? []) m.sql("UPDATE photos SET echange = ?, depuis = ? WHERE id = ?", echange, le, id);
}

/** La colonne echanges.photos du message du titulaire, ou null sans photo. */
export const gardees = (ids?: readonly string[]): string | null => (ids?.length ? JSON.stringify(ids) : null);

const liste = (colonne: string | null): string[] => {
  try {
    const l: unknown = JSON.parse(colonne ?? "[]");
    return Array.isArray(l) ? l.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
};

/** Les photos d'un message, pour la conversation ; aucune, rien. */
export function vues(m: Magasin, colonne: string | null): VuePhoto[] | undefined {
  const l = liste(colonne).flatMap((id) => ligne(m, id) ?? []);
  return l.length ? l.map(vue) : undefined;
}

/**
 * La ligne que lit le modèle, faite par le programme : le nombre des photos et leurs identifiants dans l'ordre. Ce n'est ni un
 * contenu lu, ni les mots du titulaire (moteur.ts, Tache.demande).
 */
const ligneDuModele = (ids: readonly string[]) =>
  `Photos attached by the user: ${ids.length}, in this order: ${ids.join(", ")}. You cannot see them: never describe them. Their ids only serve to add them to a listing.`;

/** Le message donné au modèle : la ligne des photos, puis ses blocs ; un texte vide n'en fait pas un. */
export function messageAvecPhotos(message: Message, ids?: readonly string[]): Message {
  if (!ids?.length) return message;
  return { ...message, blocs: [{ type: "texte", texte: ligneDuModele(ids) }, ...message.blocs.filter((b) => b.type !== "texte" || b.texte.trim())] };
}

/** La même ligne dans le fil récent, pour les photos d'un message dont l'original est encore là ; rien sinon. */
export function ligneDuFil(m: Magasin, colonne: string | null): string | undefined {
  const l = liste(colonne).filter((id) => ligne(m, id)?.original);
  return l.length ? ligneDuModele(l) : undefined;
}

// ---------- La proposition ----------

/** Les photos qu'une écriture veut ajouter : celles d'un message de cet agent, ou de la demande en cours ; null sinon. */
export function proposables(m: Magasin, agent: number, ids: unknown): string[] | null {
  const l = utilisables(m, agent, ids);
  return l?.every((x) => x.echange !== null) ? l.map((x) => x.id) : null;
}

/** La condition d'une proposition qui attend encore (a_valider, avec l'heure) : pas échue, ou ses photos en route. */
export const EN_ATTENTE = "etat = 'en_attente' AND (expire_le > ? OR id IN (SELECT proposition FROM photos_envois WHERE etat = 'en_route'))";
/** Combien attendent encore : le nombre que donnent l'état du compte, son relevé et le point du jour. */
export const compterEnAttente = (m: Magasin): number => m.compte(`SELECT COUNT(*) AS n FROM a_valider WHERE ${EN_ATTENTE}`, Date.now());

/**
 * L'une de ces photos attend-elle déjà dans une carte de cet agent pour la même fiche ? Elle y serait ajoutée deux fois. `avec` :
 * les champs qui nomment la fiche ; la casse et les blancs autour n'en font pas une autre.
 */
export async function dejaProposees(m: Magasin, agent: number, ids: readonly string[], avec: Record<string, unknown>): Promise<boolean> {
  const forme = (x: unknown) => String(x).trim().toUpperCase();
  for (const x of m.sql<{ entree_c: string; photos: string }>(`SELECT v.entree_c, e.photos FROM photos_envois e JOIN (SELECT id, entree_c FROM a_valider WHERE ${EN_ATTENTE}) v ON v.id = e.proposition WHERE e.agent = ?`, Date.now(), agent)) {
    if (!liste(x.photos).some((id) => ids.includes(id))) continue;
    // Une entrée qui ne se lit plus ne partira pas (photos-envoi.ts, avancer) : elle ne retient rien.
    const entree = JSON.parse(await m.d(x.entree_c, "a_valider:entree").catch(() => "null")) as Record<string, unknown> | null;
    if (entree && Object.entries(avec).every(([k, v]) => forme(entree[k]) === forme(v))) return true;
  }
  return false;
}

/** La proposition vient d'être écrite : ses photos et leur envoi, à faire. Dans la même suite sans attente. */
export function proposer(m: Magasin, proposition: number, agent: number, ids: readonly string[], deja: number | null): void {
  m.sql("INSERT INTO photos_envois (proposition, agent, photos, deja, maj_le) VALUES (?, ?, ?, ?, ?)", proposition, agent, JSON.stringify(ids), deja, Date.now());
}

export type LigneEnvoi = {
  proposition: number; agent: number; photos: string; deja: number | null; etat: EnvoiPhotos["etat"] | null; deposees_c: string | null; essais: number;
  photo: string | null; raison: RaisonPhoto | null; liste_c: string | null; resultat: "valide" | "retouche" | null;
};

/** L'envoi des photos d'une proposition ; undefined pour une proposition sans photos. */
export const envoiDe = (m: Magasin, proposition: number): LigneEnvoi | undefined => m.sql<LigneEnvoi>("SELECT * FROM photos_envois WHERE proposition = ?", proposition)[0];
export const photosDe = (l: LigneEnvoi): string[] => liste(l.photos);

/** Ce que l'application a rendu pour chaque photo, et quand ; vide si rien, ou si ce n'est plus lisible (elle se redépose). */
export type Deposees = Record<string, { fichier: string; le: number }>;
const ETIQUETTE = "photos_envois:deposees";
export const chiffrerDeposees = (m: Magasin, d: Deposees): Promise<string> => m.c(JSON.stringify(d), ETIQUETTE);
export async function deposeesDe(m: Magasin, l: LigneEnvoi): Promise<Deposees> {
  if (!l.deposees_c) return {};
  try {
    return JSON.parse(await m.d(l.deposees_c, ETIQUETTE)) as Deposees;
  } catch {
    return {};
  }
}

/**
 * Le service efface après vingt-quatre heures un fichier qu'aucune annonce ne porte : au-delà de vingt-trois, la photo se
 * redépose.
 */
const VALIDITE = 23 * 3600_000;
export const valable = (d: Deposees, photo: string, maintenant = Date.now()): boolean => Object.hasOwn(d, photo) && maintenant - d[photo].le < VALIDITE;

/** L'état de l'envoi, pour la carte et pour son suivi ; null avant le « oui ». */
export async function etatEnvoi(m: Magasin, l: LigneEnvoi): Promise<EnvoiPhotos | null> {
  if (!l.etat) return null;
  const ids = photosDe(l);
  const d = await deposeesDe(m, l);
  // Au rattachement, toutes sont chez le service, même si son heure est passée.
  const faites = l.etat === "ajoutees" || l.liste_c !== null ? ids.length : ids.filter((id) => valable(d, id)).length;
  return { etat: l.etat, faites, total: ids.length, ...(l.etat === "refusee" && l.photo && l.raison ? { photo: l.photo, raison: l.raison } : {}) };
}

/** Ce que la carte montre des photos d'une proposition ; undefined pour une proposition sans photos. */
export async function carte(m: Magasin, proposition: number, entree: Record<string, unknown>): Promise<PhotosAValider | undefined> {
  const l = envoiDe(m, proposition);
  if (!l) return undefined;
  return { reference: typeof entree.reference_bien === "string" ? entree.reference_bien : "", liste: vues(m, l.photos) ?? [], deja: l.deja, envoi: await etatEnvoi(m, l) };
}

/** L'envoi est-il en route : l'échéance de la proposition ne la ferme pas. */
export const enRoute = (m: Magasin, proposition: number): boolean => envoiDe(m, proposition)?.etat === "en_route";
/** Le rattachement est parti et son issue n'est pas connue : il a pu se faire. */
export const sansIssue = (m: Magasin, proposition: number): boolean => !!envoiDe(m, proposition)?.liste_c;

/**
 * La proposition vient d'être close (validation.ts, clore) : ses originaux s'effacent, sauf ceux qu'une autre proposition
 * ouverte tient encore ; les petites images restent pour la conversation. Son envoi aussi, sauf fini : son suivi le dit encore.
 */
export function close(m: Magasin, proposition: number): void {
  const l = envoiDe(m, proposition);
  if (!l) return;
  if (l.etat === "ajoutees") m.sql("UPDATE photos_envois SET deposees_c = NULL, liste_c = NULL, maj_le = ? WHERE proposition = ?", Date.now(), proposition);
  else m.sql("DELETE FROM photos_envois WHERE proposition = ?", proposition);
  const tenues = idsTenus(m);
  oublierOriginaux(m, photosDe(l).filter((id) => !tenues.has(id)));
}

/** Les photos des propositions qui attendent encore. */
const idsTenus = (m: Magasin): Set<string> =>
  new Set(m.sql<{ photos: string }>("SELECT e.photos FROM photos_envois e JOIN a_valider v ON v.id = e.proposition WHERE v.etat = 'en_attente'").flatMap((x) => liste(x.photos)));

function oublierOriginaux(m: Magasin, ids: readonly string[]): void {
  for (const id of ids) {
    m.sql("DELETE FROM photos_parts WHERE photo = ?", id);
    m.sql("UPDATE photos SET original = 0 WHERE id = ?", id);
  }
}

// ---------- Ce qui s'efface ----------

/** L'heure où une photo est due au ménage ; null si rien n'est à en effacer. */
const due = (l: Ligne): number | null => (!l.echange ? l.depuis + BORNES_PHOTOS.sansMessage : l.original ? l.depuis + BORNES_PHOTOS.original : null);

/** Le ménage : sans message, tout après un jour ; d'un message, l'original après deux, sauf tenu par une proposition ouverte. */
export async function menage(m: Magasin): Promise<void> {
  const maintenant = Date.now();
  m.ctx.storage.transactionSync(() => {
    const tenues = idsTenus(m);
    const dues = m.sql<Ligne>(`SELECT ${COLONNES} FROM photos WHERE original = 1 OR echange IS NULL OR echange = 0`).filter((l) => (due(l) ?? Infinity) <= maintenant && !tenues.has(l.id));
    effacer(m, dues.filter((l) => !l.echange).map((l) => l.id));
    oublierOriginaux(m, dues.filter((l) => l.echange).map((l) => l.id));
  });
  await planifierMenage(m);
}

/** Le prochain ménage, à l'heure de la première photo due, une heure plus tard au moins (une photo tenue est relue alors). */
async function planifierMenage(m: Magasin): Promise<void> {
  // La même heure que due(), pour toutes d'un coup.
  const [{ due: premiere }] = m.sql<{ due: number | null }>(
    "SELECT MIN(depuis + CASE WHEN echange IS NULL OR echange = 0 THEN ? ELSE ? END) AS due FROM photos WHERE original = 1 OR echange IS NULL OR echange = 0",
    BORNES_PHOTOS.sansMessage, BORNES_PHOTOS.original,
  );
  if (premiere === null) return;
  const quand = Math.max(premiere, Date.now() + 3600_000);
  if (m.compte("SELECT COUNT(*) AS n FROM echeances WHERE genre = ? AND quand <= ?", MENAGE, quand)) return;
  m.sql("DELETE FROM echeances WHERE genre = ?", MENAGE);
  await m.planifier(MENAGE, quand);
}

/** Les photos des messages qui viennent d'être effacés (purges.ts), dans la même transaction. */
export function effacerEchanges(m: Magasin, echanges: readonly number[]): void {
  for (const e of echanges) effacer(m, m.sql<{ id: string }>("SELECT id FROM photos WHERE echange = ?", e).map((x) => x.id));
}

/** Tout ce qui est à un agent supprimé (agents.ts), dans la même transaction. */
export function effacerAgent(m: Magasin, agent: number): void {
  m.sql("DELETE FROM photos_parts WHERE agent = ?", agent);
  m.sql("DELETE FROM photos WHERE agent = ?", agent);
  m.sql("DELETE FROM photos_envois WHERE agent = ?", agent);
}

/** Les photos pour l'export du titulaire : ce qui reste de chacune, et où le télécharger. */
export function exporter(m: Magasin): (VuePhoto & { agent: number; original: boolean; telecharger: string })[] {
  return m.sql<Ligne>(`SELECT ${COLONNES} FROM photos ORDER BY agent, depuis, id`).map((l) => ({ ...vue(l), agent: l.agent, original: !!l.original, telecharger: l.original ? `/photos/${l.id}` : `/photos/${l.id}/vignette` }));
}
