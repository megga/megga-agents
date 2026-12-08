// La routine dite : le titulaire demande dans l'app « chaque lundi à 8 h, fais-moi le point » ; son clone, ou l'agent à qui il
// parle, propose la routine par l'outil `proposer_routine`, et une carte la montre dans la conversation. Le titulaire l'accepte,
// telle quelle ou en changeant l'agent, les jours ou l'heure, ou la refuse (POST /routines/proposees/:id). Rien ne tourne avant.
//
// L'outil est offert par le moteur (moteur.ts), hors de la liste de l'agent, comme la question à choix (question.ts) : dans une
// demande de l'app, du titulaire lui-même, à la profondeur 0 ; jamais sur WhatsApp, dans l'accueil, une délégation, une
// routine (une routine ne crée jamais de routine), le tri d'un mail ni un brouillon. Il est retiré dès qu'un contenu écrit par
// d'autres a été lu dans la tâche (un mail, l'agenda, un outil tiers, un document, une pièce jointe, un passé retrouvé) : la
// carte ne montre pas la consigne, qui ne vient donc que des mots du titulaire dans sa demande.
//
// La carte ne porte que l'identifiant de la proposition ; son titre et sa consigne sont chiffrés ici, la consigne vidée dès
// que la proposition est tranchée ou close. Elle se lit (cartesLues, lectures.ts) avec son titre, son agent, sa fréquence, sa
// prochaine occurrence et son état ; jamais la consigne, la tâche, ni la routine créée.
//
// L'acceptation passe par `routines.creer` : les mêmes contrôles, le même plafond, la même planification qu'une routine créée
// par POST /routines ; aucun autre chemin. Une proposition sans réponse est close après 48 h, calculé à la lecture et à
// l'acceptation ; sa consigne est vidée au plus tard la nuit suivante (la consolidation). Le fuseau reste celui de la config,
// jamais copié ici.
//
// Les bornes : trois propositions par demande, vingt en attente au plus ; une demande plus fréquente que permis devient chaque
// jour (borne « jour »), un jour du mois au-delà du 28 devient le 28 (borne « mois »), et la carte le porte.

import type { Magasin } from "./magasin";
import type { Carte, DefOutil } from "./outils";
import {
  CONSIGNE_MAX, couperTitre, creer, doublon, type Frequence, instantLocal, lireFrequence, memeConsigne, nettoyer, prochainInstant, ROUTINES_MAX, TITRE_MAX, travaille,
} from "./routines";
import { contientSecret } from "./secrets";

export const PROPOSER_ROUTINE = "proposer_routine";
/** Combien de temps une proposition attend la réponse du titulaire (comme une question à choix et « À valider »). */
export const PROPOSITION_MS = 48 * 3600 * 1000;
/** Les propositions d'une même demande au plus, et celles qui attendent une réponse. */
export const PAR_DEMANDE = 3;
export const EN_ATTENTE_MAX = 20;

const TITRE = "routines_proposees:titre";
const CONSIGNE = "routines_proposees:consigne";
const TYPES = ["une_fois", "jour", "semaine", "mois", "plus_souvent"] as const;

export type Etat = "attente" | "acceptee" | "refusee" | "close";
export type Borne = "jour" | "mois";

type Ligne = {
  id: number; conversation: number; agent: number; tache: string; titre_c: string; consigne_c: string; frequence: string; borne: string | null; etat: string;
  routine: number | null; cree_le: number; tranchee_le: number | null;
};
const ligne = (m: Magasin, id: number) => m.sql<Ligne>("SELECT * FROM routines_proposees WHERE id = ?", id)[0];

/**
 * L'outil, pour une conversation : `agents`, ceux qui peuvent mener la routine. Le champ `agent` n'existe que pour le clone
 * qui a des agents ; ses identifiants seulement, jamais un prénom (ils sont dans la partie variable de ses consignes).
 */
