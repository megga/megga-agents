// Les agents du titulaire (lot A du multi-agents) : des données, dans son instance, chiffrées avec sa clé.
//
// Le premier agent (id 1) est le clone lui-même : son prénom et son image sont ceux du profil choisi à l'onboarding, ses
// consignes et ses outils ceux d'aujourd'hui ; il ne se supprime pas. Les autres ont un prénom, une spécialité (un
// spécialiste du catalogue, commun/specialistes.ts, ou un texte libre du titulaire), des outils permis, une couleur, une
// image.
//
// Une tâche menée par un agent tourne avec SES consignes et SES outils seulement (le moteur refuse un outil hors de la liste
// de la tâche). Chaque action passe par la même décision d'autonomie (moteur.ts), les mêmes règles, la même file « À valider »,
// à une différence près : une écriture qui partirait seule chez le clone est proposée quand un agent la mène, quel que soit le
// curseur (moteur.ts, executerOutil) ; la mémoire garde ses propres gardes. Un agent ne fait jamais plus que le clone : ses
// outils sont pris parmi ceux du clone.
//
// Le lien entre spécialiste et application (sous-lot 26.3) : un agent du catalogue ouvre, parmi les services que le clone a
// branchés, ceux des familles d'applications de son spécialiste (commun/specialistes.ts), et peut proposer de connecter une
// application de ses familles. Un agent à spécialité libre n'en a aucune. La table oriente, elle n'autorise rien : chaque
// outil d'un service passe par le même sas et la même décision que pour le clone.
//
// La délégation du clone à un agent (lot B) est dans delegation.ts. La conversation gardée de chaque agent (lot F) est dans
// conversations.ts : demander la garde et la redonne, la suppression l'efface. Les groupes de la barre sont dans groupes.ts.

import { POIDS } from "../../commun/offres";
import type { Exemptes } from "../../commun/modele";
import { applicationsDe, definition, gabarit, specialiste } from "../../commun/specialistes";
import { LANGUES_VOIX, type ReglageVoix, VITESSE, VOIX, voixDe, voixPour, vitesseDe } from "../../commun/voix";
import type { Env } from "../env";
import { alerter, attenteAvantTache, TEXTES_ATTENTE } from "./abonnement";
import { type Dossier, ECRITURE, FAITS_DATES, SAVOIR, SOCLE } from "./identite";
import { effacerAgent, outilDocuments } from "./documents";
import { cartesLues, conversation, dossier, filRecent, montres } from "./lectures";
import { oublierConfiees } from "./confiee";
import { FIL_RECENT, oublierAgent, outilConversation, planifierVecteurs } from "./conversations";
import type { Magasin } from "./magasin";
import { type Delegation, executerTache, pourClient, type Propre, type Reception, type ResultatTache, type Tache, texteDe } from "./moteur";
import * as photos from "./photos";
import { type Jointes, lirePar, messageAvecPieces, piecesGardees } from "./pieces";
import { motsDuTitulaire } from "../../commun/transmis";
import { AVATAR_MAX, decoderBase64, LIMITES, lireProfil, MASCOTTES, type Mascotte, PRENOM, prenomNormal, type RefusChamp, SECRET, signatureValide, TYPES_AVATAR } from "./onboarding";
import { type Carte, type DefOutil, OUTILS_CLONE } from "./outils";
import { REPONSE_RETIRE, contientSecret, sansSecret } from "./secrets";
import { secretDOrigine } from "./secret-origine";
import { tropLongAComposer, uneLigne } from "./texte-borne";
import { applicationFermeePour, catalogue, composioPermis, estCle, estComposio, nettoyer, nomsDe, ouvrir, proposeur, servicePermis, serveursCle, texteVu } from "./tiers";
import { annuler, oublierTexte } from "./mains";
import * as reprise from "./reprise";
import { cartesDeFin } from "./question";
import { outilLoyers } from "./loyers";
import { outilRegles, SOCLE_REGLES } from "./regles-pays";
import { arretee, arreteeApres, pendant, relire } from "./arret";
import { expirer } from "./validation";
import { oublierAgent as oublierPropositions } from "./routines-proposees";
import { type Droits, lanceur, PAUSE_MAX_MS, savoirFaire, type SavoirFaire } from "./workflows";

/** Le premier agent : le clone. */
export const PREMIER = 1;
/** Les textes libres d'un agent, en caractères, au plus : sa spécialité (quelques mots) et sa consigne. */
export const LIMITES_AGENT = { specialite: 80, consigne: 2000 } as const;
/** Les agents d'un titulaire au plus, le premier compris. */
export const AGENTS_MAX = 100;
const COULEUR = /^#[0-9a-f]{6}$/;

/** Les outils qu'un agent peut recevoir : ceux du clone, par leur nom. */
export const OUTILS_AGENT: readonly string[] = OUTILS_CLONE.map((o) => o.nom);
/** Sans liste donnée, un agent ne fait que lire, sauf ceux des métiers qui proposent. */
const LECTURES_DE_DEPART: readonly string[] = OUTILS_CLONE.filter((o) => o.genre === "lire").map((o) => o.nom);
/**
 * Les métiers (catalogue/_metiers.yaml) dont le spécialiste reçoit au départ les outils du clone (lot A3.1), sauf `retenir`, qui
 * écrit dans la mémoire sans passer par « À valider » : ses écritures attendent toutes le « oui » du titulaire.
 */
const METIERS_QUI_PROPOSENT: readonly string[] = ["immobilier"];
const PROPOSITIONS_DE_DEPART: readonly string[] = OUTILS_CLONE.filter((o) => o.domaine !== "memoire").map((o) => o.nom);

type SpecialiteGardee = { catalogue: string } | { libre: string };
type ImageGardee = { mascotte: Mascotte } | { type: string; image: string };

/** Les outils d'un agent créé sans liste, selon sa spécialité ; ceux d'un agent déjà créé ne changent pas. */
const outilsDeDepart = (s: SpecialiteGardee): readonly string[] =>
  "catalogue" in s && specialiste(definition(), s.catalogue)?.metiers.some((x) => METIERS_QUI_PROPOSENT.includes(x)) ? PROPOSITIONS_DE_DEPART : LECTURES_DE_DEPART;

/** Un agent, tel que l'app le lit. Une image importée se lit à part (imageDe). */
export interface Agent {
  id: number;
  premier: boolean;
  prenom: string;
  /** Aucune pour le premier agent : le clone n'est pas un spécialiste. */
  specialite: { catalogue: string; nom: string } | { libre: string } | null;
  consigne: string | null;
  outils: string[];
  couleur: string | null;
  image: { mascotte: Mascotte } | { importee: true } | null;
  /** En pause (lot M1 de la barre) : le clone suit le réglage « pause » du titulaire. */
  pause: boolean;
  /** Archivé : jamais le clone. */
  archive: boolean;
  /** La voix qui vaut maintenant, la vitesse, la langue ou « auto » ; absente tant que VOIX_AGENTS est fermé. */
  voix?: { cle: string; nom: string; vitesse: number; langue: string };
}

/** Ce que le titulaire écrit d'un agent, relu ; pour une modification, seulement les champs donnés. */
export interface EntreeAgent {
  prenom?: string;
  specialite?: SpecialiteGardee;
  consigne?: string | null;
  outils?: string[];
  couleur?: string | null;
  image?: ImageGardee | null;
  /** Les seuls champs donnés ; langue null : « auto ». */
  voix?: { cle?: string; vitesse?: number; langue?: string | null };
}

type LigneAgent = { id: number; prenom_c: string | null; specialite_c: string | null; consigne_c: string | null; outils: string | null; couleur: string | null; image: string | null; image_c: string | null; pause: number; archive_le: number | null; voix: string | null; voix_vitesse: number | null; voix_langue: string | null };
const COLONNES = "id, prenom_c, specialite_c, consigne_c, outils, couleur, image, image_c, pause, archive_le, voix, voix_vitesse, voix_langue";
/** Le genre d'une image, gardé en clair à côté d'elle. */
const genreImage = (i: ImageGardee | null | undefined) => (i ? ("mascotte" in i ? "mascotte" : "importee") : null);

const longueur = (t: string) => [...t].length;
const estObjet = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const estRefus = (v: unknown): v is RefusChamp => estObjet(v) && "champ" in v && "erreur" in v;

/**
 * Un texte libre, nettoyé comme le prénom d'un avatar (onboarding.ts) : les lettres composées, l'apostrophe droite, et rien
 * qui forge une ligne dans les consignes (retours à la ligne, caractères de contrôle ou invisibles) : il tient sur une ligne.
 */
