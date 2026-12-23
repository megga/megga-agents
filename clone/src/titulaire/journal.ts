// Le Journal du logiciel (lot J2) : la page par jour et la recherche, lues dans l'instance du titulaire, aux formes du
// contrat du lot J2 (décrit dans la PR 660). Rien n'y est écrit.
//
// Une ligne est une racine : une demande, une routine, un mail traité, avec tout son arbre (ses délégations, ses workflows
// et leurs tâches). Un passage de tri (les tâches de tri d'un même agent, d'un même jour local et d'un même moment) est une
// ligne à lui seul, jamais une ligne par mail. Le moteur n'écrit aucun texte : des clés (étapes, issues, causes, moments) et
// des données ; la console pose les textes de Julien. Une étape se dit au passé, le nom d'abord (« Facture rangée dans
// Drive », « 14 mails lus ») : sa clé nomme un objet fixe (un mail, un événement, une invitation, une tâche confiée, un
// workflow, une étape précise d'un workflow, un geste d'une application), et ses données ne portent que des compléments sans
// accord (une personne, un sujet, un titre, une date, un nombre, un domaine). L'issue reste à part. Jamais le corps d'un
// mail, jamais le contenu d'un document, jamais les arguments d'un outil tiers.
//
// Les bornes. Les tâches se lisent par leur naissance (index taches_cree_le), les épisodes par leur identifiant (ils croissent
// avec le temps : le premier d'avant `avant` se trouve par dichotomie), par lots de LOT, jamais une table entière. Une page
// lit au plus RACINES_MAX racines et EVENEMENTS_MAX événements ; une recherche, RECHERCHE.racines racines et
// RECHERCHE.jours jours. L'arbre d'une racine en a au plus ARBRE_MAX tâches. Les listes « IN » partent par paquets de
// PAQUET identifiants.

import { adresseExpediteur } from "../../commun/expediteur";
import { AGENDA, MAIL } from "../../commun/relais";
import { GESTES, gesteDe, nomTiers } from "../../commun/gestes";
import { nomDuWorkflow, toutesLesEtapes, workflowDe } from "../../commun/workflows";
import { TACHES_AU_REPOS } from "./agents";
import { normaliser } from "./autonomie";
import { debutDuJour } from "./conversations";
import { piecesVues } from "./documents";
import { numero } from "./entetes";
import { GARDE } from "./purges";
import type { Magasin } from "./magasin";
import { adresseSeule } from "./moteur";
import { lireProfil } from "./onboarding";
import { couperTitre, quoiDeLaRoutine } from "./routines";
import { contientSecret } from "./secrets";
import { estTiers, servicePermis } from "./tiers";
import { CONVERSATION, DEMO, lireServices, serviceDuDomaine } from "./utilisation";

// ---------- Les formes rendues (le contrat) ----------

export type Moment = "nuit" | "matin" | "apres_midi" | "soir";
export type Etat = "echec" | "verifier" | "arretee" | "bloque" | "refuse" | "expire" | "annule";
export type Raison = { cle: string; regle?: { id: number; texte?: string } };
export type Issue = "fait" | "valide" | "valide_lot" | "retouche" | "propose" | "refuse" | "expire" | "bloque" | "echec" | "verifier" | "annule" | "en_attente" | "delegue" | "lu";
export type Titre =
  | { genre: "demande"; texte: string }
  | { genre: "routine"; titre: string }
  | { genre: "tri"; moment: Moment; mails: number }
  | { genre: "mail"; de?: string; sujet?: string }
  | { genre: "mission" }
  | { genre: "illisible" };
export type Etape = {
  cle: string;
  issue: Issue;
  n: number;
  le: string;
  agent?: number;
  service?: string;
  donnees?: Record<string, unknown>;
  episode?: number;
  raison?: Raison;
  exterieur?: true;
};
export type Ligne = {
  id: string;
  agent: number;
  titre: Titre;
  applications: string[];
  etat: Etat | null;
  raison?: Raison;
  debut: string;
  le: string;
  etapes: Etape[];
  confidentialite: { exterieur: boolean; masques: number };
  echange?: { agent: number; id: number };
  envois: { episode: number; part: string }[];
  cours?: "marche" | "attend";
  attend?: "validation" | "question" | "connexion";
};
export type AgentVu = { prenom: string | null; image: string | null } | null;
export type Page = { en_cours?: Ligne[]; jours: { jour: string; lignes: Ligne[] }[]; suite: number | null; agents: Record<number, AgentVu> };

// ---------- Les bornes ----------

/** Une page rend des jours entiers jusqu'à au moins LIGNES_MIN lignes ; un jour seul au-delà de LIGNES_MAX est coupé. */
export const LIGNES_MIN = 60;
export const LIGNES_MAX = 200;
/** Les lignes lues d'un coup, dans chaque table parcourue. */
const LOT = 200;
/** Une page s'arrête après tant de racines regardées, ou tant d'événements lus : `suite` dit où. */
export const RACINES_MAX = 2000;
const EVENEMENTS_MAX = 20_000;
/** Les tâches d'un arbre au plus (une demande, ses délégations, ses workflows et leurs tâches). */
const ARBRE_MAX = 200;
/** Les identifiants d'une liste « IN », au plus : une requête de l'instance garde ses paramètres sous la centaine. */
const PAQUET = 90;
/** Une tâche restée « en_cours » sans signal vivant depuis ce temps n'est ni en cours ni une réussite (instance redémarrée). */
export const PERDUE_MS = 15 * 60_000;
/** La recherche : 50 lignes au plus, 30 jours en arrière depuis `avant`, 3000 racines regardées. */
export const RECHERCHE = { lignes: 50, jours: 30, racines: 3000, signes: 200 } as const;
/** Les lignes de routines_taches lues au plus par appel, pour retrouver la routine d'une tâche. */
const ROUTINES_LUES_MAX = 5000;

const H = 3_600_000;
/** Les moments du tri, en heures locales : [0, 7), [7, 12), [12, 18), [18, 24). */
const MOMENTS: [Moment, number, number][] = [
  ["nuit", 0, 7],
  ["matin", 7, 12],
  ["apres_midi", 12, 18],
  ["soir", 18, 24],
];
const momentDe = (heure: number): Moment => (MOMENTS.find(([, a, b]) => heure >= a && heure < b) ?? MOMENTS[0])[0];

/** Les résultats d'un épisode qui disent qu'une action est partie (validation.ts, PARTIES). */
const PARTIES = new Set(["fait", "valide", "valide_lot", "retouche"]);
/** Les issues d'une sortie, de la plus grave à la plus douce : l'étape prend la première trouvée. */
const ORDRE_SORTIES = ["echec", "incertain", "annule", "en_attente", "parti"];
const SERVICES_MAIL = new Set<string>([...Object.values(MAIL), DEMO]);
const SERVICES_AGENDA = new Set<string>([...Object.values(AGENDA), DEMO]);

// ---------- Les lignes lues ----------

type Tache = {
  id: string;
  origine: string;
  etat: string;
  cree_le: number;
  cause_c: string | null;
  exterieur: number;
  masques: number;
  services: string | null;
  agent: number | null;
  parent: string | null;
  trace: string | null;
  arret_le: number | null;
  raison: string | null;
};
const COLONNES = "id, origine, etat, cree_le, cause_c, exterieur, masques, services, agent, parent, trace, arret_le, raison";
/**
 * Une tâche arrêtée seule (lot M1 de la barre) : la demande a continué ou fini sans elle. C'est une tâche confiée dont l'arrêt
 * est noté sur sa ligne (la pause ou l'archive de son agent : instance.ts, etatAgent ; moteur.ts), la demande qui l'a confiée
 * ne l'étant pas : le clone a reçu « failed » et continué (delegation.ts). Ce qui est né d'elle (un workflow qu'elle a lancé,
 * ses étapes) s'est arrêté avec elle. Un workflow arrêté sans tâche confiée arrêtée au-dessus de lui (lancé par la demande
 * elle-même, ou repris par l'alarme quand la tâche qui l'a lancé avait fini) dit l'arrêt de sa ligne.
 */
