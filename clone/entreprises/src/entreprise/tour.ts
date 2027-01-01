// Le tour d'une entreprise (plan 26.E, « Un tour », points 2 à 5) : ouvrir sur les messages en attente, faire composer, contrôler,
// écrire sous condition. L'alarme l'appelle, jamais une requête (alarme.ts).
//
// Une instance sert d'autres requêtes pendant chaque `await`. Ce qui a été lu avant se relit donc dans la transaction qui écrit : la
// coupure, l'état de la main, les messages arrivés, le tour lui-même.
//
// Ce fichier tient le seul appel à la passerelle de tout le Worker, et cet appel demande toujours le niveau strict. Un essai lit le
// code et refuse un second appel (test/entreprises/tour.test.ts).

import { reponseEntreprise } from "../../../commun/autonomie";
import type { Bloc, Connu, Message, ReponseModele } from "../../../commun/modele";
import { empreintesDe, tirerSecret } from "../porte/routage";
import { clair, RECUS, SANS_BORNE, sansReponse } from "./arrivee";
import { type ConfigEntreprise, manques } from "./config";
import { consignes, dossier, LANGUES } from "./consignes";
import { controler, questionSure, type MotifControle } from "./controle";
import { avantDelai, DELAI } from "./delai";
import { type Contexte, conversationDe, envoyer, existe, type Personne, personneDuTour } from "./envoi";
import { appelerGeste, type Demande, type GesteGarde, noterAppel, offerts, outilsDe } from "./gestes";
import { nomDe, noter } from "./journal";
import { Depasse, type Magasin, type Scelle, type Texte } from "./magasin";
import { donneesMain, echoir, fermer, marquerAttente, passerARepondre, type Raison } from "./main";
import { PASSER_LA_MAIN, questionDe } from "./passer-la-main";
import { compter, DEMANDES_MAX, depenser, FIL_SIGNES, garderReserve, GESTES_MAX, outilsOfferts, type Plafond, plafondAtteint, rendreReserve, reserveDe, reserveTour, signesFil, SORTIE_MAX } from "./plafonds";
import { alerte, estStop } from "./regles";
import { bienRelu, type Lectures, LIRE_REGLE, lireRegle, paysDesBiens } from "./regles-pays";

export const DELAI_MS = 90_000;
/** Un tour resté ouvert plus longtemps a perdu son instance : bien au-delà du délai de l'appel. */
export const BORNE_TOUR_MS = 3 * 60_000;
/** Ce que les gestes et les appels qui les suivent laissent au tour pour écrire sa fin avant sa borne. */
const MARGE_FIN_MS = 15_000;
/** Après un redémarrage, un tour ouvert fait attendre le suivant ; son échéance revient voir. */
const ATTENTE_TOUR_OUVERT_MS = 5_000;
/** L'historique d'un tour, en messages (en signes : FIL_SIGNES) ; les plus anciens tombent les premiers. */
const FIL_MESSAGES = 30;
const ESSAIS_LECTURE = 5;

/** Comment un tour s'est clos : son issue dans `tours`, et le compteur du jour. */
export const ISSUES = [
  "repondu", "alerte", "stop", "config_incomplete", "plafond_personne", "plafond_tours", "plafond_argent", "panne", "delai", "plafond_passerelle",
  "route_refusee", "identite", "retenu", "gestes", "question", "depasse", "main_prise", "bloquee", "effacee", "coupure", "interrompu",
] as const;
export type Issue = (typeof ISSUES)[number];

type Regle = "alerte" | "panne" | "main" | "identite" | "gestes";
interface Fin {
  issue: Issue;
  /** Le texte fixe de l'entreprise qui part, ou aucun. */
  regle?: Regle;
  /** La conversation passe à l'entreprise, sous cette raison. */
  raison?: Raison;
  /** La réponse du modèle, contrôlée ; ou retenue, avec son motif. La question d'un tour qui passe la main se garde ainsi, pour l'équipe. */
  reponse?: string;
  retenue?: { texte: string; motif: MotifControle | "decision" | "question" };
  /**
   * Vaut même si la personne a écrit depuis : une route refusée et une configuration incomplète passent toujours la main. Un mot
   * d'alerte arrivé entre-temps se lit alors à la fin (relisant), aucun autre tour ne viendra le juger.
   */
  oblige?: boolean;
  route?: string;
  cout: number;
}

interface Tour {
  id: number;
  ref: string;
  conversation: number;
  personne: number;
  vu: number;
  reprises: number;
  /** Ce que ce tour a réservé à son ouverture. */
  reserve: number;
  /** Les coupures de l'entreprise, relevées quand cet essai s'est mis à composer. */
  coupures?: number;
}
/** Ce que l'ouverture avait lu a changé : elle relit, déchiffrement compris. */
class Relire extends Error {}
/** La condition de fin ne tient plus : la réponse ne s'écrit pas. */
class Perdu extends Error {}
/** Le tour est déjà clos, ou repris par un autre essai : celui-ci n'écrit que sa dépense. */
class Tardif extends Error {}

const oublier = (m: Magasin, conversation: number, genre: string) => m.sql("DELETE FROM echeances WHERE conversation = ? AND genre = ?", conversation, genre);

// ---------- L'ouverture ----------

