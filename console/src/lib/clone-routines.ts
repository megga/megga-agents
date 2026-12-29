// La routine dite (06.12.2026) : « Chaque lundi à 8 h, fais-moi le point » devient, dans la conversation, une carte que le
// titulaire accepte, modifie (l'agent, les jours, l'heure) ou refuse (toile « Logiciel du clone », Main : roCarte, horaire).
// La porte pose la carte (POST /messages, POST /agents/:id/messages, GET /conversation) ; la console la relit ici champ par
// champ, sans rien garder d'autre (ni consigne, ni tâche : la porte ne les donne pas). La décision part par
// /api/clone/routines/proposees/[id]. Des fonctions pures, sans React : la route, l'écran et les essais les partagent.
//
// L'horaire suit le moteur (clone/src/titulaire/routines.ts) : la même fréquence en quatre formes, la même prochaine
// occurrence (prochainInstant), changement d'heure compris, dans le fuseau du titulaire que la carte porte (celui de son clone).

import { cartesChoix } from "./clone-choix";
import { cartesConfiees } from "./clone-confiee";
import { cartesConnexion } from "./clone-outils";
import { TC } from "./textes-clone";

/** Une fois (un instant UTC, en ms) ; chaque jour ; certains jours de la semaine (1 lundi … 7 dimanche) ; un jour du mois (1 à 28). */
export type Frequence = { une_fois: number } | { jour: string } | { semaine: number[]; heure: string } | { mois: number; heure: string };
export type EtatRoutine = "attente" | "acceptee" | "refusee" | "close";
/** jour : la demande était plus fréquente qu'une fois par jour ; mois : un jour du mois au-delà du 28. */
export type Borne = "jour" | "mois";

/**
 * Une routine proposée, telle que l'écran la lit. fuseau : celui du titulaire, où se lisent l'heure et la prochaine occurrence ;
 * prochaine : un instant ISO, ou null (refusée, close, ou plus d'occurrence).
 */
export type CarteRoutine = { genre: "routine"; id: number; titre: string; agent: number; frequence: Frequence; fuseau?: string; prochaine: string | null; etat: EtatRoutine; borne?: Borne };
/** À la place d'une carte : le titulaire a déjà ses 20 routines. */
export type CartePleine = { genre: "routines_pleines" };
export type CarteDeRoutine = CarteRoutine | CartePleine;

/** Un nom de fuseau (« Europe/Paris »), ou un décalage fixe sur UTC, en ms. */
export type Zone = string | number;

export const ETATS_ROUTINE: readonly EtatRoutine[] = ["attente", "acceptee", "refusee", "close"];
/** Le titre d'une carte, en signes, au plus (la toile : coupé sur un blanc, suivi de « … »). */
export const TITRE_MAX = 48;
/** Les heures de la liste : toutes les demi-heures (la toile, HEURES). */
export const HEURES: readonly string[] = Array.from({ length: 48 }, (_, q) => `${String(Math.floor(q / 2)).padStart(2, "0")}:${q % 2 ? "30" : "00"}`);

const HEURE = /^([01]\d|2[0-3]):[0-5]\d$/;
const JOUR_MS = 86_400_000;
const objet = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const estId = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v > 0 && v <= 2 ** 31;

// ---------- Lire ----------

/**
 * Une fréquence relue sans confiance, comme le moteur (lireFrequence) : une des quatre formes, sans autre clé, des nombres et
 * des heures seulement ; les jours de la semaine triés, sans doublon. Une fois : un instant positif (le moteur juge s'il est à
 * venir). null sinon.
 */
export function frequenceDe(v: unknown): Frequence | null {
  const o = objet(v);
  if (!o) return null;
  const cles = Object.keys(o).sort().join(",");
  if (cles === "une_fois") return Number.isSafeInteger(o.une_fois) && (o.une_fois as number) > 0 ? { une_fois: o.une_fois as number } : null;
  if (cles === "jour") return typeof o.jour === "string" && HEURE.test(o.jour) ? { jour: o.jour } : null;
  if (cles === "heure,semaine") {
    const s = o.semaine;
    if (typeof o.heure !== "string" || !HEURE.test(o.heure) || !Array.isArray(s) || !s.length || s.length > 7) return null;
    if (!s.every((x) => Number.isInteger(x) && x >= 1 && x <= 7) || new Set(s).size !== s.length) return null;
    return { semaine: [...(s as number[])].sort((a, b) => a - b), heure: o.heure };
  }
  if (cles === "heure,mois") return typeof o.heure === "string" && HEURE.test(o.heure) && Number.isInteger(o.mois) && (o.mois as number) >= 1 && (o.mois as number) <= 28 ? { mois: o.mois as number, heure: o.heure } : null;
  return null;
}