const seule = (t: Tache, racine: Tache | undefined, arbre: readonly Tache[]): boolean => {
  if (!racine || racine.arret_le !== null || t.id === racine.id) return false;
  // La tâche confiée d'où elle vient : elle-même, ou la première de ses mères dont la trace est la racine.
  let c: Tache | undefined = t;
  for (let i = 0; c && c.trace !== racine.id && i < 12; i++) {
    const mere: string | null = c.parent;
    c = arbre.find((x) => x.id === mere);
  }
  return !!c && c.id !== racine.id && c.arret_le !== null && c.agent !== null && c.agent !== 1;
};
/** etape (lot J2, schéma 33) : l'étape de workflow notée à la source (commun/workflows.ts, etapeDuJournal) ; NULL hors workflow et avant. */
type Episode = { id: number; tache: string; domaine: string; genre: string; resume_c: string; resultat: string; le: number; raison_c: string | null; etape: string | null };
type Sortie = { id: number; episode: number; genre: string; etat: string; part_le: number; essais: number };
type Proposition = { id: number; tache: string; domaine: string; genre: string; outil: string; entree_c: string | null; cree_le: number; expire_le: number; etape: string | null };
type Workflow = { id: string; workflow: string; etat: string };
type Cause = { genre: "demande"; texte: string } | { genre: "mail"; ref: number } | { genre: "mission"; ref: number } | { genre: "routine" };
type Vivante = { cours: "marche" | "attend"; attend?: "validation" | "question" | "connexion" };
type Contact = { adresse: string; nom: string | null };

/** Une étape avant son regroupement : la tâche qui l'a faite et son heure en millisecondes. */
type Brute = Omit<Etape, "n" | "le"> & { tache: string; t: number; domaine?: string };

/** Ce qui se lit d'une racine, avant ses textes : de quoi décider si elle fait une ligne, et son heure. */
type Arbre = {
  cle: string;
  agent: number;
  taches: Tache[];
  episodes: Episode[];
  sorties: Sortie[];
  propositions: Proposition[];
  workflows: Workflow[];
  tri?: { jour: string; moment: Moment };
  le: number;
  debut: number;
};

const iso = (t: number) => new Date(t).toISOString();
const s = (v: unknown) => (typeof v === "string" ? v : "");
const marques = (n: number) => Array.from({ length: n }, () => "?").join(", ");