/** Ce dont l'ouverture dépend, lu d'un trait. */
function situation(m: Magasin, conversation: number) {
  const { etat, mention_due } = conversationDe(m, conversation);
  const attente = m.sql<{ id: number }>("SELECT id FROM messages WHERE conversation = ? AND etat = 'recu' AND tour IS NULL AND marque IS NULL", conversation).map((l) => l.id);
  return {
    coupee: m.coupee(),
    etat,
    mention_due,
    attente,
    sansReponse: attente.length ? sansReponse(m, conversation, attente) : [],
    ouvert: m.sql("SELECT id, ouvert_le, reprises FROM tours WHERE conversation = ? AND clos_le IS NULL", conversation).length > 0,
    quand: m.sql<{ quand: number }>("SELECT quand FROM echeances WHERE conversation = ? AND genre = ?", conversation, "tour")[0]?.quand ?? null,
  };
}
type Situation = ReturnType<typeof situation>;

/** Ce que les règles sans modèle disent des textes, lus une seule fois par ouverture. */
interface Lu {
  alerte: boolean;
  /** Ce qui attend n'est fait que de « stop ». */
  stop: boolean;
}
async function lireTextes(m: Magasin, s: Situation, config: ConfigEntreprise): Promise<Lu> {
  const textes = await clair(m, s.sansReponse);
  return { alerte: alerte(textes, config.mots.alerte), stop: textes.filter((_, n) => s.attente.includes(s.sansReponse[n].id)).every(estStop) };
}

type Verdict = { faire: "rien" | "attendre" | "couper" | "marquer" | "composer" } | { faire: "clore"; fin: Fin };
/** Un geste nécessaire ne peut pas partir : le texte de l'entreprise, et la main. */
const sansGeste = (cout: number): Fin => ({ issue: "gestes", regle: "gestes", raison: "gestes", route: "maison", cout });
/** Le modèle passe la main : le texte de l'entreprise, et la question pour l'équipe, si l'appel en porte une qui se montre. */
const passerLaMain = (question: string | null, cout: number): Fin => ({ issue: "question", regle: "main", raison: "question", ...(question && { retenue: { texte: question, motif: "question" } }), route: "maison", cout });
const panne = (issue: Plafond | "panne" | "delai" | "plafond_passerelle" | "interrompu", cout: number, route?: string): Fin => ({ issue, regle: "panne", raison: issue, cout, route });

/** Que faire de ce qui attend. L'ordre compte : une coupure arrête tout, et un mot d'alerte passe avant un tour ouvert et les plafonds. */
function juger(m: Magasin, s: Situation, lu: Lu, config: ConfigEntreprise, reserve: number, personne: number, maintenant: number): Verdict {
  if (s.coupee) return { faire: "couper" };
  if (s.etat !== "agent") return { faire: "marquer" };
  if (!s.attente.length) return { faire: "rien" };
  // L'alerte ne coûte rien et peut porter un numéro d'urgence : elle part même si le reste de la configuration manque.
  if (config.textes.alerte && config.textes.mention && lu.alerte) return { faire: "clore", fin: { issue: "alerte", regle: "alerte", raison: "alerte", cout: 0 } };
  if (s.ouvert) return { faire: "attendre" };
  if (manques(config).length) return { faire: "clore", fin: { issue: "config_incomplete", raison: "config_incomplete", cout: 0 } };
  if (lu.stop) return { faire: "clore", fin: { issue: "stop", cout: 0 } };
  const plafond = plafondAtteint(m, config.plafonds, reserve, personne, maintenant);
  return plafond ? { faire: "clore", fin: panne(plafond, 0) } : { faire: "composer" };
}

/** Ce que l'alarme sait des compositions en cours (alarme.ts). */
export interface Places {
  /** Une composition de cette conversation court-elle dans cette instance ? */
  vivante(): boolean;
  /** Prendre une place pour composer. Faux s'il n'en reste pas ; l'alarme la rend si l'ouverture n'aboutit pas. */
  prendre(): boolean;
}
/** Rien n'a été écrit : l'ouverture attend une place, ou la fin du tour de cette conversation. */
export type Attente = "place" | "tour";

/**
 * Ouvrir un tour sur les messages en attente d'une conversation. Les règles sans modèle se jugent et se closent ici, sans place : un
 * mot d'alerte n'attend ni les compositions des autres, ni celle de sa conversation. Rend la composition, que l'alarme mène.
 */
export async function ouvrir(x: Contexte, conversation: number, places: Places): Promise<(() => Promise<void>) | Attente | null> {
  const { m } = x;
  const { personne } = conversationDe(m, conversation);
  const p = await personneDuTour(m, personne);
  for (let n = 0; n < ESSAIS_LECTURE; n++)
    try {
      const config = await m.config();
      const s = situation(m, conversation);
      // Déjà servie, ou repoussée par un message arrivé depuis que l'alarme l'a lue.
      if (s.quand === null || s.quand > x.horloge()) return null;
      const tour = await tenter(x, conversation, personne, p, config, s, await lireTextes(m, s, config), places);
      return tour === null || typeof tour === "string" ? tour : () => composer(x, tour, p);
    } catch (e) {
      if (!(e instanceof Relire)) throw e;
    }
  throw new Error("ouverture sans cesse dépassée");
}

