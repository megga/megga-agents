// La reprise d'une tâche du clone (lot C du multi-agents ; la même pour le sous-lot 26.6) : une tâche qui s'arrête sur une
// action à valider, ou sur une application à connecter, repart de là où elle s'était arrêtée, sans refaire ses lectures.
//
// Trois déclencheurs, un seul chemin (le troisième, la question à choix du lot G, plus bas). Après un « oui » : quand la dernière proposition de la demande est close (oui, non,
// expirée), et seulement s'il y a eu au moins un oui. Après une connexion : dès que le service attendu est branché, si plus
// aucune proposition de la demande n'attend (sinon, sa dernière décision la reprend et le message dit la connexion). La
// reprise part par l'alarme (le « oui » répond tout de suite), une à la fois, dans la conversation du clone seulement.
//
// Ce qui est figé (etat_c, chiffré) : ce que la demande a lu, sa route maison, les services ouverts, ses tours, sa dépense,
// ses délégations et la demande entière (les contrôles ne lisent que les mots du titulaire : ses mots seuls sont figés à côté
// quand son message portait un texte transmis d'un agent, commun/transmis.ts). Le fil reste dans taches.fil_c :
// une tâche dont le fil n'est pas gardé (un mail Gmail lu, choix de Julien du 22.11.2026 ; un document ou un agent supprimé
// depuis) ne reprend pas. L'un et l'autre ne servent qu'à reprendre : etat_c se vide à la clôture, le fil dès que rien ne
// l'attend plus (choix de Julien du 22.12.2026 ; oublierFil, et purgerFils la nuit). Le modèle ne reçoit qu'un message de
// MEGGA (les numéros de la file, leur issue, les services connectés), jamais un texte du titulaire.
//
// Les bornes : aucun crédit de plus (la demande est payée, ses délégations aussi), les tours et la dépense continués avec au
// moins TOURS_RENDUS tours, REPRISES_MAX reprises par demande, un fil de FIL_MAX signes au plus (une instance a 128 Mo). Une
// reprise en panne n'est jamais rejouée : des actions ont pu partir. Un clone arrêté quand elle doit partir (coupé par MEGGA,
// en pause, en attente d'un abonnement ou de crédits, au plafond du jour) l'abandonne, avant tout appel (choix de Julien du
// 03.12.2026) : il n'en garde rien pour plus tard. Les déclencheurs ne font jamais échouer celui qui les appelle.
//
// La question à choix (lot G, question.ts) : la tâche s'est arrêtée sur l'appel « demander_choix », son fil attend le résultat
// de cet appel et de chaque autre appel du même tour. Chaque question d'une demande a son rang (le nombre de reprises faites
// quand elle est posée) : sa carte et le choix le désignent, une ancienne carte se lit « choisie » avec son choix. Le choix du
// titulaire (choisir) rend la reprise prête ; le message de la reprise porte ces résultats d'outils, puis, écrit par MEGGA,
// l'issue des propositions de la demande et les services connectés entre-temps ; jamais un texte du titulaire ni d'une option.
// Une question ouverte attend son choix, pas les décisions de la file ; un message écrit dans l'app à la place la ferme
// (« remplacee »). Les demandes directes à un agent reprennent aussi (lot G, choix de Julien du 03.12.2026), dans la
// conversation de cet agent.

import type { Message } from "../../commun/modele";
import { arrete } from "./abonnement";
import { agentDeLaTache, repos, tenir } from "./agents";
import { arreteeApres } from "./arret";
import type { Magasin } from "./magasin";
import { type EtatBoucle, type Lu, type ResultatTache, texteDe, TOURS_MAX } from "./moteur";
import type { Carte } from "./outils";
import { QUESTION_MS } from "./question";
import { demandeLibre, LOT_PURGE } from "./purges";
import { etape } from "./trace";
import * as workflows from "./workflows";

export const REPRISES_MAX = 3;
export const TOURS_RENDUS = 2;
/** La taille du fil chiffré au plus, en signes : au-delà, la tâche ne reprend pas. */
export const FIL_MAX = 200_000;
/** Combien de temps une connexion est attendue. */
export const CONNEXION_MS = 24 * 3600 * 1000;

/** Ce que la reprise remet en place. */
export interface EtatFige extends EtatBoucle {
  lu: Lu;
  faites: number;
  demande: string;
  /**
   * Les mots du titulaire, quand son message portait un texte transmis d'un agent (commun/transmis.ts) : les contrôles de la
   * reprise ne lisent qu'eux. Absent : la demande entière.
   */
  mots?: string;
}

/**
 * Ce que la tâche attend : des numéros de la file « À valider », des services à connecter, ceux qui le sont depuis, et la
 * ligne du journal d'un « oui » dont l'envoi attend encore dans sa fenêtre d'annulation (envois, par numéro).
 */
interface Attend {
  items: number[];
  services: string[];
  connectes?: string[];
  envois?: Record<number, number>;
  /**
   * Une question à choix (lot G) : son rang dans la demande, l'appel à qui répondre, les autres appels du tour, le nombre
   * d'options, et le choix fait.
   */
  question?: { rang: number; appel: string; autres: string[]; n: number; choix?: number };
  /** Les choix faits aux questions d'avant de la même demande, par rang : leurs cartes restent lisibles. */
  choisies?: Record<number, number>;
}