export const propre = (t: string) => prenomNormal(t).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ").replace(/\s+/g, " ").trim();

/** Le choix de la voix (VOIX_AGENTS, wrangler.jsonc) : ouvert seulement par « ouverte ». */
export const voixOuverte = (env: Env) => env.VOIX_AGENTS === "ouverte";

/**
 * L'écriture d'un agent relue sans confiance : seulement des valeurs permises, sinon le premier champ refusé. `ouverte` : la
 * voix se choisit (voixOuverte) ; sinon elle est refusée.
 */
export function lireEntree(c: Record<string, unknown>, creation: boolean, ouverte = false): EntreeAgent | RefusChamp {
  const refus = (champ: string, erreur = `${champ} invalide`): RefusChamp => ({ erreur, champ });
  const libre = (v: unknown, champ: string, max: number): string | RefusChamp => {
    if (typeof v !== "string") return refus(champ);
    // Borné avant le nettoyage ; ses blancs et ses invisibles ne comptent pas.
    const lu = uneLigne(v);
    if (tropLongAComposer(lu, max)) return refus(champ, `${champ} trop long`);
    const t = propre(lu);
    if (!t) return refus(champ);
    if (longueur(t) > max) return refus(champ, `${champ} trop long`);
    // Le secret se cherche aussi dans le texte d'origine.
    if (contientSecret(t) || secretDOrigine(v)) return refus(champ, SECRET);
    return t;
  };
  const e: EntreeAgent = {};

  if (c.prenom !== undefined || creation) {
    // La règle du prénom d'un avatar, telle quelle : des lettres, des espaces, l'apostrophe et le trait d'union. Rien n'en est
    // retiré avant de la lire : un retour à la ligne est refusé, pas effacé.
    const lu = typeof c.prenom === "string" ? c.prenom.trim() : "";
    // Borné avant le nettoyage.
    if (tropLongAComposer(lu, LIMITES.nom)) return refus("prenom");
    const p = prenomNormal(lu);
    if (!p || longueur(p) > LIMITES.nom || !PRENOM.test(p)) return refus("prenom");
    if (contientSecret(p)) return refus("prenom", SECRET);
    e.prenom = p;
  }

  if (c.specialite !== undefined || creation) {
    const s = c.specialite;
    if (!estObjet(s)) return refus("specialite");
    if (s.catalogue !== undefined) {
      const connu = specialiste(definition(), s.catalogue);
      if (!connu) return refus("specialite", "specialite inconnue");
      e.specialite = { catalogue: connu.id };
    } else {
      const t = libre(s.libre, "specialite", LIMITES_AGENT.specialite);
      if (estRefus(t)) return t;
      e.specialite = { libre: t };
    }
  }

  if (c.consigne !== undefined) {
    if (c.consigne === null || c.consigne === "") e.consigne = null;
    else {
      const t = libre(c.consigne, "consigne", LIMITES_AGENT.consigne);
      if (estRefus(t)) return t;
      e.consigne = t;
    }
    // Les consignes d'un spécialiste sont son gabarit : un texte libre ne s'y ajoute pas.
    if (e.consigne && e.specialite && "catalogue" in e.specialite) return refus("consigne");
  }

  if (c.outils !== undefined) {
    const o = c.outils;
    if (!Array.isArray(o) || o.length > OUTILS_AGENT.length || !o.every((x) => typeof x === "string" && OUTILS_AGENT.includes(x)) || new Set(o).size !== o.length) return refus("outils");
    e.outils = o as string[];
  }

  if (c.couleur !== undefined) {
    if (c.couleur !== null && !(typeof c.couleur === "string" && COULEUR.test(c.couleur.toLowerCase()))) return refus("couleur");
    e.couleur = c.couleur === null ? null : (c.couleur as string).toLowerCase();
  }

  if (c.voix !== undefined) {
    const v = c.voix;
    // Au moins un champ, et aucun autre.
    if (!ouverte || !estObjet(v) || !Object.keys(v).length || Object.keys(v).some((k) => !["cle", "vitesse", "langue"].includes(k))) return refus("voix");
    e.voix = {};
    if ("cle" in v) {
      if (!VOIX.some((x) => x.cle === v.cle)) return refus("voix");
      e.voix.cle = v.cle as string;
    }
    if ("vitesse" in v) {
      if (typeof v.vitesse !== "number" || !(v.vitesse >= VITESSE.min && v.vitesse <= VITESSE.max)) return refus("voix");
      e.voix.vitesse = Math.round(v.vitesse * 100) / 100;
    }
    if ("langue" in v) {
      if (v.langue !== "auto" && !(LANGUES_VOIX as readonly unknown[]).includes(v.langue)) return refus("voix");
      e.voix.langue = v.langue === "auto" ? null : (v.langue as string);
    }
  }

  if (c.image !== undefined) {
    const i = c.image;
    if (i === null) e.image = null;
    else if (estObjet(i) && (MASCOTTES as readonly unknown[]).includes(i.mascotte)) e.image = { mascotte: i.mascotte as Mascotte };
    else if (estObjet(i) && typeof i.type === "string" && typeof i.image === "string") {
      // Une image importée : PNG, JPEG ou WebP, reconnue à sa signature, 400 Ko au plus, comme l'avatar de l'onboarding.
      const octets = decoderBase64(i.image);
      if (!(TYPES_AVATAR as readonly string[]).includes(i.type) || !octets || !octets.length || octets.length > AVATAR_MAX || !signatureValide(octets, i.type)) return refus("image");
      e.image = { type: i.type, image: i.image };
    } else return refus("image");
  }
  return e;
}

// ---------- Lire ----------

const ligne = (m: Magasin, id: number) => m.sql<LigneAgent>(`SELECT ${COLONNES} FROM agents WHERE id = ?`, id)[0];

/** Cet agent existe-t-il ? */
export const existe = (m: Magasin, id: number) => m.sql("SELECT 1 FROM agents WHERE id = ?", id).length > 0;

/** Les noms d'outils gardés pour un agent, ramenés à ceux que le clone a encore : jamais un outil de plus que lui. */
function outilsGardes(brut: string | null): string[] {
  try {
    const l = JSON.parse(brut ?? "[]") as unknown;
    return Array.isArray(l) ? OUTILS_AGENT.filter((n) => l.includes(n)) : [];
  } catch {
    return [];
  }
}

async function specialiteDe(m: Magasin, l: LigneAgent): Promise<SpecialiteGardee> {
  return JSON.parse(await m.d(l.specialite_c, "agents:specialite")) as SpecialiteGardee;
}

/** La mascotte d'un agent (celle du clone est au profil) ; null : une image importée, ou aucune. */
async function mascotteDe(m: Magasin, l: LigneAgent): Promise<Mascotte | null> {
  if (l.id === PREMIER) return (await lireProfil(m)).mascotte;
  // Une image importée ne s'ouvre pas ici : son genre, gardé en clair, suffit (imageDe la rend).
  return l.image === "mascotte" && l.image_c ? (JSON.parse(await m.d(l.image_c, "agents:image")) as { mascotte: Mascotte }).mascotte : null;
}

/** Ce que le titulaire a choisi de la voix ; null : rien. */
const choixVoix = (l: LigneAgent): ReglageVoix => ({ cle: l.voix, vitesse: l.voix_vitesse, langue: l.voix_langue });

/** La voix montrée : la choisie, sinon celle de départ de la mascotte du moment. Jamais l'identifiant qui la fait parler. */
function voixVue(m: Magasin, l: LigneAgent, mascotte: Mascotte | null): Pick<Agent, "voix"> {
  if (!voixOuverte(m.env)) return {};
  const { cle, nom } = voixDe(l.voix, mascotte);
  return { voix: { cle, nom, vitesse: vitesseDe(l.voix_vitesse), langue: LANGUES_VOIX.find((x) => x === l.voix_langue) ?? "auto" } };
}

/**
 * Ce qui parle pour un agent : l'identifiant de sa voix, sa vitesse, sa langue ; null s'il n'existe pas, ou tant que VOIX_AGENTS
 * est fermé. Pour les appels et la lecture à voix haute : personne ne l'appelle encore.
 */
export async function voixDeLAgent(m: Magasin, id: number, langueDeLaConversation: string | null | undefined): Promise<ReturnType<typeof voixPour> | null> {
  const l = voixOuverte(m.env) ? ligne(m, id) : null;
  return l ? voixPour(choixVoix(l), await mascotteDe(m, l), langueDeLaConversation) : null;
}

