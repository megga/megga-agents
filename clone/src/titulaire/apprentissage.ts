// Le mode Learning (docs/clone-agent/20-learning.md) : le titulaire l'allume quand il veut, et son clone apprend de lui en
// direct, par trois canaux qu'il choisit : les séances de questions, ses comptes lus au fil de l'eau, et les signaux de son
// écran (sur ordinateur et téléphone, avec son accord exprès). Le learning score dit où en est la ressemblance.
//
// Rien ici n'appelle de modèle : les réponses aux séances sont écrites telles que le titulaire les a dites, les signaux de
// l'écran sont des nombres et des noms d'applications, sans contenu. Tout tient dans les tables du modèle de soi et dans les
// réglages : aucune migration.

import { contientA } from "../../passerelle/src/classes";
import { type Acquis, calculer, type Dimension, DIMENSIONS, type Score } from "../../commun/apprentissage";
import { prochainHoraire } from "./echeances";
import type { Magasin } from "./magasin";
import { contientSecret } from "./secrets";
import { oublierVecteurs } from "./sens";

export type Canal = "seances" | "comptes" | "ecran";
export const CANAUX: readonly Canal[] = ["seances", "comptes", "ecran"];

interface EtatGarde {
  actif: boolean;
  canaux: Record<Canal, boolean>;
  /** L'accord exprès pour l'observation de l'écran (ms), retiré avec le canal. */
  accord_ecran?: number;
  /** La première activation, et la dernière (ms). */
  premiere?: number;
  active_le?: number;
  /** Les jours d'apprentissage : le nombre, et le dernier (AAAA-MM-JJ, dans le fuseau du titulaire). */
  jours: number;
  dernier_jour?: string;
  /** Le dernier apprentissage en mode Learning (ms). */
  dernier?: number;
  /** Les questions des séances déjà répondues, et celles passées (remises en fin de file). */
  repondues: string[];
  passees: string[];
  /** Le dernier passage des comptes en direct (ms). */
  direct?: number;
}

const DEFAUT: EtatGarde = { actif: false, canaux: { seances: true, comptes: true, ecran: false }, jours: 0, repondues: [], passees: [] };

function lire(m: Magasin): EtatGarde {
  const brut = m.reglage("apprentissage");
  return brut ? { ...DEFAUT, ...(JSON.parse(brut) as Partial<EtatGarde>) } : { ...DEFAUT, canaux: { ...DEFAUT.canaux }, repondues: [], passees: [] };
}

function garder(m: Magasin, e: EtatGarde): void {
  m.poser("apprentissage", JSON.stringify(e));
}

const JOUR_MS = 86_400_000;

/** Le jour (AAAA-MM-JJ) dans le fuseau du titulaire. */
function jourDe(m: Magasin, t: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: m.config().fuseau, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(t));
}

// ---------- La banque des séances ----------

/** Où va une réponse : un exemple d'écriture, une décision, un fait, une habitude. */
type Stockage = { genre: "exemple"; contexte: string } | { genre: "decision"; domaine: string } | { genre: "fait"; attribut: string } | { genre: "habitude"; attribut: string };

export interface Question {
  id: string;
  dimension: Exclude<Dimension, "fidelite">;
  texte: string;
  stockage: Stockage;
}

const ex = (contexte: string): Stockage => ({ genre: "exemple", contexte });
const de = (domaine: string): Stockage => ({ genre: "decision", domaine });
const fa = (attribut: string): Stockage => ({ genre: "fait", attribut });
const ha = (attribut: string): Stockage => ({ genre: "habitude", attribut });

/**
 * Quarante questions, dix par dimension : courtes, sans sujet sensible (santé, finances, opinions), et telles qu'une réponse
 * suffit à apprendre quelque chose de vrai. À enrichir après les premiers titulaires (docs/clone-agent/20, « Ce qui reste »).
 */
