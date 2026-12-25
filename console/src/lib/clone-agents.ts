// Les agents du titulaire (lot A du multi-agents, l'écran) : le clone d'abord, puis ceux qu'il crée (toile « Logiciel du
// clone », Nouveau, Rail et la fiche de Main). La porte les garde (GET, POST /agents, PUT et DELETE /agents/:id) ; la console
// relit chaque réponse champ par champ, et rien d'autre n'arrive au navigateur (ni consigne ni outils). Ce que le navigateur
// envoie est relu de même avant de partir à la porte. Des fonctions pures, sans React : les routes, l'écran et les essais les
// partagent.

import { LIMITES, MASCOTTES, type Mascotte, PRENOM_CLONE, prenomNormal } from "./clone-premiers-pas";
import { ligneEnvoyee, tropLongAComposer } from "./texte-borne";

/** Le premier agent : le clone. Son prénom et son image sont ceux du profil ; seule sa couleur se change. */
export const PREMIER = 1;
/** Les agents d'un titulaire au plus, le clone compris (la porte, AGENTS_MAX). */
export const AGENTS_MAX = 100;
/** Une spécialité écrite par le titulaire, en caractères (la porte, LIMITES_AGENT.specialite). */
export const SPECIALITE_MAX = 80;
/** Une image importée, en octets (la porte, AVATAR_MAX). */
export const IMAGE_MAX = 400_000;
export const TYPES_IMAGE = ["image/png", "image/jpeg", "image/webp"] as const;
export type TypeImage = (typeof TYPES_IMAGE)[number];

/** Les huit teintes de la fiche (la toile, Main : COULEURS), dans l'ordre de la grille. */
export const COULEURS = [
  ["Bleu", "#3b82f6"],
  ["Violet", "#8b5cf6"],
  ["Rose", "#ec4899"],
  ["Rouge", "#ef4444"],
  ["Orange", "#f97316"],
  ["Ambre", "#f59e0b"],
  ["Vert", "#22c55e"],
  ["Turquoise", "#14b8a6"],
] as const;
/** La couleur du clone tant qu'il n'en a pas choisi (la toile, COULEUR_DEFAUT.clone). */
export const COULEUR_CLONE = "#3b82f6";

export type ImageAgent = { mascotte: Mascotte } | { importee: true } | null;
export type SpecialiteAgent = { catalogue: string; nom: string } | { libre: string } | null;
/** Un agent tel que l'écran le lit. */
export type AgentVu = {
  id: number;
  premier: boolean;
  prenom: string;
  specialite: SpecialiteAgent;
  couleur: string | null;
  image: ImageAgent;
  /** En pause (lot M1 de la barre) : pour le clone, la pause du titulaire. */
  pause: boolean;
  /** Archivé : jamais le clone. */
  archive: boolean;
};

export const objet = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const ID_SPECIALISTE = /^[a-z0-9][a-z0-9-]{0,79}$/;
const COULEUR = /^#[0-9a-f]{6}$/i;
/** Un texte d'une ligne : sans caractère de contrôle ni invisible, ses blancs resserrés. */
const ligne = (t: string) => t.normalize("NFC").replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ").replace(/\s+/g, " ").trim();
export const longueur = (t: string) => [...t].length;
export const estMascotte = (v: unknown): v is Mascotte => typeof v === "string" && (MASCOTTES as readonly string[]).includes(v);
export const estId = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v > 0 && v <= 1e9;

/**
 * Un agent rendu par la porte, champ par champ ; null s'il n'est pas lisible. `nomSpecialiste` : le nom français d'un
 * spécialiste du catalogue (la porte donne le sien, en anglais).
 */
export function agentDe(v: unknown, nomSpecialiste: (id: string) => string | undefined = () => undefined): AgentVu | null {
  const a = objet(v);
  if (!a || !estId(a.id) || typeof a.prenom !== "string") return null;
  const prenom = ligne(a.prenom);
  if (!prenom || longueur(prenom) > 40) return null;
  const premier = a.id === PREMIER;
  let specialite: SpecialiteAgent = null;
  const s = objet(a.specialite);
  if (!premier && s) {
    if (typeof s.catalogue === "string" && ID_SPECIALISTE.test(s.catalogue)) {
      const nom = nomSpecialiste(s.catalogue) ?? (typeof s.nom === "string" ? ligne(s.nom).slice(0, SPECIALITE_MAX) : "");
      specialite = { catalogue: s.catalogue, nom: nom || s.catalogue };
    } else if (typeof s.libre === "string") {
      const libre = ligne(s.libre);
      if (libre && longueur(libre) <= SPECIALITE_MAX) specialite = { libre };
    }
  }
  const i = objet(a.image);
  const image: ImageAgent = i && estMascotte(i.mascotte) ? { mascotte: i.mascotte } : i && i.importee === true ? { importee: true } : null;
  return {
    id: a.id,
    premier,
    prenom,
    specialite,
    couleur: typeof a.couleur === "string" && COULEUR.test(a.couleur) ? a.couleur.toLowerCase() : null,
    image,
    pause: a.pause === true,
    archive: !premier && a.archive === true,
  };
}