/** Écrire ce qui a été décidé, si rien n'a changé. Rend le tour à composer, s'il y en a un. */
async function tenter(x: Contexte, conversation: number, personne: number, p: Personne, config: ConfigEntreprise, s: Situation, lu: Lu, places: Places): Promise<Tour | Attente | null> {
  const { m } = x;
  const inchangee = () => JSON.stringify(situation(m, conversation)) === JSON.stringify(s);
  // Les gestes sont ceux de l'ouverture : la composition n'en offre pas de plus chers que cette réserve.
  const reserve = reserveTour(config, outilsDe(await offerts(m, config, p.role)));
  const ref = tirerSecret();
  let maintenant = 0;
  let v = { faire: "rien" } as Verdict;
  const fait = await m.ecrire<{ tour: Tour } | { clos: Fin } | Attente | null>(
    (): Texte[] => {
      if (!inchangee()) throw new Relire();
      maintenant = x.horloge();
      v = juger(m, s, lu, config, reserve, personne, maintenant);
      return [
        ...(v.faire === "couper" && s.etat === "agent" && s.attente.length ? [{ table: "signaux" as const, texte: donneesMain(p.canal, p.identifiant, "coupure") }] : []),
        ...(v.faire === "clore" ? textesDeFin(v.fin, config, s.mention_due === 1, p) : []),
      ];
    },
    (scelles) => {
      if (!inchangee()) throw new Relire();
      if (v.faire === "rien") oublier(m, conversation, "tour");
      else if (v.faire === "attendre" && places.vivante()) return "tour";
      else if (v.faire === "attendre") m.sql("UPDATE echeances SET quand = ? WHERE conversation = ? AND genre = ?", maintenant + ATTENTE_TOUR_OUVERT_MS, conversation, "tour");
      else if (v.faire === "marquer" || (v.faire === "couper" && !scelles.length)) marquerAttente(m, conversation, v.faire === "couper" ? "coupure" : "main");
      else if (v.faire === "couper") passerARepondre(m, { conversation, personne, raison: "coupure", signal: scelles[0], maintenant });
      if (v.faire !== "composer" && v.faire !== "clore") return null;

      // Les plafonds, relus : un autre tour a pu s'ouvrir, ou dépenser, pendant le chiffrement.
      if (JSON.stringify(juger(m, s, lu, config, reserve, personne, maintenant)) !== JSON.stringify(v)) throw new Depasse();
      if (v.faire === "composer" && !places.prendre()) return "place";
      // Un mot d'alerte clôt le tour ouvert : la réponse en route ne s'écrira pas.
      if (s.ouvert) fermer(m, conversation, "depasse", p.canal, maintenant);
      const vu = Math.max(...s.attente);
      const ligne = m.sql<{ id: number }>("INSERT INTO tours (ref, conversation, personne, vu, ouvert_le) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING RETURNING id", ref, conversation, personne, vu, maintenant)[0];
      if (!ligne) throw new Relire();
      const t: Tour = { id: ligne.id, ref, conversation, personne, vu, reprises: 0, reserve };
      m.sql("UPDATE messages SET tour = ? WHERE conversation = ? AND etat = 'recu' AND tour IS NULL AND marque IS NULL", t.id, conversation);
      oublier(m, conversation, "tour");
      compter(m, maintenant, "tour", p.canal);
      if (v.faire === "composer") {
        garderReserve(m, t.id, reserve);
        echoir(m, conversation, "reprise", maintenant + BORNE_TOUR_MS, maintenant);
        return { tour: t };
      }
      const { fin } = v as Extract<Verdict, { faire: "clore" }>;
      ecrireFin(m, t, fin, scelles, s.mention_due === 1, p.canal, maintenant);
      return { clos: fin };
    },
  );
  if (fait === null || typeof fait === "string") return fait;
  if ("tour" in fait) return fait.tour;
  if (fait.clos.issue === "config_incomplete") await noter(x, "configuration-incomplete");
  await envoyerApres(x, conversation);
  return null;
}

// ---------- La fin ----------

const visible = (f: Fin) => f.regle !== undefined || f.reponse !== undefined;

/** Les textes d'une fin, dans l'ordre où ecrireFin les pose : la mention, ce qui est retenu, ce qui part, le signal. */
function textesDeFin(f: Fin, config: ConfigEntreprise, mentionDue: boolean, p: Personne): Texte[] {
  const part = f.regle ? config.textes[f.regle] : f.reponse;
  // Aucun texte n'est inventé ici : sans le sien, le tour ne se clôt pas ainsi (manques).
  if (visible(f) && (!part || !config.textes.mention)) throw new Error("texte absent");
  const messages = [visible(f) && mentionDue ? config.textes.mention! : null, f.retenue?.texte ?? null, part ?? null].filter((t) => t !== null);
  return [...messages.map((texte) => ({ table: "messages" as const, texte })), ...(f.raison ? [{ table: "signaux" as const, texte: donneesMain(p.canal, p.identifiant, f.raison) }] : [])];
}

/**
 * La fin d'un tour, d'un bloc : la mention d'abord, la réponse, le passage de main, la clôture, la dépense. Ce qui part ne s'écrit
 * que si l'agent tient encore la main et si la personne n'a rien écrit depuis ; sinon tout est annulé.
 */