export const BANQUE: Question[] = [
  { id: "e1", dimension: "ecriture", stockage: ex("mail:pro"), texte: "Un client vous demande un devis pour la semaine prochaine. Écrivez votre réponse comme vous l'enverriez." },
  { id: "e2", dimension: "ecriture", stockage: ex("mail:proche"), texte: "Un ami vous propose un dîner samedi, mais vous n'êtes pas libre. Répondez-lui comme d'habitude." },
  { id: "e3", dimension: "ecriture", stockage: ex("mail:pro"), texte: "Quelqu'un ne vous a pas répondu depuis une semaine. Écrivez votre relance." },
  { id: "e4", dimension: "ecriture", stockage: ex("mail:pro"), texte: "On vous demande un rendez-vous et vous proposez deux créneaux. Écrivez le message." },
  { id: "e5", dimension: "ecriture", stockage: ex("mail:proche"), texte: "Un proche vous souhaite votre anniversaire. Remerciez-le." },
  { id: "e6", dimension: "ecriture", stockage: ex("mail:pro"), texte: "Une entreprise vous démarche pour vous vendre un service. Écrivez votre refus." },
  { id: "e7", dimension: "ecriture", stockage: ex("mail:pro"), texte: "Vous avez pris du retard sur une réponse promise. Écrivez le mot d'excuse." },
  { id: "e8", dimension: "ecriture", stockage: ex("mail:proche"), texte: "Vous serez en retard de vingt minutes à un rendez-vous avec un proche. Écrivez le message." },
  { id: "e9", dimension: "ecriture", stockage: ex("mail:pro"), texte: "Écrivez la fin d'un de vos mails professionnels : la formule et la signature." },
  { id: "e10", dimension: "ecriture", stockage: fa("expressions"), texte: "Quelles expressions ou quels mots revenez-vous souvent à écrire ou à dire ?" },
  { id: "d1", dimension: "decisions", stockage: de("mails"), texte: "Une lettre d'information que vous ne lisez jamais arrive. Qu'en faites-vous ?" },
  { id: "d2", dimension: "decisions", stockage: de("agenda"), texte: "On vous propose une réunion sur un créneau déjà pris. Que faites-vous ?" },
  { id: "d3", dimension: "decisions", stockage: de("mails"), texte: "Un inconnu vous écrit pour une prise de contact professionnelle. Que faites-vous ?" },
  { id: "d4", dimension: "decisions", stockage: de("administratif"), texte: "Une facture arrive. Que faites-vous en premier ?" },
  { id: "d5", dimension: "decisions", stockage: de("agenda"), texte: "On vous demande un rendez-vous le vendredi en fin de journée. Acceptez-vous, et pourquoi ?" },
  { id: "d6", dimension: "decisions", stockage: de("mails"), texte: "Un mail urgent arrive pendant vos congés. Que doit-il se passer ?" },
  { id: "d7", dimension: "decisions", stockage: de("mails"), texte: "Vous êtes en copie d'un long échange qui ne vous concerne pas. Que faites-vous ?" },
  { id: "d8", dimension: "decisions", stockage: de("administratif"), texte: "Un abonnement arrive à échéance. Comment décidez-vous de le garder ou non ?" },
  { id: "d9", dimension: "decisions", stockage: de("agenda"), texte: "Deux rendez-vous importants tombent en même temps. Lequel gardez-vous, en général ?" },
  { id: "d10", dimension: "decisions", stockage: de("mails"), texte: "Un collègue vous demande de l'aide alors que vous êtes débordé. Que lui répondez-vous ?" },
  { id: "c1", dimension: "connaissances", stockage: fa("métier"), texte: "Quel est votre métier, et pour qui travaillez-vous ?" },
  { id: "c2", dimension: "connaissances", stockage: fa("langues"), texte: "Quelles langues parlez-vous, et dans laquelle écrivez-vous le plus ?" },
  { id: "c3", dimension: "connaissances", stockage: fa("ville"), texte: "Dans quelle ville vivez-vous, et où travaillez-vous ?" },
  { id: "c4", dimension: "connaissances", stockage: fa("proches"), texte: "Avec qui échangez-vous le plus ? Donnez les prénoms et le lien." },
  { id: "c5", dimension: "connaissances", stockage: fa("projets"), texte: "Sur quels projets travaillez-vous en ce moment ?" },
  { id: "c6", dimension: "connaissances", stockage: fa("outils"), texte: "Quels outils et quelles applications utilisez-vous chaque jour ?" },
  { id: "c7", dimension: "connaissances", stockage: fa("compétences"), texte: "Dans quoi êtes-vous vraiment bon ? Que vous demande-t-on souvent ?" },
  { id: "c8", dimension: "connaissances", stockage: fa("loisirs"), texte: "Qu'aimez-vous faire en dehors du travail ?" },
  { id: "c9", dimension: "connaissances", stockage: fa("clients"), texte: "Qui sont vos clients ou vos interlocuteurs habituels ?" },
  { id: "c10", dimension: "connaissances", stockage: fa("parcours"), texte: "En deux phrases, quel a été votre parcours jusqu'ici ?" },
  { id: "h1", dimension: "habitudes", stockage: ha("horaires"), texte: "À quelle heure commencez-vous et finissez-vous votre journée ?" },
  { id: "h2", dimension: "habitudes", stockage: ha("rendez-vous"), texte: "Quand préférez-vous vos rendez-vous : le matin ou l'après-midi ?" },
  { id: "h3", dimension: "habitudes", stockage: ha("lecture des mails"), texte: "Lisez-vous vos mails au fil de l'eau, ou à des moments fixes ?" },
  { id: "h4", dimension: "habitudes", stockage: ha("délai de réponse"), texte: "En combien de temps répondez-vous à un mail, d'habitude ?" },
  { id: "h5", dimension: "habitudes", stockage: ha("jours off"), texte: "Quels jours ne travaillez-vous pas, ou peu ?" },
  { id: "h6", dimension: "habitudes", stockage: ha("joignable"), texte: "Comment préférez-vous être joint : mail, message ou appel ?" },
  { id: "h7", dimension: "habitudes", stockage: ha("rituels"), texte: "Que faites-vous chaque semaine sans faute ?" },
  { id: "h8", dimension: "habitudes", stockage: ha("rangement"), texte: "Comment rangez-vous vos fichiers et vos factures ?" },
  { id: "h9", dimension: "habitudes", stockage: ha("congés"), texte: "À quels moments de l'année prenez-vous vos congés, d'habitude ?" },
  { id: "h10", dimension: "habitudes", stockage: ha("durée des rendez-vous"), texte: "Combien de temps durent vos rendez-vous, en général ?" },
];

