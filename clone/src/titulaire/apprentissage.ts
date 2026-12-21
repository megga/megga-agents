// Le learning score et ses deux voies (docs/clone-agent/20-learning.md) : le titulaire fait monter le score de son clone en
// répondant à des questions, quand il veut, mode Learning allumé ou non ; ou en allumant le mode Learning, qui laisse le
// clone l'observer : ses comptes relus au fil de l'eau, et les signaux de son écran (sur ordinateur et téléphone, avec son
// accord exprès).
//
// Rien ici n'appelle de modèle : les réponses sont écrites telles que le titulaire les a dites (banque.ts), les signaux de
// l'écran sont des nombres et des noms d'applications, sans contenu. Tout tient dans les tables du modèle de soi et dans les
// réglages ; la fin de période des réponses du moment et la relecture en direct ont leurs colonnes (migration 32).

import { contientA } from "../../passerelle/src/classes";
import { type Acquis, calculer, type Dimension, DIMENSIONS, POIDS, type Score } from "../../commun/apprentissage";
import * as banque from "./banque";
import { jourDe } from "./banque";
import { depenseDirectDuMois, PLAFOND_DIRECT_MOIS_MICRO, prochainHoraire } from "./echeances";
import { boiteJouable, PARTIES_PAR_JOUR, partiesRestantes } from "./jeu";
import { MISSIONS_MAX, PERSONNES_DEDUITES, PREFERENCES_MAX } from "./lectures";
import type { Magasin } from "./magasin";
import { GARDE } from "./purges";
import { contientSecret } from "./secrets";
import { oublierVecteurs } from "./sens";

/** Ce que le mode Learning observe. */
export type Canal = "comptes" | "ecran";
export const CANAUX: readonly Canal[] = ["comptes", "ecran"];

export interface EtatGarde {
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
  /** Le dernier apprentissage (ms). */
  dernier?: number;
  /** Les questions répondues (quand), celles passées (remises en fin de file), la ligne gardée par clé de remplacement. */
  repondues: Record<string, number>;
  passees: string[];
  lignes: Record<string, number>;
  /** Les réponses du jour (AAAA-MM-JJ et nombre), pour le plafond. */
  jour_reponses?: string;
  reponses_du_jour?: number;
  /** Le dernier passage des comptes en direct (ms). */
  direct?: number;
}

const defaut = (): EtatGarde => ({ actif: false, canaux: { comptes: true, ecran: false }, jours: 0, repondues: {}, passees: [], lignes: {} });

function lire(m: Magasin): EtatGarde {
  const brut = m.reglage("apprentissage");
  if (!brut) return defaut();
  const e = { ...defaut(), ...(JSON.parse(brut) as Partial<EtatGarde>) };
  e.canaux = { ...defaut().canaux, comptes: e.canaux.comptes ?? true, ecran: e.canaux.ecran ?? false };
  return e;
}

function garder(m: Magasin, e: EtatGarde): void {
  m.poser("apprentissage", JSON.stringify(e));
}

/**
 * Une question fixe de la séance à laquelle le titulaire a déjà répondu ailleurs (l'onboarding de la console : son métier,
 * ses outils) : elle ne revient qu'à son rappel, et son fait (ligne) s'y remplace.
 */
export function marquerRepondue(m: Magasin, id: string, ligne?: number): void {
  const e = lire(m);
  e.repondues = { ...e.repondues, [id]: Date.now() };
  if (ligne !== undefined) e.lignes = { ...e.lignes, [id]: ligne };
  garder(m, e);
}

const JOUR_MS = 86_400_000;

/** Les questions d'une séance, et les réponses au plus par jour : le score se mérite, il ne se remplit pas d'un coup. */
export const SEANCE = 5;
export const REPONSES_PAR_JOUR = 15;
const REPONSE_MAX = 1000;

// ---------- Ce que le clone a appris, en nombres ----------

/** La fenêtre de la fidélité, en jours : le jeu et les propositions de leur dernier mois, jamais le cumul depuis le début. */
export const FIDELITE_JOURS = 30;