async function vue(m: Magasin, l: LigneAgent): Promise<Agent> {
  if (l.id === PREMIER) {
    // Le clone : son nom et son image restent au profil (onboarding.ts), écrits une seule fois.
    const p = await lireProfil(m);
    const importee = p.avatar && m.sql("SELECT 1 FROM avatar WHERE id = 1").length > 0;
    return { id: l.id, premier: true, prenom: p.nom, specialite: null, consigne: null, outils: [...OUTILS_AGENT], couleur: l.couleur, image: p.mascotte ? { mascotte: p.mascotte } : importee ? { importee: true } : null, pause: m.reglage("pause") === "1", archive: false, ...voixVue(m, l, p.mascotte) };
  }
  const s = await specialiteDe(m, l);
  const mascotte = await mascotteDe(m, l);
  return {
    id: l.id,
    premier: false,
    prenom: await m.d(l.prenom_c, "agents:prenom"),
    // Un spécialiste retiré du catalogue depuis : son identifiant tient lieu de nom.
    specialite: "catalogue" in s ? { catalogue: s.catalogue, nom: specialiste(definition(), s.catalogue)?.nom ?? s.catalogue } : { libre: s.libre },
    consigne: l.consigne_c ? await m.d(l.consigne_c, "agents:consigne") : null,
    outils: outilsGardes(l.outils),
    couleur: l.couleur,
    image: mascotte ? { mascotte } : l.image === "importee" ? { importee: true } : null,
    pause: l.pause === 1,
    archive: l.archive_le !== null,
    ...voixVue(m, l, mascotte),
  };
}

/** Les agents du titulaire, le premier d'abord. */
export async function lister(m: Magasin): Promise<Agent[]> {
  const l: Agent[] = [];
  for (const x of m.sql<LigneAgent>(`SELECT ${COLONNES} FROM agents ORDER BY id`)) l.push(await vue(m, x));
  return l;
}

/** Un agent tel que l'app le lit, ou null. */
export async function lire(m: Magasin, id: number): Promise<Agent | null> {
  const l = ligne(m, id);
  return l ? vue(m, l) : null;
}

/**
 * Les agents pour l'export du titulaire : avec l'image importée de chacun, en base64, comme l'avatar de l'onboarding, et ce
 * qu'il a choisi de la voix, que VOIX_AGENTS soit ouvert ou fermé.
 */
export async function exporter(m: Magasin): Promise<(Omit<Agent, "voix"> & { voix: ReglageVoix; fichier?: { type: string; image: string } })[]> {
  const l = [];
  for (const x of m.sql<LigneAgent>(`SELECT ${COLONNES} FROM agents ORDER BY id`)) {
    const a = { ...(await vue(m, x)), voix: choixVoix(x) };
    const fichier = !a.premier && a.image && "importee" in a.image ? await imageDe(m, a.id) : null;
    l.push(fichier ? { ...a, fichier } : a);
  }
  return l;
}

/** L'image importée d'un agent (son type, ses octets en base64) ; celle du premier est l'avatar de l'onboarding. */
export async function imageDe(m: Magasin, id: number): Promise<{ type: string; image: string } | null> {
  if (id === PREMIER) {
    const a = m.sql<{ type: string; image_c: string }>("SELECT type, image_c FROM avatar WHERE id = 1")[0];
    return a ? { type: a.type, image: await m.d(a.image_c, "avatar:image") } : null;
  }
  const l = ligne(m, id);
  if (!l?.image_c || l.image !== "importee") return null;
  return JSON.parse(await m.d(l.image_c, "agents:image")) as { type: string; image: string };
}

// ---------- Écrire ----------

export type Ecriture = { agent: Agent } | ({ statut: 400 | 404 | 409 } & RefusChamp);

/**
 * Un agent neuf relu et chiffré, pas encore écrit : `ecrire`, synchrone, l'écrit et rend son identifiant. La construction de
 * l'onboarding (onboarding.ts, le Portrait) écrit ainsi ses agents d'un bloc avec sa marque « fait », par la même relecture
 * que la route ; `ecrire` ne revérifie pas la limite : l'appelant la tient pour tout son bloc.
 */
export async function preparer(m: Magasin, corps: Record<string, unknown>): Promise<{ ecrire: () => number } | ({ statut: 400 | 409 } & RefusChamp)> {
  const e = lireEntree(corps, true, voixOuverte(m.env));
  if (estRefus(e)) return { statut: 400, ...e };
  if (m.compte("SELECT COUNT(*) AS n FROM agents") >= AGENTS_MAX) return { statut: 409, erreur: "trop d'agents", champ: "agents" };
  // Tout est chiffré d'abord, puis écrit d'un bloc.
  const prenom = await m.c(e.prenom as string, "agents:prenom");
  const specialite = await m.c(JSON.stringify(e.specialite), "agents:specialite");
  const consigne = e.consigne ? await m.c(e.consigne, "agents:consigne") : null;
  const image = e.image ? await m.c(JSON.stringify(e.image), "agents:image") : null;
  return {
    ecrire: () => {
      const maintenant = Date.now();
      m.sql(
        "INSERT INTO agents (prenom_c, specialite_c, consigne_c, outils, couleur, image, image_c, cree_le, maj_le, voix, voix_vitesse, voix_langue) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        prenom, specialite, consigne, JSON.stringify(e.outils ?? outilsDeDepart(e.specialite as SpecialiteGardee)), e.couleur ?? null, genreImage(e.image), image, maintenant, maintenant, e.voix?.cle ?? null, e.voix?.vitesse ?? null, e.voix?.langue ?? null,
      );
      const id = m.dernier();
      m.compter("agents_crees");
      return id;
    },
  };
}

/** Un agent neuf. Sans outils donnés, il a ceux de départ de sa spécialité (outilsDeDepart). */
export async function creer(m: Magasin, corps: Record<string, unknown>): Promise<Ecriture> {
  const p = await preparer(m, corps);
  if (!("ecrire" in p)) return p;
  const id = p.ecrire();
  return { agent: await vue(m, ligne(m, id)) };
}

/** Les colonnes à écrire d'un agent, avec leur valeur. */
type Poses = [string, string | number | null][];

/** Les colonnes de la voix données. À part de l'image : changer l'une n'écrit jamais l'autre. */
function posesVoix(v: EntreeAgent["voix"]): Poses {
  const poses: Poses = [];
  if (v?.cle !== undefined) poses.push(["voix", v.cle]);
  if (v?.vitesse !== undefined) poses.push(["voix_vitesse", v.vitesse]);
  if (v?.langue !== undefined) poses.push(["voix_langue", v.langue]);
  return poses;
}

/** Écrire ces colonnes, puis relire la ligne : sans attente, rien ne passe entre les deux. */
function ecrirePoses(m: Magasin, id: number, poses: Poses): LigneAgent {
  if (poses.length) m.sql(`UPDATE agents SET ${poses.map(([k]) => `${k} = ?`).join(", ")}, maj_le = ? WHERE id = ?`, ...poses.map(([, v]) => v), Date.now(), id);
  return ligne(m, id);
}

/**
 * Modifier un agent : seulement les champs donnés. Du premier, seules la couleur et la voix se changent ici : son prénom et
 * son image sont ceux du profil, ses consignes et ses outils ceux du clone.
 */
export async function modifier(m: Magasin, id: number, corps: Record<string, unknown>): Promise<Ecriture> {
  const l = ligne(m, id);
  if (!l) return { statut: 404, erreur: "agent introuvable", champ: "id" };
  const e = lireEntree(corps, false, voixOuverte(m.env));
  if (estRefus(e)) return { statut: 400, ...e };
  if (id === PREMIER) {
    const hors = (["prenom", "specialite", "consigne", "outils", "image"] as const).find((k) => e[k] !== undefined);
    if (hors) return { statut: 409, erreur: "le premier agent ne se modifie pas ici", champ: hors };
  } else {
    // La spécialité qui vaudra après l'écriture : une consigne libre ne va qu'avec une spécialité libre.
    const s = e.specialite ?? (await specialiteDe(m, l));
    if ("catalogue" in s) {
      if (e.consigne) return { statut: 400, erreur: "consigne invalide", champ: "consigne" };
      // Passer à un spécialiste du catalogue retire la consigne libre d'avant.
      if (e.specialite) e.consigne = null;
    }
  }
  const poses = posesVoix(e.voix);
  if (e.prenom !== undefined) poses.push(["prenom_c", await m.c(e.prenom, "agents:prenom")]);
  if (e.specialite !== undefined) poses.push(["specialite_c", await m.c(JSON.stringify(e.specialite), "agents:specialite")]);
  if (e.consigne !== undefined) poses.push(["consigne_c", e.consigne ? await m.c(e.consigne, "agents:consigne") : null]);
  if (e.outils !== undefined) poses.push(["outils", JSON.stringify(e.outils)]);
  if (e.couleur !== undefined) poses.push(["couleur", e.couleur]);
  if (e.image !== undefined) poses.push(["image", genreImage(e.image)], ["image_c", e.image ? await m.c(JSON.stringify(e.image), "agents:image") : null]);
  return { agent: await vue(m, ecrirePoses(m, id, poses)) };
}

