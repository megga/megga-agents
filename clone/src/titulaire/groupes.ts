// Les groupes d'agents (lot M2 de la barre) : un nom, chiffré avec la clé du titulaire, une place dans la liste et des membres
// dans l'ordre. Un groupe existe par lui-même, même vide. Il ne naît et un agent n'y entre que par les routes de la porte
// (/groupes). Un agent archivé garde sa place ; supprimé, il la quitte dans la même transaction (agents.ts, supprimer).
//
// Les écritures passent une à une, dans leur propre file (instance.ts, ecrireGroupes), qui n'attend jamais la tâche d'un
// agent : un agent peut donc être supprimé pendant qu'un nom se chiffre ou se déchiffre. Chaque écriture relit les agents et
// le groupe dans sa transaction, après sa dernière attente : jamais une place orpheline.

import { AGENTS_MAX, existe, PREMIER } from "./agents";
import type { Magasin } from "./magasin";
import { prenomNormal, SECRET } from "./onboarding";
import { contientSecret } from "./secrets";

/** Les groupes d'un titulaire au plus. */
export const GROUPES_MAX = 100;
/** Le nom d'un groupe, en caractères, au plus. */
export const NOM_GROUPE_MAX = 80;
/** Le rang d'un groupe à rétablir, au plus : le premier niveau tiendra aussi les agents hors groupe (lot M3). */
const RANG_MAX = GROUPES_MAX + AGENTS_MAX;
/** Les données associées du nom chiffré. */
const NOM = "groupes:nom";

export interface Groupe {
  id: number;
  nom: string;
  /** Dans l'ordre, archivés compris. */
  membres: { agent: number }[];
}
/** Un groupe tel qu'il était au moment d'être dissocié : ce que l'écran renvoie pour annuler. `rang` : sa position au premier niveau. */
export interface Dissocie extends Groupe {
  rang: number;
}
/** `groupe` : pour un nom pris, celui qui le porte. */
export type Refus = { statut: 400 | 401 | 404 | 409; erreur: string; champ: string; groupe?: number | "archives" };
export type Ecriture = { groupes: Groupe[] } | Refus;

/** Une ligne de `places`, sans sa place. */
type Ligne = { genre: "agent" | "conversation" | "groupe"; ref: number };
/** Où ranger dans une liste : au début, à la fin, ou contre un repère. */
type Place = "haut" | "bas" | { avant: Ligne } | { apres: Ligne };

const non = (statut: Refus["statut"], champ: string, erreur = `${champ} invalide`): Refus => ({ statut, erreur, champ });
const estRefus = (v: unknown): v is Refus => !!v && typeof v === "object" && "statut" in v;
const absent = (champ: "id" | "groupe") => non(404, champ, "groupe introuvable");
const estId = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) > 0;

// ---------- Relire ce qui entre ----------

/** La première clé qui n'est pas attendue, refusée. */
function autreCle(c: Record<string, unknown>, ...permises: string[]): Refus | null {
  const k = Object.keys(c).find((x) => !permises.includes(x));
  return k === undefined ? null : non(400, k, `${k} inconnu`);
}

/**
 * La règle d'un nom, la même des deux côtés (la console, clone-groupes.ts). Dans l'ordre : un émoji composé (une touche, un drapeau
 * de région, une suite jointe), gardé entier ; ce qui se lit comme un blanc, devenu une espace ; ce qui n'a aucune largeur,
 * retiré ; un autre signe de format, devenu une espace.
 */