type Ligne = { tache: string; attend_c: string; etat_c: string; etat: string; declencheur: string | null; nombre: number; cree_le: number; expire_le: number };

const OUI = new Set(["valide", "valide_lot", "retouche", "incertain"]);
const ISSUES: Record<string, string> = {
  valide: "approved and done",
  valide_lot: "approved and done",
  retouche: "approved with the user's edits, and done",
  incertain: "approved, but not confirmed: it may have been done; do not retry it",
  refuse: "declined by the user, not done",
  expire: "expired, not done",
  en_attente: "still waiting for the user",
};
const PART = "approved, sending (can still be cancelled)";

/** Un service branché et actif. */
const actif = (m: Magasin, service: string) => m.compte("SELECT COUNT(*) AS n FROM serveurs WHERE id = ? AND etat = 'actif'", service) > 0;
const tailleFil = (m: Magasin, tache: string) => m.sql<{ n: number | null }>("SELECT length(fil_c) AS n FROM taches WHERE id = ?", tache)[0]?.n ?? 0;
const marques = (n: number) => Array.from({ length: n }, () => "?").join(", ");
/** Le chiffrement d'une reprise est lié à sa ligne : un état ne se recopie pas sur une autre tâche. */
const ctx = (col: "attend" | "etat", tache: string) => `reprises:${col}:${tache}`;
const lireAttend = async (m: Magasin, l: { tache: string; attend_c: string }) => JSON.parse(await m.d(l.attend_c, ctx("attend", l.tache))) as Attend;
/**
 * Réécrire ce qu'une reprise attend seulement si sa ligne attend encore, telle qu'elle a été lue (`avant`) : le nouveau
 * chiffré, ou null si elle a changé entre-temps.
 */
const ecrireSi = async (m: Magasin, tache: string, a: Attend, avant: string): Promise<string | null> => {
  const chiffre = await m.c(JSON.stringify(a), ctx("attend", tache));
  return m.sql("UPDATE reprises SET attend_c = ? WHERE tache = ? AND etat = 'attend' AND attend_c = ? RETURNING tache", chiffre, tache, avant).length ? chiffre : null;
};
const enAttente = (m: Magasin, items: number[]) =>
  items.length > 0 && m.compte(`SELECT COUNT(*) AS n FROM a_valider WHERE etat = 'en_attente' AND id IN (${marques(items.length)})`, ...items) > 0;

/** Un déclencheur ne fait jamais échouer son appelant (un « oui », une expiration, une connexion, l'alarme) : compté. */
async function sansEchec(m: Magasin, f: () => Promise<void>): Promise<void> {
  try {
    await f();
  } catch (x) {
    m.compter("reprises_pannes");
    console.log(JSON.stringify({ instance: "reprise-declencheur-en-panne", genre: x instanceof Error ? x.name : "inconnue" }));
  }
}

/**
 * Figer une tâche du clone qui s'arrête sur une action à valider (la sienne ou celle d'un agent à qui elle a confié) ou sur
 * une carte « connexion ». Rien si elle a échoué, si elle n'attend rien, si son fil n'est pas gardé ou trop grand, ou si
 * elle a déjà repris REPRISES_MAX fois.
 */
export async function figer(m: Magasin, x: { tache: string; demande: string; mots?: string; r: ResultatTache; faites: number; cartes: Carte[] }): Promise<boolean> {
  let fige = false;
  await sansEchec(m, async () => {
    fige = await figerSeule(m, x);
  });
  // Rien ne la reprendra : son fil n'a plus d'usage.
  if (!fige) oublierFil(m, x.tache);
  return fige;
}

/**
 * Vider le fil d'une tâche que rien n'attend plus : ni reprise ni workflow ouvert, sur elle ou sur sa demande (jugé sur leur
 * état, jamais sur leur âge : un agent en pause peut en tenir plusieurs jours). Sinon, la nuit s'en chargera (purgerFils) ;
 * d'elle aussi, une demande d'avant le schéma 21 (sans trace), dont le fil se lit une dernière fois (noterAnciennes).
 */
export function oublierFil(m: Magasin, tache: string): void {
  m.sql(`UPDATE taches AS t SET fil_c = NULL WHERE t.id = ? AND t.fil_c IS NOT NULL AND t.trace IS NOT NULL AND ${demandeLibre("t.id", false)}`, tache);
}