/** Les questions d'une séance. */
export const SEANCE = 5;
const REPONSE_MAX = 1000;

// ---------- Ce que le clone a appris, en nombres ----------

export function acquis(m: Magasin): Acquis {
  const n = (q: string, ...p: SqlStorageValue[]) => m.compte(q, ...p);
  const somme = (q: string) => m.sql<{ s: number | null }>(q)[0]?.s ?? 0;
  const jeu = m.sql<{ tours: number | null; trompes: number | null }>("SELECT SUM(tours) AS tours, SUM(trompes) AS trompes FROM jeu_parties")[0];
  return {
    styles: n("SELECT COUNT(*) AS n FROM styles"),
    exemples: n("SELECT COUNT(*) AS n FROM exemples"),
    decisions: n("SELECT COUNT(*) AS n FROM decisions"),
    decisionsSures: n("SELECT COUNT(*) AS n FROM decisions WHERE certitude >= 0.8 OR source = 'seance'"),
    // Les habitudes sont des faits à part (source seance_habitude ou ecran) : elles comptent dans leur dimension.
    faitsConfirmes: n("SELECT COUNT(*) AS n FROM faits WHERE confirme = 1 AND source NOT IN ('seance_habitude', 'ecran')"),
    faitsDeduits: somme("SELECT SUM(certitude) AS s FROM faits WHERE confirme = 0 AND source NOT IN ('seance_habitude', 'ecran')"),
    personnesConfirmees: n("SELECT COUNT(*) AS n FROM personnes WHERE confirme = 1"),
    personnesDeduites: somme("SELECT SUM(certitude) AS s FROM personnes WHERE confirme = 0"),
    regles: n("SELECT COUNT(*) AS n FROM regles WHERE active = 1"),
    missions: n("SELECT COUNT(*) AS n FROM missions WHERE etat = 'acceptee'"),
    habitudes: n("SELECT COUNT(*) AS n FROM faits WHERE source IN ('seance_habitude', 'ecran')"),
    evenements: n("SELECT COUNT(*) AS n FROM evenements"),
    jeuTours: jeu?.tours ?? 0,
    jeuTrompes: jeu?.trompes ?? 0,
    validations: n("SELECT COUNT(*) AS n FROM episodes WHERE resultat IN ('valide', 'valide_lot', 'retouche')"),
    sansRetouche: n("SELECT COUNT(*) AS n FROM episodes WHERE resultat IN ('valide', 'valide_lot')"),
  };
}