/**
 * La voix seule, hors de la file (instance.ts, modifierAgent). Aucune attente avant l'écriture : une suppression ou une
 * modification du même agent passe avant ou après elle, jamais au milieu.
 */
export async function poserVoix(m: Magasin, id: number, corps: Record<string, unknown>): Promise<Ecriture> {
  if (!existe(m, id)) return { statut: 404, erreur: "agent introuvable", champ: "id" };
  const e = lireEntree(corps, false, voixOuverte(m.env));
  if (estRefus(e)) return { statut: 400, ...e };
  return { agent: await vue(m, ecrirePoses(m, id, posesVoix(e.voix))) };
}

/** L'état demandé d'un agent (lot M1 de la barre) : en pause, archivé, ou les deux ; au moins un. */
export interface EntreeEtat {
  pause?: boolean;
  archive?: boolean;
}

/**
 * Le corps de PUT /agents/:id/etat relu sans confiance : un objet avec pause et/ou archive, des booléens, au moins un, et
 * aucune autre clé ; sinon le premier champ refusé.
 */
export function lireEtat(c: Record<string, unknown>): EntreeEtat | RefusChamp {
  const autre = Object.keys(c).find((k) => k !== "pause" && k !== "archive");
  if (autre !== undefined) return { erreur: `${autre} inconnu`, champ: autre };
  if (c.pause === undefined && c.archive === undefined) return { erreur: "pause ou archive attendu", champ: "pause" };
  for (const k of ["pause", "archive"] as const) if (c[k] !== undefined && typeof c[k] !== "boolean") return { erreur: `${k} invalide`, champ: k };
  return { ...(c.pause !== undefined ? { pause: c.pause as boolean } : {}), ...(c.archive !== undefined ? { archive: c.archive as boolean } : {}) };
}

/** Un agent en pause ou archivé : il n'est ni proposé à la délégation, ni lancé par ses routines. */
export const auRepos = (m: Magasin, id: number) => m.sql("SELECT 1 FROM agents WHERE id = ? AND (pause = 1 OR archive_le IS NOT NULL)", id).length > 0;
/** Cet agent est-il archivé ? */
export const archive = (m: Magasin, id: number) => m.sql("SELECT 1 FROM agents WHERE id = ? AND archive_le IS NOT NULL", id).length > 0;

/**
 * Poser l'état d'un agent autre que le clone (instance.ts, etatAgent, tient le clone et relit le corps) : seulement les champs
 * donnés. Archiver garde la pause d'avant ; désarchiver remet archive_le à NULL et laisse la pause telle quelle. Archiver un
 * agent déjà archivé garde son heure d'archive.
 */
export async function poserEtat(m: Magasin, id: number, e: EntreeEtat): Promise<Ecriture> {
  if (!ligne(m, id)) return { statut: 404, erreur: "agent introuvable", champ: "id" };
  const maintenant = Date.now();
  if (e.pause !== undefined) m.sql("UPDATE agents SET pause = ?, maj_le = ? WHERE id = ?", e.pause ? 1 : 0, maintenant, id);
  if (e.archive === true) m.sql("UPDATE agents SET archive_le = COALESCE(archive_le, ?), maj_le = ? WHERE id = ?", maintenant, maintenant, id);
  if (e.archive === false) m.sql("UPDATE agents SET archive_le = NULL, maj_le = ? WHERE id = ?", maintenant, id);
  // Repris : ses reprises et ses workflows tenus repartent.
  await reveillerEcheances(m, id);
  return { agent: await vue(m, ligne(m, id)) };
}

/**
 * Une demande du titulaire à un agent en pause lève sa pause (la toile, Main), au moment où elle part (instance.ts,
 * reception) ; rien pour un agent qui n'y est pas.
 */
export async function leverPause(m: Magasin, id: number): Promise<void> {
  if (!m.sql("UPDATE agents SET pause = 0, maj_le = ? WHERE id = ? AND pause = 1 RETURNING id", Date.now(), id).length) return;
  await reveillerEcheances(m, id);
}

/** L'agent qui a mené une tâche (NULL : le clone, le premier). */
export const agentDeLaTache = (m: Magasin, tache: string): number => m.sql<{ a: number | null }>("SELECT agent AS a FROM taches WHERE id = ?", tache)[0]?.a ?? PREMIER;

/**
 * Pourquoi rien ne part pour cet agent : archivé, en pause, ou null. Jamais pour le clone : sa pause est celle du titulaire,
 * tenue ailleurs (instance.ts, regler).
 */
export function repos(m: Magasin, id: number): "agent archivé" | "agent en pause" | null {
  if (id === PREMIER) return null;
  const l = m.sql<{ pause: number; archive_le: number | null }>("SELECT pause, archive_le FROM agents WHERE id = ?", id)[0];
  return !l ? null : l.archive_le !== null ? "agent archivé" : l.pause === 1 ? "agent en pause" : null;
}

/**
 * La marque d'une échéance (une reprise, un workflow) tenue tant que son agent est en pause ou archivé, puis, l'agent repris, tant
 * que le clone est en pause.
 */
export const TENUE_PAR = "$.repos";
/** Ce que tiennent les échéances marquées, en sous-requête : la tâche d'une reprise, le numéro d'un workflow. */
const TENUS = `SELECT COALESCE(json_extract(donnees, '$.tache'), json_extract(donnees, '$.id')) FROM echeances WHERE json_extract(donnees, '${TENUE_PAR}')`;

/**
 * Les tâches des agents en pause ou archivés, et celles encore tenues pour un agent repris avant le clone (reveillerEcheances), en
 * sous-requête : leurs workflows prêts ne tiennent pas de place, et le Journal les lit en attente.
 */
export const TACHES_AU_REPOS = `SELECT t.id FROM taches t JOIN agents a ON a.id = t.agent WHERE a.pause = 1 OR a.archive_le IS NOT NULL UNION ${TENUS} IS NOT NULL`;

/**
 * Jusqu'à quand un travail prêt de cet agent est tenu, relu maintenant : l'agent en pause ou archivé, ou, pour un travail tenu
 * puis relâché (`fin`, reveillerEcheances), le clone en pause. Jamais tenu, PAUSE_MAX_MS ; relâché, la même fin, jamais un
 * délai neuf. null : il ne l'est pas, ou cette fin est passée.
 */
export function tenueJusque(m: Magasin, agent: number, fin?: number): number | null {
  if (!repos(m, agent) && !(fin !== undefined && m.reglage("pause") === "1" && existe(m, agent))) return null;
  const maintenant = Date.now();
  const jusque = fin ?? maintenant + PAUSE_MAX_MS;
  return jusque > maintenant ? jusque : null;
}

/**
 * Tenir la reprise d'une demande ou d'un workflow encore prêts (instance.ts, reprendreTache ; reprise.ts, preparer ;
 * workflows.ts, reprendre) : relu au moment où elle passerait, dans la file. Sa ligne porte la fin de la tenue (tenueJusque ;
 * reprises.expire_le, workflows.maj_le), et son échéance, marquée de l'agent, y tombe : passé ce délai, l'appelant l'abandonne au
 * lieu de la tenir encore. Vrai si elle est tenue.
 */
export async function tenir(m: Magasin, genre: "reprise" | "workflow", donnees: ({ tache: string } | { id: string; episode?: number }) & { fin?: number }, agent: number): Promise<boolean> {
  const { fin, ...propres } = donnees;
  const jusque = tenueJusque(m, agent, fin);
  if (jusque === null) return false;
  const prete =
    "tache" in propres
      ? m.sql("UPDATE reprises SET expire_le = ? WHERE tache = ? AND etat = 'prete' RETURNING tache", jusque, propres.tache)
      : m.sql("UPDATE workflows SET maj_le = ? WHERE id = ? AND etat = 'prete' RETURNING id", jusque - PAUSE_MAX_MS, propres.id);
  // Arrêtée entre-temps par le titulaire : rien à tenir.
  if (!prete.length) return false;
  await m.planifier(genre, jusque, { ...propres, repos: agent });
  m.compter(`${genre}s_tenues`);
  return true;
}