/** Un nom de fuseau que le navigateur connaît (« Europe/Paris ») ; null sinon. */
export function fuseauDe(v: unknown): string | null {
  if (typeof v !== "string" || !/^[A-Za-z][A-Za-z0-9_+\-/]{0,63}$/.test(v)) return null;
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: v });
    return v;
  } catch {
    return null;
  }
}

/** Le titre d'une carte : une ligne, sans caractère invisible, coupée à TITRE_MAX signes sur un blanc, suivie de « … ». */
export function titreDe(v: unknown): string {
  if (typeof v !== "string") return "";
  const t = [...v.slice(0, 400).normalize("NFC").replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ").replace(/\s+/g, " ").trim()];
  return t.length > TITRE_MAX ? `${t.slice(0, TITRE_MAX - 2).join("").replace(/\s+\S*$/, "")}…` : t.join("");
}

/**
 * Une carte de routine rendue par la porte, champ par champ ; aucun champ inconnu n'est gardé. null si elle n'est pas lisible.
 * Une proposition effacée se lit close, sans titre ni agent (0) : la carte ne montre alors que son état (illisible).
 */
export function carteRoutineDe(v: unknown): CarteRoutine | null {
  const c = objet(v);
  const etat = ETATS_ROUTINE.find((e) => e === c?.etat);
  if (!c || c.genre !== "routine" || !estId(c.id) || !etat || !(estId(c.agent) || (etat === "close" && c.agent === 0))) return null;
  const frequence = frequenceDe(c.frequence);
  if (!frequence) return null;
  const t = typeof c.prochaine === "string" && c.prochaine.length <= 40 ? Date.parse(c.prochaine) : Number.NaN;
  const borne = c.borne === "jour" || c.borne === "mois" ? { borne: c.borne as Borne } : {};
  const fuseau = fuseauDe(c.fuseau);
  return { genre: "routine", id: c.id, titre: titreDe(c.titre), agent: c.agent as number, frequence, ...(fuseau ? { fuseau } : {}), prochaine: Number.isNaN(t) ? null : new Date(t).toISOString(), etat, ...borne };
}

/** Une proposition effacée ou illisible : close, sans titre ; ni « Qui » ni « Quand » ne disent rien de vrai. */
export const illisible = (c: CarteRoutine) => c.etat === "close" && (!c.titre || c.agent === 0);

/** Les cartes de routine d'une réponse ou d'un échange : chaque routine une fois (par son numéro), « 20 routines » une fois. */
export function cartesRoutine(v: unknown): CarteDeRoutine[] {
  if (!Array.isArray(v)) return [];
  const l: CarteDeRoutine[] = [];
  for (const x of v.slice(0, 10)) {
    if (objet(x)?.genre === "routines_pleines") {
      if (!l.some((y) => y.genre === "routines_pleines")) l.push({ genre: "routines_pleines" });
      continue;
    }
    const c = carteRoutineDe(x);
    if (c && !l.some((y) => y.genre === "routine" && y.id === c.id)) l.push(c);
  }
  return l;
}

/** Les cartes d'un échange que l'écran peut montrer : les tâches confiées, les applications à connecter, les routines, puis les questions à choix ; aucune autre. */
export const cartesDuFil = (v: unknown) => [...cartesConfiees(v), ...cartesConnexion(v).map((c) => ({ genre: "connexion" as const, ...c })), ...cartesRoutine(v), ...cartesChoix(v)];

/** Ce que la bulle dit avec les cartes (la toile) : la demande bornée à une fois par jour, au 28, ou les 20 routines atteintes. */
export function phrasesDesRoutines(l: readonly CarteDeRoutine[]): string[] {
  const p = new Set<string>();
  for (const c of l) {
    if (c.genre === "routines_pleines") p.add(TC.routine.pleines);
    else if (c.borne === "jour") p.add(TC.routine.borneJour);
    else if (c.borne === "mois") p.add(TC.routine.borneMois);
  }
  return [...p];
}

// ---------- L'horaire, comme le moteur ----------

/** Le décalage du fuseau à l'instant t, en ms : l'heure locale lue moins l'heure UTC (le moteur : decalage). */
export function decalage(t: number, zone: Zone): number {
  if (typeof zone === "number") return zone;
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })
      .formatToParts(new Date(t))
      .map((x) => [x.type, x.value]),
  );
  return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour) % 24, Number(p.minute)) - Math.floor(t / 60_000) * 60_000;
}