/**
 * Ce que le clone a appris, en nombres : seulement ce qu'il peut servir dans ses réponses, ce que le dossier du tour peut
 * prendre (lectures.ts, dossier ; choix de Julien du 21.12.2026). Ni un fait déduit, ni une habitude de l'écran pas encore
 * confirmée, ni une réponse du moment dont la période est passée ; les personnes déduites et les préférences dans les bornes
 * du dossier. La fidélité sur 30 jours : sans les « oui » en lot (ils ne se nourrissent pas d'eux-mêmes) ni les envois annulés.
 * Chaque fenêtre finit à la dernière mesure de son genre : un titulaire qui s'arrête garde la fidélité de son dernier mois, et
 * seule l'érosion fait baisser son score (pour les propositions, tant que la purge garde leurs épisodes).
 */
export function acquis(m: Magasin, maintenant = Date.now()): Acquis {
  const n = (q: string, ...p: SqlStorageValue[]) => m.compte(q, ...p);
  // Le début d'une fenêtre : 30 jours avant la dernière mesure (la colonne le de q), à défaut avant maintenant.
  const debut = (q: string) => (m.sql<{ le: number | null }>(q)[0].le ?? maintenant) - FIDELITE_JOURS * JOUR_MS;
  // Jamais avant la garde des épisodes (purges.ts, GARDE) : une purge ne fait pas bouger le score.
  const depuis = Math.max(debut("SELECT MAX(le) AS le FROM episodes WHERE resultat IN ('valide', 'retouche')"), maintenant - GARDE.episodes);
  const enCours = "(expire_le IS NULL OR expire_le > ?)";
  // La dernière partie jouée : une partie ouverte, sans tour joué, ne déplace pas la fenêtre.
  const jeu = m.sql<{ tours: number | null; trompes: number | null }>(
    "SELECT SUM(tours) AS tours, SUM(trompes) AS trompes FROM jeu_parties WHERE cree_le >= ?",
    debut("SELECT MAX(cree_le) AS le FROM jeu_parties WHERE tours > 0"),
  )[0];
  const deduites = m.sql<{ s: number | null }>(
    "SELECT SUM(certitude) AS s FROM (SELECT certitude FROM personnes WHERE confirme = 0 AND source <> 'gmail_recus' ORDER BY vu DESC, id DESC LIMIT ?)",
    PERSONNES_DEDUITES,
  )[0];
  return {
    styles: n("SELECT COUNT(*) AS n FROM styles"),
    exemples: n("SELECT COUNT(*) AS n FROM exemples"),
    // Une décision vue trois fois au moins, ou dite par le titulaire ; sûre quand il l'a dite, ou vue cinq fois.
    decisions: n(`SELECT COUNT(*) AS n FROM decisions WHERE (vu >= 3 OR dit = 1) AND ${enCours}`, maintenant),
    decisionsSures: n(`SELECT COUNT(*) AS n FROM decisions WHERE (dit = 1 OR (vu >= 3 AND certitude >= 0.8)) AND ${enCours}`, maintenant),
    // Les habitudes sont des faits à part (source seance_habitude ou ecran) : elles comptent dans leur dimension.
    faitsConfirmes: n(`SELECT COUNT(*) AS n FROM faits WHERE confirme = 1 AND sensible = 0 AND source NOT IN ('seance_habitude', 'ecran') AND ${enCours}`, maintenant),
    personnesConfirmees: n("SELECT COUNT(*) AS n FROM personnes WHERE confirme = 1"),
    personnesDeduites: deduites?.s ?? 0,
    regles: n("SELECT COUNT(*) AS n FROM regles WHERE active = 1 AND dure <> 0") + Math.min(PREFERENCES_MAX, n("SELECT COUNT(*) AS n FROM regles WHERE active = 1 AND dure = 0")),
    missions: Math.min(MISSIONS_MAX, n("SELECT COUNT(*) AS n FROM missions WHERE etat = 'acceptee'")),
    habitudes: n(`SELECT COUNT(*) AS n FROM faits WHERE source IN ('seance_habitude', 'ecran') AND confirme = 1 AND sensible = 0 AND ${enCours}`, maintenant),
    evenements: n("SELECT COUNT(*) AS n FROM evenements"),
    jeuTours: jeu?.tours ?? 0,
    jeuTrompes: jeu?.trompes ?? 0,
    validations: n("SELECT COUNT(*) AS n FROM episodes WHERE resultat IN ('valide', 'retouche') AND le >= ?", depuis),
    sansRetouche: n("SELECT COUNT(*) AS n FROM episodes WHERE resultat = 'valide' AND le >= ?", depuis),
  };
}