function scoreDe(m: Magasin, e: EtatGarde, maintenant = Date.now()): Score {
  return calculer(acquis(m), { joursApprentissage: e.jours, joursSansApprendre: e.dernier ? Math.floor((maintenant - e.dernier) / JOUR_MS) : null });
}

/** L'historique du score : un point par jour (le dernier calcul du jour), un peu plus d'un an. */
const HISTORIQUE_MAX = 400;

function historique(m: Magasin): [string, number][] {
  const brut = m.reglage("apprentissage_historique");
  return brut ? (JSON.parse(brut) as [string, number][]) : [];
}

/** Garder le score du jour dans l'historique. */
function instantane(m: Magasin, s: number, maintenant = Date.now()): [string, number][] {
  const h = historique(m);
  const jour = jourDe(m, maintenant);
  if (h.at(-1)?.[0] === jour) {
    if (h.at(-1)![1] === s) return h;
    h[h.length - 1] = [jour, s];
  } else h.push([jour, s]);
  const garde = h.slice(-HISTORIQUE_MAX);
  m.poser("apprentissage_historique", JSON.stringify(garde));
  return garde;
}

/**
 * Le clone vient d'apprendre quelque chose (une réponse de séance, un signal de l'écran, un mail envoyé lu en direct, une
 * correction, un tour du jeu). En mode Learning, la journée compte comme un jour d'apprentissage, et l'érosion repart de zéro.
 * Hors du mode, ce qui est appris compte dans le score, mais pas le temps.
 */
export function noter(m: Magasin, quoi: string, n = 1): void {
  if (!m.reglage("titulaire")) return;
  const e = lire(m);
  if (!e.actif) return;
  const maintenant = Date.now();
  const jour = jourDe(m, maintenant);
  if (e.dernier_jour !== jour) {
    e.jours++;
    e.dernier_jour = jour;
  }
  e.dernier = maintenant;
  garder(m, e);
  m.compter(`apprentissage_${quoi}`, n);
  instantane(m, scoreDe(m, e, maintenant).score, maintenant);
}

// ---------- L'état et le réglage ----------

export function etat(m: Magasin) {
  const e = lire(m);
  const maintenant = Date.now();
  const s = scoreDe(m, e, maintenant);
  const h = instantane(m, s.score, maintenant);
  // La tendance : le score d'aujourd'hui contre celui d'il y a sept jours (ou le plus ancien gardé depuis).
  const ilYa7 = jourDe(m, maintenant - 7 * JOUR_MS);
  const avant = [...h].reverse().find(([j]) => j <= ilYa7) ?? h[0];
  const restantes = BANQUE.filter((q) => !e.repondues.includes(q.id)).length;
  return {
    actif: e.actif,
    canaux: e.canaux,
    accordEcran: e.accord_ecran ? new Date(e.accord_ecran).toISOString() : null,
    depuis: e.active_le && e.actif ? new Date(e.active_le).toISOString() : null,
    score: s.score,
    depart: 1,
    plafond: 99,
    erosion: s.erosion,
    tendance: Math.round((s.score - (avant?.[1] ?? s.score)) * 10) / 10,
    dimensions: DIMENSIONS.map((cle) => ({ cle, valeur: s.dimensions[cle] })),
    maturite: s.maturite,
    joursApprentissage: e.jours,
    joursSansApprendre: e.dernier ? Math.floor((maintenant - e.dernier) / JOUR_MS) : null,
    prochainPas: prochainPas(m, e, s),
    seances: { repondues: e.repondues.length, total: BANQUE.length, restantes },
    direct: e.direct ? new Date(e.direct).toISOString() : null,
    historique: h.slice(-90).map(([jour, score]) => ({ jour, score })),
  };
}