function ecrireFin(m: Magasin, t: Tour, f: Fin, scelles: Scelle[], mentionDue: boolean, canal: string, maintenant: number): void {
  const suite = [...scelles];
  const poser = (auteur: "agent" | "regle", regle: string | null, etat: "retenu" | "a_envoyer", motif: string | null) => {
    const s = suite.shift()!;
    m.rang(
      m.sql<{ id: number }>(
        "INSERT INTO messages (conversation, personne, canal, sens, auteur, regle, texte_c, etat, motif, tour, le) VALUES (?, ?, ?, 'sortant', ?, ?, ?, ?, ?, ?, ?) RETURNING id",
        t.conversation, t.personne, canal, auteur, regle, s.c, etat, motif, t.id, maintenant,
      ),
      s,
    );
  };
  if (visible(f) && mentionDue) poser("regle", "mention", "a_envoyer", null);
  if (f.retenue) poser("agent", null, "retenu", f.retenue.motif);
  if (visible(f)) {
    const s = suite.shift()!;
    const vu = f.oblige ? SANS_BORNE : t.vu;
    const ecrite =
      f.reponse !== undefined
        ? m.sql<{ id: number }>(
            "INSERT INTO messages (conversation, personne, canal, sens, auteur, genre, texte_c, etat, tour, le) SELECT ?1, ?2, ?3, 'sortant', 'agent', 'texte', ?4, 'a_envoyer', ?5, ?6 WHERE (SELECT etat FROM conversations WHERE id = ?1) = 'agent' AND EXISTS (SELECT 1 FROM tours WHERE id = ?5 AND clos_le IS NULL) AND NOT EXISTS (SELECT 1 FROM messages WHERE conversation = ?1 AND sens = 'entrant' AND id > ?7) RETURNING id",
            t.conversation, t.personne, canal, s.c, t.id, maintenant, vu,
          )
        : m.sql<{ id: number }>(
            "INSERT INTO messages (conversation, personne, canal, sens, auteur, regle, genre, texte_c, etat, tour, le) SELECT ?1, ?2, ?3, 'sortant', 'regle', ?8, 'texte', ?4, 'a_envoyer', ?5, ?6 WHERE (SELECT etat FROM conversations WHERE id = ?1) = 'agent' AND EXISTS (SELECT 1 FROM tours WHERE id = ?5 AND clos_le IS NULL) AND NOT EXISTS (SELECT 1 FROM messages WHERE conversation = ?1 AND sens = 'entrant' AND id > ?7) RETURNING id",
            t.conversation, t.personne, canal, s.c, t.id, maintenant, vu, f.regle!,
          );
    if (!ecrite.length) throw new Perdu();
    m.rang(ecrite, s);
    m.sql("UPDATE conversations SET mention_due = 0, dernier_le = ? WHERE id = ?", maintenant, t.conversation);
    echoir(m, t.conversation, "envoi", maintenant, maintenant);
  }
  if (f.raison && !passerARepondre(m, { conversation: t.conversation, personne: t.personne, raison: f.raison, signal: suite.shift()!, maintenant })) throw new Perdu();
  clore(m, t, f, canal, maintenant);
}

function clore(m: Magasin, t: Tour, f: Pick<Fin, "issue" | "route" | "cout">, canal: string, maintenant: number): void {
  // Un essai perdu a compté sa réserve à la reprise (reprendre) ; la ligne du tour porte le tout.
  m.sql("UPDATE tours SET clos_le = ?, issue = ?, route = ?, cout = ? WHERE id = ? AND clos_le IS NULL", maintenant, f.issue, f.route ?? null, f.cout + t.reprises * t.reserve, t.id);
  rendreReserve(m, t.id);
  oublier(m, t.conversation, "reprise");
  compter(m, maintenant, f.issue, canal);
  depenser(m, maintenant, f.cout);
}

/** Le tour est-il encore ouvert, et encore celui de cet essai ? Une reprise ou une prise de main a pu passer. */
function ouvertEncore(m: Magasin, t: Tour): boolean {
  const o = m.sql<{ id: number; reprises: number }>("SELECT id, ouvert_le, reprises FROM tours WHERE conversation = ? AND clos_le IS NULL", t.conversation)[0];
  return o?.id === t.id && o.reprises === t.reprises;
}
function verifier(m: Magasin, t: Tour): void {
  if (!ouvertEncore(m, t)) throw new Tardif();
}

/** Le dernier message d'une conversation. */
export const dernierDe = (m: Magasin, conversation: number): number => m.sql<{ id: number }>("SELECT id FROM messages WHERE conversation = ? ORDER BY id DESC LIMIT 1", conversation)[0]?.id ?? 0;

/** Un autre message est arrivé depuis que `dernier` a été lu ; null ne demande plus rien. */
function relu(m: Magasin, t: Tour, dernier: number | null): void {
  if (dernier !== null && dernierDe(m, t.conversation) !== dernier) throw new Relire();
}

/**
 * Écrire une fin qui passe la main, en sachant si la personne a laissé un mot d'alerte sans réponse : aucun tour ne le jugera après
 * elle. Un message arrivé pendant qu'elle s'écrit la fait recommencer.
 */
async function relisant(x: Contexte, t: Tour, config: ConfigEntreprise, ecrire: (alertee: boolean, dernier: number | null) => Promise<void>): Promise<void> {
  for (let n = 1; ; n++)
    try {
      const dernier = dernierDe(x.m, t.conversation);
      const alertee = !!config.textes.alerte && !!config.textes.mention && alerte(await clair(x.m, sansReponse(x.m, t.conversation, [])), config.mots.alerte);
      return await ecrire(alertee, n < ESSAIS_LECTURE ? dernier : null);
    } catch (e) {
      if (!(e instanceof Relire)) throw e;
    }
}