export function outilRoutine(agents: number[]): DefOutil {
  const proprietes: Record<string, unknown> = {
    titre: { type: "string", description: "What the routine does, very short, in the user's language", maxLength: TITRE_MAX },
    consigne: { type: "string", description: "The instruction to follow at each run, taken from the user's own words in this request only", maxLength: CONSIGNE_MAX },
    frequence: {
      type: "object",
      properties: {
        type: { type: "string", enum: [...TYPES], description: "plus_souvent: the user asked for more than once a day" },
        heure: { type: "string", description: "The user's local time, HH:MM" },
        jours: { type: "array", items: { type: "integer", minimum: 1, maximum: 7 }, description: "For semaine: 1 Monday to 7 Sunday" },
        jour: { type: "integer", minimum: 1, maximum: 31, description: "For mois: the day of the month" },
        date: { type: "string", description: "For une_fois: the user's local date, YYYY-MM-DD" },
      },
      required: ["type", "heure"],
      additionalProperties: false,
    },
  };
  if (agents.length > 1)
    proprietes.agent = { type: "integer", enum: agents, description: "Who carries it out: 1 is you, the others are your agents listed in your instructions. By default, you." };
  return {
    nom: PROPOSER_ROUTINE,
    description:
      "Propose a routine: an instruction carried out at set times while the user is away (once, every day, some days of the week, or one day of the month). " +
      "Use it only when the user asks in this request for something to be done later or regularly. " +
      "It is shown as a card the user accepts, changes or declines; nothing runs before they accept.",
    schema: { type: "object", properties: proprietes, required: ["titre", "consigne", "frequence"], additionalProperties: false },
    domaine: "administratif",
    genre: "preparer",
  };
}

// ---------- L'état ----------

/** Close sans réponse : 48 h passées, ou une seule fois dont l'heure est passée. */
function echue(l: Pick<Ligne, "cree_le" | "frequence">, maintenant: number): boolean {
  if (l.cree_le + PROPOSITION_MS <= maintenant) return true;
  try {
    const f = JSON.parse(l.frequence) as Frequence;
    return "une_fois" in f && f.une_fois <= maintenant;
  } catch {
    return true;
  }
}

/**
 * Les propositions d'un tour dont les cartes ne sont pas gardées (une tâche en panne) : closes, leur consigne vidée. Sans carte,
 * le titulaire ne pourrait pas y répondre, et la même demande refaite les trouverait en attente.
 */
export function abandonner(m: Magasin, cartes: Carte[]): void {
  for (const c of cartes)
    if (c.genre === "routine")
      m.sql("UPDATE routines_proposees SET etat = 'close', consigne_c = '', tranchee_le = ? WHERE id = ? AND etat = 'attente'", Date.now(), c.id);
}

/**
 * Les propositions échues encore en attente : closes, leur consigne vidée. Écrit à la proposition, à l'acceptation, au refus,
 * et chaque nuit à la consolidation (instance.ts).
 */
export function echoir(m: Magasin, maintenant = Date.now()): void {
  for (const l of m.sql<Ligne>("SELECT id, cree_le, frequence FROM routines_proposees WHERE etat = 'attente'"))
    if (echue(l, maintenant)) m.sql("UPDATE routines_proposees SET etat = 'close', consigne_c = '', tranchee_le = ? WHERE id = ?", maintenant, l.id);
}

// ---------- Proposer ----------

/** Ce qui revient au modèle ; `raison` : l'outil n'a rien posé (pour le journal de la tâche). */
export type Resultat = { contenu: string; erreur?: true; raison?: string };

const invalide = (contenu: string): Resultat => ({ contenu, erreur: true, raison: "entrée invalide" });