/** Ce que le titulaire peut faire maintenant pour faire monter le score le plus : un geste concret, jamais un sermon. */
function prochainPas(m: Magasin, e: EtatGarde, s: Score): { dimension: Dimension; geste: string } {
  if (!e.actif) return { dimension: s.prochaine, geste: "activer" };
  const d = s.prochaine;
  const reste = (dim: Dimension) => BANQUE.some((q) => q.dimension === dim && !e.repondues.includes(q.id));
  const gmail = m.sql("SELECT 1 FROM comptes WHERE fournisseur IN ('google', 'microsoft')").length > 0;
  if (d === "fidelite") return { dimension: d, geste: gmail ? "jeu" : "brancher" };
  if (d === "habitudes" && !e.canaux.ecran) return { dimension: d, geste: reste(d) && e.canaux.seances ? "seance" : "ecran" };
  if (e.canaux.seances && reste(d)) return { dimension: d, geste: "seance" };
  return { dimension: d, geste: gmail ? "sources" : "brancher" };
}

export interface Reglage {
  actif?: boolean;
  canaux?: Partial<Record<Canal, boolean>>;
  /** L'accord exprès pour l'observation de l'écran, exigé pour l'allumer. */
  accordEcran?: boolean;
}

/** Allumer ou éteindre le mode Learning, choisir ses canaux. */
export async function regler(m: Magasin, r: Reglage): Promise<void> {
  const e = lire(m);
  const maintenant = Date.now();
  for (const [c, v] of Object.entries(r.canaux ?? {})) {
    if (!CANAUX.includes(c as Canal)) throw new Error("canal inconnu");
    if (typeof v !== "boolean") throw new Error("canal invalide : vrai ou faux attendu");
    if (c === "ecran" && v && !e.canaux.ecran) {
      // L'observation de l'écran : jamais sans un accord exprès, donné à ce moment-là.
      if (r.accordEcran !== true) throw new Error("accord attendu pour l'observation de l'écran");
      e.accord_ecran = maintenant;
    }
    if (c === "ecran" && !v) delete e.accord_ecran;
    e.canaux[c as Canal] = v;
  }
  if (r.actif !== undefined) {
    if (r.actif && !e.actif) {
      e.active_le = maintenant;
      e.premiere ??= maintenant;
      m.compter("apprentissage_activations");
    }
    e.actif = r.actif;
  }
  garder(m, e);
  // Les comptes en direct : un passage toutes les heures, tant que le mode et le canal sont allumés (direct, plus bas).
  m.sql("DELETE FROM echeances WHERE genre = 'apprentissage'");
  if (e.actif && e.canaux.comptes) await m.planifier("apprentissage", maintenant + 60_000);
  // La consolidation de nuit range et vectorise ce qui est appris, même sans aucune source.
  if (e.actif && !m.sql("SELECT 1 FROM echeances WHERE genre = 'consolidation'").length)
    await m.planifier("consolidation", prochainHoraire("03:00", m.config().fuseau, maintenant + 60_000));
}

// ---------- Les séances de questions ----------

/** Les prochaines questions : d'abord celles des dimensions les moins connues, les questions passées en dernier. */
export function seance(m: Magasin): { questions: { id: string; dimension: string; texte: string }[]; restantes: number } {
  const e = lire(m);
  if (!e.actif || !e.canaux.seances) throw new Error("séances non disponibles : allumez le mode Learning et ses séances");
  const s = scoreDe(m, e);
  const ouvertes = BANQUE.filter((q) => !e.repondues.includes(q.id));
  const rang = (q: Question) => (e.passees.includes(q.id) ? 1000 : 0) + s.dimensions[q.dimension];
  // Une dimension à la fois, en tournant : la plus faible d'abord, jamais cinq questions du même genre de suite.
  const parDimension = new Map<string, Question[]>();
  for (const q of [...ouvertes].sort((a, b) => rang(a) - rang(b))) parDimension.set(q.dimension, [...(parDimension.get(q.dimension) ?? []), q]);
  const choisies: Question[] = [];
  while (choisies.length < SEANCE && [...parDimension.values()].some((l) => l.length))
    for (const l of parDimension.values()) if (l.length && choisies.length < SEANCE) choisies.push(l.shift()!);
  return { questions: choisies.map((q) => ({ id: q.id, dimension: q.dimension, texte: q.texte })), restantes: ouvertes.length };
}