async function figerSeule(m: Magasin, x: { tache: string; demande: string; mots?: string; r: ResultatTache; faites: number; cartes: Carte[] }): Promise<boolean> {
  const { tache, r } = x;
  // Une demande arrêtée par le titulaire ne reprend jamais (lot G) : arrêtée pendant sa boucle, ou après, avant d'être figée.
  const arreteeIci = () => {
    if (!arreteeApres(m, tache)) return false;
    m.sql("UPDATE reprises SET etat = 'abandonnee', etat_c = '' WHERE tache = ? AND etat IN ('attend', 'prete', 'en_cours')", tache);
    return true;
  };
  if (r.echec || !r.etat || arreteeIci() || r.arretee) return false;
  const items = m.sql<{ id: number; expire_le: number }>(
    "SELECT id, expire_le FROM a_valider WHERE etat = 'en_attente' AND tache IN (SELECT id FROM taches WHERE trace = ? OR id = ?) ORDER BY id",
    tache, tache,
  );
  const services = [...new Set(x.cartes.flatMap((c) => (c.genre === "connexion" ? [c.service] : [])))].filter((s) => !actif(m, s));
  if (!items.length && !services.length && !r.question) return false;
  const avant = m.sql<{ nombre: number }>("SELECT nombre FROM reprises WHERE tache = ?", tache)[0];
  if ((avant?.nombre ?? 0) >= REPRISES_MAX) {
    m.compter("reprises_bornees");
    return false;
  }
  const fil = tailleFil(m, tache);
  if (!fil) {
    m.compter("reprises_sans_fil");
    return false;
  }
  if (fil > FIL_MAX) {
    m.compter("reprises_trop_grandes");
    return false;
  }
  const maintenant = Date.now();
  const expire = Math.max(...items.map((i) => i.expire_le), services.length ? maintenant + CONNEXION_MS : 0, r.question ? maintenant + QUESTION_MS : 0);
  // Les choix des questions d'avant de la demande, gardés : leurs cartes restent « choisies ».
  const prec = avant ? await lireAttend(m, m.sql<Ligne>("SELECT * FROM reprises WHERE tache = ?", tache)[0]).catch(() => null) : null;
  const choisies = { ...prec?.choisies, ...(prec?.question?.choix ? { [prec.question.rang ?? 0]: prec.question.choix } : {}) };
  const attend: Attend = {
    items: items.map((i) => i.id),
    services,
    ...(r.question ? { question: { rang: rangDe(m, tache), appel: r.question.appel, autres: r.question.autres, n: r.question.options.length } } : {}),
    ...(Object.keys(choisies).length ? { choisies } : {}),
  };
  const etat: EtatFige = { ...r.etat, lu: r.lu ?? { aLu: true, aLuTiers: true }, faites: x.faites, demande: x.demande, ...(x.mots === undefined ? {} : { mots: x.mots }) };
  const [attendC, etatC] = [await m.c(JSON.stringify(attend), ctx("attend", tache)), await m.c(JSON.stringify(etat), ctx("etat", tache))];
  // L'arrêt relu après le chiffrement, sans attente jusqu'à l'écriture : arrêtée pendant, elle n'est pas figée.
  if (arreteeIci()) return false;
  m.sql(
    `INSERT INTO reprises (tache, attend_c, etat_c, etat, declencheur, nombre, cree_le, expire_le) VALUES (?, ?, ?, 'attend', NULL, 0, ?, ?)
     ON CONFLICT(tache) DO UPDATE SET attend_c = excluded.attend_c, etat_c = excluded.etat_c, etat = 'attend', declencheur = NULL, expire_le = excluded.expire_le`,
    tache, attendC, etatC, maintenant, expire,
  );
  m.compter("reprises_figees");
  if (r.question) m.compter("questions_ouvertes");
  return true;
}

/**
 * Le rang de la question qu'une demande pose maintenant : le nombre de ses reprises faites, la reprise en cours comprise. Le
 * même pour sa carte (avant que la reprise ne soit comptée faite) et pour figer (après).
 */
export function rangDe(m: Magasin, tache: string): number {
  const l = m.sql<{ nombre: number; etat: string }>("SELECT nombre, etat FROM reprises WHERE tache = ?", tache)[0];
  return l ? l.nombre + (l.etat === "en_cours" ? 1 : 0) : 0;
}

/** La tâche de départ d'une tâche (la sienne pour le clone ; celle qui a confié, pour un agent). */
const racine = (m: Magasin, tache: string) => m.sql<{ r: string }>("SELECT COALESCE(trace, id) AS r FROM taches WHERE id = ?", tache)[0]?.r ?? null;

/** Une proposition de cette tâche a reçu un nouveau délai (photos-envoi.ts, arreter) : la demande qui l'attend l'a aussi. */
export const prolonger = (m: Magasin, tache: string, jusque: number): void =>
  void m.sql("UPDATE reprises SET expire_le = MAX(expire_le, ?) WHERE tache = ? AND etat = 'attend'", jusque, racine(m, tache));

/** Prête : planifiée tout de suite, une seule fois (seule une ligne qui attend le devient). */
async function prete(m: Magasin, tache: string, declencheur: "validation" | "connexion" | "question"): Promise<void> {
  // Son échéance repoussée : celle de la dernière proposition, qui vient peut-être de passer, ne vaut plus.
  m.sql(
    "UPDATE reprises SET etat = 'prete', declencheur = ?, expire_le = MAX(expire_le, ?) WHERE tache = ? AND etat = 'attend'",
    declencheur, Date.now() + CONNEXION_MS, tache,
  );
  await m.planifier("reprise", Date.now(), { tache });
  m.compter(`reprises_${declencheur}`);
}

/**
 * Après un retour à un instant donné (plan 29, lot S9) : chaque reprise qui attend, est prête ou tournait dans l'état rendu,
 * abandonnée. Rend leur nombre. Leurs fils se vident la nuit (purgerFils) : les workflows ne sont clos qu'ensuite.
 */
export function abandonnerPourRestauration(m: Magasin): number {
  const n = m.sql("UPDATE reprises SET etat = 'abandonnee', etat_c = '' WHERE etat IN ('attend', 'prete', 'en_cours') RETURNING tache").length;
  if (n) m.compter("reprises_abandonnees_restauration", n);
  return n;
}

export function abandonner(m: Magasin, tache: string, raison: string): void {
  m.sql("UPDATE reprises SET etat = 'abandonnee', etat_c = '' WHERE tache = ?", tache);
  oublierFil(m, tache);
  m.compter(`reprises_abandonnees_${raison}`);
}