/** La fréquence dite par le modèle, dans la forme d'une routine ; `borne` quand la demande était plus fréquente que permis. */
function lireDite(v: unknown, fuseau: string, maintenant: number): { frequence: Frequence; borne?: Borne } | Resultat {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return invalide("Invalid: frequence.");
  const o = v as Record<string, unknown>;
  // « 8:15 » vaut « 08:15 » ; une heure hors de la demi-heure est gardée telle quelle.
  const heure = typeof o.heure === "string" ? o.heure.trim().replace(/^(\d):/, "0$1:") : "";
  let f: unknown;
  let borne: Borne | undefined;
  switch (o.type) {
    case "une_fois": {
      const d = typeof o.date === "string" ? o.date.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/) : null;
      const [a, mo, j] = d ? d.slice(1).map(Number) : [0, 0, 0];
      const jour = new Date(Date.UTC(a, mo - 1, j));
      if (!d || jour.getUTCFullYear() !== a || jour.getUTCMonth() !== mo - 1 || jour.getUTCDate() !== j) return invalide("Invalid: date, YYYY-MM-DD.");
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(heure)) return invalide("Invalid: heure, HH:MM.");
      f = { une_fois: instantLocal(a, mo, j, heure, fuseau) };
      break;
    }
    case "jour":
      f = { jour: heure };
      break;
    // Plus souvent que chaque jour : le moteur n'a aucune forme plus fréquente, quelle que soit l'offre.
    case "plus_souvent":
      f = { jour: heure };
      borne = "jour";
      break;
    case "semaine":
      f = { semaine: o.jours, heure };
      break;
    case "mois": {
      if (!Number.isInteger(o.jour) || (o.jour as number) < 1 || (o.jour as number) > 31) return invalide("Invalid: jour, 1 to 31.");
      // Du 29 au 31 : le 28, le dernier jour que tous les mois ont.
      if ((o.jour as number) > 28) borne = "mois";
      f = { mois: Math.min(o.jour as number, 28), heure };
      break;
    }
    default:
      return invalide("Invalid: frequence.");
  }
  const lu = lireFrequence(f, maintenant);
  if (!lu) return invalide(o.type === "une_fois" ? "Invalid: this time is already past, or too far away." : "Invalid: frequence.");
  return { frequence: lu, ...(borne ? { borne } : {}) };
}

/**
 * L'appel du modèle (moteur.ts) : relu sans confiance, gardé chiffré, posé en carte. Rien d'extérieur n'est appelé ; rien de
 * plus que la tâche n'est facturé. `ici` : la tâche, la conversation, et les agents que l'outil offre.
 */
export async function proposer(m: Magasin, ici: { tache: string; conversation: number; agents: number[] }, e: Record<string, unknown>): Promise<Resultat> {
  const maintenant = Date.now();
  echoir(m, maintenant);
  const titre = typeof e.titre === "string" ? nettoyer(e.titre, false) : "";
  if (!titre || [...titre].length > TITRE_MAX) return invalide(`Invalid: a titre of 1 to ${TITRE_MAX} characters.`);
  const consigne = typeof e.consigne === "string" ? nettoyer(e.consigne, true) : "";
  if (!consigne || [...consigne].length > CONSIGNE_MAX) return invalide(`Invalid: a consigne of 1 to ${CONSIGNE_MAX} characters.`);
  // L'agent de la conversation par défaut ; un autre seulement parmi ceux que l'outil offre (le clone et ses agents).
  const agent = e.agent === undefined ? ici.conversation : e.agent;
  if (typeof agent !== "number" || !ici.agents.includes(agent) || !m.sql("SELECT 1 FROM agents WHERE id = ?", agent).length) return invalide("Invalid: agent.");
  const f = lireDite(e.frequence, m.config().fuseau, maintenant);
  if ("contenu" in f) return f;
  const ecartee = (r: Resultat): Resultat => {
    m.compter("routines_proposees_ecartees");
    return r;
  };
  // Jamais un mot de passe, un code ni un numéro de carte dans une routine (secrets.ts), même écrit par le modèle.
  if (contientSecret(titre) || contientSecret(consigne) || contientSecret(consigne.replace(/\s+/g, " "))) {
    m.compter("secrets_retires");
    return ecartee({ contenu: "Not done: a secret is never recorded.", erreur: true, raison: "secret" });
  }
  if (!(await travaille(m, agent))) return ecartee({ contenu: "Not done: this agent cannot work now.", erreur: true, raison: "agent indisponible" });
  if (m.compte("SELECT COUNT(*) AS n FROM routines_proposees WHERE tache = ?", ici.tache) >= PAR_DEMANDE)
    return ecartee({ contenu: `Not done: at most ${PAR_DEMANDE} routines per request.`, erreur: true, raison: "routines par demande" });
  // Le même travail déjà prévu (actif ou en pause), ou déjà proposé et en attente : aucune carte, et le modèle sait lequel.
  const deja = await doublon(m, agent, f.frequence, consigne);
  if (deja) return ecartee({ contenu: deja === "active" ? "Already scheduled." : "Already exists as a paused routine: it does not run now.", raison: "routine en double" });
  for (const p of m.sql<{ consigne_c: string }>("SELECT consigne_c FROM routines_proposees WHERE etat = 'attente' AND agent = ? AND frequence = ?", agent, JSON.stringify(f.frequence)))
    if (memeConsigne(await m.d(p.consigne_c, CONSIGNE).catch(() => ""), consigne))
      return ecartee({ contenu: "Already proposed: its card waits for the user's answer, nothing runs before. Do not say it is scheduled.", raison: "routine en double" });
  // Le plafond des routines atteint : la carte le dit au titulaire, le modèle n'a rien à en dire.
  if (m.compte("SELECT COUNT(*) AS n FROM routines") >= ROUTINES_MAX) {
    m.carte({ genre: "routines_pleines" });
    return ecartee({ contenu: `The screen tells the user they already have ${ROUTINES_MAX} routines. Say nothing about it.`, raison: "trop de routines" });
  }
  if (m.compte("SELECT COUNT(*) AS n FROM routines_proposees WHERE etat = 'attente'") >= EN_ATTENTE_MAX)
    return ecartee({ contenu: `Not done: ${EN_ATTENTE_MAX} proposed routines already wait for the user's answer.`, erreur: true, raison: "propositions en attente" });
  m.sql(
    "INSERT INTO routines_proposees (conversation, agent, tache, titre_c, consigne_c, frequence, borne, etat, cree_le) VALUES (?, ?, ?, ?, ?, ?, ?, 'attente', ?)",
    ici.conversation, agent, ici.tache, await m.c(couperTitre(titre), TITRE), await m.c(consigne, CONSIGNE), JSON.stringify(f.frequence), f.borne ?? null, maintenant,
  );
  m.carte({ genre: "routine", id: m.dernier() });
  m.compter("routines_proposees");
  return { contenu: "Shown as a card: the user accepts, changes or declines it. Do not describe the card or repeat what it says." };
}