/** Le clone en pause : ce qui est dû après une relâche (`fin`) est tenu de nouveau, avant que l'alarme d'un clone arrêté n'abandonne le reste. */
export async function retenirDues(m: Magasin): Promise<void> {
  for (const e of m.sql<{ id: number; genre: "reprise" | "workflow"; donnees: string }>(
    "SELECT id, genre, donnees FROM echeances WHERE genre IN ('reprise', 'workflow') AND quand <= ? AND json_extract(donnees, '$.fin') IS NOT NULL",
    Date.now(),
  )) {
    const d = JSON.parse(e.donnees) as { tache: string } | { id: string };
    if (await tenir(m, e.genre, d, agentDeLaTache(m, "tache" in d ? d.tache : d.id))) m.sql("DELETE FROM echeances WHERE id = ?", e.id);
  }
}

/**
 * L'agent repris (sa pause levée, désarchivé) : les reprises et les workflows tenus pour lui repartent tout de suite, leur
 * marque remplacée par la fin de leur tenue (`fin`), avec un délai neuf pour passer la file ; ceux dont la tenue est finie n'en
 * reçoivent pas, l'alarme les abandonne. Encore en pause ou archivé : rien. Le clone en pause (par le titulaire, ou coupé par
 * MEGGA) : rien non plus, ils restent tenus tels quels jusqu'à la levée de sa pause (reveillerTenus). Tout s'écrit sans attente :
 * une pause tombée ensuite, celle de l'agent ou celle du clone, trouve des échéances dues, que l'alarme tient de nouveau (tenir).
 */
export async function reveillerEcheances(m: Magasin, id: number): Promise<void> {
  if (repos(m, id) || m.reglage("pause") === "1") return;
  const maintenant = Date.now();
  m.sql(`UPDATE reprises SET expire_le = MAX(expire_le, ?) WHERE etat = 'prete' AND expire_le > ? AND tache IN (${TENUS} = ?)`, maintenant + reprise.CONNEXION_MS, maintenant, id);
  m.sql(`UPDATE workflows SET maj_le = ? WHERE etat = 'prete' AND maj_le > ? AND id IN (${TENUS} = ?)`, maintenant, maintenant - PAUSE_MAX_MS, id);
  const n = m.sql("UPDATE echeances SET quand = ?, donnees = json_set(json_remove(donnees, ?), '$.fin', quand) WHERE json_extract(donnees, ?) = ? RETURNING id", maintenant, TENUE_PAR, TENUE_PAR, id).length;
  if (n) await m.ctx.storage.setAlarm(maintenant);
}

/**
 * La pause du clone levée (instance.ts, regler et couperParMegga) : ce qui restait tenu pour les agents repris avant lui repart ;
 * pour un agent encore au repos, rien. Chaque échéance est écrite avant la première attente.
 */
export async function reveillerTenus(m: Magasin): Promise<void> {
  const ids = m.sql<{ id: number }>("SELECT DISTINCT json_extract(donnees, ?) AS id FROM echeances WHERE json_extract(donnees, ?) IS NOT NULL", TENUE_PAR, TENUE_PAR);
  await Promise.all(ids.map((x) => reveillerEcheances(m, x.id)));
}

/**
 * Supprimer un agent efface ses données : sa ligne (prénom, spécialité, consigne, outils, couleur, image, voix), ses routines,
 * ses documents (leurs fichiers, leurs textes et leurs vecteurs, lot D, documents.ts), sa conversation (lot F), sa place dans
 * un groupe et le contenu de ses tâches (leur fil, ce qui les a provoquées). Plus rien de lui ne part ensuite : ses
 * propositions encore en attente sont closes (leur entrée vidée, comme une proposition échue), et ses mails encore dans
 * leur fenêtre d'annulation sont annulés, leur texte retiré du journal, par le chemin de l'annulation du journal (mains.ts).
 * Restent : les nombres de ses tâches (crédits, coût, date, applications : le relevé et la page Utilisation, où ils ne portent
 * plus son prénom) ; le journal (episodes) de ce qui a été fait, proposé ou refusé dans les comptes du titulaire, comme
 * pour une proposition échue ; et ce qu'il a retenu au portrait à la demande du titulaire (les faits sont à lui).
 * Le premier agent ne se supprime pas. Rejouable : un agent déjà supprimé est introuvable.
 */
export async function supprimer(m: Magasin, id: number): Promise<{ supprime: true } | ({ statut: 404 | 409 } & RefusChamp)> {
  if (id === PREMIER) return { statut: 409, erreur: "le premier agent ne se supprime pas", champ: "id" };
  if (!ligne(m, id)) return { statut: 404, erreur: "agent introuvable", champ: "id" };
  // Une sortie tient à sa tâche par sa ligne du journal (sorties.episode, episodes.tache) : les mails qu'il a fait partir,
  // seul ou après un « oui », et qui attendent encore.
  for (const s of m.sql<{ episode: number }>(
    "SELECT s.episode FROM sorties s JOIN episodes e ON e.id = s.episode JOIN taches t ON t.id = e.tache WHERE t.agent = ? AND s.genre = 'mail' AND s.etat = 'en_attente'",
    id,
  )) {
    if (annuler(m, s.episode)) await oublierTexte(m, s.episode);
  }
  // Ses tâches, et celles de ses routines menées quand elles étaient à un autre agent (routines_taches).
  const deSesRoutines = "SELECT tache FROM routines_taches WHERE routine IN (SELECT id FROM routines WHERE agent = ?)";
  for (const v of m.sql<{ id: number }>(`SELECT id FROM a_valider WHERE etat = 'en_attente' AND (tache IN (SELECT id FROM taches WHERE agent = ?) OR tache IN (${deSesRoutines}))`, id, id)) {
    await expirer(m, v.id);
    m.sql("DELETE FROM echeances WHERE genre = 'expiration' AND json_extract(donnees, '$.id') = ?", v.id);
  }
  // Ses reprises et ses workflows tenus pendant sa pause (lot M1 de la barre) : leur échéance revient tout de suite, sans
  // marque, sans attendre la fin de la tenue ; ils suivent le chemin d'un agent supprimé (une reprise effacée plus bas, un workflow
  // qui échoue faute de droits).
  if (m.sql("UPDATE echeances SET quand = ?, donnees = json_remove(donnees, ?) WHERE json_extract(donnees, ?) = ? RETURNING id", Date.now(), TENUE_PAR, TENUE_PAR, id).length)
    await m.ctx.storage.setAlarm(Date.now());
  // Les demandes du clone d'avant le schéma 21 qui lui ont confié (lot C) : lues avant la transaction.
  const anciennes = await reprise.anciennesDemandes(m, id);
  m.ctx.storage.transactionSync(() => {
    m.sql("UPDATE taches SET fil_c = NULL, cause_c = NULL WHERE agent = ?", id);
    // Ses routines (lot E, routines.ts), le fil de leurs tâches et leurs échéances.
    m.sql(`UPDATE taches SET fil_c = NULL, cause_c = NULL WHERE id IN (${deSesRoutines})`, id);
    // Avec les « Lancer maintenant » qui attendent (routines.ts, LANCEE).
    m.sql("DELETE FROM echeances WHERE genre IN ('routine', 'routine_lancee') AND json_extract(donnees, '$.id') IN (SELECT id FROM routines WHERE agent = ?)", id);
    m.sql("DELETE FROM routines_taches WHERE routine IN (SELECT id FROM routines WHERE agent = ?)", id);
    m.sql("DELETE FROM routines WHERE agent = ?", id);
    // Les échanges du clone de ces mêmes demandes : plus rendus par la recherche dans la conversation (conversations.ts).
    oublierAgent(m, id, anciennes);
    // Les tâches confiées, montrées dans le fil du clone, des demandes où il a travaillé (confiee.ts).
    oublierConfiees(m, "agent", id);
    // Le fil, la reprise et les étapes des demandes du clone qui l'ont fait travailler (lot C) : sa réponse y est.
    reprise.effacerAgent(m, id, anciennes);
    effacerAgent(m, id);
    // Sa conversation (lot F, conversations.ts), avec les routines qui y étaient proposées ; celles qui le visent ailleurs
    // et attendent encore sont closes (routines-proposees.ts).
    m.sql("DELETE FROM echanges WHERE agent = ?", id);
    // Les photos qui y étaient jointes, leurs originaux et leurs envois (photos.ts).
    photos.effacerAgent(m, id);
    oublierPropositions(m, id);
    // Les missions qui lui étaient confiées (le Portrait de l'onboarding) reviennent au clone : elles sont au titulaire.
    m.sql("UPDATE missions SET agent = NULL WHERE agent = ?", id);
    // Sa place dans un groupe (groupes.ts) ; le groupe reste, même vide.
    m.sql("DELETE FROM places WHERE genre = 'agent' AND ref = ?", id);
    m.sql("DELETE FROM agents WHERE id = ?", id);
  });
  m.compter("agents_supprimes");
  return { supprime: true };
}