/**
 * Les réponses du moment dont la période est passée (banque.ts ; choix de Julien du 21.12.2026) : effacées, la nuit, avec
 * leurs vecteurs et la ligne gardée qui les désignait (un identifiant repris par une autre ligne ne serait jamais effacé à sa
 * place). Celles d'avant la migration 32 reçoivent d'abord leur fin de période, d'après le jour où elles ont été dites. Rend
 * le nombre de lignes effacées.
 */
export function expirerMoment(m: Magasin, maintenant = Date.now()): number {
  if (!m.reglage("titulaire")) return 0;
  const e = lire(m);
  for (const [cle, periode] of Object.entries(banque.CLES_DU_MOMENT)) {
    const id = e.lignes[cle];
    const f = id === undefined ? undefined : m.sql<{ cree_le: number }>("SELECT cree_le FROM faits WHERE id = ? AND expire_le IS NULL AND source IN ('seance', 'seance_habitude')", id)[0];
    if (f) m.sql("UPDATE faits SET expire_le = ? WHERE id = ?", banque.finDePeriode(m, periode, f.cree_le), id);
  }
  // La décision du mois (la seule de domaine « memoire » écrite par une séance).
  for (const d of m.sql<{ id: number; cree_le: number }>("SELECT id, cree_le FROM decisions WHERE source = 'seance' AND domaine = 'memoire' AND expire_le IS NULL"))
    m.sql("UPDATE decisions SET expire_le = ? WHERE id = ?", banque.finDePeriode(m, "mois", d.cree_le), d.id);
  const faits = m.sql<{ id: number }>("DELETE FROM faits WHERE expire_le IS NOT NULL AND expire_le <= ? RETURNING id", maintenant).map((x) => x.id);
  const decisions = m.sql<{ id: number }>("DELETE FROM decisions WHERE expire_le IS NOT NULL AND expire_le <= ? RETURNING id", maintenant).map((x) => x.id);
  if (!faits.length && !decisions.length) return 0;
  for (const id of faits) m.sql("DELETE FROM questions WHERE genre = 'conflit' AND (ref = ? OR autre = ?)", id, id);
  for (const id of decisions) m.sql("DELETE FROM questions WHERE genre = 'decision' AND ref = ?", id);
  const lignes = Object.fromEntries(Object.entries(e.lignes).filter(([, id]) => !faits.includes(id)));
  if (Object.keys(lignes).length !== Object.keys(e.lignes).length) garder(m, { ...e, lignes });
  oublierVecteurs(m);
  m.compter("moment_expires", faits.length + decisions.length);
  return faits.length + decisions.length;
}

function scoreDe(m: Magasin, e: EtatGarde, maintenant = Date.now()): Score {
  return calculer(acquis(m, maintenant), { joursApprentissage: e.jours, joursSansApprendre: e.dernier ? Math.floor((maintenant - e.dernier) / JOUR_MS) : null });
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
 * Le clone vient d'apprendre quelque chose. Une réponse à une question compte toujours comme un jour d'apprentissage ; ce qui
 * vient de l'observation et des corrections (un mail envoyé lu en direct, un signal de l'écran, une retouche, un tour du jeu)
 * ne compte que mode Learning allumé. Ce qui est appris compte dans le score de toute façon ; ici, c'est le temps qui compte,
 * et l'érosion qui repart de zéro.
 */