// ---------- Lire ----------

/**
 * La carte telle que l'app la lit, avec le fuseau du titulaire (celui de la config) : l'écran y lit l'heure et y recalcule la
 * prochaine occurrence quand le titulaire change l'horaire. Illisible ou effacée : close, sans titre.
 */
export async function lireCarte(m: Magasin, id: number, maintenant = Date.now()): Promise<Carte> {
  const l = ligne(m, id);
  const fuseau = m.config().fuseau;
  if (!l) return { genre: "routine", id, titre: "", agent: 0, frequence: { jour: "00:00" }, fuseau, prochaine: null, etat: "close" };
  let frequence: Frequence;
  let titre: string | null;
  try {
    frequence = JSON.parse(l.frequence) as Frequence;
    titre = await m.d(l.titre_c, TITRE);
  } catch {
    frequence = { jour: "00:00" };
    titre = null;
  }
  const etat: Etat = titre === null ? "close" : l.etat === "attente" && echue(l, maintenant) ? "close" : (l.etat as Etat);
  // En attente : calculée à la lecture ; acceptée : celle de la routine, tant qu'elle existe et tourne.
  const quand =
    etat === "attente"
      ? prochainInstant(frequence, fuseau, maintenant)
      : etat === "acceptee" && l.routine !== null
        ? (m.sql<{ prochaine: number | null }>("SELECT prochaine FROM routines WHERE id = ?", l.routine)[0]?.prochaine ?? null)
        : null;
  return {
    genre: "routine", id, titre: titre ?? "", agent: l.agent, frequence, fuseau, prochaine: quand === null ? null : new Date(quand).toISOString(), etat,
    ...(l.borne === "jour" || l.borne === "mois" ? { borne: l.borne } : {}),
  };
}

// ---------- Trancher ----------

export type Tranchee = { statut: 200 | 201; etat: Etat; carte: Carte } | { statut: 400 | 404 | 409; erreur: string; champ: string };

/**
 * Accepter (telle quelle, ou avec un autre agent ou une autre fréquence) ou refuser une proposition, en série avec les tâches
 * (instance.ts). La même décision rejouée rend l'état sans rien refaire ; la décision contraire est refusée.
 */