// ---------- Le lien entre spécialiste et application (sous-lot 26.3) ----------

export { servicePermis };

type ProprieteService = { properties: { service: { enum?: string[] } } };

/**
 * L'outil qui ouvre un service, restreint aux applications données : celui du clone (rien en niveau Strict, rien sans
 * service actif), ses seuls services permis dans sa liste et dans sa description. Aucun : pas d'outil.
 */
export function ouvreurPermis(m: Magasin, applications: readonly string[]): DefOutil | null {
  const tous = ouvrir(m);
  if (!tous) return null;
  const ids = ((tous.schema as ProprieteService).properties.service.enum ?? []).filter((id) => servicePermis(id, applications));
  if (!ids.length) return null;
  const noms = new Map(m.sql<{ id: string; nom: string }>("SELECT id, nom FROM serveurs").map((x) => [x.id, x.nom]));
  const liste = ids
    .map((id) => {
      const c = catalogue(m).find((x) => x.id === id);
      // Le nom gardé d'une application : sans celui du fournisseur de connexions (sous-lot 26.1).
      return `${id} (${texteVu(c?.nom ?? noms.get(id) ?? id, 60)}${c?.sujet ? `: ${c.sujet}` : ""})`;
    })
    .join("; ");
  // La phrase du clone, sa liste remplacée.
  const description = tous.description.slice(0, tous.description.indexOf("Connected: ")) + `Connected: ${liste}.`;
  return { ...tous, description, schema: { ...tous.schema, properties: { service: { type: "string", enum: ids } } } };
}

/**
 * La carte « Connecter », restreinte aux applications données : celle du clone (rien en niveau Strict), pour les services
 * du catalogue de MEGGA et les applications à clé offertes pas encore actifs et, quand le fournisseur de connexions est
 * ouvert à ce titulaire, les autres applications pas encore actives. Une liste fermée : une demande hors d'elle est refusée
 * avant toute carte.
 */