/** La liste rendue par la porte : les agents lisibles, un par identifiant, le clone d'abord ; AGENTS_MAX au plus. */
export function agentsDe(v: unknown, nomSpecialiste?: (id: string) => string | undefined): AgentVu[] {
  if (!Array.isArray(v)) return [];
  const vus = new Set<number>();
  const l: AgentVu[] = [];
  for (const x of v.slice(0, AGENTS_MAX)) {
    const a = agentDe(x, nomSpecialiste);
    if (a && !vus.has(a.id)) {
      vus.add(a.id);
      l.push(a);
    }
  }
  return l.sort((a, b) => a.id - b.id);
}

/** La couleur d'un agent : la sienne, ou celle de la toile (le bleu pour le clone, une teinte tirée de son identifiant sinon). */
export function couleurDe(a: Pick<AgentVu, "id" | "couleur">): string {
  if (a.couleur) return a.couleur;
  if (a.id === PREMIER) return COULEUR_CLONE;
  let h = 0;
  for (const c of String(a.id)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return COULEURS[h % COULEURS.length][1];
}

/** Le nom de la teinte d'une couleur, s'il en est une de la fiche. */
export const nomCouleur = (c: string) => COULEURS.find(([, x]) => x === c.toLowerCase())?.[0] ?? null;

/** La ligne sous le prénom (la toile, Rail : son rôle) : sa spécialité. */
export const specialiteDe = (a: AgentVu) => (a.specialite ? ("libre" in a.specialite ? a.specialite.libre : a.specialite.nom) : "");

/** Un prénom d'agent permis (la règle de la porte, celle d'un avatar), ou null. */
export function prenomAgent(v: unknown): string | null {
  if (typeof v !== "string") return null;
  // Borné avant le nettoyage.
  const t = v.trim();
  if (tropLongAComposer(t, LIMITES.nom)) return null;
  const p = prenomNormal(t);
  return p && PRENOM_CLONE.test(p) ? p : null;
}

// ---------- Ce que le navigateur envoie, relu avant la porte ----------

export type EcritureImage = { mascotte: Mascotte } | { type: TypeImage; image: string };
/** Pourquoi une écriture est refusée avant la porte : le champ en cause. */
export type Refus = { champ: "prenom" | "specialite" | "image" | "couleur" | "pause" | "archive" | "corps" };

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
/** Les octets d'une image en base64, comptés sans la décoder. */
export const octetsBase64 = (b: string) => Math.floor((b.length * 3) / 4) - (b.endsWith("==") ? 2 : b.endsWith("=") ? 1 : 0);

function imageEcrite(v: unknown): EcritureImage | null {
  const i = objet(v);
  if (!i) return null;
  if (estMascotte(i.mascotte) && Object.keys(i).length === 1) return { mascotte: i.mascotte };
  if (typeof i.type === "string" && (TYPES_IMAGE as readonly string[]).includes(i.type) && typeof i.image === "string") {
    if (i.image.length % 4 !== 0 || !BASE64.test(i.image)) return null;
    const n = octetsBase64(i.image);
    return n > 0 && n <= IMAGE_MAX ? { type: i.type as TypeImage, image: i.image } : null;
  }
  return null;
}

/**
 * Un agent à créer : son prénom, sa spécialité (un spécialiste du catalogue, ou ses mots), son image. Jamais d'outils ni de
 * consigne : la porte lui donne la lecture seule. `connu` : l'identifiant est-il au catalogue ?
 */
export function creationDe(v: unknown, connu: (id: string) => boolean): { prenom: string; specialite: { catalogue: string } | { libre: string }; image: EcritureImage } | Refus {
  const c = objet(v);
  if (!c) return { champ: "corps" };
  const prenom = prenomAgent(c.prenom);
  if (!prenom) return { champ: "prenom" };
  const s = objet(c.specialite);
  let specialite: { catalogue: string } | { libre: string };
  if (s && typeof s.catalogue === "string") {
    if (!connu(s.catalogue)) return { champ: "specialite" };
    specialite = { catalogue: s.catalogue };
  } else if (s && typeof s.libre === "string") {
    // Bornée avant le nettoyage ; ses blancs et ses invisibles ne comptent pas.
    const t = ligneEnvoyee(s.libre);
    if (tropLongAComposer(t, SPECIALITE_MAX)) return { champ: "specialite" };
    const libre = t.normalize("NFC");
    if (!libre || longueur(libre) > SPECIALITE_MAX) return { champ: "specialite" };
    specialite = { libre };
  } else return { champ: "specialite" };
  const image = imageEcrite(c.image);
  if (!image) return { champ: "image" };
  return { prenom, specialite, image };
}

/** Une modification : seulement le prénom, l'image ou la couleur, et au moins l'un d'eux. */
export function modificationDe(v: unknown): { prenom?: string; image?: EcritureImage; couleur?: string } | Refus {
  const c = objet(v);
  if (!c) return { champ: "corps" };
  const m: { prenom?: string; image?: EcritureImage; couleur?: string } = {};
  if (c.prenom !== undefined) {
    const p = prenomAgent(c.prenom);
    if (!p) return { champ: "prenom" };
    m.prenom = p;
  }
  if (c.image !== undefined) {
    const i = imageEcrite(c.image);
    if (!i) return { champ: "image" };
    m.image = i;
  }
  if (c.couleur !== undefined) {
    if (typeof c.couleur !== "string" || !COULEURS.some(([, x]) => x === String(c.couleur).toLowerCase())) return { champ: "couleur" };
    m.couleur = c.couleur.toLowerCase();
  }
  return Object.keys(m).length ? m : { champ: "corps" };
}

/**
 * L'état d'un agent écrit par le navigateur (PUT /agents/:id/etat, lot M1 de la barre) : pause et/ou archive, des booléens,
 * au moins un, et aucune autre clé ; sinon le champ refusé.
 */
export function etatDe(v: unknown): { pause?: boolean; archive?: boolean } | Refus {
  const c = objet(v);
  if (!c) return { champ: "corps" };
  const autre = Object.keys(c).find((k) => k !== "pause" && k !== "archive");
  if (autre !== undefined) return { champ: "corps" };
  const e: { pause?: boolean; archive?: boolean } = {};
  for (const k of ["pause", "archive"] as const) {
    if (c[k] === undefined) continue;
    if (typeof c[k] !== "boolean") return { champ: k };
    e[k] = c[k];
  }
  return Object.keys(e).length ? e : { champ: "corps" };
}

/** L'adresse est-elle celle d'une conversation : celle du clone (/clone), ou celle d'un autre agent (/clone/agents/12) ? */
export const estConversation = (chemin: string): boolean => chemin === "/clone" || /^\/clone\/agents\/[1-9]\d{0,8}$/.test(chemin);

/** L'identifiant d'un agent dans une adresse (« 12 ») : un entier positif, sans zéro devant. */
export function idAgent(v: unknown): number | null {
  if (typeof v !== "string" || !/^[1-9]\d{0,8}$/.test(v)) return null;
  return Number(v);
}

/**
 * Ce que montre l'adresse d'un agent : la forme de l'écran tant que la liste des agents n'est pas lue ; sa conversation ; le
 * retour à celle du clone quand le titulaire vient de le supprimer dans cet onglet (depuis sa fiche) ; sinon l'écran dit qu'il
 * n'existe plus (une adresse qui n'est pas celle d'un agent, ou un agent supprimé ailleurs : jamais un renvoi muet, qui
 * laisserait croire que le message écrit est parti).
 */
export type EcranAgent = "attente" | "conversation" | "retour" | "introuvable";
export function ecranDeLAgent(o: { lue: boolean; present: boolean; supprimeIci: boolean }): EcranAgent {
  if (!o.lue) return "attente";
  if (o.present) return "conversation";
  return o.supprimeIci ? "retour" : "introuvable";
}

/**
 * L'attente de la liste des agents, à l'adresse de l'un d'eux : `tarde` quand le délai est passé sans elle (la panne, qu'on
 * peut relancer). « Réessayer » change `essai`, dont la minuterie de l'écran dépend : elle repart à chaque essai, et un essai
 * qui échoue encore ramène la panne au lieu de laisser la forme de l'écran sans fin.
 */
export type AttenteListe = { tarde: boolean; essai: number };
export const ATTENTE_LISTE: AttenteListe = { tarde: false, essai: 0 };
export function attenteListe(e: AttenteListe, quoi: "delai" | "reessayer"): AttenteListe {
  return quoi === "delai" ? { ...e, tarde: true } : { tarde: false, essai: e.essai + 1 };
}