/** L'instant UTC où il est `heure` le jour local (a, mo, j) dans ce fuseau (le moteur : instantLocal). */
export function instantLocal(a: number, mo: number, j: number, heure: string, zone: Zone): number {
  const [h, mn] = heure.split(":").map(Number);
  const naif = Date.UTC(a, mo - 1, j, h, mn);
  const t = naif - decalage(naif, zone);
  // Relu au décalage de l'instant trouvé : juste aussi le jour d'un changement d'heure.
  return naif - decalage(t, zone);
}

/** La prochaine occurrence après `apres` (UTC, en ms), ou null s'il n'y en a plus (le moteur : prochainInstant). */
export function prochainInstant(f: Frequence, zone: Zone, apres: number): number | null {
  if ("une_fois" in f) return f.une_fois > apres ? f.une_fois : null;
  const heure = "jour" in f ? f.jour : f.heure;
  const local = new Date(apres + decalage(apres, zone));
  // Les jours du calendrier local, à partir d'hier (un fuseau en retard sur UTC) : deux mois suffisent pour le 28.
  for (let n = -1; n < 64; n++) {
    const d = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + n));
    const iso = d.getUTCDay() || 7;
    if ("semaine" in f && !f.semaine.includes(iso)) continue;
    if ("mois" in f && d.getUTCDate() !== f.mois) continue;
    const t = instantLocal(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), heure, zone);
    if (t > apres) return t;
  }
  return null;
}