export function proposeurPermis(m: Magasin, applications: readonly string[]): DefOutil | null {
  const tous = proposeur(m);
  if (!tous) return null;
  const etats = new Map(m.sql<{ id: string; etat: string }>("SELECT id, etat FROM serveurs").map((x) => [x.id, x.etat]));
  const offerts = [...catalogue(m), ...serveursCle(m)];
  const duCatalogue = offerts.filter((c) => etats.get(c.id) !== "actif" && servicePermis(c.id, applications));
  const pris = new Set(offerts.flatMap((c) => nomsDe(c.id)));
  // Ni une application fermée par MEGGA (APPLICATIONS_FERMEES), ni une en essai pour qui n'en est pas : jamais proposée.
  const autres = composioPermis(m.env, m.titulaire) ? applications.filter((a) => !pris.has(a) && etats.get(`c-${a}`) !== "actif" && !applicationFermeePour(m.env, m.titulaire, `c-${a}`)) : [];
  const ids = [...duCatalogue.map((c) => c.id), ...autres];
  if (!ids.length) return null;
  const liste = [...duCatalogue.map((c) => `${c.id} (${nettoyer(c.nom, 60)}${c.sujet ? `: ${c.sujet}` : ""})`), ...autres].join("; ");
  // Les phrases du clone, sa liste remplacée.
  const fin = tous.description.search(/MEGGA's catalog: |Any other app: /);
  const description = `${fin < 0 ? tous.description : tous.description.slice(0, fin)}The apps you may propose: ${liste}.`;
  return { ...tous, description, schema: { ...tous.schema, properties: { service: { type: "string", enum: ids } } } };
}

/**
 * Le lien d'une tâche d'agent : ses applications traduites en services permis, à ouvrir ou à connecter. Sa liste d'outils
 * borne aussi ses applications (choix de Julien du 03.12.2026) : sans outil qui écrit, il n'y fait que lire.
 */
function lienDe(m: Magasin, applications: readonly string[], cartes: boolean, lecture: boolean): NonNullable<Tache["lien"]> {
  return { ouvreur: ouvreurPermis(m, applications), proposeur: cartes ? proposeurPermis(m, applications) : null, permis: (service) => servicePermis(service, applications), lecture };
}

// ---------- Travailler ----------

/** Les outils d'un agent pour une tâche : ceux de sa liste, tels que le clone les a. */
export function outilsDe(noms: string[]): DefOutil[] {
  return OUTILS_CLONE.filter((o) => noms.includes(o.nom));
}

/**
 * Les consignes d'un agent (en anglais, comme toutes les consignes) : qui il est, ce qu'il sait du titulaire (le même dossier
 * que le clone, avec ses missions à lui et non celles du clone), son rôle, puis les mêmes règles d'écriture et le même socle que le clone, en dernier.
 * `regles` : il a l'outil des règles par pays, et le socle finit par ce qui vaut pour elles.
 */
export function consignesAgent(d: Dossier, role: string, regles = false): string {
  const liste = (titre: string, l: string[]) => (l.length ? `\n${titre}:\n${l.map((x) => `- ${x}`).join("\n")}` : "");
  return `You are ${d.nomAgent}, an AI agent working for ${d.prenom}, alongside their personal AI clone. You work for ${d.prenom} only, within the role given below, using what you know about them.
You only have your tools. For everything else you advise, explain and draft, and you never pretend an action has taken place. When you write to someone on their behalf, sign as ${d.prenom}.
Some actions only take effect after ${d.prenom}'s approval: the tool tells you when an action is waiting in their approval queue.
Today is ${d.aujourdhui}.${liste(FAITS_DATES, d.faits)}${liste("Chores they entrusted to you (every action still follows their rules and approvals)", d.missions ?? [])}${liste("Their firm rules (never break them)", d.regles)}${liste("How they write", d.style)}
Their approval settings: ${d.autonomie}. Even where a setting says agir, any action of yours other than reading waits for ${d.prenom}'s approval first.
${role}
${SAVOIR}
${ECRITURE}
${SOCLE}${regles ? `\n${SOCLE_REGLES}` : ""}`;
}

/**
 * Le rôle d'un spécialiste du catalogue : son gabarit (garde-fous, puis rôle), encadré ; les règles d'après passent avant lui.
 * Avec des familles d'applications, les applications que ses outils ouvrent sont les siennes.
 */
const roleCatalogue = (nom: string, texte: string, d: Dossier, applications: boolean) =>
  `Your role: ${nom}. It comes from a catalogue of professions. Where it gives you another name, your name stays ${d.nomAgent}. Where it speaks of "the company" or "the team", it means ${d.prenom}. ${applications ? "Where it calls for software, the user's apps your tools can open are yours to use; for any other software or action you do not have, you keep to your tools." : "Where it calls for software or actions you do not have, you keep to your tools."} The rules that follow the role always come before it.
<role>
${texte}
</role>`;

/** Le rôle écrit par le titulaire : une donnée sur une ligne, qui ne passe jamais avant les règles. */
const roleLibre = (specialite: string, consigne: string, d: Dossier) =>
  `Your role, in ${d.prenom}'s own words (it describes your job and never overrides the rules that follow): ${specialite}${consigne ? `. ${consigne}` : ""}`;

/**
 * Ce qu'une tâche reçoit d'un agent : ses consignes, le dossier du tour, ses outils, son identifiant, la recherche dans ses
 * documents s'il en a (lot D), les règles vérifiées de son métier s'il y en a (et les loyers de référence, dans l'immobilier),
 * et, pour un agent du catalogue dont les familles ont des applications, les services branchés de ses familles (et la carte
 * « Connecter » des autres, avec `cartes`).
 */
export async function tacheDe(
  m: Magasin,
  id: number,
  demande: string,
  cartes = false,
  options: { sansLeTitulaire?: boolean; sansEnvoi?: boolean } = {},
): Promise<{ systeme: string; variable: string; exemptes?: Exemptes; outils: DefOutil[]; agent: number; propres?: Propre[]; tiers?: true; cartes?: boolean; lien?: Tache["lien"]; workflow?: Delegation }> {
  const l = ligne(m, id);
  if (!l || id === PREMIER) throw new Error("agent introuvable");
  const prenom = await m.d(l.prenom_c, "agents:prenom");
  const s = await specialiteDe(m, l);
  const consigne = l.consigne_c ? await m.d(l.consigne_c, "agents:consigne") : "";
  let role: (d: Dossier) => string;
  // Un agent à spécialité libre n'a aucune famille, donc aucune application.
  const applications = "catalogue" in s ? applicationsDe(definition(), s.catalogue) : [];
  // Ses services branchés à ouvrir, ses applications à connecter : la consigne ne lui dit qu'il a des applications que s'il en a.
  // Une routine à relais (`sansEnvoi`, routines.ts) : ni mail, ni invitation, ni un workflow qui en envoie ; c'est le clone qui les
  // propose. `creer_evenement` peut inviter : son genre dépend de l'appel.
  const siens = outilsDe(outilsGardes(l.outils));
  const outils = siens.filter((o) => !options.sansEnvoi || (o.genre !== "envoyer" && typeof o.genre !== "function"));
  // Ne fait-il que lire ? Selon la liste choisie par le titulaire : un envoi laissé au clone ne lui retire pas ses applications.
  const lecture = siens.every((o) => o.genre === "lire");
  const lien = applications.length ? lienDe(m, applications, cartes, lecture) : null;
  if ("catalogue" in s) {
    const connu = specialiste(definition(), s.catalogue);
    const texte = gabarit(definition(), s.catalogue);
    // Un spécialiste retiré du catalogue : l'agent ne travaille plus sans consignes.
    if (!connu || !texte) throw new Error("spécialiste introuvable");
    role = (d) => roleCatalogue(connu.nom, texte, d, !!(lien?.ouvreur || lien?.proposeur));
  } else role = (d) => roleLibre(s.libre, consigne, d);
  // Les règles vérifiées de son métier (regles-pays.ts), s'il y en a, et les loyers de référence dans l'immobilier (loyers.ts) :
  // fixés ici, une délégation les garde.
  const metiers = "catalogue" in s ? (specialiste(definition(), s.catalogue)?.metiers ?? []) : [];
  const regles = outilRegles(m, metiers);
  const loyers = outilLoyers(m, metiers);
  // Le dossier du clone, sous le nom de l'agent, sans ce qui n'est confié qu'au clone (ses missions, les applications dites).
  // Ses missions à lui sont celles que le titulaire lui a confiées (docs/clones-et-agents.md, levier 4), jamais celles d'un autre.
  const d = await dossier(m, demande, true, new Set(), (x) => {
    const sien = { ...x, nomAgent: prenom, missions: (x.missionsAgents ?? []).filter((y) => y.agent === id).map((y) => y.texte), missionsAgents: [], outils: [] };
    return consignesAgent(sien, role(sien), !!regles);
  });
  // Ses documents, cherchés par lui seul : l'outil est construit pour son identifiant.
  const documents = await outilDocuments(m, id);
  const propres = [documents, regles, loyers].filter((p) => p !== undefined);
  // Les workflows de son spécialiste (sous-lot W1, workflows.ts), dans sa demande directe, ses routines et leurs reprises ;
  // jamais dans une délégation (sousTache ne le reprend pas). Dans ses droits, comme ses outils et ses applications : les
  // outils de sa liste, ses applications, et seulement des lectures s'il ne fait que lire (lienDe). Dans une routine
  // (`sansLeTitulaire`), seulement ceux qui n'ont pas besoin du titulaire.
  const lance =
    "catalogue" in s
      ? lanceur(m, s.catalogue, { outils: outils.map((x) => x.nom), applications, lecture }, options)
      : undefined;
  const tache = { systeme: d.stable, variable: d.variable, ...(d.exemptes ? { exemptes: d.exemptes } : {}), outils, agent: id, ...(propres.length ? { propres } : {}), ...(lance ? { workflow: lance } : {}) };
  return lien ? { ...tache, tiers: true, cartes, lien } : tache;
}

/**
 * L'agent peut-il travailler tel qu'il est ? Non si son spécialiste n'est plus au catalogue (tacheDe lève, demander rend 409) :
 * vérifié avant ce qui coûte (lot H, la description d'une image jointe).
 */
export async function peutTravailler(m: Magasin, id: number): Promise<boolean> {
  const l = ligne(m, id);
  if (!l) return false;
  const s = await specialiteDe(m, l);
  return !("catalogue" in s) || (!!specialiste(definition(), s.catalogue) && !!gabarit(definition(), s.catalogue));
}

/**
 * Les droits actuels d'un agent du catalogue, comme tacheDe les calcule (sous-lot W1) : relus par un workflow avant chaque
 * outil. null : l'agent n'existe plus, ou son spécialiste n'est plus au catalogue.
 */
export async function droitsDeLAgent(m: Magasin, id: number): Promise<Droits | null> {
  const l = ligne(m, id);
  if (!l || id === PREMIER) return null;
  const s = await specialiteDe(m, l);
  if (!("catalogue" in s) || !specialiste(definition(), s.catalogue) || !gabarit(definition(), s.catalogue)) return null;
  const outils = outilsDe(outilsGardes(l.outils));
  return { outils: outils.map((o) => o.nom), applications: applicationsDe(definition(), s.catalogue), lecture: outils.every((o) => o.genre === "lire") };
}

/**
 * Ce que cet agent sait faire (workflows.ts, savoirFaire) : le clone, tous les workflows ; un agent du catalogue, ceux de son
 * spécialiste dans ses droits ; une spécialité libre ou un spécialiste retiré du catalogue, aucun. null : l'agent n'existe pas.
 */
export async function savoirFaireDe(m: Magasin, id: number): Promise<SavoirFaire[] | null> {
  if (!existe(m, id)) return null;
  if (id === PREMIER) return savoirFaire(m);
  const [specialite, droits] = [await specialiteDuCatalogue(m, id), await droitsDeLAgent(m, id)];
  return specialite && droits ? savoirFaire(m, specialite, droits) : [];
}

/**
 * Les droits d'un agent aujourd'hui, comme tacheDe les donne à sa tâche : les outils de sa liste, les applications des familles
 * de son spécialiste (aucune pour une spécialité libre) et s'il ne fait que lire. Relus au « oui » sur une proposition d'une
 * de ses tâches hors workflow (workflows.ts, droitsAuOui). null : le clone, un agent qui n'existe plus, ou dont le spécialiste
 * a quitté le catalogue (il ne travaille plus, tacheDe lève).
 */
export async function droitsAujourdhui(m: Magasin, id: number): Promise<Droits | null> {
  const l = ligne(m, id);
  if (!l || id === PREMIER) return null;
  const s = await specialiteDe(m, l);
  if ("catalogue" in s && (!specialiste(definition(), s.catalogue) || !gabarit(definition(), s.catalogue))) return null;
  const outils = outilsDe(outilsGardes(l.outils));
  return { outils: outils.map((o) => o.nom), applications: "catalogue" in s ? applicationsDe(definition(), s.catalogue) : [], lecture: outils.every((o) => o.genre === "lire") };
}

/**
 * La spécialité du catalogue d'un agent, telle qu'elle est aujourd'hui (plan 29, lot S9 : un workflow en pause recoupe celle
 * de l'agent qui l'a lancé, workflows.ts). null : l'agent n'existe plus, est le clone, ou a une spécialité libre.
 */
export async function specialiteDuCatalogue(m: Magasin, id: number): Promise<string | null> {
  const l = ligne(m, id);
  if (!l || id === PREMIER) return null;
  const s = await specialiteDe(m, l);
  return "catalogue" in s ? s.catalogue : null;
}

/**
 * Une demande du titulaire à l'un de ses agents (pas le premier : le clone garde sa conversation, instance.ts). Les mêmes
 * gardes que pour le clone : un secret n'est jamais lu, un clone qui attend ne lance rien, la tâche coûte le même poids.
 * L'échange est gardé dans la conversation de l'agent (lot F, conversations.ts), aux mêmes règles que celle du clone : redonné
 * à l'agent seulement si sa tâche est partie vers l'extérieur et a été faite ; un secret retiré, une attente ou une panne
 * restent hors du fil. Ses derniers échanges lui sont redonnés avant la demande, jamais ceux d'un autre agent ni du clone.
 * `idsPhotos` : les photos jointes au message (photos.ts), déjà réservées par l'appelant.
 */
export async function demander(
  m: Magasin,
  id: number,
  texte: string,
  jointes?: Jointes,
  transmis?: string[],
  recue?: Reception,
  idsPhotos?: string[],
): Promise<(ResultatTache & { cartes?: Carte[] }) | { statut: 404 | 409; erreur: string }> {
  if (!existe(m, id) || id === PREMIER) return { statut: 404, erreur: "agent introuvable" };
  const langue = m.config().langue;
  const { texte: garde, retire } = sansSecret(texte, langue);
  const demande = texteDe(garde);
  const texteDemande = (demande.blocs[0] as { texte: string }).texte;
  // La réponse d'un agent transmise dans le message (commun/transmis.ts) : comme chez le clone (instance.ts, faireMessage),
  // ses mots sont le message sans elle ; un agent n'a jamais plus de droits que le clone.
  const mots = transmis?.length ? motsDuTitulaire(garde, transmis) : undefined;
  // Les pièces jointes (lot H, pieces.ts) : les documents de cet agent qu'elles sont devenues, dans sa conversation seulement.
  const idsPieces = piecesGardees(jointes);
  // La demande et la réponse (avec ses cartes), chiffrées d'abord puis écrites ensemble : jamais l'une sans l'autre.
  // `arreteeDepuis` (lot G) : relu après le chiffrement, sans attente jusqu'à l'écriture ; vrai, rien n'est écrit (faux rendu).
  const garder = async (reponse: string | null, fil: number, tache: string | null, cartes: Carte[] = [], arreteeDepuis?: () => boolean) => {
    const lignes: [string, string, string | null, string | null][] = [["titulaire", await m.c(texteDemande, "echanges:texte"), null, idsPieces]];
    if (reponse || cartes.length) lignes.push(["clone", await m.c((reponse ?? "").slice(0, 20_000), "echanges:texte"), cartes.length ? JSON.stringify(cartes) : null, null]);
    if (arreteeDepuis?.()) return false;
    const le = Date.now();
    for (const [auteur, c, k, p] of lignes) {
      const siennes = auteur === "titulaire" ? idsPhotos : undefined;
      m.sql("INSERT INTO echanges (auteur, canal, texte_c, fil, le, cartes, agent, tache, pieces, photos) VALUES (?, 'app', ?, ?, ?, ?, ?, ?, ?, ?)", auteur, c, fil, le, k, id, tache, p, photos.gardees(siennes));
      photos.porter(m, siennes, m.dernier(), le);
    }
    await planifierVecteurs(m);
    return true;
  };
  if (retire) {
    m.compter("secrets_retires");
    const reponse = REPONSE_RETIRE[langue] ?? REPONSE_RETIRE.fr;
    await garder(reponse, 0, null);
    return { reponse, actions: [], credits: 0 };
  }
  const attend = attenteAvantTache(m, POIDS.tache);
  if (attend) {
    await alerter(m, attend === "plafond" ? "plafond" : undefined);
    const reponse = TEXTES_ATTENTE[attend];
    await garder(reponse, 0, null);
    return { reponse, actions: [], credits: 0, echec: true, attente: attend };
  }
  // Une demande écrite au lieu d'un choix ferme sa question ouverte (lot G, reprise.ts) : lue ici, fermée juste avant la boucle, même
  // si la boucle la refuse ensuite (la limite du jour, la jauge du mois vide, la coupure par MEGGA).
  const questions = await reprise.questionsOuvertes(m, id);
  // Ses derniers échanges, les siens seulement, lus avant que la demande ne soit gardée.
  const recents = await conversation(m, FIL_RECENT, undefined, true, id);
  const contexte = filRecent(recents, m.config().fuseau);
  const tache = crypto.randomUUID();
  // Arrêtable de sa création jusqu'à sa reprise figée (lot G, arret.ts).
  return pendant(m, { tache, agent: id, genre: "demande", quoi: texteDemande }, async () => {
    let r: ResultatTache;
    // La demande vient de l'app (POST /agents/:id/messages) : une carte « Connecter » y est vue, elle revient avec la réponse.
    m.cartes = [];
    try {
      const t = await tacheDe(m, id, texteDemande, true);
      // Sa conversation au-delà du fil récent : seulement dans une demande directe, jamais par tacheDe (délégation, routine).
      const passe = await outilConversation(m, id, { montres: montres(recents).map((e) => e.id) });
      const propres = [...(t.propres ?? []), ...(passe ? [passe] : [])];
      // Arrêtable, et la question à choix : le titulaire est dans l'app (lot G).
      // Des pièces jointes (lot H) : comme pour le clone (instance.ts, faireMessage), dans le message, hors de la demande.
      lirePar(m, tache, jointes);
      // Mis en pause ou archivé depuis la réception (pendant la file, une image décrite, le dossier) : la demande ne part pas,
      // comme un refus de la réception (instance.ts, messageAgent) ; sa question reste ouverte, ses pièces sont retirées. La
      // pause d'avant la réception, elle, est levée par la boucle, à son premier appel du modèle (Tache.reception).
      const pourquoi = recue ? recue.refus() : repos(m, id);
      if (pourquoi) return { statut: 409 as const, erreur: pourquoi };
      reprise.fermerLues(m, questions);
      r = await executerTache(m, {
        origine: "titulaire", gamme: "standard", cout: POIDS.tache, ...t, ...(propres.length ? { propres } : {}), id: tache,
        nouveaux: [photos.messageAvecPhotos(jointes ? messageAvecPieces(demande, jointes) : demande, idsPhotos)], contexte,
        choix: { permis: true },
        ...(recue ? { reception: recue } : {}),
        // Proposer une routine (la routine dite) : pour lui-même seulement ; il ne connaît pas les autres agents.
        routine: { conversation: id, agents: [id] },
        ...(jointes || mots !== undefined
          ? { demande: [mots === undefined ? demande : texteDe(mots)], dejaLu: { aLu: false, aLuTiers: false, aLuPieces: true }, ...(jointes?.sensible ? { niveau: "strict" as const } : {}) }
          : // La ligne des photos (photos.ts) n'est pas ses mots ; elle n'est pas un contenu lu non plus.
            idsPhotos?.length
            ? { demande: [demande] }
            : {}),
      });
    } catch (e) {
      m.cartes = [];
      // L'agent est là, son spécialiste n'est plus au catalogue : il ne peut pas travailler tel qu'il est (409), rien n'est lancé.
      if (e instanceof Error && e.message === "spécialiste introuvable") return { statut: 409, erreur: e.message };
      // Comme pour le clone : la demande est gardée hors du fil (des actions ont pu partir), jamais un refus lisible.
      await garder(null, 0, tache);
      console.log(JSON.stringify({ instance: "tache-en-panne", agent: true, genre: e instanceof Error ? e.name : "inconnue" }));
      throw new Error("panne de la tâche");
    }
    m.compter("agents_taches");
    // Un outil hors de sa liste, demandé par le modèle et refusé par le moteur : compté, pour le relevé.
    const hors = r.actions.filter((a) => a.decision === "refuser" && a.raison === "outil inconnu").length;
    if (hors) m.compter("agents_outils_refuses", hors);
    // Comme une demande au clone (instance.ts, faireMessage) : arrêtée depuis la fin de sa boucle, elle se dit arrêtée.
    const duTour = m.cartes;
    m.cartes = [];
    r = relire(m, tache, r);
    let cartes = [...duTour, ...(await cartesDeFin(m, tache, r))];
    // Comme une demande au clone (lot G, choix de Julien du 03.12.2026) : une action à valider, une application à connecter ou
    // une question la reprendront, dans la conversation de l'agent ; figée avant que sa réponse ne soit écrite.
    await reprise.figer(m, { tache, demande: texteDemande, ...(mots === undefined ? {} : { mots }), r, faites: 0, cartes });
    while (!(await garder(r.reponse || null, !r.arretee && r.route === "exterieur" && r.credits > 0 ? 1 : 0, tache, cartes, () => !r.arretee && arretee(m, { id: tache })))) {
      // Arrêtée pendant l'écriture : sa reprise figée est abandonnée, sa carte d'arrêt remplace la réponse du modèle.
      reprise.abandonnerFigee(m, tache);
      arreteeApres(m, tache);
      r = relire(m, tache, r);
      cartes = [...duTour, ...(await cartesDeFin(m, tache, r))];
    }
    return cartes.length ? { ...pourClient(r), cartes: await cartesLues(m, cartes) } : pourClient(r);
  });
}