/**
 * Une demande arrêtée pendant qu'elle se termine (lot G) : sa reprise déjà figée, qui attend ou est prête, est abandonnée ;
 * jamais celle qui tourne. Vrai si c'en était une.
 */
export function abandonnerFigee(m: Magasin, tache: string): boolean {
  if (!m.sql("UPDATE reprises SET etat = 'abandonnee', etat_c = '' WHERE tache = ? AND etat IN ('attend', 'prete') RETURNING tache", tache).length) return false;
  oublierFil(m, tache);
  m.compter("reprises_abandonnees_arret");
  return true;
}

/** Abandonner seulement une reprise qui attend encore : un choix accepté entre-temps (prête) n'est jamais jeté. */
function abandonnerSiAttend(m: Magasin, tache: string, raison: string): boolean {
  if (!m.sql("UPDATE reprises SET etat = 'abandonnee', etat_c = '' WHERE tache = ? AND etat = 'attend' RETURNING tache", tache).length) return false;
  oublierFil(m, tache);
  m.compter(`reprises_abandonnees_${raison}`);
  return true;
}

/**
 * Une proposition vient d'être close (oui, non, expirée) : la demande reprend quand sa dernière proposition l'est, s'il y a eu
 * au moins un oui, ou une connexion attendue faite entre-temps. Rejouable : une reprise déjà prête ne l'est pas deux fois
 * (double « oui », validation en lot). `envoi` : un « oui » dont le mail attend dans sa fenêtre d'annulation.
 */
export async function apresDecision(m: Magasin, tache: string, envoi?: { item: number; episode: number }): Promise<void> {
  // Un workflow en pause sur cette proposition (workflows.ts) : prêt, repris par l'alarme, après le départ du mail de ce « oui »
  // s'il attend dans sa fenêtre. Il ne fait jamais échouer la suite.
  await workflows.apresDecision(m, tache, envoi);
  return sansEchec(m, async () => {
    const r = racine(m, tache);
    if (!r) return;
    // Chaque écriture relue sur la ligne lue (comme apresConnexion) : un choix (lot G) ou une connexion notés pendant le
    // déchiffrement ne sont jamais écrasés ; la ligne réécrite est relue, et ce qui a changé décide.
    for (let essai = 0; essai < 3; essai++) {
      const ligne = m.sql<Ligne>("SELECT * FROM reprises WHERE tache = ? AND etat = 'attend'", r)[0];
      if (!ligne) return;
      let attend = await lireAttend(m, ligne);
      let courant = ligne.attend_c;
      if (envoi && attend.items.includes(envoi.item) && attend.envois?.[envoi.item] !== envoi.episode) {
        attend = { ...attend, envois: { ...attend.envois, [envoi.item]: envoi.episode } };
        const c = await ecrireSi(m, r, attend, courant);
        if (!c) continue;
        courant = c;
      }
      // Une question ouverte (lot G) : la demande attend le choix du titulaire, pas les décisions de la file.
      if (attend.question) return;
      if (!attend.items.length || enAttente(m, attend.items)) return;
      const etats = m.sql<{ etat: string }>(`SELECT etat FROM a_valider WHERE id IN (${marques(attend.items.length)})`, ...attend.items).map((x) => x.etat);
      if (etats.some((e) => OUI.has(e))) return prete(m, r, "validation");
      // Que des « non » ou des expirations : une connexion faite entre-temps la reprend ; une connexion encore attendue la garde.
      if (attend.connectes?.length) return prete(m, r, "connexion");
      if (attend.services.length) {
        if (!(await ecrireSi(m, r, { ...attend, items: [] }, courant))) continue;
        return;
      }
      abandonnerSiAttend(m, r, "non");
      return;
    }
  });
}

/**
 * Une application vient d'être branchée : les demandes qui l'attendaient reprennent, sauf celles dont une proposition attend
 * encore le titulaire (la connexion est notée ; sa dernière décision les reprendra, et le message la dira).
 */
export function apresConnexion(m: Magasin): Promise<void> {
  return sansEchec(m, async () => {
    for (const ligne of m.sql<Ligne>("SELECT * FROM reprises WHERE etat = 'attend' AND expire_le > ?", Date.now())) {
      const attend = await lireAttend(m, ligne);
      const connectes = attend.services.filter((s) => actif(m, s));
      if (!connectes.length) continue;
      // Relue après le déchiffrement : un choix (lot G) pris entre-temps n'est pas réécrit.
      const chiffre = await m.c(JSON.stringify({ ...attend, connectes: [...new Set([...(attend.connectes ?? []), ...connectes])] }), ctx("attend", ligne.tache));
      if (!m.sql("UPDATE reprises SET attend_c = ? WHERE tache = ? AND etat = 'attend' AND attend_c = ? RETURNING tache", chiffre, ligne.tache, ligne.attend_c).length) continue;
      // Une question ouverte (lot G) : seul le choix la reprend ; la connexion est notée, son message la dira.
      if (attend.question) continue;
      if (enAttente(m, attend.items)) continue;
      await prete(m, ligne.tache, "connexion");
    }
  });
}

/**
 * Le seul message neuf de la reprise, écrit par MEGGA : des numéros, des issues, des identifiants de services. Après une
 * question (lot G) : les résultats d'outils que le fil attend, le choix (un numéro) et, pour chaque autre appel du tour, qu'il
 * n'est pas fait ; aucun texte du titulaire ni d'une option.
 */