const finir = (x: Contexte, t: Tour, f: Fin, config: ConfigEntreprise, p: Personne): Promise<void> =>
  f.oblige ? relisant(x, t, config, (alertee, dernier) => conclure(x, t, alertee ? { ...f, regle: "alerte", raison: "alerte" } : f, config, p, dernier)) : conclure(x, t, f, config, p);

/** `dernier` : le dernier message lu avant de choisir le texte ; un autre arrivé depuis fait relire. */
async function conclure(x: Contexte, t: Tour, f: Fin, config: ConfigEntreprise, p: Personne, dernier: number | null = null): Promise<void> {
  const { m } = x;
  let mentionDue = false;
  try {
    await m.ecrire(
      () => {
        verifier(m, t);
        mentionDue = conversationDe(m, t.conversation).mention_due === 1;
        return textesDeFin(f, config, mentionDue, p);
      },
      (scelles) => {
        verifier(m, t);
        relu(m, t, dernier);
        // La coupure a pu passer pendant que l'agent composait, et même être levée : rien ne part.
        if (coupeeDepuis(m, t)) throw new Perdu();
        if ((conversationDe(m, t.conversation).mention_due === 1) !== mentionDue) throw new Depasse();
        ecrireFin(m, t, f, scelles, mentionDue, p.canal, x.horloge());
      },
    );
  } catch (e) {
    if (e instanceof Tardif) return compterTardif(x, t, f.cout);
    if (!(e instanceof Perdu)) throw e;
    return abandonner(x, t, f, config, p);
  }
  await envoyerApres(x, t.conversation);
}

/** Un essai dont le tour est déjà clos ou repris : celui qui l'a clos a compté la réserve, il reste ce qui la dépasse. */
function compterTardif(x: Contexte, t: Tour, cout: number): void {
  const plus = cout - t.reserve;
  if (plus <= 0) return;
  x.m.ctx.storage.transactionSync(() => {
    x.m.sql("UPDATE tours SET cout = cout + ? WHERE id = ?", plus, t.id);
    depenser(x.m, x.horloge(), plus);
  });
}

/** L'entreprise est coupée, ou l'a été depuis que cet essai compose. */
const coupeeDepuis = (m: Magasin, t: Tour): boolean => m.coupee() || (t.coupures !== undefined && t.coupures !== m.coupures);

/** Pourquoi la fin ne tient plus, ou null si elle tient. */
function perte(m: Magasin, t: Tour): "coupure" | "main_prise" | null {
  if (coupeeDepuis(m, t)) return "coupure";
  return conversationDe(m, t.conversation).etat === "agent" ? null : "main_prise";
}

/**
 * Clore sans la réponse : l'entreprise est coupée, la main est prise, ou la personne a écrit pendant que l'agent composait ; un autre
 * tour part alors sur tout ce qui attend. Une coupure passe la main ; levée depuis, elle laisse encore partir le texte d'alerte.
 */
async function abandonner(x: Contexte, t: Tour, f: Pick<Fin, "issue" | "route" | "cout">, config: ConfigEntreprise, p: Personne): Promise<void> {
  const { m } = x;
  let alertee = false;
  const situer = (mot: boolean) => {
    const { etat, mention_due } = conversationDe(m, t.conversation);
    const cause = perte(m, t) ?? ("depasse" as const);
    const passe = cause === "coupure" && etat === "agent";
    return { cause, passe, alertee: passe && mot && !m.coupee(), mentionDue: mention_due === 1 };
  };
  try {
    await relisant(x, t, config, async (mot, dernier) => {
      let vu: ReturnType<typeof situer>;
      // Une route refusée reste une route refusée : c'est elle que MEGGA doit voir.
      const fin = (): Fin => ({ issue: f.issue === "route_refusee" ? f.issue : vu.cause, route: f.route, cout: f.cout, ...(vu.alertee && { regle: "alerte", raison: "alerte", oblige: true }) });
      await m.ecrire(
        () => {
          verifier(m, t);
          vu = situer(mot);
          if (vu.alertee) return textesDeFin(fin(), config, vu.mentionDue, p);
          return vu.passe ? [{ table: "signaux", texte: donneesMain(p.canal, p.identifiant, "coupure") }] : [];
        },
        (scelles) => {
          verifier(m, t);
          relu(m, t, dernier);
          if (JSON.stringify(situer(mot)) !== JSON.stringify(vu)) throw new Depasse();
          const maintenant = x.horloge();
          if (vu.alertee) return ecrireFin(m, t, fin(), scelles, vu.mentionDue, p.canal, maintenant);
          if (vu.passe) passerARepondre(m, { conversation: t.conversation, personne: t.personne, raison: "coupure", signal: scelles[0], maintenant });
          clore(m, t, fin(), p.canal, maintenant);
        },
      );
      alertee = vu!.alertee;
    });
  } catch (e) {
    if (e instanceof Tardif) return compterTardif(x, t, f.cout);
    throw e;
  }
  if (alertee) await envoyerApres(x, t.conversation);
}

/** Envoyer aussitôt. Un envoi qui échoue garde son échéance : l'alarme y revient. Une conversation effacée n'a plus rien à envoyer. */
async function envoyerApres(x: Contexte, conversation: number): Promise<void> {
  try {
    await envoyer(x, conversation);
  } catch (e) {
    if (!x.m.prete() || existe(x.m, conversation)) await noter(x, "envoi-en-panne", { erreur: nomDe(e) });
  }
}

// ---------- La reprise ----------