/**
 * Répondre à une question de séance (ou la passer). La réponse est écrite telle que le titulaire l'a dite, comme ce qu'il
 * dit à l'accueil : confirmée, certitude 1. Un mot de passe, un code ou une clé n'est jamais gardé.
 */
export async function repondre(m: Magasin, id: string, reponse: string | null): Promise<{ avant: number; apres: number }> {
  const e = lire(m);
  if (!e.actif || !e.canaux.seances) throw new Error("séances non disponibles : allumez le mode Learning et ses séances");
  const q = BANQUE.find((x) => x.id === id);
  if (!q) throw new Error("question inconnue");
  if (e.repondues.includes(id)) throw new Error("question déjà répondue");
  const avant = scoreDe(m, e).score;
  if (reponse === null) {
    e.passees = [...e.passees.filter((x) => x !== id), id];
    garder(m, e);
    return { avant, apres: avant };
  }
  const t = reponse.normalize("NFC").trim();
  if (t.length < 2 || t.length > REPONSE_MAX) throw new Error(`réponse invalide : de 2 à ${REPONSE_MAX} caractères`);
  if (contientSecret(t)) throw new Error("réponse refusée : elle contient un mot de passe, un code ou une clé");
  const maintenant = Date.now();
  const sensible = contientA(t) ? 1 : 0;
  const st = q.stockage;
  if (st.genre === "exemple")
    m.sql("INSERT INTO exemples (contexte, texte_c, source, cree_le, qualite) VALUES (?, ?, 'seance', ?, 1)", st.contexte, await m.c(t, "exemples:texte"), maintenant);
  else if (st.genre === "decision")
    // vu 2 : une décision dite par le titulaire vaut une décision vue deux fois (elle entre dans la recherche par le sens).
    m.sql(
      "INSERT INTO decisions (domaine, situation_c, choix_c, source, vu, certitude, cree_le) VALUES (?, ?, ?, 'seance', 2, 1, ?)",
      st.domaine,
      await m.c(q.texte, "decisions:situation"),
      await m.c(t, "decisions:choix"),
      maintenant,
    );
  else
    m.sql(
      "INSERT INTO faits (attribut_c, valeur_c, source, certitude, confirme, sensible, cree_le) VALUES (?, ?, ?, 1, 1, ?, ?)",
      await m.c(st.attribut, "faits:attribut"),
      await m.c(t, "faits:valeur"),
      st.genre === "habitude" ? "seance_habitude" : "seance",
      sensible,
      maintenant,
    );
  oublierVecteurs(m);
  e.repondues = [...e.repondues, id];
  e.passees = e.passees.filter((x) => x !== id);
  garder(m, e);
  noter(m, "seance");
  return { avant, apres: scoreDe(m, lire(m)).score };
}

// ---------- Les comptes en direct ----------

/** Les sources relues au fil de l'eau : ce que le titulaire envoie et son agenda, jamais ce qu'il reçoit. */
const DIRECT = ["gmail_envoyes", "agenda"] as const;
const DIRECT_INTERVALLE = 3600_000;

/**
 * Un passage des comptes en direct (une échéance, toutes les heures) : une source déjà lue en entier repart sur ce qui est
 * arrivé depuis le passage d'avant (la lecture et l'extraction sont celles des sources, echeances.ts, avec leurs plafonds),
 * et ce qui est arrivé depuis compte comme un apprentissage.
 */