const REGLE =
  /([#*0-9]\ufe0f\u20e3|\u{1f3f4}\u{e0067}\u{e0062}(?:\u{e0065}\u{e006e}\u{e0067}|\u{e0073}\u{e0063}\u{e0074}|\u{e0077}\u{e006c}\u{e0073})\u{e007f}|\p{ExtPict}\p{EMod}?[\ufe0e\ufe0f]?(?:\u200d\p{ExtPict}\p{EMod}?[\ufe0e\ufe0f]?)*)|[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\u115f\u1160\u200c\u2800\u3164\uffa0]|(\p{DI})|\p{Cf}/gu;
/** Les lettres se composent après : un signe retiré peut séparer une lettre de son accent. */
const nomPropre = (t: string) => prenomNormal(t.replace(REGLE, (_, emoji?: string, retire?: string) => emoji ?? (retire ? "" : " ")).replace(/\s+/g, " ").trim());

function lireNom(v: unknown): string | Refus {
  // Avant de le nettoyer : un signe composé s'écrit décomposé en six unités au plus.
  const brut = typeof v === "string" ? v : "";
  if (brut.length > 6 * NOM_GROUPE_MAX) return non(400, "nom", "nom trop long");
  const nom = nomPropre(brut);
  if (!nom) return non(400, "nom");
  if ([...nom].length > NOM_GROUPE_MAX) return non(400, "nom", "nom trop long");
  // Dans le texte d'origine aussi : le nettoyage peut couper une clé en deux.
  return contientSecret(brut) || contientSecret(nom) ? non(400, "nom", SECRET) : nom;
}

/** { agent: 12 }, rien d'autre : une conversation à plusieurs n'existe pas encore dans le moteur. */
function lireMembre(v: unknown): number | null {
  const agent = v && typeof v === "object" && Object.keys(v).length === 1 ? (v as { agent?: unknown }).agent : null;
  return estId(agent) ? agent : null;
}

/** Des membres sans doublon ; jamais le clone. */
function lireMembres(v: unknown): number[] | Refus {
  if (!Array.isArray(v) || v.length > AGENTS_MAX) return non(400, "membres");
  const ids = v.map(lireMembre).filter((x) => x !== null);
  if (ids.length !== v.length || new Set(ids).size !== ids.length) return non(400, "membres");
  return ids.includes(PREMIER) ? non(409, "membres", "le premier agent n'entre dans aucun groupe") : ids;
}

function lirePlace(v: unknown): Place | Refus {
  if (v === "haut" || v === "bas") return v;
  const [cle, autre] = v && typeof v === "object" ? Object.keys(v) : [];
  const ref = autre === undefined && (cle === "avant" || cle === "apres") ? lireMembre((v as Record<string, unknown>)[cle]) : null;
  if (ref === null) return non(400, "place");
  return cle === "avant" ? { avant: { genre: "agent", ref } } : { apres: { genre: "agent", ref } };
}

// ---------- Lire ----------

/**
 * Les places, dans l'ordre. Un agent s'y lit par sa jointure : le code de la version 38, s'il revenait un moment, supprimerait
 * un agent sans retirer sa place, et cette ligne ne doit se voir nulle part.
 */
const PLACES = "SELECT p.genre, p.ref, p.groupe FROM places p LEFT JOIN agents a ON p.genre = 'agent' AND a.id = p.ref WHERE (p.genre <> 'agent' OR a.id IS NOT NULL)";
const ORDRE = "ORDER BY p.rang, p.genre, p.ref";
/** Une liste : les membres d'un groupe, ou le premier niveau (null), tous genres confondus. */
const liste = (m: Magasin, groupe: number | null) => m.sql<Ligne>(`${PLACES} AND p.groupe IS ? ${ORDRE}`, groupe);
const agentsDe = (l: (Ligne & { groupe?: number | null })[]) => l.filter((x) => x.genre === "agent").map((x) => ({ agent: x.ref }));
const trouve = (m: Magasin, id: number) => m.sql("SELECT 1 FROM groupes WHERE id = ?", id).length > 0;
const groupeDe = (m: Magasin, agent: number) => m.sql<{ groupe: number | null }>("SELECT groupe FROM places WHERE genre = 'agent' AND ref = ?", agent)[0]?.groupe ?? null;

/** Les groupes du titulaire, dans l'ordre. Tout est lu d'un trait, puis déchiffré : jamais deux états mêlés. */
export async function lister(m: Magasin): Promise<Groupe[]> {
  const noms = new Map(m.sql<{ id: number; nom_c: string }>("SELECT id, nom_c FROM groupes").map((g) => [g.id, g.nom_c]));
  const places = m.sql<Ligne & { groupe: number | null }>(`${PLACES} ${ORDRE}`);
  const l: Groupe[] = [];
  for (const { genre, ref: id } of places)
    if (genre === "groupe") l.push({ id, nom: await m.d(noms.get(id) ?? null, NOM), membres: agentsDe(places.filter((p) => p.groupe === id)) });
  return l;
}

/**
 * Un nom déjà pris (la toile, Rail : la casse ignorée en français ; `nomPropre` a composé les lettres et resserré les blancs) :
 * le refus dit quel groupe le porte. « Archivés », le dossier de la barre, l'est toujours. Les noms sont chiffrés, chacun
 * différemment : ils se comparent déchiffrés.
 */
async function nomPris(m: Magasin, nom: string, sauf?: number): Promise<Refus | null> {
  const cle = (t: string) => t.toLocaleLowerCase("fr");
  const pris = (groupe: number | "archives"): Refus => ({ ...non(409, "nom", "nom déjà pris"), groupe });
  if (cle(nom) === "archivés") return pris("archives");
  for (const g of m.sql<{ id: number; nom_c: string }>("SELECT id, nom_c FROM groupes"))
    if (g.id !== sauf && cle(await m.d(g.nom_c, NOM)) === cle(nom)) return pris(g.id);
  return null;
}

// ---------- Écrire ----------

/** Une écriture d'un bloc, puis la liste ; un refus n'a rien écrit. */
async function ecrire(m: Magasin, f: () => Refus | null | void): Promise<Ecriture> {
  const refus = m.ctx.storage.transactionSync(f);
  return refus ? refus : { groupes: await lister(m) };
}

const plein = (m: Magasin) => (m.compte("SELECT COUNT(*) AS n FROM groupes") >= GROUPES_MAX ? non(409, "groupes", "trop de groupes") : null);
const agentAbsent = (m: Magasin, membres: number[]) => (membres.every((a) => existe(m, a)) ? null : non(404, "membres", "agent introuvable"));

/** Une liste entière dans l'ordre donné, une ligne à la fois ; un agent quitte ainsi la liste où il était. */
function poser(m: Magasin, l: Ligne[], groupe: number | null): void {
  for (const [rang, x] of l.entries())
    m.sql("INSERT INTO places (genre, ref, groupe, rang) VALUES (?, ?, ?, ?) ON CONFLICT (genre, ref) DO UPDATE SET groupe = excluded.groupe, rang = excluded.rang", x.genre, x.ref, groupe, rang);
}

const lignes = (genre: Ligne["genre"], refs: number[]): Ligne[] => refs.map((ref) => ({ genre, ref }));
const rangDe = (l: Ligne[], x: Ligne) => l.findIndex((y) => y.genre === x.genre && y.ref === x.ref);

/** `lot` rangé dans `l`, dont il est retiré d'abord ; un repère absent vaut la fin (la toile, Rail : deplacer). */
function placer(l: Ligne[], lot: Ligne[], place: Place): Ligne[] {
  const reste = l.filter((x) => rangDe(lot, x) < 0);
  let i = place === "haut" ? 0 : reste.length;
  if (typeof place === "object") {
    const j = rangDe(reste, "avant" in place ? place.avant : place.apres);
    if (j >= 0) i = "avant" in place ? j : j + 1;
  }
  return [...reste.slice(0, i), ...lot, ...reste.slice(i)];
}

/** Un groupe et ses membres, à ce rang du premier niveau (la fin s'il n'existe plus) ; `id` : celui d'un groupe rétabli. */
function inscrire(m: Magasin, id: number | null, nomC: string, membres: number[], rang: number): void {
  const maintenant = Date.now();
  m.sql("INSERT INTO groupes (id, nom_c, cree_le, maj_le) VALUES (?, ?, ?, ?)", id, nomC, maintenant, maintenant);
  const neuf = m.dernier();
  const l = liste(m, null);
  l.splice(rang, 0, { genre: "groupe", ref: neuf });
  poser(m, l, null);
  poser(m, lignes("agent", membres), neuf);
}

/** Un groupe neuf, vide ou avec des membres ; il naît après l'ancien groupe du premier d'entre eux, sinon en bas (la toile, Rail : creer). */
export async function creer(m: Magasin, c: Record<string, unknown>): Promise<Ecriture> {
  const nom = lireNom(c.nom);
  if (estRefus(nom)) return nom;
  const membres = c.membres === undefined ? [] : lireMembres(c.membres);
  if (estRefus(membres)) return membres;
  const refus = autreCle(c, "nom", "membres") ?? (await nomPris(m, nom));
  if (refus) return refus;
  const nomC = await m.c(nom, NOM);
  return ecrire(m, () => {
    const refus = plein(m) ?? agentAbsent(m, membres);
    if (refus) return refus;
    const ancien = membres.length ? groupeDe(m, membres[0]) : null;
    const l = liste(m, null);
    inscrire(m, null, nomC, membres, ancien === null ? l.length : rangDe(l, { genre: "groupe", ref: ancien }) + 1);
  });
}

/** Renommer un groupe, le placer en haut ou en bas de la liste, ou les deux. */
export async function modifier(m: Magasin, id: number, c: Record<string, unknown>): Promise<Ecriture> {
  if (!trouve(m, id)) return absent("id");
  const { place } = c;
  if (c.nom === undefined && place === undefined) return autreCle(c) ?? non(400, "nom", "nom ou place attendu");
  if (place !== undefined && place !== "haut" && place !== "bas") return non(400, "place");
  const nom = c.nom === undefined ? null : lireNom(c.nom);
  if (estRefus(nom)) return nom;
  const refus = autreCle(c, "nom", "place") ?? (nom === null ? null : await nomPris(m, nom, id));
  if (refus) return refus;
  const nomC = nom === null ? null : await m.c(nom, NOM);
  return ecrire(m, () => {
    if (!trouve(m, id)) return absent("id");
    if (nomC !== null) m.sql("UPDATE groupes SET nom_c = ?, maj_le = ? WHERE id = ?", nomC, Date.now(), id);
    if (place !== undefined) poser(m, placer(liste(m, null), lignes("groupe", [id]), place), null);
  });
}

/**
 * Ranger un agent ou une sélection : dans un groupe, à la fin sans `place` ; hors de tout groupe (`groupe` à null ; leur place
 * dans la liste viendra avec le lot M3) ; sans `groupe`, chacun dans le sien, ceux qu'on place gardant leur ordre (la toile,
 * Rail : placerLot) ; contre un repère, seul le groupe du repère bouge.
 */
export async function ranger(m: Magasin, c: Record<string, unknown>): Promise<Ecriture> {
  const membres = lireMembres(c.membres);
  if (estRefus(membres)) return membres;
  if (!membres.length) return non(400, "membres");
  const { groupe } = c;
  if (groupe !== undefined && groupe !== null && !estId(groupe)) return non(400, "groupe");
  const place = c.place === undefined && groupe !== undefined ? "bas" : lirePlace(c.place);
  if (estRefus(place)) return place;
  const refus = autreCle(c, "membres", "groupe", "place");
  if (refus) return refus;
  return ecrire(m, () => {
    const refus = agentAbsent(m, membres);
    if (refus) return refus;
    if (groupe === null) {
      for (const a of membres) m.sql("DELETE FROM places WHERE genre = 'agent' AND ref = ?", a);
      return;
    }
    const lot = lignes("agent", membres);
    if (groupe !== undefined) {
      if (!trouve(m, groupe)) return absent("groupe");
      return poser(m, placer(liste(m, groupe), lot, place), groupe);
    }
    const repere = typeof place === "string" ? null : "avant" in place ? place.avant : place.apres;
    for (const g of new Set(membres.map((a) => groupeDe(m, a)))) {
      if (g === null) continue;
      const l = liste(m, g);
      if (repere && rangDe(l, repere) < 0) continue;
      poser(m, placer(l, l.filter((x) => rangDe(lot, x) >= 0), place), g);
    }
  });
}

/** Dissocier un groupe : aucun agent n'est supprimé, rien du groupe ne reste. Rend de quoi le rétablir. */
export async function dissocier(m: Magasin, id: number): Promise<{ groupes: Groupe[]; dissocie: Dissocie } | Refus> {
  const l = m.sql<{ nom_c: string }>("SELECT nom_c FROM groupes WHERE id = ?", id)[0];
  if (!l) return absent("id");
  // Le nom d'abord : illisible, rien ne s'efface.
  const dissocie: Dissocie = { id, nom: await m.d(l.nom_c, NOM), rang: 0, membres: [] };
  const x = await ecrire(m, () => {
    if (!trouve(m, id)) return absent("id");
    dissocie.rang = rangDe(liste(m, null), { genre: "groupe", ref: id });
    dissocie.membres = agentsDe(liste(m, id));
    m.sql("DELETE FROM places WHERE groupe = ? OR (genre = 'groupe' AND ref = ?)", id, id);
    m.sql("DELETE FROM groupes WHERE id = ?", id);
  });
  return "groupes" in x ? { ...x, dissocie } : x;
}

/**
 * Annuler une dissociation, avec ce qu'elle a rendu, relu comme une création : le groupe revient sous le même identifiant, qui
 * doit avoir été donné un jour. La séquence se lit avant toute écriture : un identifiant plus grand la pousserait. Un membre
 * supprimé depuis est ignoré, un membre rangé ailleurs y reste. Déjà rétabli : rien ne change.
 */
export async function retablir(m: Magasin, id: number, c: Record<string, unknown>): Promise<Ecriture> {
  if (!estId(id) || id > (m.sql<{ seq: number }>("SELECT seq FROM sqlite_sequence WHERE name = 'groupes'")[0]?.seq ?? 0)) return absent("id");
  const nom = lireNom(c.nom);
  if (estRefus(nom)) return nom;
  const rang = c.rang as number;
  if (!Number.isInteger(rang) || rang < 0 || rang > RANG_MAX) return non(400, "rang");
  const membres = lireMembres(c.membres);
  if (estRefus(membres)) return membres;
  const autre = autreCle(c, "nom", "rang", "membres");
  if (autre) return autre;
  if (trouve(m, id)) return { groupes: await lister(m) };
  const pris = await nomPris(m, nom);
  if (pris) return pris;
  const nomC = await m.c(nom, NOM);
  return ecrire(m, () => {
    const refus = plein(m);
    if (refus) return refus;
    inscrire(m, id, nomC, membres.filter((a) => existe(m, a) && groupeDe(m, a) === null), rang);
  });
}