export function noter(m: Magasin, quoi: string, n = 1): void {
  if (!m.reglage("titulaire")) return;
  const e = lire(m);
  if (!e.actif && quoi !== "seance") return;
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

/** Les réponses déjà données aujourd'hui. */
function reponsesDuJour(m: Magasin, e: EtatGarde, maintenant = Date.now()): number {
  return e.jour_reponses === jourDe(m, maintenant) ? (e.reponses_du_jour ?? 0) : 0;
}

export async function etat(m: Magasin) {
  const e = lire(m);
  const maintenant = Date.now();
  const s = scoreDe(m, e, maintenant);
  const h = instantane(m, s.score, maintenant);
  // La tendance : le score d'aujourd'hui contre celui d'il y a sept jours (ou le plus ancien gardé depuis).
  const ilYa7 = jourDe(m, maintenant - 7 * JOUR_MS);
  const avant = [...h].reverse().find(([j]) => j <= ilYa7) ?? h[0];
  const ouvertes = await banque.ouvertes(m, e, maintenant);
  const aujourdhui = reponsesDuJour(m, e, maintenant);
  const boite = await boiteJouable(m);
  // La courbe : un point par jour des 90 derniers, le dernier score connu les jours sans apprentissage ni lecture.
  const parJour = new Map(h);
  let dernier = [...h].reverse().find(([j]) => j < jourDe(m, maintenant - 89 * JOUR_MS))?.[1];
  const courbe: { jour: string; score: number }[] = [];
  for (let k = 89; k >= 0; k--) {
    const jour = jourDe(m, maintenant - k * JOUR_MS);
    dernier = parJour.get(jour) ?? dernier;
    if (dernier !== undefined) courbe.push({ jour, score: dernier });
  }
  return {
    actif: e.actif,
    canaux: e.canaux,
    accordEcran: e.accord_ecran ? new Date(e.accord_ecran).toISOString() : null,
    // Ce que l'écran a déjà appris (des signaux ou des habitudes) : l'écran Apprendre propose alors de l'oublier.
    ecranObserve: !!m.reglage("habitudes_c") || m.compte("SELECT COUNT(*) AS n FROM faits WHERE source = 'ecran'") > 0,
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
    prochainPas: prochainPas(m, e, s, ouvertes, aujourdhui, boite),
    questions: { repondues: Object.keys(e.repondues).length, ouvertes: ouvertes.length, aujourdhui, parJour: REPONSES_PAR_JOUR },
    // Le jeu « Qui a écrit ça ? » : la boîte qu'il lit, et les parties qu'on peut encore commencer aujourd'hui.
    jeu: { boite, restantes: partiesRestantes(m), parJour: PARTIES_PAR_JOUR },
    direct: e.direct ? new Date(e.direct).toISOString() : null,
    // La relecture en direct : « plafond » quand le budget du mois est pris (elle reprend le mois suivant), « actif » quand elle
    // tourne, null mode Learning éteint ou comptes non observés.
    directEtat: !e.actif || !e.canaux.comptes ? null : depenseDirectDuMois(m, maintenant) >= PLAFOND_DIRECT_MOIS_MICRO ? ("plafond" as const) : ("actif" as const),
    historique: courbe,
  };
}

/**
 * Ce que le titulaire peut faire maintenant pour faire monter le score le plus : un geste concret. Les questions d'abord quand
 * elles servent la dimension qui rapporte le plus ; sinon le mode Learning, le jeu ou le branchement de la boîte. La fidélité
 * se prouve au jeu (tant qu'il reste une partie aujourd'hui), puis par les propositions validées sans retouche (« valider »).
 */
export function prochainPas(m: Magasin, e: EtatGarde, s: Score, ouvertes: banque.Question[], aujourdhui: number, boiteMail: boolean): { dimension: Dimension; geste: string } {
  const d = s.prochaine;
  const reste = aujourdhui < REPONSES_PAR_JOUR;
  // La fidélité n'a pas de questions : quand le jeu est fermé pour aujourd'hui, n'importe quelle question fait encore avancer.
  const questions = reste && (d === "fidelite" ? ouvertes.length > 0 : ouvertes.some((q) => q.dimension === d));
  // Le jeu lit la boîte mail (boiteMail) ; les sources, n'importe quel compte branché.
  const boite = boiteMail;
  if (d === "fidelite" && (!boite || partiesRestantes(m) > 0)) return { dimension: d, geste: boite ? "jeu" : "brancher" };
  if (questions) return { dimension: d, geste: "questions" };
  if (!e.actif) return { dimension: d, geste: "activer" };
  if (d === "habitudes" && !e.canaux.ecran) return { dimension: d, geste: "ecran" };
  if (d === "fidelite") return { dimension: d, geste: "valider" };
  return { dimension: d, geste: boiteBranchee(m) ? "sources" : "brancher" };
}

/** Un compte branché (Google ou Microsoft) : ses sources se choisissent. */
function boiteBranchee(m: Magasin): boolean {
  return m.sql("SELECT 1 FROM comptes WHERE fournisseur IN ('google', 'microsoft')").length > 0;
}

export interface Reglage {
  actif?: boolean;
  canaux?: Partial<Record<Canal, boolean>>;
  /** L'accord exprès pour l'observation de l'écran, exigé pour l'allumer. */
  accordEcran?: boolean;
}

/** Allumer ou éteindre le mode Learning, choisir ce qu'il observe. */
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
  if (e.actif) await consolidationPrevue(m, maintenant);
}