export async function trancher(m: Magasin, id: number, corps: Record<string, unknown>): Promise<Tranchee> {
  if (!ligne(m, id)) return { statut: 404, erreur: "proposition introuvable", champ: "id" };
  const decision = corps.decision;
  if (decision !== "accepter" && decision !== "refuser") return { statut: 400, erreur: "decision invalide", champ: "decision" };
  const maintenant = Date.now();
  echoir(m, maintenant);
  const l = ligne(m, id);
  const rendre = async (statut: 200 | 201) => {
    const carte = await lireCarte(m, id);
    return { statut, etat: (carte as { etat: Etat }).etat, carte };
  };
  if (l.etat === "close") return { statut: 409, erreur: "proposition close", champ: "id" };
  if (l.etat === (decision === "accepter" ? "acceptee" : "refusee")) return rendre(200);
  if (l.etat !== "attente") return { statut: 409, erreur: "déjà tranchée", champ: "decision" };
  if (decision === "refuser") {
    m.sql("UPDATE routines_proposees SET etat = 'refusee', consigne_c = '', tranchee_le = ? WHERE id = ?", maintenant, id);
    m.compter("routines_proposees_refusees");
    return rendre(200);
  }
  let titre: string;
  let consigne: string;
  try {
    titre = await m.d(l.titre_c, TITRE);
    consigne = await m.d(l.consigne_c, CONSIGNE);
  } catch {
    // Illisible : elle se lit close, elle se ferme.
    m.sql("UPDATE routines_proposees SET etat = 'close', consigne_c = '', tranchee_le = ? WHERE id = ?", maintenant, id);
    return { statut: 409, erreur: "proposition close", champ: "id" };
  }
  const agent = corps.agent === undefined ? l.agent : corps.agent;
  const frequence = corps.frequence === undefined ? (JSON.parse(l.frequence) as unknown) : corps.frequence;
  // Une routine faite entre-temps qui fait déjà exactement cela (créée à la main, une autre carte acceptée).
  const f = lireFrequence(frequence, maintenant);
  if (f && Number.isSafeInteger(agent) && (await doublon(m, agent as number, f, consigne))) return { statut: 409, erreur: "routine en double", champ: "routine" };
  const r = await creer(m, { agent, frequence, consigne, titre });
  // Refusée par les contrôles d'une routine : la proposition reste en attente, l'erreur revient à l'écran.
  if (!("routine" in r)) return { statut: r.statut, erreur: r.erreur, champ: r.champ };
  // La carte acceptée montre ce qui tourne : l'agent et la fréquence de la routine créée.
  m.sql(
    "UPDATE routines_proposees SET etat = 'acceptee', routine = ?, agent = ?, frequence = ?, consigne_c = '', tranchee_le = ? WHERE id = ?",
    r.routine.id, r.routine.agent, JSON.stringify(r.routine.frequence), maintenant, id,
  );
  m.compter("routines_proposees_acceptees");
  return rendre(201);
}

// ---------- Effacer, exporter ----------

/**
 * Un agent supprimé (agents.ts, dans sa transaction) : les propositions de sa conversation partent avec elle ; celles d'une
 * autre conversation qui le visent et attendent encore sont closes, leur consigne vidée.
 */
export function oublierAgent(m: Magasin, agent: number): void {
  m.sql("DELETE FROM routines_proposees WHERE conversation = ?", agent);
  m.sql("UPDATE routines_proposees SET etat = 'close', consigne_c = '', tranchee_le = ? WHERE agent = ? AND etat = 'attente'", Date.now(), agent);
}

/** L'export des données : chaque proposition avec son titre, son état et, en attente, sa consigne. */
export async function exporter(m: Magasin) {
  const maintenant = Date.now();
  const l = [];
  for (const x of m.sql<Ligne>("SELECT * FROM routines_proposees ORDER BY id")) {
    const carte = (await lireCarte(m, x.id, maintenant)) as { etat: Etat; titre: string };
    const consigne = carte.etat === "attente" ? await m.d(x.consigne_c, CONSIGNE).catch(() => "") : "";
    l.push({
      id: x.id, conversation: x.conversation, agent: x.agent, titre: carte.titre, etat: carte.etat, frequence: JSON.parse(x.frequence) as Frequence,
      ...(x.borne ? { borne: x.borne } : {}), ...(consigne ? { consigne } : {}), le: new Date(x.cree_le).toISOString(),
      ...(x.tranchee_le ? { tranchee_le: new Date(x.tranchee_le).toISOString() } : {}),
    });
  }
  return l;
}