/** L'instant t lu dans le fuseau : sa date (a, mo, j), son jour de la semaine (0 dimanche … 6 samedi) et son heure « HH:MM ». */
function local(t: number, zone: Zone) {
  const d = new Date(Math.floor(t / 60_000) * 60_000 + decalage(t, zone));
  const heure = `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
  return { a: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, j: d.getUTCDate(), semaine: d.getUTCDay(), heure };
}

/** L'heure d'une fréquence (« HH:MM »), celle d'une fois lue dans le fuseau. */
export const heureDe = (f: Frequence, zone: Zone): string => ("une_fois" in f ? local(f.une_fois, zone).heure : "jour" in f ? f.jour : f.heure);

/** La même fréquence à une autre heure : une fois, le même jour local, à cette heure. */
export function avecHeure(f: Frequence, heure: string, zone: Zone): Frequence {
  if ("une_fois" in f) {
    const l = local(f.une_fois, zone);
    return { une_fois: instantLocal(l.a, l.mo, l.j, heure, zone) };
  }
  if ("jour" in f) return { jour: heure };
  return { ...f, heure };
}

/** Un jour de plus ou de moins dans une fréquence par semaine ; au moins un jour reste (la toile). */
export function avecJour(f: Frequence, jour: number): Frequence {
  if (!("semaine" in f)) return f;
  const s = f.semaine.includes(jour) ? f.semaine.filter((x) => x !== jour) : [...f.semaine, jour].sort((a, b) => a - b);
  return s.length ? { semaine: s, heure: f.heure } : f;
}

export const memeFrequence = (a: Frequence, b: Frequence) => JSON.stringify(a) === JSON.stringify(b);

/** Le fuseau où lire une carte : celui du titulaire qu'elle porte ; à défaut, celui du navigateur. */
export const zoneDeLaCarte = (c: Pick<CarteRoutine, "fuseau">, navigateur: string): Zone => c.fuseau ?? navigateur;

// ---------- En mots, comme la toile (horaire) ----------

/** « 8 h », « 8 h 30 ». */
export function heureEnMots(hm: string): string {
  const [h, mn] = hm.split(":").map(Number);
  return TC.routine.heure(h, mn);
}

/**
 * Le jour civil d'un instant dans un fuseau, en nombre de jours : deux instants de la même journée là-bas donnent le même
 * nombre. Sert à dire le jour d'une routine, et à grouper le fil de la conversation par journée.
 */
export function jourCivilEn(t: number, zone: Zone): number {
  const a = local(t, zone);
  return Date.UTC(a.a, a.mo - 1, a.j) / JOUR_MS;
}

/** Le jour d'un instant, par rapport à maintenant : « Aujourd’hui », « Demain », « Hier », sinon « Lundi 8 déc. ». */
export function jourEnMots(t: number, zone: Zone, maintenant: number): string {
  const a = local(t, zone);
  const ecart = Math.round(jourCivilEn(t, zone) - jourCivilEn(maintenant, zone));
  if (ecart === 0) return TC.routine.aujourdhui;
  if (ecart === 1) return TC.routine.demain;
  if (ecart === -1) return TC.routine.hier;
  const nom = TC.routine.jours[a.semaine];
  const jour = nom.charAt(0).toUpperCase() + nom.slice(1);
  const mois = TC.routine.mois[a.mo - 1];
  // L'année paraît dès qu'elle n'est pas celle d'aujourd'hui, pour que deux jours identiques à douze mois d'écart ne se
  // lisent pas pareil dans un fil qu'on remonte (décision de Julien du 13.12.2026, issue 457).
  return a.a === local(maintenant, zone).a ? TC.routine.date(jour, a.j, mois) : TC.routine.dateAnnee(jour, a.j, mois, a.a);
}

/** L'heure d'un instant dans le fuseau : « 6 h 40 », « 9 h » (la toile, Journal : l'heure d'une ligne de « Fait »). */
export const heureLocaleEnMots = (t: number, zone: Zone) => heureEnMots(local(t, zone).heure);

/** Un instant : « Demain, 8 h », « Lundi 8 déc., 8 h 30 ». */
export const instantEnMots = (t: number, zone: Zone, maintenant: number) => TC.routine.instant(jourEnMots(t, zone, maintenant), heureEnMots(local(t, zone).heure));

/** Les jours de la semaine nommés : « lundi », « lundi et jeudi », « lundi, mardi et jeudi ». */
function nomsDesJours(l: readonly number[]): string {
  const n = [...l].sort((a, b) => a - b).map((i) => TC.routine.jours[i % 7]);
  return n.length < 2 ? n.join("") : TC.routine.liste(n.slice(0, -1).join(", "), n[n.length - 1]);
}

/** La phrase de « Quand » : « Chaque lundi, 8 h », « En semaine, 8 h », « Chaque jour, 7 h », « Chaque mois, le 1er, 9 h », « Demain, 8 h ». */
export function quandEnMots(f: Frequence, zone: Zone, maintenant: number): string {
  if ("une_fois" in f) return instantEnMots(f.une_fois, zone, maintenant);
  if ("jour" in f) return TC.routine.chaqueJour(heureEnMots(f.jour));
  if ("mois" in f) return TC.routine.chaqueMois(f.mois, heureEnMots(f.heure));
  const s = f.semaine;
  const h = heureEnMots(f.heure);
  if (s.length === 7) return TC.routine.chaqueJour(h);
  if (s.length === 5 && [1, 2, 3, 4, 5].every((i) => s.includes(i))) return TC.routine.enSemaine(h);
  return TC.routine.chaque(nomsDesJours(s), h);
}

// ---------- La décision ----------

/** Ce que l'écran envoie, relu avant la porte : la décision, et pour une acceptation, l'agent et la fréquence changés. */
export type Decision = { decision: "accepter" | "refuser"; agent?: number; frequence?: Frequence };

/** La décision envoyée par le navigateur ; null si elle n'est pas lisible. Rien d'autre que ces trois champs ne part. */
export function decisionDe(v: unknown): Decision | null {
  const c = objet(v);
  if (!c || (c.decision !== "accepter" && c.decision !== "refuser")) return null;
  if (c.decision === "refuser") return { decision: "refuser" };
  const d: Decision = { decision: "accepter" };
  if (c.agent !== undefined) {
    if (!estId(c.agent)) return null;
    d.agent = c.agent;
  }
  if (c.frequence !== undefined) {
    const f = frequenceDe(c.frequence);
    if (!f) return null;
    d.frequence = f;
  }
  return d;
}

/** Le numéro d'une proposition dans une adresse (« 12 ») : un entier positif, sans zéro devant. */
export function idProposition(v: unknown): number | null {
  if (typeof v !== "string" || !/^[1-9]\d{0,9}$/.test(v)) return null;
  const n = Number(v);
  return n <= 2 ** 31 ? n : null;
}

// ---------- Les routines du titulaire (le Journal, « Prévu ») ----------

/** Ce qui est arrivé à la dernière occurrence d'une routine (le moteur : Etat). */
export type EtatDerniere = "faite" | "a_valider" | "pause" | "coupee" | "attente" | "plafond" | "en_retard" | "panne" | "indisponible" | "arretee";
export const ETATS_DERNIERE: readonly EtatDerniere[] = ["faite", "a_valider", "pause", "coupee", "attente", "plafond", "en_retard", "panne", "indisponible", "arretee"];
/** Ce qui est arrivé au relais : en plus, le clone travaille encore, ou l'agent n'a rien remis de complet. */
export type EtatRelais = EtatDerniere | "en_cours" | "sans_remise";
const ETATS_RELAIS: readonly EtatRelais[] = [...ETATS_DERNIERE, "en_cours", "sans_remise"];
/** Les routines d'un titulaire au plus (le moteur : ROUTINES_MAX). */
export const ROUTINES_MAX = 20;
/** La consigne d'une routine, en caractères, au plus (le moteur : CONSIGNE_MAX). */
export const CONSIGNE_MAX = 2000;
/** La dernière réponse gardée, en caractères, au plus (le moteur : REPONSE_MAX). */
const REPONSE_MAX = 4000;

/**
 * Une routine telle que l'écran la lit (GET /routines de la porte). titre : celui de la porte, ou la consigne coupée (une
 * routine sans titre) ; prochaine et derniere : des instants en ms, ou null ; tache : la tâche de la dernière occurrence (un identifiant, celui
 * des lignes de « Fait » qu'ouvre « Voir »), ou null. Aucun autre champ n'est gardé.
 */
export type Routine = {
  id: number;
  agent: number;
  titre: string;
  consigne: string;
  frequence: Frequence;
  active: boolean;
  prochaine: number | null;
  derniere: number | null;
  etat: EtatDerniere | null;
  reponse: string | null;
  tache: string | null;
  /** « Lancer maintenant » : une occurrence lancée attend ou tourne, pas encore notée par le clone. */
  lancee: boolean;
  /** La routine à relais : ce que l'agent rend passe au clone, qui propose ce qui doit partir. Jamais pour une routine du clone. */
  relais: boolean;
  /** Ce que le clone a fait de la dernière remise, et ce qu'il en dit ; null s'il n'a rien reçu. */
  relaisEtat: EtatRelais | null;
  relaisReponse: string | null;
};

/** Un texte sur plusieurs lignes, sans caractère invisible, borné ; vide s'il n'est pas un texte. */
function texteDe(v: unknown, max: number): string {
  if (typeof v !== "string") return "";
  return [...v.slice(0, max * 2).normalize("NFC").replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, (x) => (x === "\n" ? x : " ")).trim()].slice(0, max).join("");
}

const instantDe = (v: unknown): number | null => (Number.isSafeInteger(v) && (v as number) > 0 ? (v as number) : null);

/** L'identifiant d'une tâche, à la forme que GET /trace accepte dans le clone ; null sinon. */
export const tacheDe = (v: unknown): string | null => (typeof v === "string" && /^[\w-]{1,100}$/.test(v) ? v : null);

/**
 * « Voir » d'une routine mène à « Fait » (le Journal) : sa dernière tâche y a des lignes, et la routine n'attend pas dans
 * À valider (là, « Voir » mène à À valider, comme la planche). Une panne ou un arrêt après des actions parties y mène aussi.
 */
export const versFait = (r: Pick<Routine, "etat" | "tache">, taches: ReadonlySet<string>): boolean => r.etat !== "a_valider" && r.tache !== null && taches.has(r.tache);

/** Une routine rendue par la porte, champ par champ ; null si elle n'est pas lisible. */
export function routineDe(v: unknown): Routine | null {
  const r = objet(v);
  if (!r || !estId(r.id) || !estId(r.agent) || typeof r.active !== "boolean") return null;
  const frequence = frequenceDe(r.frequence);
  const consigne = texteDe(r.consigne, CONSIGNE_MAX);
  if (!frequence || !consigne) return null;
  const titre = titreDe(r.titre) || titreDe(consigne.charAt(0).toUpperCase() + consigne.slice(1));
  const reponse = texteDe(r.derniere_reponse, REPONSE_MAX);
  return {
    id: r.id,
    agent: r.agent,
    titre,
    consigne,
    frequence,
    active: r.active,
    prochaine: instantDe(r.prochaine),
    derniere: instantDe(r.derniere),
    etat: ETATS_DERNIERE.find((e) => e === r.dernier_etat) ?? null,
    reponse: reponse || null,
    tache: tacheDe(r.derniere_tache),
    lancee: r.lancee === true,
    relais: r.relais === true,
    relaisEtat: ETATS_RELAIS.find((e) => e === r.relais_etat) ?? null,
    relaisReponse: texteDe(r.relais_reponse, REPONSE_MAX) || null,
  };
}

/** Les routines rendues par la porte : chacune une fois (par son numéro), les illisibles laissées ; deux fois le plafond au plus lues. */
export function routinesDe(v: unknown): Routine[] {
  if (!Array.isArray(v)) return [];
  const l: Routine[] = [];
  for (const x of v.slice(0, ROUTINES_MAX * 2)) {
    const r = routineDe(x);
    if (r && !l.some((y) => y.id === r.id)) l.push(r);
  }
  return l;
}

/** Une routine de la console reprise sous les noms de la porte (etat, reponse, tache), pour la relire par routineDe. */
function sousLesNomsDeLaPorte(v: unknown): unknown {
  const r = objet(v);
  return r ? { ...r, dernier_etat: r.etat, derniere_reponse: r.reponse, derniere_tache: r.tache, relais_etat: r.relaisEtat, relais_reponse: r.relaisReponse } : v;
}

/**
 * Une routine rendue par la console au navigateur (déjà relue par routineDe, sous les noms de l'écran : etat, reponse), relue
 * une seconde fois par l'écran, de la même façon ; null si elle n'est pas lisible.
 */
export const routineVue = (v: unknown): Routine | null => routineDe(sousLesNomsDeLaPorte(v));

/** La liste rendue par la console, relue par l'écran comme routinesDe. */
export const routinesVues = (v: unknown): Routine[] => (Array.isArray(v) ? routinesDe(v.map(sousLesNomsDeLaPorte)) : []);

/** Ce que l'écran écrit d'une routine : l'agent, la consigne, la fréquence, l'activité, le relais au clone ; chacun facultatif en modification. */
export type EcritureRoutine = { agent?: number; consigne?: string; frequence?: Frequence; active?: boolean; relais?: boolean; titre?: null };

/**
 * L'écriture envoyée par le navigateur, relue avant la porte : seulement l'agent, la consigne, la fréquence, l'activité et le relais, chacun à sa forme ; la création
 * attend l'agent, la consigne et la fréquence. Une modification peut aussi retirer le titre (titre: null, avec une autre
 * consigne), jamais en écrire un. null si un champ n'est pas lisible ou s'il n'y a rien à écrire.
 */
export function ecritureRoutineDe(v: unknown, creation: boolean): EcritureRoutine | null {
  const c = objet(v);
  if (!c) return null;
  const e: EcritureRoutine = {};
  if (c.agent !== undefined || creation) {
    if (!estId(c.agent)) return null;
    e.agent = c.agent;
  }
  if (c.consigne !== undefined || creation) {
    if (typeof c.consigne !== "string") return null;
    const t = c.consigne.trim();
    if (!t || [...t].length > CONSIGNE_MAX) return null;
    e.consigne = t;
  }
  if (c.frequence !== undefined || creation) {
    const f = frequenceDe(c.frequence);
    if (!f) return null;
    e.frequence = f;
  }
  if (c.active !== undefined) {
    if (creation || typeof c.active !== "boolean") return null;
    e.active = c.active;
  }
  if (c.relais !== undefined) {
    if (typeof c.relais !== "boolean") return null;
    e.relais = c.relais;
  }
  if (c.titre !== undefined) {
    if (creation || c.titre !== null || e.consigne === undefined) return null;
    e.titre = null;
  }
  return Object.keys(e).length ? e : null;
}