/** La consolidation de nuit range et vectorise ce qui est appris, même sans aucune source. */
async function consolidationPrevue(m: Magasin, maintenant: number): Promise<void> {
  if (!m.sql("SELECT 1 FROM echeances WHERE genre = 'consolidation'").length)
    await m.planifier("consolidation", prochainHoraire("03:00", m.config().fuseau, maintenant + 60_000));
}

// ---------- Les questions ----------

/**
 * Les prochaines questions, à tout moment, mode Learning allumé ou non : une dimension à la fois en tournant, la plus faible
 * d'abord ; dans chaque dimension, le moment, puis les lacunes, la banque fixe, les rappels, les mises en situation ; les
 * questions passées en dernier.
 */
export async function seance(m: Magasin) {
  const e = lire(m);
  const maintenant = Date.now();
  const s = scoreDe(m, e, maintenant);
  const ouvertes = await banque.ouvertes(m, e, maintenant);
  const aujourdhui = reponsesDuJour(m, e, maintenant);
  const rang = (q: banque.Question) => (e.passees.includes(q.id) ? 1000 : 0) + banque.ORIGINES.indexOf(q.origine);
  const parDimension = new Map<string, banque.Question[]>();
  // La moins connue d'abord ; à égalité, celle qui pèse le plus dans le score (celle que le prochain pas annonce).
  const dims = [...new Set(ouvertes.map((q) => q.dimension))].sort((a, b) => s.dimensions[a] - s.dimensions[b] || POIDS[b] - POIDS[a]);
  for (const d of dims)
    parDimension.set(
      d,
      ouvertes.filter((q) => q.dimension === d).sort((a, b) => rang(a) - rang(b)),
    );
  const choisies: banque.Question[] = [];
  const n = Math.min(SEANCE, REPONSES_PAR_JOUR - aujourdhui);
  while (choisies.length < n && [...parDimension.values()].some((l) => l.length))
    for (const l of parDimension.values()) if (l.length && choisies.length < n) choisies.push(l.shift()!);
  return {
    questions: choisies.map((q) => ({ id: q.id, dimension: q.dimension, origine: q.origine, texte: q.texte, minimum: q.minimum, ...(q.ancienne ? { ancienne: q.ancienne } : {}) })),
    ouvertes: ouvertes.length,
    aujourdhui,
    parJour: REPONSES_PAR_JOUR,
  };
}

/**
 * Répondre à une question (reponse), la passer (null), ou, pour un rappel, garder l'ancienne réponse telle quelle (garder).
 * La réponse est écrite telle que le titulaire l'a dite, comme ce qu'il dit à l'accueil : confirmée, certitude 1. Un mot de
 * passe, un code ou une clé n'est jamais gardé. Quinze réponses par jour au plus.
 */