export async function direct(m: Magasin): Promise<void> {
  const e = lire(m);
  if (!e.actif || !e.canaux.comptes) return;
  const maintenant = Date.now();
  const depuis = e.direct ?? e.active_le ?? maintenant;
  // Ce que le titulaire a envoyé, et les événements apparus, depuis le passage d'avant : il vient d'apprendre.
  const nouveaux =
    m.compte("SELECT COUNT(*) AS n FROM mails WHERE source = 'gmail_envoyes' AND le > ?", depuis) + m.compte("SELECT COUNT(*) AS n FROM evenements WHERE source = 'agenda' AND cree_le > ?", depuis);
  for (const genre of DIRECT) {
    const s = m.sql<{ etat: string }>("SELECT etat FROM sources WHERE genre = ?", genre)[0];
    // Seulement une source finie : arrêtée par le titulaire, au plafond ou à rebrancher, elle reste où elle est.
    if (s?.etat !== "finie") continue;
    // La relecture commence la veille du passage d'avant (un mail déjà gardé ne se relit pas deux fois : externe).
    m.sql("UPDATE sources SET etat = 'en_cours', page = NULL, lus = 0, estimation = 0, depuis = ?, jusqua = ?, maj_le = ? WHERE genre = ?", depuis - JOUR_MS, maintenant + 365 * JOUR_MS, maintenant, genre);
    m.sql("DELETE FROM echeances WHERE genre = 'source' AND json_extract(donnees, '$.genre') = ?", genre);
    await m.planifier("source", maintenant, { genre });
  }
  e.direct = maintenant;
  garder(m, e);
  // Après garder : noter relit l'état et y ajoute le jour d'apprentissage.
  if (nouveaux) noter(m, "comptes", nouveaux);
  m.compter("apprentissage_passages");
  await m.planifier("apprentissage", maintenant + DIRECT_INTERVALLE);
}

// ---------- Les signaux de l'écran ----------

/**
 * Un signal de l'écran, envoyé par l'app sur ordinateur (C8) ou sur téléphone : l'application au premier plan, quand, combien
 * de temps. Jamais de capture, de texte lu à l'écran ni d'adresse de page : l'app ne les envoie pas, et l'instance n'a pas où
 * les mettre.
 */
export interface Observation {
  app: string;
  debut: number;
  minutes: number;
  appareil: "ordinateur" | "telephone";
}

const OBSERVATIONS_MAX = 200;
const HABITUDES_MAX = 300;
/** Une habitude est apprise quand elle revient trois jours différents. */
const JOURS_POUR_HABITUDE = 3;

type Agregat = Record<string, { jours: string[]; minutes: number; fait?: number }>;

const TRANCHES: [number, string][] = [
  [5, "le matin"],
  [12, "l'après-midi"],
  [18, "le soir"],
  [23, "la nuit"],
];

function trancheDe(m: Magasin, t: number): { tranche: string; semaine: boolean } {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: m.config().fuseau, hour: "2-digit", weekday: "short", hour12: false })
      .formatToParts(new Date(t))
      .map((x) => [x.type, x.value]),
  );
  const h = Number(p.hour) % 24;
  const tranche = [...TRANCHES].reverse().find(([debut]) => h >= debut)?.[1] ?? "la nuit";
  return { tranche, semaine: !["Sat", "Sun"].includes(p.weekday) };
}

/** Lire et vérifier les signaux reçus ; un signal mal formé fait refuser tout le lot (l'app est à corriger, pas à deviner). */
export function lireObservations(brut: unknown): Observation[] {
  if (!Array.isArray(brut) || !brut.length || brut.length > OBSERVATIONS_MAX) throw new Error(`observations invalides : de 1 à ${OBSERVATIONS_MAX} attendues`);
  return brut.map((o) => {
    const x = (o ?? {}) as Record<string, unknown>;
    const app = typeof x.app === "string" ? x.app.normalize("NFC").replace(/\s+/g, " ").trim() : "";
    const debut = typeof x.debut === "string" ? Date.parse(x.debut) : Number(x.debut);
    const minutes = Number(x.minutes);
    if (!app || app.length > 40 || /[/\\@:]/.test(app)) throw new Error("observation invalide : le nom de l'application seulement (40 caractères)");
    if (!Number.isFinite(debut) || debut > Date.now() + 60_000 || debut < Date.now() - 7 * JOUR_MS) throw new Error("observation invalide : début dans les sept derniers jours");
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 600) throw new Error("observation invalide : de 1 à 600 minutes");
    if (x.appareil !== "ordinateur" && x.appareil !== "telephone") throw new Error("observation invalide : appareil ordinateur ou telephone");
    return { app, debut, minutes, appareil: x.appareil };
  });
}