/**
 * Un tour resté ouvert au-delà de sa borne : l'instance a redémarré pendant qu'il composait. Repris une fois ; la seconde, clos comme
 * une panne du modèle.
 */
export async function reprendre(x: Contexte, conversation: number): Promise<void> {
  const { m } = x;
  const ouvert = m.sql<Omit<Tour, "reserve"> & Record<string, SqlStorageValue>>("SELECT id, ref, conversation, personne, vu, reprises FROM tours WHERE conversation = ? AND clos_le IS NULL", conversation)[0];
  if (!ouvert) return void oublier(m, conversation, "reprise");
  const t: Tour = { ...ouvert, reserve: reserveDe(m, ouvert.id) };
  const p = await personneDuTour(m, t.personne);
  const maintenant = x.horloge();
  const reprise = m.ctx.storage.transactionSync(() => {
    if (!m.ecrites("UPDATE tours SET reprises = reprises + 1 WHERE id = ? AND clos_le IS NULL AND reprises = 0", t.id)) return false;
    // L'essai perdu a peut-être coûté : il compte sa réserve.
    depenser(m, maintenant, t.reserve);
    echoir(m, conversation, "reprise", maintenant + BORNE_TOUR_MS, maintenant);
    return true;
  });
  if (reprise) return composer(x, { ...t, reprises: 1 }, p);
  const config = await m.config();
  await finir(x, t, manques(config).length ? { issue: "config_incomplete", raison: "config_incomplete", oblige: true, cout: t.reserve } : panne("interrompu", t.reserve), config, p);
}

// ---------- La composition ----------

/** L'historique et les messages du tour, du plus ancien au plus récent : ce que la personne a écrit, ce que l'agent ou un humain a répondu. */
async function fil(m: Magasin, t: Tour): Promise<Message[]> {
  const lignes = m.sql<{ id: number; sens: string; auteur: string; genre: string; texte_c: string | null; etat: string }>("SELECT id, sens, auteur, genre, texte_c, etat, le FROM messages WHERE conversation = ? AND id < ? ORDER BY id DESC LIMIT ?", t.conversation, t.vu + 1, FIL_MESSAGES);
  const garde = lignes.filter((l) => l.texte_c !== null && (l.sens === "entrant" || (["agent", "humain"].includes(l.auteur) && RECUS.includes(l.etat))));
  const lus = await Promise.all(garde.map(async (l) => ({ role: l.sens === "entrant" ? ("titulaire" as const) : ("clone" as const), texte: await m.d(l.texte_c!, `messages:${l.id}:texte`) })));
  const messages: Message[] = [];
  let signes = 0;
  for (const { role, texte } of lus) {
    if (role === "titulaire" && estStop(texte)) continue;
    signes += signesFil(texte);
    if (signes > FIL_SIGNES) break;
    // Deux messages du même côté à la suite n'en font qu'un : le modèle maison attend qu'ils alternent.
    if (messages[0]?.role === role) messages[0].blocs.unshift({ type: "texte", texte });
    else messages.unshift({ role, blocs: [{ type: "texte", texte }] });
  }
  if (messages[0]?.role === "clone") messages.shift();
  return messages.map((x) => ({ role: x.role, blocs: [{ type: "texte", texte: x.blocs.map((b) => (b.type === "texte" ? b.texte : "")).join("\n\n") }] }));
}

/** Ce que l'entreprise déclare être un nom ou une coordonnée. Le nom de profil n'y entre pas : la personne l'a choisi. */
function connus(c: ConfigEntreprise): Connu[] {
  const de = (genre: Connu["genre"], l: string[]) => l.map((valeur) => ({ valeur, genre }));
  return [
    ...de("organisation", [c.noms.entreprise, ...c.noms.enseignes]),
    ...de("personne", [...c.noms.praticiens, ...c.noms.equipe]),
    ...de("adresse", c.coordonnees.adresses),
    ...de("telephone", c.coordonnees.telephones),
    ...de("courriel", c.coordonnees.courriels),
  ];
}

/** Ce que le tour a dépensé avec cet appel. Un coût qui ne se lit pas compte la réserve, qui couvre tout le tour : une dépense inconnue n'est jamais nulle. */
const avec = (depense: number, t: Tour, r?: Partial<ReponseModele> | null): number =>
  typeof r?.cout === "number" && Number.isFinite(r.cout) && r.cout >= 0 ? depense + Math.ceil(r.cout) : Math.max(depense, t.reserve);

/** Les outils demandés, si la réponse n'est que cela : bien formés, d'un modèle maison, pas plus que la borne. Sinon null. */
function demandesDe(r: ReponseModele): Extract<Bloc, { type: "outil" }>[] | null {
  if (r?.route !== "maison" || r.identite || r.motif?.startsWith("plafond") || r.arret !== "outils" || !Array.isArray(r.blocs) || typeof r.fil !== "string") return null;
  const l = r.blocs.filter((b) => b.type === "outil");
  return l.length && l.length <= DEMANDES_MAX && l.every((b) => typeof b.id === "string" && typeof b.nom === "string" && !!b.entree && typeof b.entree === "object" && !Array.isArray(b.entree)) ? l : null;
}

/**
 * Lire la réponse de la passerelle. Seule une réponse finie, écrite par un modèle maison, sans appel d'outil, va au contrôle. `lus` : ce
 * que les gestes de ce tour ont rendu ; `dits` : ce que le modèle leur a demandé ; `regles` : les règles lues, si l'outil s'offrait.
 */