function objet(t: string): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(t);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Le dernier épisode d'avant `avant` : une dichotomie sur l'identifiant (le temps d'un épisode croît avec lui). 0 : aucun. */
function dernierEpisodeAvant(m: Magasin, avant: number): number {
  const max = m.sql<{ id: number | null }>("SELECT MAX(id) AS id FROM episodes")[0]?.id ?? 0;
  if (!max) return 0;
  const proche = (id: number) => m.sql<{ id: number; le: number }>("SELECT id, le FROM episodes WHERE id <= ? ORDER BY id DESC LIMIT 1", id)[0];
  if ((proche(max)?.le ?? 0) < avant) return max;
  // Les épisodes d'id <= bas sont d'avant `avant` ; celui d'id haut ne l'est pas.
  let bas = 0;
  let haut = max;
  while (haut - bas > 1) {
    const milieu = Math.floor((bas + haut) / 2);
    const x = proche(milieu);
    if (!x || x.id <= bas || x.le < avant) bas = milieu;
    else haut = x.id;
  }
  return bas;
}

/**
 * Les événements d'une instance, du plus récent au plus ancien, avant `avant` : la naissance de chaque tâche et chaque
 * épisode. L'heure d'une ligne est le plus récent des siens : la première fois qu'une racine paraît ici, c'est son heure.
 */
class Flux {
  private bord: number;
  private auBord = new Set<string>();
  private taches: { t: number; tache: string }[] = [];
  private i = 0;
  private finT = false;
  private ep: number;
  private episodes: { t: number; tache: string }[] = [];
  private j = 0;
  private finE = false;
  lus = 0;

  constructor(
    private readonly m: Magasin,
    private readonly avant: number,
  ) {
    this.bord = avant - 1;
    this.ep = dernierEpisodeAvant(m, avant);
    if (this.ep <= 0) this.finE = true;
  }

  private lireTaches(): void {
    // Les tâches nées à la même milliseconde que la dernière lue : relues, puis écartées (auBord).
    const l = this.m.sql<{ id: string; cree_le: number }>("SELECT id, cree_le FROM taches WHERE cree_le <= ? ORDER BY cree_le DESC LIMIT ?", this.bord, LOT + this.auBord.size);
    this.taches = [];
    this.i = 0;
    for (const x of l) {
      if (x.cree_le === this.bord && this.auBord.has(x.id)) continue;
      if (x.cree_le !== this.bord) {
        this.bord = x.cree_le;
        this.auBord.clear();
      }
      this.auBord.add(x.id);
      this.taches.push({ t: x.cree_le, tache: x.id });
    }
    if (!this.taches.length) this.finT = true;
  }

  private lireEpisodes(): void {
    const l = this.m.sql<{ id: number; tache: string | null; le: number }>("SELECT id, tache, le FROM episodes WHERE id <= ? ORDER BY id DESC LIMIT ?", this.ep, LOT);
    this.episodes = [];
    this.j = 0;
    if (!l.length) {
      this.finE = true;
      return;
    }
    this.ep = l[l.length - 1].id - 1;
    if (this.ep <= 0) this.finE = true;
    for (const x of l) if (x.tache && x.le < this.avant) this.episodes.push({ t: x.le, tache: x.tache });
  }

  suivant(): { t: number; tache: string } | null {
    if (this.i >= this.taches.length && !this.finT) this.lireTaches();
    while (this.j >= this.episodes.length && !this.finE) this.lireEpisodes();
    const a = this.i < this.taches.length ? this.taches[this.i] : null;
    const b = this.j < this.episodes.length ? this.episodes[this.j] : null;
    if (!a && !b) return null;
    this.lus++;
    if (a && (!b || a.t >= b.t)) {
      this.i++;
      return a;
    }
    this.j++;
    return b;
  }
}

/** Une lecture du Journal : ses caches (tâches, racines, annuaire, gestes, workflows), le temps d'un appel. */
class Lecteur {
  readonly maintenant = Date.now();
  private readonly fuseau: string;
  private readonly format: Intl.DateTimeFormat;
  private readonly taches = new Map<string, Tache | null>();
  private readonly racines = new Map<string, string | null>();
  private readonly gestes = new Map<string, string | null>();
  private readonly routines = new Map<string, number>();
  private routinesBord: number | null = null;
  private routinesLues = 0;
  private annu: Map<string, string> | null = null;
  private servicesDomaine = new Map<string, string | null>();
  vivantes = new Map<string, Vivante>();

  constructor(readonly m: Magasin) {
    this.fuseau = m.config().fuseau;
    this.format = new Intl.DateTimeFormat("en-CA", { timeZone: this.fuseau, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" });
  }

  /** Le jour local (AAAA-MM-JJ) et le moment d'un instant. */
  quand(t: number): { jour: string; moment: Moment } {
    const p = Object.fromEntries(this.format.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    return { jour: `${p.year}-${p.month}-${p.day}`, moment: momentDe(Number(p.hour) % 24) };
  }
  jour(t: number): string {
    return this.quand(t).jour;
  }
  debutDuJour(jour: string): number {
    return debutDuJour(jour, this.fuseau) ?? Date.parse(`${jour}T00:00:00Z`);
  }

  tache(id: string): Tache | null {
    if (!this.taches.has(id)) this.taches.set(id, this.m.sql<Tache>(`SELECT ${COLONNES} FROM taches WHERE id = ?`, id)[0] ?? null);
    return this.taches.get(id) ?? null;
  }

  /** Une tâche de tri : née d'un mail reçu (instance.mailEntrant), sans parent. */
  static estTri(t: Tache): boolean {
    return t.origine === "contenu" && !t.parent && t.cause_c !== null && (!t.trace || t.trace === t.id);
  }

  /**
   * La racine d'une tâche : sa trace (une délégation a pour trace la racine), puis, pour un workflow (trace = lui-même,
   * parent = la tâche qui l'a lancé) ou une ancienne délégation sans trace, la racine de son parent.
   */
  racine(id: string): string | null {
    if (this.racines.has(id)) return this.racines.get(id) ?? null;
    let t = this.tache(id);
    for (let i = 0; t && i < 12; i++) {
      const haut = t.trace && t.trace !== t.id ? this.tache(t.trace) : null;
      if (haut) {
        t = haut;
        continue;
      }
      const parent = t.parent ? this.tache(t.parent) : null;
      if (!parent) break;
      t = parent;
    }
    const r = t?.id ?? null;
    this.racines.set(id, r);
    return r;
  }

  /** La clé de la ligne d'une tâche : sa racine, ou son passage de tri. */
  cleDe(id: string): string | null {
    const t = this.tache(id);
    if (!t) return null;
    if (Lecteur.estTri(t)) {
      const q = this.quand(t.cree_le);
      return `tri:${q.jour}:${q.moment}:${t.agent ?? 1}`;
    }
    return this.racine(id);
  }

  private parPaquets<T>(ids: readonly (string | number)[], f: (liste: string, paquet: (string | number)[]) => T[]): T[] {
    const l: T[] = [];
    for (let i = 0; i < ids.length; i += PAQUET) {
      const p = ids.slice(i, i + PAQUET);
      l.push(...f(marques(p.length), p));
    }
    return l;
  }

  /** L'arbre d'une racine : elle, ses délégations (trace), ses workflows (parent) et leurs tâches (trace, parent). */
  private arbreDe(racine: Tache): Tache[] {
    const vus = new Map<string, Tache>([[racine.id, racine]]);
    const file = [racine.id];
    while (file.length && vus.size < ARBRE_MAX) {
      const x = file.shift() as string;
      for (const t of this.m.sql<Tache>(`SELECT ${COLONNES} FROM taches WHERE parent = ? UNION SELECT ${COLONNES} FROM taches WHERE trace = ?`, x, x)) {
        if (vus.has(t.id)) continue;
        vus.set(t.id, t);
        this.taches.set(t.id, t);
        file.push(t.id);
        if (vus.size >= ARBRE_MAX) break;
      }
    }
    return [...vus.values()].sort((a, b) => a.cree_le - b.cree_le);
  }

  /** Les tâches d'un passage de tri : celles de ce jour, de ce moment et de cet agent, lues par leur naissance. */
  private tachesDuPassage(jour: string, moment: Moment, agent: number): Tache[] {
    const base = this.debutDuJour(jour);
    const [, h0, h1] = MOMENTS.find(([x]) => x === moment) as [Moment, number, number];
    // Trois heures de marge autour du moment : un changement d'heure le décale d'une heure au plus.
    const l = this.m.sql<Tache>(
      `SELECT ${COLONNES} FROM taches WHERE cree_le >= ? AND cree_le < ? AND origine = 'contenu' AND parent IS NULL AND cause_c IS NOT NULL ORDER BY cree_le`,
      base + (h0 - 3) * H,
      base + (h1 + 3) * H,
    );
    return l.filter((t) => {
      if (!Lecteur.estTri(t) || (t.agent ?? 1) !== agent) return false;
      const q = this.quand(t.cree_le);
      this.taches.set(t.id, t);
      return q.jour === jour && q.moment === moment;
    });
  }

  /** Ce qu'une clé de ligne a dans l'instance, sans rien déchiffrer. null : la tâche a disparu. */
  arbre(cle: string): Arbre | null {
    let taches: Tache[];
    let tri: Arbre["tri"];
    let agent: number;
    if (cle.startsWith("tri:")) {
      const [, jour, moment, a] = cle.split(":");
      agent = Number(a);
      tri = { jour, moment: moment as Moment };
      taches = this.tachesDuPassage(jour, tri.moment, agent);
      if (!taches.length) return null;
    } else {
      const r = this.tache(cle);
      if (!r) return null;
      agent = r.agent ?? 1;
      taches = this.arbreDe(r);
    }
    const ids = taches.map((t) => t.id);
    const episodes = this.parPaquets(ids, (l, p) =>
      this.m.sql<Episode>(`SELECT id, tache, domaine, genre, resume_c, resultat, le, raison_c, etape FROM episodes WHERE tache IN (${l}) ORDER BY id`, ...p),
    ).sort((a, b) => a.id - b.id);
    const sorties = this.parPaquets(
      episodes.map((e) => e.id),
      (l, p) => this.m.sql<Sortie>(`SELECT id, episode, genre, etat, part_le, essais FROM sorties WHERE episode IN (${l}) ORDER BY id`, ...p),
    );
    const propositions = this.parPaquets(ids, (l, p) =>
      this.m.sql<Proposition>(`SELECT id, tache, domaine, genre, outil, entree_c, cree_le, expire_le, etape FROM a_valider WHERE tache IN (${l}) AND etat = 'en_attente' ORDER BY id`, ...p),
    );
    const workflows = tri ? [] : this.parPaquets(ids, (l, p) => this.m.sql<Workflow>(`SELECT id, workflow, etat FROM workflows WHERE id IN (${l})`, ...p));
    let le = 0;
    let debut = Number.MAX_SAFE_INTEGER;
    for (const t of taches) {
      le = Math.max(le, t.cree_le);
      debut = Math.min(debut, t.cree_le);
    }
    for (const e of episodes) le = Math.max(le, e.le);
    if (!tri) debut = taches.find((t) => t.id === cle)?.cree_le ?? debut;
    return { cle, agent, taches, episodes, sorties, propositions, workflows, ...(tri ? { tri } : {}), le, debut };
  }

  // ---------- Les lignes vivantes ----------

  /** Les lignes qui tournent ou attendent, par clé : jamais rangées dans un jour. */
  async lireVivantes(): Promise<void> {
    // Un passage de tri n'est jamais en cours (Julien, 21.12.2026) : il se range à son jour avec son travail, et ses propositions
    // restent dans À valider.
    const poser = (cle: string | null, v: Vivante) => {
      if (!cle || cle.startsWith("tri:")) return;
      const d = this.vivantes.get(cle);
      if (!d || (d.cours === "attend" && v.cours === "marche")) this.vivantes.set(cle, v);
    };
    if (this.m.enCours) poser(this.racine(this.m.enCours.tache), { cours: "marche" });
    // Un workflow ou une reprise prêts, tenus pour leur agent en pause ou archivé, ou repris avant le clone (lot M1 de la barre,
    // agents.ts, tenir) : rien ne tourne, la ligne attend que le titulaire reprenne l'agent ou le clone, comme un workflow en pause
    // sur une proposition (« validation »).
    const tenue: Vivante = { cours: "attend", attend: "validation" };
    for (const w of this.m.sql<{ id: string; etat: string; tenu: number }>(`SELECT id, etat, id IN (${TACHES_AU_REPOS}) AS tenu FROM workflows WHERE etat IN ('en_cours', 'prete', 'en_pause')`))
      poser(this.racine(w.id), w.etat === "en_pause" ? { cours: "attend", attend: "validation" } : w.etat === "prete" && w.tenu ? tenue : { cours: "marche" });
    for (const r of this.m.sql<{ tache: string; etat: string; attend_c: string; tenu: number }>(
      `SELECT tache, etat, attend_c, tache IN (${TACHES_AU_REPOS}) AS tenu FROM reprises WHERE etat IN ('prete', 'en_cours') OR (etat = 'attend' AND expire_le > ?)`,
      this.maintenant,
    )) {
      if (r.etat !== "attend") {
        // Une reprise « en_cours » ne vit que si le moteur la mène (m.enCours, plus haut) : restée là après un redémarrage, elle
        // ne garderait pas sa ligne en cours jusqu'à sa purge.
        if (r.etat === "prete") poser(this.racine(r.tache), r.tenu ? tenue : { cours: "marche" });
        continue;
      }
      let attend: Vivante["attend"] = "validation";
      try {
        const a = JSON.parse(await this.m.d(r.attend_c, `reprises:attend:${r.tache}`)) as { items?: unknown[]; services?: unknown[]; question?: { choix?: number } };
        attend = a.question && a.question.choix === undefined ? "question" : a.items?.length ? "validation" : a.services?.length ? "connexion" : "validation";
      } catch {
        // Illisible : la ligne attend, sans savoir quoi de plus qu'une validation.
      }
      poser(this.racine(r.tache), { cours: "attend", attend });
    }
    for (const v of this.m.sql<{ tache: string | null }>("SELECT DISTINCT tache FROM a_valider WHERE etat = 'en_attente' AND expire_le > ?", this.maintenant))
      if (v.tache) poser(this.cleDe(v.tache), { cours: "attend", attend: "validation" });
  }

  // ---------- Ce qui se déchiffre ----------

  private async annuaire(): Promise<Map<string, string>> {
    if (this.annu) return this.annu;
    const a = new Map<string, string>();
    // Les personnes confirmées seulement, comme validation.annuaire : un nom tiré d'un mail reçu est écrit par son expéditeur.
    for (const p of this.m.sql<{ nom_c: string; courriel_c: string }>("SELECT nom_c, courriel_c FROM personnes WHERE courriel_c IS NOT NULL AND confirme = 1 ORDER BY id")) {
      const courriel = (await this.m.d(p.courriel_c, "personnes:courriel").catch(() => "")).trim().toLowerCase();
      if (courriel && !a.has(courriel)) a.set(courriel, await this.m.d(p.nom_c, "personnes:nom").catch(() => ""));
    }
    this.annu = a;
    return a;
  }

  private async nomme(adresse: string): Promise<Contact> {
    return { adresse, nom: (await this.annuaire()).get(adresse.toLowerCase()) || null };
  }
  /** L'expéditeur d'un mail : son adresse et le nom confirmé du portrait, jamais le nom écrit dans le champ (validation.contact). */
  private contact = (champ: string) => this.nomme(adresseExpediteur(champ) ?? "");
  /** Un destinataire ou un invité, de même (validation.destinataire). */
  private destinataire = (champ: string) => this.nomme(adresseSeule(champ) ?? champ.trim());

  /** Un mail par son numéro ; `fige`, son identifiant noté à la proposition (mains.figer) : jamais un autre mail à sa place. */
  private async mail(id: unknown, fige?: unknown): Promise<{ de: Contact; sujet: string } | null> {
    const x = this.m.sql<{ externe: string | null; de_c: string; sujet_c: string }>("SELECT externe, de_c, sujet_c FROM mails WHERE id = ?", numero(id))[0];
    // Des en-têtes vidés (entetes.ts) ne se montrent pas.
    if (!x || (fige !== undefined && x.externe !== fige) || (x.de_c === "" && x.sujet_c === "")) return null;
    return { de: await this.contact(await this.m.d(x.de_c, "mails:de").catch(() => "")), sujet: await this.m.d(x.sujet_c, "mails:sujet").catch(() => "") };
  }

  private async evenement(id: unknown, avant?: unknown): Promise<string | null> {
    if (avant === null) return null;
    const a = avant && typeof avant === "object" ? (avant as { titre?: unknown }) : null;
    if (typeof a?.titre === "string") return a.titre;
    const v = this.m.sql<{ titre_c: string }>("SELECT titre_c FROM evenements WHERE id = ?", numero(id))[0];
    return v?.titre_c ? await this.m.d(v.titre_c, "evenements:titre").catch(() => null) : null;
  }

  /**
   * Les données d'une étape, tirées de l'entrée de son outil : des compléments seulement (une personne, un sujet, un titre,
   * une date, une étiquette, le nom d'une pièce jointe). Jamais le corps d'un mail ; rien pour un outil tiers.
   */
  private async donnees(outil: string, e: Record<string, unknown>, agent: number): Promise<Record<string, unknown> | undefined> {
    const d: Record<string, unknown> = {};
    const poser = (k: string, v: unknown) => {
      if (typeof v === "string" ? v.trim() : v !== null && v !== undefined) d[k] = v;
    };
    switch (outil) {
      case "envoyer_mail": {
        if (s(e.a)) d.a = await this.destinataire(s(e.a));
        poser("sujet", s(e.sujet));
        if (Array.isArray(e.pieces) && e.pieces.length) {
          const noms = (await piecesVues(this.m, agent, e.pieces).catch(() => [])).map((p) => p.nom).filter(Boolean);
          if (noms.length) d.pieces = noms;
        }
        break;
      }
      case "archiver_mail":
      case "etiqueter_mail": {
        const x = await this.mail(e.id, e.gmail);
        if (x) {
          if (x.de.adresse) d.de = x.de;
          poser("sujet", x.sujet);
        }
        if (outil === "etiqueter_mail") poser("etiquette", s(e.etiquette));
        break;
      }
      case "creer_evenement":
        poser("titre", s(e.titre));
        poser("debut", s(e.debut));
        poser("fin", s(e.fin));
        if (Array.isArray(e.avec) && e.avec.length) d.avec = await Promise.all(e.avec.map((x) => this.destinataire(s(x))));
        break;
      case "modifier_evenement":
        poser("titre", await this.evenement(e.id, e.avant));
        poser("nouveau_titre", s(e.titre));
        poser("debut", s(e.debut));
        poser("fin", s(e.fin));
        break;
      case "repondre_invitation":
        poser("titre", await this.evenement(e.id, e.avant));
        poser("reponse", s(e.reponse));
        break;
    }
    return Object.keys(d).length ? d : undefined;
  }

  /**
   * La clé d'un outil hors d'un workflow : un outil de MEGGA par son nom (l'objet qu'il nomme : un mail, un événement, une
   * invitation) ; un outil tiers par le geste qui y mène (« geste:crm__creer_contact »), quand un seul y mène, sinon par son
   * genre (« tiers:agir ») ; son service va dans `service`, jamais dans la clé.
   */
  private cleOutil(outil: string, genre: string): string {
    if (!estTiers(outil)) return outil;
    if (!this.gestes.has(outil)) {
      const serveur = outil.slice(2, outil.indexOf("__"));
      const trouves = new Set<string>();
      for (const [nom, g] of GESTES)
        for (const [a, c] of Object.entries(g.applications))
          if (this.mene(serveur, c.outil, outil) && servicePermis(serveur, [a])) trouves.add(nom);
      this.gestes.set(outil, trouves.size === 1 ? `geste:${[...trouves][0]}` : null);
    }
    return this.gestes.get(outil) ?? `tiers:${genre}`;
  }

  private mene(serveur: string, outilServeur: string, outil: string): boolean {
    try {
      return nomTiers(serveur, outilServeur) === outil;
    } catch {
      return false;
    }
  }

  /** Une étape d'un workflow de ce graphe mène-t-elle à cet outil : le même outil de MEGGA, ou un geste qui y mène. */
  private etapeMene(toolId: string, outil: string): boolean {
    if (!estTiers(outil)) return toolId === `clone_${outil}`;
    const x = gesteDe(toolId);
    if (!x) return false;
    const serveur = outil.slice(2, outil.indexOf("__"));
    return Object.entries(x.geste.applications).some(([a, c]) => this.mene(serveur, c.outil, outil) && servicePermis(serveur, [a]));
  }

  /** Le service d'une action de MEGGA : celui que sa tâche a noté pour ce domaine, sinon celui du compte branché. */
  private serviceNatif(t: Tache, domaine: string): string | undefined {
    const permis = domaine === "mails" ? SERVICES_MAIL : domaine === "agenda" ? SERVICES_AGENDA : null;
    if (!permis) return undefined;
    const note = lireServices(t.services).find((x) => permis.has(x));
    if (note) return note;
    if (!this.servicesDomaine.has(domaine)) this.servicesDomaine.set(domaine, serviceDuDomaine(this.m, domaine));
    return this.servicesDomaine.get(domaine) ?? undefined;
  }

  private async raisonDe({ raison_c, le }: { raison_c: string | null; le: number }): Promise<Raison | undefined> {
    // Gardée 30 jours : une cause que la purge de la nuit n'a pas encore vidée ne se lit plus (purges.ts, GARDE.raisons).
    if (!raison_c || le < Date.now() - GARDE.raisons) return undefined;
    try {
      const r = JSON.parse(await this.m.d(raison_c, "episodes:raison")) as Raison;
      if (typeof r?.cle !== "string") return undefined;
      const regle = r.regle && typeof r.regle.id === "number" ? { id: r.regle.id, ...(typeof r.regle.texte === "string" ? { texte: r.regle.texte } : {}) } : undefined;
      return { cle: r.cle, ...(regle ? { regle } : {}) };
    } catch {
      return undefined;
    }
  }

  /** La routine d'une tâche (routines_taches, sans index sur `tache`) : lue depuis la fin, par lots, jusqu'à dépasser sa naissance. */
  private routineDe(t: Tache): number | null {
    if (this.routines.has(t.id)) return this.routines.get(t.id) ?? null;
    let bord = this.routinesBord ?? Number.MAX_SAFE_INTEGER;
    while (this.routinesLues < ROUTINES_LUES_MAX) {
      const l = this.m.sql<{ r: number; routine: number; tache: string }>("SELECT rowid AS r, routine, tache FROM routines_taches WHERE rowid < ? ORDER BY rowid DESC LIMIT ?", bord, LOT);
      if (!l.length) break;
      this.routinesLues += l.length;
      bord = l[l.length - 1].r;
      this.routinesBord = bord;
      let depasse = false;
      for (const x of l) {
        this.routines.set(x.tache, x.routine);
        // La ligne est écrite juste avant sa tâche (routines.occurrence) : une tâche née plus d'une minute avant la nôtre, et
        // toutes les suivantes, sont plus anciennes.
        const c = this.tache(x.tache)?.cree_le;
        if (c !== undefined && c < t.cree_le - 60_000) depasse = true;
      }
      if (this.routines.has(t.id) || depasse) break;
    }
    return this.routines.get(t.id) ?? null;
  }

  // ---------- Une ligne ----------

  private async cause(t: Tache): Promise<Cause | null> {
    if (!t.cause_c) return null;
    try {
      return JSON.parse(await this.m.d(t.cause_c, "taches:cause")) as Cause;
    } catch {
      return null;
    }
  }

  private async titre(a: Arbre, racine: Tache | undefined, cause: Cause | null): Promise<Titre> {
    if (a.tri) return { genre: "tri", moment: a.tri.moment, mails: a.taches.length };
    if (!racine) return { genre: "illisible" };
    if (cause?.genre === "demande") {
      const texte = couperTitre(s(cause.texte));
      return texte && !contientSecret(s(cause.texte)) ? { genre: "demande", texte } : { genre: "illisible" };
    }
    if (cause?.genre === "routine") {
      const id = this.routineDe(racine);
      const r = id === null ? undefined : this.m.sql<{ titre_c: string | null; consigne_c: string }>("SELECT titre_c, consigne_c FROM routines WHERE id = ?", id)[0];
      if (!r) return { genre: "illisible" };
      const quoi = await quoiDeLaRoutine(this.m, r.titre_c, await this.m.d(r.consigne_c, "routines:consigne").catch(() => "")).catch(() => "");
      const titre = couperTitre(quoi);
      return titre && !contientSecret(quoi) ? { genre: "routine", titre } : { genre: "illisible" };
    }
    if (cause?.genre === "mail") {
      const x = await this.mail(cause.ref);
      if (!x) return { genre: "mail" };
      const de = x.de.nom ?? x.de.adresse;
      return { genre: "mail", ...(de ? { de } : {}), ...(x.sujet ? { sujet: x.sujet } : {}) };
    }
    if (cause?.genre === "mission") return { genre: "mission" };
    // Un workflow lancé hors d'une demande, sans cause : la mission qu'il mène.
    if (!cause && a.workflows.some((w) => w.id === racine.id)) return { genre: "mission" };
    return { genre: "illisible" };
  }

  /** La routine d'une racine en panne, d'avant le correctif des sources : sa dernière occurrence notée en panne. */
  private routineEnPanne(racine: Tache): boolean {
    const id = this.routineDe(racine);
    if (id === null) return false;
    const r = this.m.sql<{ dernier_etat: string | null; derniere_tache: string | null }>("SELECT dernier_etat, derniere_tache FROM routines WHERE id = ?", id)[0];
    return r?.dernier_etat === "panne" && r.derniere_tache === racine.id;
  }

  /** L'état d'une ligne close, lu sur tout son arbre, dans l'ordre du contrat ; et la source de sa raison. */
  private etat(a: Arbre, vivante: boolean, routine: boolean): { etat: Etat | null; raison?: { episode?: Episode; cle?: string } } {
    const sortiesDe = new Map<number, Sortie[]>();
    for (const x of a.sorties) sortiesDe.set(x.episode, [...(sortiesDe.get(x.episode) ?? []), x]);
    const parEpisode = new Map(a.episodes.map((e) => [e.id, e]));
    const racine = a.tri ? undefined : a.taches.find((t) => t.id === a.cle);
    // 1. echec
    const ep = a.episodes.find((e) => e.resultat === "echec");
    if (ep) return { etat: "echec", raison: { episode: ep } };
    const so = a.sorties.find((x) => x.etat === "echec");
    if (so) return { etat: "echec", raison: { episode: parEpisode.get(so.episode) } };
    const te = a.taches.find((t) => t.etat === "echec");
    if (te) return { etat: "echec", raison: te.raison ? { cle: te.raison } : undefined };
    const we = a.workflows.find((w) => w.etat === "echec");
    if (we) {
      const cle = a.taches.find((t) => t.id === we.id)?.raison;
      return { etat: "echec", raison: cle ? { cle } : undefined };
    }
    if (routine && racine && this.routineEnPanne(racine)) return { etat: "echec", raison: { cle: "routine_panne" } };
    if (!vivante && a.taches.some((t) => t.etat === "en_cours" && this.maintenant - t.cree_le > PERDUE_MS && !a.workflows.some((w) => w.id === t.id && w.etat !== "finie")))
      return { etat: "echec", raison: { cle: "interrompue" } };
    // 2. verifier
    const ei = a.episodes.find((e) => e.resultat === "incertain");
    if (ei) return { etat: "verifier", raison: { episode: ei } };
    const si = a.sorties.find((x) => x.etat === "incertain");
    if (si) return { etat: "verifier", raison: { episode: parEpisode.get(si.episode) } };
    // 3. arretee : une tâche arrêtée seule par la pause de son agent (seule) ne dit rien de la demande, qui a continué.
    if ((racine && racine.arret_le !== null) || a.taches.some((t) => t.etat === "arretee" && !seule(t, racine, a.taches))) return { etat: "arretee" };
    // 4. bloque
    const eb = a.episodes.find((e) => e.resultat === "refuser" || e.resultat === "observer");
    if (eb) return { etat: "bloque", raison: { episode: eb } };
    // 5. seulement si rien n'est parti : un épisode ou une sortie annulés ne comptent jamais comme partis (PR 659 comprise).
    const parti = a.episodes.some((e) => {
      if (!PARTIES.has(e.resultat)) return false;
      const l = sortiesDe.get(e.id) ?? [];
      return !l.length || l.some((x) => x.etat !== "annule" && x.etat !== "echec");
    });
    if (parti) return { etat: null };
    if (a.episodes.some((e) => e.resultat === "refuse")) return { etat: "refuse" };
    if (a.episodes.some((e) => e.resultat === "expire") || a.propositions.some((p) => p.expire_le <= this.maintenant)) return { etat: "expire" };
    if (a.episodes.some((e) => e.resultat === "annule") || a.sorties.some((x) => x.etat === "annule")) return { etat: "annule" };
    return { etat: null };
  }

  /** L'issue d'un épisode : celle de sa sortie quand elle n'est pas partie, sinon son résultat. null : un résultat inconnu. */
  private static issue(e: Episode, sorties: Sortie[]): Issue | null {
    const so = ORDRE_SORTIES.map((x) => sorties.find((y) => y.etat === x)).find(Boolean);
    if (so?.etat === "echec") return "echec";
    if (so?.etat === "incertain") return "verifier";
    if (so?.etat === "annule") return "annule";
    if (so?.etat === "en_attente") return "en_attente";
    switch (e.resultat) {
      case "fait":
        return e.genre === "lire" ? "lu" : "fait";
      case "valide":
      case "valide_lot":
      case "retouche":
      case "refuse":
      case "expire":
      case "echec":
      case "annule":
        return e.resultat;
      case "incertain":
        return "verifier";
      case "observer":
      case "refuser":
        return "bloque";
      default:
        return null;
    }
  }

  /**
   * Les clés des actions d'un workflow d'avant le schéma 33, une par étape du graphe (« workflow:relance-facture:envoi »),
   * devinées : l'étape dont l'outil mène à celui de l'action (workflows.gesteDeLaProposition) ; deux étapes du même outil se
   * prennent dans l'ordre, la dernière gardant les suivantes (une boucle). Depuis, l'étape est notée sur l'action elle-même
   * (episodes.etape, a_valider.etape). Le nom du workflow est celui du catalogue, sans le spécialiste qui en a une copie : une
   * seule clé pour une même étape partagée.
   */
  private clesDuWorkflow(w: Workflow, actions: { outil: string; t: number; ref: string }[]): { nom: string | null; cles: Map<string, string> } {
    const cles = new Map<string, string>();
    const g = workflowDe(w.workflow);
    if (!g) return { nom: null, cles };
    const nom = nomDuWorkflow(g);
    const outils = toutesLesEtapes(g).flatMap((x) => (x.type === "tool" ? [{ id: x.id, toolId: x.toolId }] : []));
    const rangs = new Map<string, number>();
    for (const a of [...actions].sort((x, y) => x.t - y.t)) {
      const candidates = outils.filter((x) => this.etapeMene(x.toolId, a.outil));
      if (!candidates.length) continue;
      const k = candidates.map((x) => x.id).join(",");
      const r = rangs.get(k) ?? 0;
      rangs.set(k, r + 1);
      cles.set(a.ref, `workflow:${nom}:${candidates[Math.min(r, candidates.length - 1)].id}`);
    }
    return { nom, cles };
  }

  /** Les étapes d'un arbre, dans l'ordre du temps, avant leur regroupement. */
  private async etapes(a: Arbre, agentLigne: number): Promise<Brute[]> {
    const parTache = new Map(a.taches.map((t) => [t.id, t]));
    const sortiesDe = new Map<number, Sortie[]>();
    for (const x of a.sorties) sortiesDe.set(x.episode, [...(sortiesDe.get(x.episode) ?? []), x]);
    const workflows = new Map(a.workflows.map((w) => [w.id, w]));
    const l: Brute[] = [];
    // Les outils des épisodes, lus dans leur résumé (« outil {entrée} »), et les entrées des propositions.
    const lus = new Map<number, { outil: string; entree: Record<string, unknown> }>();
    for (const e of a.episodes) {
      const r = await this.m.d(e.resume_c, "episodes:resume").catch(() => "");
      const blanc = r.indexOf(" ");
      lus.set(e.id, { outil: blanc < 0 ? r : r.slice(0, blanc), entree: blanc < 0 ? {} : objet(r.slice(blanc + 1)) });
    }
    // Les clés des étapes de chaque workflow de l'arbre : l'étape notée sur l'action (schéma 33), gardée même quand la ligne du
    // workflow est effacée, et le nom du workflow lu dans ce qu'elle note. Un workflow d'avant voit ses clés devinées
    // (clesDuWorkflow). Un workflow à cheval sur le schéma 33 : ses actions d'avant la première notée sont devinées ; celles
    // d'après sans étape n'en sont d'aucune (une identité du compte lue, workflows.lireIdentite) et gardent la clé de leur outil.
    const clesWorkflow = new Map<string, string>();
    const nomsWorkflow = new Map<string, string | null>();
    for (const e of a.episodes) if (e.etape) clesWorkflow.set(`e${e.id}`, `workflow:${e.etape}`);
    for (const p of a.propositions) if (p.etape) clesWorkflow.set(`p${p.id}`, `workflow:${p.etape}`);
    for (const w of a.workflows) {
      const actions = [
        ...a.episodes.filter((e) => e.tache === w.id).map((e) => ({ outil: lus.get(e.id)?.outil ?? "", t: e.le, ref: `e${e.id}`, etape: e.etape })),
        ...a.propositions.filter((p) => p.tache === w.id).map((p) => ({ outil: p.outil, t: p.cree_le, ref: `p${p.id}`, etape: p.etape })),
      ];
      const notees = actions.filter((x) => x.etape);
      const premiere = notees.length ? Math.min(...notees.map((x) => x.t)) : Infinity;
      const x = this.clesDuWorkflow(w, actions.filter((y) => !y.etape && y.t < premiere));
      const etape = notees[0]?.etape;
      nomsWorkflow.set(w.id, etape ? etape.slice(0, etape.indexOf(":")) : x.nom);
      for (const [k, v] of x.cles) clesWorkflow.set(k, v);
    }
    const commun = (t: Tache | undefined) => ({
      ...(t && (t.agent ?? 1) !== agentLigne ? { agent: t.agent ?? 1 } : {}),
      ...(t?.exterieur ? { exterieur: true as const } : {}),
    });
    for (const e of a.episodes) {
      const t = parTache.get(e.tache);
      const issue = Lecteur.issue(e, sortiesDe.get(e.id) ?? []);
      const lu = lus.get(e.id);
      if (!issue || !lu?.outil) continue;
      const tiers = estTiers(lu.outil);
      const service = tiers ? lu.outil.slice(2, lu.outil.indexOf("__")) : t ? this.serviceNatif(t, e.domaine) : undefined;
      const donnees = tiers ? undefined : await this.donnees(lu.outil, lu.entree, t?.agent ?? 1);
      const raison = issue === "bloque" || issue === "echec" || issue === "verifier" ? await this.raisonDe(e) : undefined;
      l.push({
        tache: e.tache,
        t: e.le,
        domaine: e.domaine,
        cle: clesWorkflow.get(`e${e.id}`) ?? this.cleOutil(lu.outil, e.genre),
        issue,
        ...(service ? { service } : {}),
        ...(donnees ? { donnees } : {}),
        episode: e.id,
        ...(raison ? { raison } : {}),
        ...commun(t),
      });
    }
    for (const p of a.propositions) {
      const t = parTache.get(p.tache);
      const tiers = estTiers(p.outil);
      const entree = !tiers && p.entree_c ? objet(await this.m.d(p.entree_c, "a_valider:entree").catch(() => "")) : {};
      const service = tiers ? p.outil.slice(2, p.outil.indexOf("__")) : t ? this.serviceNatif(t, p.domaine) : undefined;
      const donnees = tiers ? undefined : await this.donnees(p.outil, entree, t?.agent ?? 1);
      l.push({
        tache: p.tache,
        t: p.cree_le,
        domaine: p.domaine,
        cle: clesWorkflow.get(`p${p.id}`) ?? this.cleOutil(p.outil, p.genre),
        issue: p.expire_le <= this.maintenant ? "expire" : "propose",
        ...(service ? { service } : {}),
        ...(donnees ? { donnees } : {}),
        ...commun(t),
      });
    }
    // Une délégation : la tâche confiée à un autre agent (son parent n'est pas un workflow) ; un workflow lancé. Un workflow
    // dont la ligne est effacée (30 jours après sa fin) se reconnaît encore à sa tâche : « mission », sans cause, sa propre trace.
    const orphelin = (x: Tache | undefined) => !!x && !workflows.has(x.id) && x.origine === "mission" && !x.cause_c && x.trace === x.id && !!x.parent;
    for (const t of a.taches) {
      if (t.id === a.cle || !t.parent) continue;
      const w = workflows.get(t.id);
      if (w) {
        const nom = nomsWorkflow.get(t.id);
        const issue: Issue =
          w.etat === "finie" ? "fait"
          : w.etat === "echec" ? "echec"
          : w.etat === "abandonnee" ? "annule"
          : w.etat === "en_pause" ? "propose"
          : "delegue";
        l.push({ tache: t.id, t: t.cree_le, cle: nom ? `workflow:${nom}` : "workflow", issue, ...(t.raison && (issue === "echec" || issue === "annule") ? { raison: { cle: t.raison } } : {}), ...commun(t) });
        continue;
      }
      if (workflows.has(t.parent) || orphelin(parTache.get(t.parent)) || orphelin(t)) continue;
      if (t.trace && t.trace !== t.id) l.push({ tache: t.id, t: t.cree_le, cle: "confier", issue: "delegue", agent: t.agent ?? 1, ...(t.exterieur ? { exterieur: true as const } : {}) });
    }
    return l.sort((x, y) => x.t - y.t);
  }

  /** Les étapes consécutives de même clé, même issue, même tâche et même agent : une seule, avec leur nombre. */
  private static regrouper(l: Brute[]): Etape[] {
    const r: (Etape & { tache: string; donneesVues: string })[] = [];
    for (const x of l) {
      const d = r[r.length - 1];
      if (d && d.cle === x.cle && d.issue === x.issue && d.tache === x.tache && d.agent === x.agent) {
        d.n++;
        d.le = iso(x.t);
        d.donnees = communes(d.donnees, x.donnees);
        if (JSON.stringify(d.raison) !== JSON.stringify(x.raison)) delete d.raison;
        if (x.exterieur) d.exterieur = true;
        delete d.episode;
        if (!d.donnees) delete d.donnees;
        continue;
      }
      const { tache, t, domaine: _d, ...reste } = x;
      r.push({ ...reste, n: 1, le: iso(t), tache, donneesVues: "" });
    }
    return r.map(({ tache: _t, donneesVues: _v, ...e }) => ordonner(e));
  }

  /** Les étapes d'un passage de tri : les mails lus, puis chaque action additionnée par clé et par issue. */
  private async etapesDuTri(a: Arbre): Promise<Etape[]> {
    const service = a.taches.map((t) => this.serviceNatif(t, "mails")).find(Boolean);
    const lus: Etape = { cle: "lire_mail", issue: "lu", n: a.taches.length, le: iso(Math.max(...a.taches.map((t) => t.cree_le))), ...(service ? { service } : {}) };
    const groupes = new Map<string, Etape & { t: number; domaines: Set<string> }>();
    for (const x of await this.etapes(a, a.agent)) {
      const k = `${x.cle}|${x.issue}`;
      const g = groupes.get(k);
      if (g) {
        g.n++;
        g.t = Math.max(g.t, x.t);
        if (x.domaine) g.domaines.add(x.domaine);
        if (x.exterieur) g.exterieur = true;
        if (JSON.stringify(g.raison) !== JSON.stringify(x.raison)) delete g.raison;
        continue;
      }
      groupes.set(k, {
        cle: x.cle,
        issue: x.issue,
        n: 1,
        le: "",
        t: x.t,
        domaines: new Set(x.domaine ? [x.domaine] : []),
        ...(x.service ? { service: x.service } : {}),
        ...(x.raison ? { raison: x.raison } : {}),
        ...(x.exterieur ? { exterieur: true as const } : {}),
      });
    }
    const l = [...groupes.values()]
      .sort((x, y) => x.t - y.t)
      .map(({ t, domaines, ...g }) => ordonner({ ...g, le: iso(t), ...(domaines.size === 1 ? { donnees: { domaine: [...domaines][0] } } : {}) }));
    return [lus, ...l];
  }

  /** Une ligne entière. `vivante` : sa ligne tourne ou attend. */
  async ligne(a: Arbre, vivante?: Vivante): Promise<Ligne> {
    const racine = a.tri ? undefined : a.taches.find((t) => t.id === a.cle);
    const cause = racine ? await this.cause(racine) : null;
    const routine = cause?.genre === "routine";
    const etapes = a.tri ? await this.etapesDuTri(a) : Lecteur.regrouper(await this.etapes(a, a.agent));
    const e = this.etat(a, !!vivante, routine);
    const raison = e.raison?.episode ? await this.raisonDe(e.raison.episode) : e.raison?.cle ? { cle: e.raison.cle } : undefined;
    // L'échange de départ : le message du titulaire de la racine, sinon le premier de sa tâche (echanges_tache).
    const echange = racine
      ? this.m.sql<{ id: number; agent: number; canal: string }>("SELECT id, agent, canal FROM echanges WHERE tache = ? ORDER BY auteur = 'titulaire' DESC, id LIMIT 1", racine.id)[0]
      : undefined;
    const applications: string[] = [];
    const ajouter = (x: string | undefined) => {
      if (x && x !== CONVERSATION && !applications.includes(x)) applications.push(x);
    };
    for (const x of etapes) ajouter(x.service);
    for (const t of a.taches) for (const x of lireServices(t.services)) ajouter(x);
    if (echange?.canal === "whatsapp") ajouter("whatsapp");
    const envois = a.sorties
      .filter((x) => x.genre === "mail" && x.etat === "en_attente" && x.essais === 0 && x.part_le > this.maintenant)
      .sort((x, y) => x.part_le - y.part_le)
      .map((x) => ({ episode: x.episode, part: iso(x.part_le) }));
    return {
      id: a.cle,
      agent: a.agent,
      titre: await this.titre(a, racine, cause),
      applications,
      etat: e.etat,
      ...(raison && (e.etat === "echec" || e.etat === "verifier" || e.etat === "bloque") ? { raison } : {}),
      debut: iso(a.debut),
      // Une ligne en cours n'est pas rangée : son heure est aussi celle de la proposition qui l'attend.
      le: iso(vivante ? Math.max(a.le, ...a.propositions.map((p) => p.cree_le)) : a.le),
      etapes,
      confidentialite: { exterieur: a.taches.some((t) => !!t.exterieur), masques: a.taches.reduce((n, t) => n + (t.masques ?? 0), 0) },
      ...(echange ? { echange: { agent: echange.agent, id: echange.id } } : {}),
      envois,
      ...(vivante ? { cours: vivante.cours, ...(vivante.cours === "attend" && vivante.attend ? { attend: vivante.attend } : {}) } : {}),
    };
  }

  /** Une racine fait-elle une ligne : un épisode, une proposition en attente, une routine, une tâche en échec ou arrêtée. */
  async faitUneLigne(a: Arbre): Promise<boolean> {
    if (a.tri || a.episodes.length || a.propositions.length) return true;
    const racine = a.taches.find((t) => t.id === a.cle);
    if (!racine) return false;
    // Sans épisode ni proposition, les tâches internes ne font pas de ligne : les brouillons du premier service et du jeu
    // (premier.ts : origine « contenu », sans cause) et l'agent d'accueil de l'onboarding (sa tâche, dont les échanges ont pu
    // s'effacer : garde.ts ; sinon ses échanges au canal « accueil »).
    if ((racine.origine === "contenu" && !racine.cause_c) || racine.id === this.m.reglage("tache_accueil")) return false;
    if (this.m.sql("SELECT 1 FROM echanges WHERE tache = ? AND canal = 'accueil' LIMIT 1", racine.id).length) return false;
    if (racine.arret_le !== null || a.taches.some((t) => t.etat === "echec" || (t.etat === "arretee" && !seule(t, racine, a.taches)))) return true;
    if (a.taches.some((t) => t.etat === "en_cours" && this.maintenant - t.cree_le > PERDUE_MS)) return true;
    return racine.origine === "mission" && !!racine.cause_c && (await this.cause(racine))?.genre === "routine";
  }

  // ---------- Les agents ----------

  async agents(lignes: Ligne[]): Promise<Record<number, AgentVu>> {
    const ids = new Set<number>();
    for (const l of lignes) {
      ids.add(l.agent);
      for (const e of l.etapes) if (e.agent !== undefined) ids.add(e.agent);
    }
    const r: Record<number, AgentVu> = {};
    for (const id of [...ids].sort((a, b) => a - b)) r[id] = await this.agentVu(id);
    return r;
  }

  private readonly agentsVus = new Map<number, AgentVu>();
  async agentVu(id: number): Promise<AgentVu> {
    if (!this.agentsVus.has(id)) this.agentsVus.set(id, await this.agent(id));
    return this.agentsVus.get(id) ?? null;
  }

  private async agent(id: number): Promise<AgentVu> {
    const l = this.m.sql<{ prenom_c: string | null; image: string | null; image_c: string | null }>("SELECT prenom_c, image, image_c FROM agents WHERE id = ?", id)[0];
    if (!l) return null;
    if (id === 1) {
      const p = await lireProfil(this.m);
      const importee = p.avatar && this.m.sql("SELECT 1 FROM avatar WHERE id = 1").length > 0;
      return { prenom: p.nom || null, image: p.mascotte ?? (importee ? "importee" : null) };
    }
    const prenom = l.prenom_c ? await this.m.d(l.prenom_c, "agents:prenom").catch(() => "") : "";
    let image: string | null = null;
    if (l.image === "importee") image = "importee";
    else if (l.image === "mascotte" && l.image_c) image = ((JSON.parse(await this.m.d(l.image_c, "agents:image").catch(() => "{}")) as { mascotte?: string }).mascotte ?? null) || null;
    return { prenom: prenom || null, image };
  }
}

/** Les données communes à deux étapes regroupées : les seules clés de même valeur. */
function communes(a?: Record<string, unknown>, b?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!a || !b) return undefined;
  const r: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(a)) if (JSON.stringify(v) === JSON.stringify(b[k])) r[k] = v;
  return Object.keys(r).length ? r : undefined;
}

/** Une étape, ses clés dans l'ordre du contrat. */
const ordonner = (e: Etape): Etape => ({
  cle: e.cle,
  issue: e.issue,
  n: e.n,
  le: e.le,
  ...(e.agent !== undefined ? { agent: e.agent } : {}),
  ...(e.service ? { service: e.service } : {}),
  ...(e.donnees ? { donnees: e.donnees } : {}),
  ...(e.episode !== undefined ? { episode: e.episode } : {}),
  ...(e.raison ? { raison: e.raison } : {}),
  ...(e.exterieur ? { exterieur: true as const } : {}),
});

// ---------- La page et la recherche ----------

type Options = { avant?: number; agent?: number };
type Parcours = { lignes: Ligne[]; suite: number | null };

/**
 * Le parcours commun : les racines dans l'ordre de leur heure, de la plus récente, chacune construite une fois. `garder`
 * dit si une ligne est rendue ; `arreter`, avant chaque ligne gardée, si le parcours s'arrête là (et la suite qu'il rend).
 */
async function parcourir(
  j: Lecteur,
  avant: number,
  agent: number | undefined,
  bornes: { racines: number; evenements: number; plusAncien?: number },
  garder: (l: Ligne) => boolean | Promise<boolean>,
  arreter: (l: Ligne, lignes: Ligne[]) => number | null | undefined,
): Promise<Parcours> {
  const flux = new Flux(j.m, avant);
  const vues = new Set<string>();
  const lignes: Ligne[] = [];
  let racines = 0;
  // Une coupe au milieu d'une milliseconde perdrait ses ex aequo ou rendrait deux fois une ligne : passé une borne, le
  // parcours finit la milliseconde en cours, puis s'arrête ; la page suivante reprend avant elle.
  let coupe: number | null = null;
  for (;;) {
    const e = flux.suivant();
    if (!e) return { lignes, suite: null };
    if (coupe !== null && e.t < coupe) return { lignes, suite: coupe };
    // Au-delà de l'horizon d'une recherche : rien de cet événement n'est lu, la suite le reprend (avant exclusif).
    if (bornes.plusAncien !== undefined && e.t < bornes.plusAncien) return { lignes, suite: e.t + 1 };
    if (coupe === null && (racines >= bornes.racines || flux.lus >= bornes.evenements)) coupe = e.t;
    const cle = j.cleDe(e.tache);
    if (!cle || vues.has(cle)) continue;
    vues.add(cle);
    racines++;
    if (j.vivantes.has(cle)) continue;
    const a = j.arbre(cle);
    if (!a || a.le >= avant || (agent !== undefined && a.agent !== agent)) continue;
    if (!(await j.faitUneLigne(a))) continue;
    const l = await j.ligne(a);
    if (!(await garder(l))) continue;
    const stop = arreter(l, lignes);
    if (stop !== undefined) return { lignes, suite: stop };
    lignes.push(l);
  }
}

/** Les lignes rangées par jour, dans l'ordre où elles viennent (du plus récent au plus ancien). */
function parJour(j: Lecteur, lignes: Ligne[]): Page["jours"] {
  const jours: Page["jours"] = [];
  for (const l of lignes) {
    const jour = j.jour(Date.parse(l.le));
    const d = jours[jours.length - 1];
    if (d?.jour === jour) d.lignes.push(l);
    else jours.push({ jour, lignes: [l] });
  }
  return jours;
}

/** Les lignes vivantes, de la plus récente à la plus ancienne : rendues seulement sans `avant`. */
async function enCours(j: Lecteur, agent: number | undefined): Promise<Ligne[]> {
  const l: Ligne[] = [];
  for (const [cle, v] of j.vivantes) {
    const a = j.arbre(cle);
    if (!a || (agent !== undefined && a.agent !== agent)) continue;
    l.push(await j.ligne(a, v));
  }
  return l.sort((x, y) => Date.parse(y.le) - Date.parse(x.le));
}

/**
 * La page du Journal (GET /journal/taches) : des jours entiers, du plus récent au plus ancien, jusqu'à au moins LIGNES_MIN
 * lignes ; un jour seul au-delà de LIGNES_MAX est coupé (`suite` : l'heure de la dernière ligne rendue). `avant` est
 * exclusif ; `suite` est l'`avant` de la page suivante, null à la fin.
 */
export async function page(m: Magasin, o: Options = {}): Promise<Page> {
  const j = new Lecteur(m);
  await j.lireVivantes();
  const avant = o.avant ?? Number.MAX_SAFE_INTEGER;
  let jour: string | null = null;
  const r = await parcourir(
    j,
    avant,
    o.agent,
    { racines: RACINES_MAX, evenements: EVENEMENTS_MAX },
    () => true,
    (l, lignes) => {
      const t = Date.parse(l.le);
      const sien = j.jour(t);
      if (jour !== null && sien !== jour && lignes.length >= LIGNES_MIN) return j.debutDuJour(jour);
      const dernier = lignes[lignes.length - 1];
      if (lignes.length >= LIGNES_MAX && dernier && Date.parse(dernier.le) !== t) return Date.parse(dernier.le);
      jour = sien;
      return undefined;
    },
  );
  const vivantes = o.avant === undefined ? await enCours(j, o.agent) : undefined;
  return {
    ...(vivantes ? { en_cours: vivantes } : {}),
    jours: parJour(j, r.lignes),
    suite: r.suite,
    agents: await j.agents([...(vivantes ?? []), ...r.lignes]),
  };
}

/** Les mots qu'une ligne montre : le texte de son titre, les données de ses étapes, le prénom de ses agents, ses applications. */
async function motsDe(j: Lecteur, l: Ligne): Promise<string[]> {
  const textes: string[] = [];
  const t = l.titre;
  if (t.genre === "demande") textes.push(t.texte);
  if (t.genre === "routine") textes.push(t.titre);
  if (t.genre === "mail") textes.push(t.de ?? "", t.sujet ?? "");
  const cueillir = (v: unknown) => {
    if (typeof v === "string") textes.push(v);
    else if (Array.isArray(v)) v.forEach(cueillir);
    else if (v && typeof v === "object") Object.values(v).forEach(cueillir);
  };
  for (const e of l.etapes) cueillir(e.donnees);
  for (const id of new Set([l.agent, ...l.etapes.flatMap((e) => (e.agent !== undefined ? [e.agent] : []))])) textes.push((await j.agentVu(id))?.prenom ?? "");
  textes.push(...l.applications);
  return normaliser(textes.join(" ")).split(/\s+/).filter(Boolean);
}

/** Chaque mot cherché commence un mot que la ligne montre. */
async function repond(j: Lecteur, l: Ligne, mots: string[]): Promise<boolean> {
  const vus = await motsDe(j, l);
  return mots.every((w) => vus.some((x) => x.startsWith(w)));
}

/**
 * La recherche du Journal (GET /journal/recherche) : les lignes dont chaque mot de `q` commence un mot de ce qu'elles
 * montrent (motsDe), jamais le corps d'un mail ni le contenu d'un document. Parcours en arrière depuis `avant`, borné à
 * RECHERCHE.jours jours et RECHERCHE.racines racines ; RECHERCHE.lignes lignes au plus. Rendue comme une page : `suite`
 * dit où le parcours s'est arrêté (l'`avant` de l'appel suivant), null s'il n'y a plus rien ; `en_cours`, les lignes vivantes
 * qui répondent, seulement sans `avant`.
 */
export async function recherche(m: Magasin, q: string, o: Options = {}): Promise<Page> {
  const j = new Lecteur(m);
  await j.lireVivantes();
  const mots = normaliser(q.slice(0, RECHERCHE.signes)).split(/\s+/).filter(Boolean);
  const avant = o.avant ?? Number.MAX_SAFE_INTEGER;
  const r = mots.length
    ? await parcourir(
        j,
        avant,
        o.agent,
        { racines: RECHERCHE.racines, evenements: EVENEMENTS_MAX * 2, plusAncien: Math.min(avant, j.maintenant) - RECHERCHE.jours * 86_400_000 },
        (l) => repond(j, l, mots),
        (l, lignes) => {
          const dernier = lignes[lignes.length - 1];
          if (lignes.length >= RECHERCHE.lignes && dernier && Date.parse(dernier.le) !== Date.parse(l.le)) return Date.parse(dernier.le);
          return undefined;
        },
      )
    : { lignes: [], suite: null };
  const vivantes: Ligne[] = [];
  if (o.avant === undefined && mots.length) for (const l of await enCours(j, o.agent)) if (await repond(j, l, mots)) vivantes.push(l);
  return {
    ...(o.avant === undefined ? { en_cours: vivantes } : {}),
    jours: parJour(j, r.lignes),
    suite: r.suite,
    agents: await j.agents([...vivantes, ...r.lignes]),
  };
}