function messageDe(m: Magasin, attend: Attend): Message {
  if (attend.question?.choix) {
    // L'issue des propositions décidées et les connexions faites pendant que la question attendait : dites comme après un « Oui ».
    const connectes = [...new Set([...(attend.connectes ?? []), ...attend.services.filter((s) => actif(m, s))])];
    const issues = attend.items.length || connectes.length ? texteDe(textesMegga(m, { ...attend, connectes })).blocs : [];
    return {
      role: "titulaire",
      blocs: [
        { type: "resultat", id: attend.question.appel, contenu: JSON.stringify({ choice: attend.question.choix }) },
        ...attend.question.autres.map((id) => ({ type: "resultat" as const, id, contenu: "Not done: you asked the user first.", erreur: true })),
        ...issues,
      ],
    };
  }
  return texteDe(textesMegga(m, attend));
}

/** Le texte de MEGGA : l'issue de chaque proposition de la demande, les services connectés, et la consigne de reprendre. */
function textesMegga(m: Magasin, attend: Attend): string {
  const parts = ["MEGGA:"];
  if (attend.items.length) {
    const etats = new Map(m.sql<{ id: number; etat: string }>(`SELECT id, etat FROM a_valider WHERE id IN (${marques(attend.items.length)})`, ...attend.items).map((x) => [x.id, x.etat]));
    // Un « oui » dont le mail attend encore dans sa fenêtre d'annulation : le titulaire peut encore l'annuler.
    const part = (i: number) => {
      const episode = attend.envois?.[i];
      return episode !== undefined && m.compte("SELECT COUNT(*) AS n FROM sorties WHERE episode = ? AND etat = 'en_attente'", episode) > 0;
    };
    const issue = (i: number) => {
      const e = etats.get(i) ?? "expire";
      return OUI.has(e) && e !== "incertain" && part(i) ? PART : (ISSUES[e] ?? ISSUES.expire);
    };
    parts.push(`the user decided on the actions of this request waiting in their approval queue. ${attend.items.map((i) => `Item ${i}: ${issue(i)}.`).join(" ")}`);
  }
  if (attend.connectes?.length) parts.push(`The user has now connected: ${attend.connectes.join(", ")}.`);
  parts.push("Continue the request from there with what you already have: do not redo what is done, do not read again what you already read, and do not ask again for what was declined.");
  return parts.join(" ");
}

/** Pourquoi le clone ne travaille pas maintenant : coupé par MEGGA, en pause, en attente (abonnement, crédits), le plafond du jour. */
export function arret(m: Magasin): string | null {
  if (m.reglage("coupe_megga") === "1") return "coupure";
  if (m.reglage("pause") === "1") return "pause";
  if (arrete(m)) return "attente";
  if (m.depenseDuJour().atteint) return "jour";
  return null;
}

/**
 * Prendre une reprise prête : null si elle n'existe plus, a expiré, n'a plus son fil, ou si le clone est arrêté (abandonnée,
 * avant tout appel), ou si une pause tombée pendant sa lecture la tient (agents.ts, tenir ; `fin` : celle de sa tenue, si elle a
 * été tenue puis relâchée). Sinon, marquée en cours avant tout appel de modèle (une panne ne la rejoue jamais), l'état à
 * remettre en place et le message de MEGGA.
 */
export async function preparer(m: Magasin, tache: string, fin?: number): Promise<{ etat: EtatFige; message: Message } | null> {
  const ligne = m.sql<Ligne>("SELECT * FROM reprises WHERE tache = ?", tache)[0];
  if (!ligne || ligne.etat !== "prete") return null;
  const maintenant = Date.now();
  const agent = agentDeLaTache(m, tache);
  // Relâchée, son agent remis au repos, et la fin de sa tenue passée : échue aussi.
  if (ligne.expire_le <= maintenant || (fin !== undefined && fin <= maintenant && repos(m, agent))) {
    abandonner(m, tache, "expiree");
    return null;
  }
  const pourquoi = arret(m);
  if (pourquoi) {
    abandonner(m, tache, pourquoi);
    return null;
  }
  const fil = tailleFil(m, tache);
  if (!fil || fil > FIL_MAX) {
    abandonner(m, tache, fil ? "trop_grande" : "sans_fil");
    return null;
  }
  const etat = JSON.parse(await m.d(ligne.etat_c, ctx("etat", tache))) as EtatFige;
  const attend = await lireAttend(m, ligne);
  // Son agent, ou le clone, mis en pause pendant le déchiffrement : tenue, comme un workflow (workflows.ts, reprendre).
  if (await tenir(m, "reprise", { tache, fin }, agent)) return null;
  // Relue après le déchiffrement : abandonnée entre-temps (un arrêt, une expiration), elle ne part pas.
  if (!m.sql("UPDATE reprises SET etat = 'en_cours' WHERE tache = ? AND etat = 'prete' RETURNING tache", tache).length) return null;
  // Prise : une pause l'arrête désormais (instance.ts, arreterParPause).
  delete m.enCours?.preparation;
  // Le clone arrêté pendant le déchiffrement, et rien ne la tient : abandonnée. La boucle ne relit pas la pause du clone.
  const depuis = arret(m);
  if (depuis) {
    abandonner(m, tache, depuis);
    return null;
  }
  etape(m, { trace: tache, tache, agent, genre: "reprise", nom: ligne.declencheur ?? undefined });
  return { etat: { ...etat, tours: Math.max(0, Math.min(etat.tours, TOURS_MAX - TOURS_RENDUS)) }, message: messageDe(m, attend) };
}