function lireReponse(r: ReponseModele, m: Magasin, t: Tour, config: ConfigEntreprise, cout: number, lus: readonly string[], dits: readonly string[], regles: Lectures | null): Fin {
  // La route d'abord : partie ailleurs, la demande a quitté ce que l'entreprise permet, quoi que dise la réponse.
  if (r?.route !== "maison") return { issue: "route_refusee", regle: "panne", raison: "route_refusee", oblige: true, route: r?.route === "exterieur" ? "exterieur" : "inconnue", cout };
  const route = "maison";
  // La passerelle a mis sa réponse neutre, écrite pour un titulaire, à la place d'une réponse qui nommait la technique.
  if (r.identite) return { issue: "identite", regle: "identite", route, cout };
  if (r.motif?.startsWith("plafond")) return panne("plafond_passerelle", cout, route);
  if (r.arret !== "fin" || !Array.isArray(r.blocs) || r.blocs.some((b) => b.type !== "texte")) return panne("panne", cout, route);
  const texte = r.blocs.map((b) => (b.type === "texte" ? b.texte : "")).join("\n").trim();
  if (!texte) return panne("panne", cout, route);

  const v = controler(texte, config, lus, dits, regles);
  if (!v.ok) return { issue: "retenu", regle: "main", raison: "controle", retenue: { texte, motif: v.motif }, route, cout };
  // Clos par un humain, un blocage ou un effacement, le tour n'a plus rien à écrire ; la conversation n'est peut-être plus là.
  verifier(m, t);
  const recu = conversationDe(m, t.conversation);
  // La coupure ne se juge pas ici : l'écriture de fin la relit.
  const d = reponseEntreprise({
    texte, personne: String(t.personne), conversation: String(t.conversation), recu: { personne: String(recu.personne), conversation: String(t.conversation) },
    regles: [], pause: false, controlee: v.ok,
  });
  return d.part ? { issue: "repondu", reponse: texte, route, cout } : { issue: "retenu", regle: "main", raison: "controle", retenue: { texte, motif: "decision" }, route, cout };
}

/** Un message est-il arrivé depuis l'ouverture du tour ? */
const arriveDepuis = (m: Magasin, t: Tour): boolean => dernierDe(m, t.conversation) > t.vu;

/** Un geste de l'entreprise a-t-il rendu quelque chose dans un tour d'avant de cette conversation ? */
const gesteAvant = (m: Magasin, t: Tour): boolean =>
  m.sql("SELECT 1 FROM tours t JOIN appels_gestes a ON a.tour = t.id WHERE t.personne = ? AND t.conversation = ? AND t.id < ? AND a.issue = 'rendu' AND a.geste <> ? LIMIT 1", t.personne, t.conversation, t.id, LIRE_REGLE).length > 0;

/** Lire une règle demandée, et le noter. `biens` : ce que les gestes ont rendu jusque-là. */
async function mettreRegle(x: Contexte, t: Tour, p: Personne, metier: string, entree: Record<string, unknown>, regles: Lectures, biens: readonly string[], reste: boolean) {
  const debut = x.horloge();
  const pays = paysDesBiens(biens).map((b) => b.pays);
  if (bienRelu(biens)) regles.rappel = false;
  const { issue, ...rendu } = lireRegle(metier, entree, regles, pays, reste, new Date(debut).toISOString().slice(0, 10));
  // Passée la borne, rien ne s'écrit, comme pour un geste.
  if (!reste) return rendu;
  noterAppel(x, t.id, LIRE_REGLE, debut, issue);
  const lue = regles.lues.at(-1);
  if (issue === "rendu" && lue?.perimee) {
    compter(x.m, debut, "regle_a_relire", p.canal);
    await noter(x, "regle-a-relire", { pays: lue.fiche.pays, sujet: lue.fiche.sujet });
  }
  return rendu;
}

/** Appeler les gestes demandés, l'un après l'autre : un résultat par demande, une erreur pour celles qui passent `reste`. */
async function mener(x: Contexte, t: Tour, p: Personne, gestes: readonly GesteGarde[], demandes: Extract<Bloc, { type: "outil" }>[], reste: number, { metier, lus, regles }: { metier: string; lus: readonly string[]; regles: Lectures | null }, connaissances: Connu[], debut: number): Promise<Extract<Bloc, { type: "resultat" }>[] | "fermer" | "quitter"> {
  const { m } = x;
  // La personne elle-même : ses arguments ne la nomment pas plus qu'une autre.
  const d: Omit<Demande, "modele" | "arguments"> = {
    tour: t.id, personne: p, offerts: gestes, limite: debut + BORNE_TOUR_MS - MARGE_FIN_MS,
    connus: [
      ...connaissances,
      { valeur: p.identifiant, genre: /^\+?\d{7,15}$/.test(p.identifiant) ? "telephone" : "identifiant" },
      ...(p.nom_c ? [{ valeur: await m.d(p.nom_c, `personnes:${p.canal}:${p.empreinte}:nom`), genre: "personne" as const }] : []),
    ],
    tient: () => ouvertEncore(m, t) && !perte(m, t) && !arriveDepuis(m, t),
  };
  const resultats: Extract<Bloc, { type: "resultat" }>[] = [];
  if (regles) regles.refusee = false;
  for (const { id, nom, entree } of demandes) {
    if (regles && nom === LIRE_REGLE) {
      if (!d.tient()) return "quitter";
      const deja = [...lus, ...resultats.flatMap((b, i) => (b.erreur || demandes[i].nom === LIRE_REGLE ? [] : [b.contenu]))];
      resultats.push({ type: "resultat", id, ...(await mettreRegle(x, t, p, metier, entree, regles, deja, reste-- > 0)) });
      continue;
    }
    const r = reste-- > 0 ? await appelerGeste(x, { ...d, modele: nom, arguments: entree }) : { contenu: "Not done: no more lookups for this reply. Answer with what you have.", erreur: true as const };
    if (typeof r === "string") return r;
    resultats.push({ type: "resultat", id, ...r });
  }
  return resultats;
}