/**
 * Recevoir des signaux de l'écran : ils s'agrègent (application, moment de la journée, semaine ou week-end, appareil), gardés
 * chiffrés ; une habitude qui revient trois jours différents devient un fait du modèle de soi, non confirmé, que le titulaire
 * voit dans son portrait et peut corriger.
 */
export async function observer(m: Magasin, obs: Observation[]): Promise<{ recues: number; habitudes: number }> {
  const e = lire(m);
  if (!e.actif || !e.canaux.ecran || !e.accord_ecran) throw new Error("observation non disponible : allumez le mode Learning et l'observation de l'écran");
  const brut = m.reglage("habitudes_c");
  const ag: Agregat = brut ? (JSON.parse(await m.d(brut, "reglages:habitudes")) as Agregat) : {};
  let nouvelles = 0;
  for (const o of obs) {
    // Ce qui a été observé avant l'accord ne compte pas.
    if (o.debut < e.accord_ecran) continue;
    const { tranche, semaine } = trancheDe(m, o.debut);
    const cle = `${o.appareil}|${o.app}|${tranche}|${semaine ? "semaine" : "week-end"}`;
    if (!ag[cle] && Object.keys(ag).length >= HABITUDES_MAX) continue;
    const a = (ag[cle] ??= { jours: [], minutes: 0 });
    a.minutes += o.minutes;
    const jour = jourDe(m, o.debut);
    if (!a.jours.includes(jour)) a.jours = [...a.jours, jour].slice(-14);
    if (a.fait === undefined && a.jours.length >= JOURS_POUR_HABITUDE) {
      const valeur = `utilise ${o.app} ${tranche}, ${semaine ? "en semaine" : "le week-end"}, sur ${o.appareil === "telephone" ? "son téléphone" : "son ordinateur"}`;
      m.sql(
        "INSERT INTO faits (attribut_c, valeur_c, source, certitude, confirme, sensible, cree_le) VALUES (?, ?, 'ecran', 0.6, 0, ?, ?)",
        await m.c("habitude", "faits:attribut"),
        await m.c(valeur, "faits:valeur"),
        contientA(o.app) ? 1 : 0,
        Date.now(),
      );
      a.fait = m.dernier();
      nouvelles++;
    }
  }
  m.poser("habitudes_c", await m.c(JSON.stringify(ag), "reglages:habitudes"));
  m.compter("apprentissage_observations", obs.length);
  noter(m, "ecran", nouvelles);
  return { recues: obs.length, habitudes: nouvelles };
}

/** Oublier tout ce qui vient de l'écran : les signaux agrégés et les habitudes qui en sont tirées. */
export function oublierEcran(m: Magasin): void {
  m.sql("DELETE FROM reglages WHERE cle = 'habitudes_c'");
  m.sql("DELETE FROM faits WHERE source = 'ecran'");
  oublierVecteurs(m);
  m.compter("apprentissage_ecran_oublie");
}

/** Pour l'export : l'état du mode, l'historique du score, et les signaux de l'écran agrégés, lisibles. */
export async function exporter(m: Magasin) {
  const e = lire(m);
  const brut = m.reglage("habitudes_c");
  const ag: Agregat = brut ? (JSON.parse(await m.d(brut, "reglages:habitudes")) as Agregat) : {};
  return {
    actif: e.actif,
    canaux: e.canaux,
    accord_ecran: e.accord_ecran ? new Date(e.accord_ecran).toISOString() : null,
    jours_apprentissage: e.jours,
    seances_repondues: e.repondues,
    historique: historique(m).map(([jour, score]) => ({ jour, score })),
    ecran: Object.entries(ag).map(([cle, a]) => {
      const [appareil, app, moment, jours] = cle.split("|");
      return { appareil, app, moment, jours, jours_vus: a.jours.length, minutes: a.minutes };
    }),
  };
}

/** Pour le relevé chiffré : des nombres seulement. */
export function releve(m: Magasin): Record<string, number> {
  const e = lire(m);
  return { apprentissage_actif: e.actif ? 1 : 0, apprentissage_jours: e.jours, apprentissage_score: Math.round(scoreDe(m, e).score) };
}