/** Une reprise faite. Le fil reste : la demande peut se figer de nouveau, juste après (figer, qui le vide sinon). */
export function finir(m: Magasin, tache: string): void {
  m.sql("UPDATE reprises SET etat = 'faite', nombre = nombre + 1, etat_c = '' WHERE tache = ?", tache);
  m.compter("reprises_faites");
}

/**
 * La question à choix (lot G) peut-elle être posée ? Une demande neuve, oui ; une reprise, si celle-ci n'est pas la dernière
 * que la demande peut faire (REPRISES_MAX, partagé entre les trois déclencheurs).
 */
export function choixPermis(m: Magasin, tache: string, reprise: boolean): boolean {
  const n = m.sql<{ nombre: number }>("SELECT nombre FROM reprises WHERE tache = ?", tache)[0]?.nombre ?? 0;
  return n + (reprise ? 1 : 0) < REPRISES_MAX;
}

/**
 * Le titulaire choisit une option de la question de ce rang : la reprise est prête (une seule fois), sinon pourquoi pas. Une
 * question d'avant (un autre rang) est close.
 */
export async function choisir(m: Magasin, tache: string, rang: number, option: number): Promise<{ ok: true } | { statut: 400 | 404 | 409; erreur: string }> {
  const ligne = m.sql<Ligne>("SELECT * FROM reprises WHERE tache = ?", tache)[0];
  if (!ligne) return { statut: 404, erreur: "question introuvable" };
  const attend = await lireAttend(m, ligne).catch(() => null);
  if (!attend?.question && !attend?.choisies) return { statut: 404, erreur: "question introuvable" };
  if (!attend.question || (attend.question.rang ?? 0) !== rang || ligne.etat !== "attend" || attend.question.choix) return { statut: 409, erreur: "question close" };
  if (!Number.isInteger(option) || option < 1 || option > attend.question.n) return { statut: 400, erreur: "option invalide" };
  if (ligne.expire_le <= Date.now()) {
    abandonner(m, tache, "expiree");
    return { statut: 409, erreur: "question close" };
  }
  // Un clone arrêté (coupé, en pause, en attente, au plafond du jour) : le choix est refusé, la question reste ouverte jusqu'à
  // son échéance (choix de Julien du 03.12.2026) ; prise maintenant, la reprise serait abandonnée et le choix perdu.
  const pourquoi = arret(m);
  if (pourquoi) return { statut: 409, erreur: `clone arrêté : ${pourquoi}` };
  const chiffre = await m.c(JSON.stringify({ ...attend, question: { ...attend.question, choix: option } }), ctx("attend", tache));
  // Relu après le chiffrement, sans attente jusqu'à l'écriture : deux choix simultanés n'en font qu'un, et une ligne réécrite
  // entre-temps (une autre question, une connexion notée) n'est pas écrasée.
  if (!m.sql("UPDATE reprises SET attend_c = ? WHERE tache = ? AND etat = 'attend' AND attend_c = ? RETURNING tache", chiffre, tache, ligne.attend_c).length)
    return { statut: 409, erreur: "question close" };
  await prete(m, tache, "question");
  m.compter("questions_choisies");
  return { ok: true };
}

/**
 * L'état d'une question gardée dans la conversation (lectures.ts), par son rang : elle attend, elle est choisie (et laquelle),
 * ou close (une question qui n'a pas pu être figée, échue, remplacée).
 */
export async function etatQuestion(m: Magasin, tache: string, rang: number): Promise<{ etat: "attend" | "choisie" | "close"; choisie?: number }> {
  const ligne = m.sql<Ligne>("SELECT * FROM reprises WHERE tache = ?", tache)[0];
  const attend = ligne ? await lireAttend(m, ligne).catch(() => null) : null;
  if (!ligne || !attend) return { etat: "close" };
  const ici = !!attend.question && (attend.question.rang ?? 0) === rang;
  const choisie = ici ? attend.question?.choix : attend.choisies?.[rang];
  // Le choix de la question ouverte, jamais parti : sa reprise abandonnée ensuite (une pause, FIL_MAX, un arrêt) la clôt.
  if (choisie && !(ici && ligne.etat === "abandonnee")) return { etat: "choisie", choisie };
  if (!ici) return { etat: "close" };
  return { etat: ligne.etat === "attend" && ligne.expire_le > Date.now() ? "attend" : "close" };
}

/**
 * Un message écrit au lieu d'un choix (lot G) : les questions encore ouvertes de cette conversation (1, le clone ; un autre,
 * l'agent) sont closes, « remplacee » ; la demande neuve part avec le fil récent, qui montre la question.
 */
export async function fermerQuestions(m: Magasin, agent: number): Promise<void> {
  fermerLues(m, await questionsOuvertes(m, agent));
}

/**
 * Les demandes de cet agent dont la reprise attend la réponse à une question, lues sans rien fermer : une demande d'un agent
 * les ferme juste avant sa boucle (agents.ts, demander ; refusée avant, sa question reste ouverte ; refusée par la boucle, pour la
 * limite du jour, la jauge du mois vide ou la coupure par MEGGA, sa question est fermée quand même).
 */