async function composer(x: Contexte, tour: Tour, p: Personne): Promise<void> {
  const { m, env } = x;
  const t: Tour = { ...tour, coupures: m.coupures };
  const config = await m.config();
  if (manques(config).length) {
    await noter(x, "configuration-incomplete");
    return finir(x, t, { issue: "config_incomplete", raison: "config_incomplete", oblige: true, cout: 0 }, config, p);
  }
  let f: Fin;
  let parti = false;
  let cout = 0;
  try {
    const debut = x.horloge();
    const langue = p.langue?.slice(0, 2).toLowerCase() ?? null;
    const variable = dossier({ maintenant: debut, langue: langue && LANGUES.includes(langue) ? langue : null });
    const tous = await offerts(m, config, p.role);
    // La liste ou la configuration a pu grandir depuis l'ouverture : ce que la réserve ne couvre pas ne s'offre pas.
    const gestes = reserveTour(config, outilsDe(tous)) <= t.reserve ? tous : [];
    const systeme = consignes(config, gestes.length > 0);
    const outils = outilsOfferts(config, outilsDe(gestes));
    let nouveaux = await fil(m, t);
    const connaissances = connus(config);
    const [{ passerelle: titulaire }, tache] = await Promise.all([empreintesDe(env, m.entreprise), m.empreinteTour(t.ref)]);
    const lus: string[] = [];
    const dits: string[] = [];
    // À part : un nombre d'une règle n'est pas un fait de l'entreprise, et un pays demandé n'est pas celui d'un bien.
    const regles: Lectures | null = outils.some((o) => o.nom === LIRE_REGLE) ? { lues: [], manquees: [], rappel: gesteAvant(m, t), message: nouveaux.at(-1)?.blocs.flatMap((b) => (b.type === "texte" ? [b.texte] : [])).join("\n") } : null;
    let reste = GESTES_MAX;
    let suite: string | undefined;
    for (let n = 0; ; n++) {
      // Rien n'attend entre cette relecture et l'appel : coupée ou reprise par un humain, l'entreprise ne fait plus rien composer.
      verifier(m, t);
      // Après un geste, un message arrivé depuis compte aussi : cette réponse ne partirait pas.
      if (perte(m, t) || (n && arriveDepuis(m, t))) return await abandonner(x, t, { issue: "coupure", cout }, config, p);
      const delai = n ? Math.min(x.delai, debut + BORNE_TOUR_MS - MARGE_FIN_MS - x.horloge()) : x.delai;
      if (delai <= 0) {
        f = panne("delai", cout);
        break;
      }
      parti = true;
      const r = await avantDelai(
        (async () => env.PASSERELLE.generer({ titulaire, tache, niveau: "strict", gamme: "standard", systeme, variable, outils, nouveaux, connus: connaissances, sortieMax: SORTIE_MAX, ...(suite !== undefined && { fil: suite }) }))(),
        delai,
      );
      parti = false;
      if (r === DELAI) {
        f = panne("delai", avec(cout, t));
        break;
      }
      cout = avec(cout, t, r);
      const demandes = demandesDe(r);
      const appel = demandes?.find((b) => b.nom === PASSER_LA_MAIN);
      // Les gestes demandés avec lui ne partent pas : plus personne n'en lirait la réponse.
      if (appel) {
        const question = questionDe(appel.entree);
        f = passerLaMain(question && questionSure(question, config, lus, dits) ? question : null, cout);
        break;
      }
      if (!demandes || !gestes.length) {
        f = lireReponse(r, m, t, config, cout, lus, dits, regles);
        break;
      }
      const resultats = n < GESTES_MAX ? await mener(x, t, p, gestes, demandes, reste, { metier: config.metier, lus, regles }, connaissances, debut) : "fermer";
      if (resultats === "quitter") {
        verifier(m, t);
        return await abandonner(x, t, { issue: "coupure", cout }, config, p);
      }
      if (resultats === "fermer") {
        f = sansGeste(cout);
        break;
      }
      reste -= demandes.length;
      const estRegle = (i: number) => regles !== null && demandes[i].nom === LIRE_REGLE;
      dits.push(...demandes.flatMap((b, i) => (estRegle(i) ? [] : [JSON.stringify(b.entree)])));
      lus.push(...resultats.flatMap((b, i) => (b.erreur || estRegle(i) ? [] : [b.contenu])));
      nouveaux = [{ role: "titulaire", blocs: resultats }];
      suite = r.fil;
    }
  } catch (e) {
    if (e instanceof Tardif) return compterTardif(x, t, cout);
    f = panne("panne", parti ? avec(cout, t) : cout);
    await noter(x, "tour-en-panne", { erreur: nomDe(e) });
  }
  if (f.issue === "route_refusee") await noter(x, "route-refusee", { alerte: 1, route: f.route! });
  await finir(x, t, f, config, p);
}