export async function repondre(m: Magasin, id: string, reponse: string | null, garderAncienne = false): Promise<{ avant: number; apres: number }> {
  const e = lire(m);
  const maintenant = Date.now();
  const q = await banque.retrouver(m, e, id, maintenant);
  if (!q) throw new Error("question inconnue");
  const avant = scoreDe(m, e, maintenant).score;
  if (reponse === null && !garderAncienne) {
    e.passees = [...e.passees.filter((x) => x !== id), id].slice(-200);
    garder(m, e);
    return { avant, apres: avant };
  }
  if (reponsesDuJour(m, e, maintenant) >= REPONSES_PAR_JOUR) throw new Error("plafond de questions du jour atteint : revenez demain");
  if (garderAncienne) {
    // Toujours vrai : la réponse d'avant est reconfirmée, sans rien réécrire.
    if (q.origine !== "rappel" || q.ancienne === undefined) throw new Error("garder : seulement pour un rappel");
  } else {
    const t = (reponse ?? "").normalize("NFC").trim();
    if (t.length < q.minimum || t.length > REPONSE_MAX) throw new Error(`réponse invalide : de ${q.minimum} à ${REPONSE_MAX} caractères`);
    if (contientSecret(t)) throw new Error("réponse refusée : elle contient un mot de passe, un code ou une clé");
    await banque.ecrire(m, e, q, t);
    oublierVecteurs(m);
  }
  e.repondues[id] = maintenant;
  e.passees = e.passees.filter((x) => x !== id);
  const jour = jourDe(m, maintenant);
  e.reponses_du_jour = (e.jour_reponses === jour ? (e.reponses_du_jour ?? 0) : 0) + 1;
  e.jour_reponses = jour;
  garder(m, e);
  noter(m, "seance");
  if (!garderAncienne) await consolidationPrevue(m, maintenant);
  return { avant, apres: scoreDe(m, lire(m)).score };
}

// ---------- Les comptes en direct ----------

/** Les sources relues au fil de l'eau : ce que le titulaire envoie et son agenda, jamais ce qu'il reçoit. */
const DIRECT = ["gmail_envoyes", "agenda"] as const;
const DIRECT_INTERVALLE = 3600_000;

/**
 * Un passage des comptes en direct (une échéance, toutes les heures) : une source déjà lue en entier, ou dont l'historique a
 * pris son plafond, repart sur ce qui est arrivé depuis le passage d'avant (la lecture et l'extraction sont celles des sources,
 * echeances.ts) ; elle se relit alors au budget du mois du direct, jamais à celui de l'historique. Arrêtée au budget du mois,
 * elle reprend où elle en était quand un nouveau mois commence. Ce qui est arrivé depuis compte comme un apprentissage.
 */
export async function direct(m: Magasin): Promise<void> {
  const e = lire(m);
  if (!e.actif || !e.canaux.comptes) return;
  const maintenant = Date.now();
  const depuis = e.direct ?? e.active_le ?? maintenant;
  // Ce que le titulaire a envoyé, et les événements apparus, depuis le passage d'avant : il vient d'apprendre.
  const nouveaux =
    m.compte("SELECT COUNT(*) AS n FROM mails WHERE source = 'gmail_envoyes' AND le > ?", depuis) + m.compte("SELECT COUNT(*) AS n FROM evenements WHERE source = 'agenda' AND cree_le > ?", depuis);
  const budget = depenseDirectDuMois(m, maintenant) < PLAFOND_DIRECT_MOIS_MICRO;
  for (const genre of DIRECT) {
    const s = m.sql<{ etat: string; direct: number; depuis: number }>("SELECT etat, direct, depuis FROM sources WHERE genre = ?", genre)[0];
    // Arrêtée par le titulaire ou à rebrancher, une source reste où elle est ; au plafond du direct, jusqu'au mois suivant.
    const neuve = s?.etat === "finie" || (s?.etat === "plafond" && !s.direct);
    const reprise = s?.etat === "plafond" && s.direct === 1 && budget;
    if (!neuve && !reprise) continue;
    // La relecture commence la veille du passage d'avant (un mail déjà gardé ne se relit pas deux fois : externe) ; reprise
    // après le plafond du mois, au début de celle qu'il a arrêtée.
    m.sql(
      "UPDATE sources SET etat = 'en_cours', page = NULL, lus = 0, estimation = 0, depuis = ?, jusqua = ?, maj_le = ?, direct = 1 WHERE genre = ?",
      reprise ? s.depuis : depuis - JOUR_MS,
      maintenant + 365 * JOUR_MS,
      maintenant,
      genre,
    );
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
    questions_repondues: Object.keys(e.repondues),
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