export async function questionsOuvertes(m: Magasin, agent: number): Promise<string[]> {
  const taches: string[] = [];
  await sansEchec(m, async () => {
    const lignes = m.sql<Ligne>(
      `SELECT r.* FROM reprises r JOIN taches t ON t.id = r.tache WHERE r.etat = 'attend' AND ${agent === 1 ? "(t.agent IS NULL OR t.agent = 1)" : "t.agent = ?"}`,
      ...(agent === 1 ? [] : [agent]),
    );
    for (const l of lignes) if ((await lireAttend(m, l).catch(() => null))?.question) taches.push(l.tache);
  });
  return taches;
}

/** Fermer les questions lues (questionsOuvertes), relu sur la ligne qui attend encore : un choix accepté entre-temps n'est pas jeté. */
export function fermerLues(m: Magasin, taches: readonly string[]): void {
  for (const t of taches) abandonnerSiAttend(m, t, "remplacee");
}

/** Pour l'export du titulaire : ses reprises, sans leur état ni leur fil. */
export function exporter(m: Magasin) {
  return m
    .sql<Ligne>("SELECT tache, etat, declencheur, nombre, cree_le, expire_le FROM reprises ORDER BY cree_le")
    .map((x) => ({ tache: x.tache, etat: x.etat, declencheur: x.declencheur, nombre: x.nombre, cree: new Date(x.cree_le).toISOString(), expire: new Date(x.expire_le).toISOString() }));
}

/**
 * L'alarme d'un clone arrêté (coupé par MEGGA, en attente) : ses reprises dues sont abandonnées, jamais repoussées avec les
 * autres échéances (choix de Julien du 03.12.2026).
 */
export function abandonnerDues(m: Magasin, raison: string, maintenant = Date.now()): void {
  for (const e of m.sql<{ id: number; donnees: string }>("SELECT id, donnees FROM echeances WHERE genre = 'reprise' AND quand <= ?", maintenant)) {
    m.sql("DELETE FROM echeances WHERE id = ?", e.id);
    const tache = (JSON.parse(e.donnees) as { tache?: unknown }).tache;
    if (typeof tache === "string") abandonner(m, tache, raison);
  }
  // Les reprises des workflows (workflows.ts) : abandonnées de même.
  workflows.abandonnerDues(m, raison, maintenant);
}

/**
 * La nuit (mesures.nuit), dans la file : une reprise échue est abandonnée ; une reprise « en cours » que rien ne fait tourner est
 * morte avec l'instance qui la menait, abandonnée et vidée (son fil se vide ensuite, purgerFils) ; celles closes depuis 30 jours
 * sont effacées ; l'état figé de celles closes avant le 22.12.2026 se vide. Une panne ici n'empêche pas la purge des workflows.
 */
export function purger(m: Magasin, maintenant = Date.now()): void {
  try {
    m.sql("UPDATE reprises SET etat = 'abandonnee' WHERE etat IN ('attend', 'prete') AND expire_le <= ?", maintenant);
    const mortes = m.sql("UPDATE reprises SET etat = 'abandonnee' WHERE etat = 'en_cours' AND tache IS NOT ? RETURNING tache", m.enCours?.tache ?? null).length;
    if (mortes) m.compter("reprises_abandonnees_mortes", mortes);
    m.sql("DELETE FROM reprises WHERE etat IN ('faite', 'abandonnee') AND expire_le < ?", maintenant - 30 * 86_400_000);
    m.sql("UPDATE reprises SET etat_c = '' WHERE etat IN ('faite', 'abandonnee') AND etat_c <> ''");
  } finally {
    workflows.purger(m, maintenant);
  }
}

/** La tâche de l'agent d'accueil encore ouvert (instance.ts, tourAccueil), tant que la conversation garde ses échanges ; sinon null. */
function accueilOuvert(m: Magasin): string | null {
  const id = m.reglage("tache_accueil");
  if (!id || m.reglage("accueil_termine") === "1" || m.reglage("construction")) return null;
  return m.sql("SELECT 1 FROM echanges WHERE tache = ? LIMIT 1", id).length ? id : null;
}

/**
 * La nuit (mesures.nuit), en filet : le fil de chaque tâche que rien n'attend plus se vide, celles d'avant le 22.12.2026
 * comprises, par lots relancés jusqu'au bout (la page Confidentialité le promet). Celui de l'accueil ouvert reste, comme celui
 * d'une reprise ou d'un workflow ouvert, si vieux soit-il. Par l'index partiel taches_fil. Rend leur nombre.
 */
export async function purgerFils(m: Magasin): Promise<number> {
  // Un fil illisible ou une panne ici : rien n'est vidé cette nuit, la garantie passe avant.
  await noterAnciennes(m);
  const accueil = accueilOuvert(m);
  let n = 0;
  for (;;) {
    const k = m.sql(
      `UPDATE taches SET fil_c = NULL WHERE id IN (
         SELECT t.id FROM taches t WHERE t.fil_c IS NOT NULL AND t.id IS NOT ? AND t.id IS NOT ? AND ${demandeLibre("t.id", false)} ORDER BY t.id LIMIT ?) RETURNING id`,
      accueil, m.enCours?.tache ?? null, LOT_PURGE,
    ).length;
    n += k;
    if (k < LOT_PURGE) break;
  }
  if (n) m.compter("purges_fils", n);
  return n;
}

/** Un fil qui porte un appel « confier » à cet agent (le format de la passerelle : on y cherche l'appel seul). */
function confieA(fil: unknown, agent: number): boolean {
  if (Array.isArray(fil)) return fil.some((x) => confieA(x, agent));
  if (!fil || typeof fil !== "object") return false;
  const o = fil as Record<string, unknown>;
  const entree = (o.entree ?? o.input) as Record<string, unknown> | undefined;
  if ((o.nom === "confier" || o.name === "confier") && entree && Number(entree.agent) === agent) return true;
  return Object.values(o).some((v) => confieA(v, agent));
}

/**
 * Le déploiement du lot B (la délégation), le 03.12.2026 à 11 h 39 UTC : une demande du clone née avant n'a jamais confié
 * à un agent, son fil n'a pas à être lu.
 */
export const LOT_B_LE = Date.UTC(2026, 11, 3, 11, 39);
/** Les demandes d'avant le schéma 21 lues au plus à une suppression d'agent, les plus récentes d'abord. */
export const ANCIENNES_MAX = 500;

/**
 * Les demandes du clone d'avant le schéma 21 (sans trace), nées après le lot B, qui ont confié à cet agent : rien ne les
 * relie à sa tâche, sauf l'appel « confier » dans leur fil, lu ici un par un. À appeler avant la transaction de
 * agents.supprimer (le déchiffrement est asynchrone). Un fil illisible est vidé aussi, par prudence.
 */
export async function anciennesDemandes(m: Magasin, agent: number): Promise<string[]> {
  return (await confiees(m, [agent])).map((x) => x.id);
}

/** Les demandes d'avant le schéma 21 qui ont confié à ces agents, chacune avec ceux qu'elle nomme (tous, pour un fil illisible). */
async function confiees(m: Magasin, agents: number[]): Promise<{ id: string; agents: number[] }[]> {
  const anciens = agents.filter((a) => m.compte("SELECT COUNT(*) AS n FROM taches WHERE agent = ? AND trace IS NULL", a));
  if (!anciens.length) return [];
  const l: { id: string; agents: number[] }[] = [];
  const candidates = m.sql<{ id: string }>(
    "SELECT id FROM taches WHERE agent IS NULL AND trace IS NULL AND fil_c IS NOT NULL AND cree_le >= ? ORDER BY cree_le DESC LIMIT ?",
    LOT_B_LE, ANCIENNES_MAX,
  );
  for (const { id } of candidates) {
    const chiffre = m.sql<{ fil_c: string | null }>("SELECT fil_c FROM taches WHERE id = ?", id)[0]?.fil_c;
    if (!chiffre) continue;
    let fil: string;
    try {
      fil = await m.d(chiffre, `taches:${id}`);
    } catch {
      l.push({ id, agents: anciens });
      continue;
    }
    // Sans le nom de l'outil, aucun appel à lire.
    if (!fil.includes('"confier"')) continue;
    try {
      const lu: unknown = JSON.parse(fil);
      const siens = anciens.filter((a) => confieA(lu, a));
      if (siens.length) l.push({ id, agents: siens });
    } catch {
      l.push({ id, agents: anciens });
    }
  }
  return l;
}

/**
 * Avant de vider leur fil (purgerFils) : ce que ces anciennes demandes ont confié, et à quel agent, noté dans documents_lus
 * sous un numéro qu'aucun document ne porte (l'agent, en négatif). La suppression de cet agent retire alors encore leurs
 * échanges de la recherche (documents.effacerAgent, conversations.oublierLecteurs), sans relire un fil qui n'est plus là.
 */
async function noterAnciennes(m: Magasin): Promise<void> {
  const agents = m.sql<{ id: number }>("SELECT id FROM agents WHERE id <> 1").map((a) => a.id);
  for (const x of await confiees(m, agents))
    for (const a of x.agents) m.sql("INSERT OR IGNORE INTO documents_lus (tache, document, agent) VALUES (?, ?, ?)", x.id, -a, a);
}

/**
 * Supprimer un agent (agents.supprimer, dans sa transaction) : ses reprises et ses étapes, et, pour chaque demande du clone
 * qui l'a fait travailler (par la trace, ou `anciennes` : celles d'avant le schéma 21), le fil (il contient sa réponse), la
 * reprise et les étapes.
 */
export function effacerAgent(m: Magasin, agent: number, anciennes: string[] = []): void {
  const racines = "SELECT trace FROM taches WHERE agent = ? AND trace IS NOT NULL AND trace <> id";
  m.sql(`UPDATE taches SET fil_c = NULL WHERE id IN (${racines})`, agent);
  m.sql(`DELETE FROM echeances WHERE genre = 'reprise' AND json_extract(donnees, '$.tache') IN (${racines} UNION SELECT id FROM taches WHERE agent = ?)`, agent, agent);
  m.sql(`DELETE FROM reprises WHERE tache IN (${racines}) OR tache IN (SELECT id FROM taches WHERE agent = ?)`, agent, agent);
  m.sql(`DELETE FROM etapes WHERE agent = ? OR trace IN (${racines})`, agent, agent);
  for (const id of anciennes) {
    m.sql("UPDATE taches SET fil_c = NULL WHERE id = ?", id);
    m.sql("DELETE FROM echeances WHERE genre = 'reprise' AND json_extract(donnees, '$.tache') = ?", id);
    m.sql("DELETE FROM reprises WHERE tache = ?", id);
  }
}
