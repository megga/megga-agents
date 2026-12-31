// Le tour d'une entreprise (plan 26.E, « Un tour », points 2 à 5) : ouvrir sur les messages en attente, faire composer, contrôler,
// écrire sous condition. L'alarme l'appelle, jamais une requête (alarme.ts).
//
// Une instance sert d'autres requêtes pendant chaque `await`. Ce qui a été lu avant se relit donc dans la transaction qui écrit : la
// coupure, l'état de la main, les messages arrivés, le tour lui-même.
//
// Ce fichier tient le seul appel à la passerelle de tout le Worker, et cet appel demande toujours le niveau strict. Un essai lit le
// code et refuse un second appel (test/entreprises/tour.test.ts).

import { reponseEntreprise } from "../../../commun/autonomie";
import type { Connu, Message, ReponseModele } from "../../../commun/modele";
import { empreintesDe, tirerSecret } from "../porte/routage";
import { type ConfigEntreprise, manques } from "./config";
import { consignes, dossier, LANGUES } from "./consignes";
import { controler, type MotifControle } from "./controle";
import { type Contexte, conversationDe, envoyer, type Personne, personneDuTour } from "./envoi";
import { Depasse, type Magasin, type Scelle, type Texte } from "./magasin";
import { donneesMain, marquerAttente, passerARepondre, type Raison } from "./main";
import { compter, depenser, type Plafond, plafondAtteint, RESERVE_TOUR } from "./plafonds";
import { alerte, estStop } from "./regles";

export const DELAI_MS = 90_000;
/** Un tour resté ouvert plus longtemps a perdu son instance : bien au-delà du délai de l'appel. */
export const BORNE_TOUR_MS = 3 * 60_000;
/** Après un redémarrage, un tour ouvert fait attendre le suivant ; son échéance revient voir. */
const ATTENTE_TOUR_OUVERT_MS = 5_000;
/** La sortie demandée au modèle : trois phrases, et sa réflexion. RESERVE_TOUR la compte. */
const SORTIE_MAX = 2_000;
/** L'historique d'un tour, en messages et en signes ; les plus anciens tombent les premiers. */
const FIL_MESSAGES = 30;
const FIL_SIGNES = 12_000;
const ESSAIS_OUVERTURE = 5;

/** Comment un tour s'est clos : son issue dans `tours`, et le compteur du jour. */
export const ISSUES = [
  "repondu", "alerte", "stop", "config_incomplete", "plafond_personne", "plafond_tours", "plafond_argent", "panne", "delai", "plafond_passerelle",
  "route_refusee", "identite", "retenu", "depasse", "main_prise", "coupure", "interrompu",
] as const;
export type Issue = (typeof ISSUES)[number];

type Regle = "alerte" | "panne" | "main" | "identite";
interface Fin {
  issue: Issue;
  /** Le texte fixe de l'entreprise qui part, ou aucun. */
  regle?: Regle;
  /** La conversation passe à l'entreprise, sous cette raison. */
  raison?: Raison;
  /** La réponse du modèle, contrôlée ; ou retenue, avec son motif. */
  reponse?: string;
  retenue?: { texte: string; motif: MotifControle | "decision" };
  /** Vaut même si la personne a écrit depuis : une route refusée passe toujours la main. */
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
}
/** Ce que l'ouverture avait lu a changé : elle relit, déchiffrement compris. */
class Relire extends Error {}
/** La condition de fin ne tient plus : la réponse ne s'écrit pas. */
class Perdu extends Error {}
/** Le tour est déjà clos, ou repris par un autre essai : celui-ci n'écrit que sa dépense. */
class Tardif extends Error {}

/** Une échéance de la conversation, posée ou reposée de neuf. */
function echoir(m: Magasin, conversation: number, genre: "reprise" | "envoi", quand: number, depuis: number): void {
  m.sql("INSERT INTO echeances (conversation, genre, quand, depuis) VALUES (?, ?, ?, ?) ON CONFLICT (conversation, genre) DO UPDATE SET quand = excluded.quand, depuis = excluded.depuis, essais = 0", conversation, genre, quand, depuis);
}
const oublier = (m: Magasin, conversation: number, genre: string) => m.sql("DELETE FROM echeances WHERE conversation = ? AND genre = ?", conversation, genre);

/** Une ligne du journal : une issue et des empreintes, jamais un texte, un nom ni le message d'une erreur. */
async function noter(x: Contexte, quoi: string, plus: Record<string, string | number> = {}): Promise<void> {
  const entreprise = (await empreintesDe(x.env, x.m.entreprise)).passerelle;
  console.log(JSON.stringify({ entreprises: quoi, entreprise, ...plus }));
}

// ---------- L'ouverture ----------

/** Ce dont l'ouverture dépend, lu d'un trait. */
function situation(m: Magasin, conversation: number) {
  const { etat, mention_due } = conversationDe(m, conversation);
  return {
    coupee: m.coupee(),
    etat,
    mention_due,
    attente: m.sql<{ id: number }>("SELECT id FROM messages WHERE conversation = ? AND etat = 'recu' AND tour IS NULL AND marque IS NULL", conversation).map((l) => l.id),
    ouvert: m.sql("SELECT id, ouvert_le, reprises FROM tours WHERE conversation = ? AND clos_le IS NULL", conversation).length > 0,
    quand: m.sql<{ quand: number }>("SELECT quand FROM echeances WHERE conversation = ? AND genre = ?", conversation, "tour")[0]?.quand ?? null,
  };
}
type Situation = ReturnType<typeof situation>;

/** Les textes en attente. Un message sans texte n'arrive pas par le canal d'essai. */
async function textesEnAttente(m: Magasin, conversation: number, attente: number[]): Promise<string[]> {
  if (!attente.length) return [];
  const lignes = m.sql<{ id: number; texte_c: string | null }>("SELECT id, sens, auteur, genre, texte_c, etat, le FROM messages WHERE conversation = ? AND id > ? ORDER BY id LIMIT ?", conversation, Math.min(...attente) - 1, -1);
  return Promise.all(lignes.filter((l) => l.texte_c !== null && attente.includes(l.id)).map((l) => m.d(l.texte_c!, `messages:${l.id}:texte`)));
}

type Verdict = { faire: "rien" | "attendre" | "couper" | "marquer" | "composer" } | { faire: "clore"; fin: Fin };
const panne = (issue: Plafond | "panne" | "delai" | "plafond_passerelle" | "interrompu", cout: number, route?: string): Fin => ({ issue, regle: "panne", raison: issue, cout, route });

/** Que faire de ce qui attend. L'ordre compte : une coupure arrête tout, et un mot d'alerte passe avant les plafonds. */
function juger(m: Magasin, s: Situation, textes: string[], config: ConfigEntreprise, personne: number, maintenant: number): Verdict {
  if (s.coupee) return { faire: "couper" };
  if (s.etat !== "agent") return { faire: "marquer" };
  if (!s.attente.length) return { faire: "rien" };
  if (s.ouvert) return { faire: "attendre" };
  // L'alerte ne coûte rien et peut porter un numéro d'urgence : elle part même si le reste de la configuration manque.
  if (config.textes.alerte && config.textes.mention && alerte(textes, config.mots.alerte)) return { faire: "clore", fin: { issue: "alerte", regle: "alerte", raison: "alerte", cout: 0 } };
  if (manques(config).length) return { faire: "clore", fin: { issue: "config_incomplete", raison: "config_incomplete", cout: 0 } };
  if (textes.every(estStop)) return { faire: "clore", fin: { issue: "stop", cout: 0 } };
  const plafond = plafondAtteint(m, config.plafonds, personne, maintenant);
  return plafond ? { faire: "clore", fin: panne(plafond, 0) } : { faire: "composer" };
}

/** Ouvrir un tour sur les messages en attente d'une conversation, et le mener au bout. */
export async function ouvrir(x: Contexte, conversation: number): Promise<void> {
  const { m } = x;
  const { personne } = conversationDe(m, conversation);
  const p = await personneDuTour(m, personne);
  for (let n = 0; n < ESSAIS_OUVERTURE; n++)
    try {
      const config = await m.config();
      const s = situation(m, conversation);
      // Déjà servie, ou repoussée par un message arrivé depuis que l'alarme l'a lue.
      if (s.quand === null || s.quand > x.horloge()) return;
      const tour = await tenter(x, conversation, personne, p, config, s, await textesEnAttente(m, conversation, s.attente));
      if (tour) await composer(x, tour, p);
      return;
    } catch (e) {
      if (!(e instanceof Relire)) throw e;
    }
  throw new Error("ouverture sans cesse dépassée");
}

/** Écrire ce qui a été décidé, si rien n'a changé. Rend le tour à composer, s'il y en a un. */
async function tenter(x: Contexte, conversation: number, personne: number, p: Personne, config: ConfigEntreprise, s: Situation, textes: string[]): Promise<Tour | null> {
  const { m } = x;
  const inchangee = () => JSON.stringify(situation(m, conversation)) === JSON.stringify(s);
  const stopNeuf = () => textes.some(estStop) && !m.sql("SELECT id FROM stops WHERE canal = ? AND identifiant_e = ? AND leve_le IS NULL", p.canal, p.empreinte).length;
  const ref = tirerSecret();
  let maintenant = 0;
  let v = { faire: "rien" } as Verdict;
  let stop = false;
  const fait = await m.ecrire<{ tour: Tour } | { clos: Fin } | null>(
    (): Texte[] => {
      if (!inchangee()) throw new Relire();
      maintenant = x.horloge();
      v = juger(m, s, textes, config, personne, maintenant);
      stop = (v.faire === "composer" || v.faire === "clore") && stopNeuf();
      return [
        ...(stop ? [{ table: "signaux" as const, texte: JSON.stringify({ canal: p.canal, personne: p.identifiant }) }] : []),
        ...(v.faire === "couper" && s.etat === "agent" && s.attente.length ? [{ table: "signaux" as const, texte: donneesMain(p.canal, p.identifiant, "coupure") }] : []),
        ...(v.faire === "clore" ? textesDeFin(v.fin, config, s.mention_due === 1, p) : []),
      ];
    },
    (scelles) => {
      if (!inchangee()) throw new Relire();
      if (v.faire === "rien") oublier(m, conversation, "tour");
      else if (v.faire === "attendre") m.sql("UPDATE echeances SET quand = ? WHERE conversation = ? AND genre = ?", maintenant + ATTENTE_TOUR_OUVERT_MS, conversation, "tour");
      else if (v.faire === "marquer" || (v.faire === "couper" && !scelles.length)) marquerAttente(m, conversation, v.faire === "couper" ? "coupure" : "main");
      else if (v.faire === "couper") passerARepondre(m, { conversation, personne, raison: "coupure", signal: scelles[0], maintenant });
      if (v.faire !== "composer" && v.faire !== "clore") return null;

      // Les plafonds, relus : un autre tour a pu s'ouvrir, ou dépenser, pendant le chiffrement.
      if (JSON.stringify(juger(m, s, textes, config, personne, maintenant)) !== JSON.stringify(v)) throw new Depasse();
      const vu = Math.max(...s.attente);
      const ligne = m.sql<{ id: number }>("INSERT INTO tours (ref, conversation, personne, vu, ouvert_le) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING RETURNING id", ref, conversation, personne, vu, maintenant)[0];
      if (!ligne) throw new Relire();
      const t: Tour = { id: ligne.id, ref, conversation, personne, vu, reprises: 0 };
      m.sql("UPDATE messages SET tour = ? WHERE conversation = ? AND etat = 'recu' AND tour IS NULL AND marque IS NULL", t.id, conversation);
      oublier(m, conversation, "tour");
      compter(m, maintenant, "tour", p.canal);
      if (stop) poserStop(m, p, personne, scelles.shift()!, maintenant);
      if (v.faire === "composer") {
        echoir(m, conversation, "reprise", maintenant + BORNE_TOUR_MS, maintenant);
        return { tour: t };
      }
      const { fin } = v as Extract<Verdict, { faire: "clore" }>;
      ecrireFin(m, t, fin, scelles, s.mention_due === 1, p.canal, maintenant);
      return { clos: fin };
    },
  );
  if (fait && "clos" in fait) {
    if (fait.clos.issue === "config_incomplete") await noter(x, "configuration-incomplete");
    await envoyerApres(x, conversation);
  }
  return fait && "tour" in fait ? fait.tour : null;
}

/** Le « stop » d'une personne, gardé pour les envois programmés (E7), et son signal. */
function poserStop(m: Magasin, p: Personne, personne: number, signal: Scelle, maintenant: number): void {
  m.sql("INSERT INTO stops (canal, identifiant_e, source, le) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING", p.canal, p.empreinte, "personne", maintenant);
  m.rang(m.sql<{ id: number }>("INSERT INTO signaux (genre, personne, donnees_c, prochain_le, cree_le) VALUES ('stop_pose', ?1, ?2, ?3, ?3) RETURNING id", personne, signal.c, maintenant), signal);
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

const SANS_BORNE = Number.MAX_SAFE_INTEGER;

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
  m.sql("UPDATE tours SET clos_le = ?, issue = ?, route = ?, cout = ? WHERE id = ? AND clos_le IS NULL", maintenant, f.issue, f.route ?? null, f.cout + t.reprises * RESERVE_TOUR, t.id);
  oublier(m, t.conversation, "reprise");
  compter(m, maintenant, f.issue, canal);
  depenser(m, maintenant, f.cout);
}

/** Le tour est-il encore ouvert, et encore celui de cet essai ? Une reprise ou une prise de main a pu passer. */
function verifier(m: Magasin, t: Tour): void {
  const o = m.sql<{ id: number; reprises: number }>("SELECT id, ouvert_le, reprises FROM tours WHERE conversation = ? AND clos_le IS NULL", t.conversation)[0];
  if (o?.id !== t.id || o.reprises !== t.reprises) throw new Tardif();
}

async function finir(x: Contexte, t: Tour, f: Fin, config: ConfigEntreprise, p: Personne): Promise<void> {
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
        // La coupure a pu passer pendant que l'agent composait : rien ne part.
        if (m.coupee()) throw new Perdu();
        if ((conversationDe(m, t.conversation).mention_due === 1) !== mentionDue) throw new Depasse();
        ecrireFin(m, t, f, scelles, mentionDue, p.canal, x.horloge());
      },
    );
  } catch (e) {
    if (e instanceof Tardif) return compterTardif(x, t, f.cout);
    if (!(e instanceof Perdu)) throw e;
    return abandonner(x, t, f, p);
  }
  await envoyerApres(x, t.conversation);
}

/** Un essai dont le tour est déjà clos ou repris : celui qui l'a clos a compté la réserve, il reste ce qui la dépasse. */
function compterTardif(x: Contexte, t: Tour, cout: number): void {
  if (cout <= RESERVE_TOUR) return;
  x.m.ctx.storage.transactionSync(() => {
    x.m.sql("UPDATE tours SET cout = cout + ? WHERE id = ?", cout - RESERVE_TOUR, t.id);
    depenser(x.m, x.horloge(), cout - RESERVE_TOUR);
  });
}

/** Pourquoi la fin ne tient plus, ou null si elle tient. */
function perte(m: Magasin, t: Tour): "coupure" | "main_prise" | null {
  if (m.coupee()) return "coupure";
  return conversationDe(m, t.conversation).etat === "agent" ? null : "main_prise";
}

/**
 * Clore sans rien envoyer : l'entreprise est coupée, la main est prise, ou la personne a écrit pendant que l'agent composait ; un
 * autre tour part alors sur tout ce qui attend.
 */
async function abandonner(x: Contexte, t: Tour, f: Pick<Fin, "issue" | "route" | "cout">, p: Personne): Promise<void> {
  const { m } = x;
  let cause: "coupure" | "main_prise" | "depasse";
  let passe = false;
  const lire = () => ({ cause: perte(m, t) ?? ("depasse" as const), agent: conversationDe(m, t.conversation).etat === "agent" });
  try {
    await m.ecrire(
      () => {
        verifier(m, t);
        const l = lire();
        cause = l.cause;
        passe = cause === "coupure" && l.agent;
        return passe ? [{ table: "signaux", texte: donneesMain(p.canal, p.identifiant, "coupure") }] : [];
      },
      ([signal]) => {
        verifier(m, t);
        const l = lire();
        if (l.cause !== cause || (cause === "coupure" && l.agent) !== passe) throw new Depasse();
        const maintenant = x.horloge();
        if (passe) passerARepondre(m, { conversation: t.conversation, personne: t.personne, raison: "coupure", signal, maintenant });
        // Une route refusée reste une route refusée : c'est elle que MEGGA doit voir.
        clore(m, t, { ...f, issue: f.issue === "route_refusee" ? f.issue : cause }, p.canal, maintenant);
      },
    );
  } catch (e) {
    if (e instanceof Tardif) return compterTardif(x, t, f.cout);
    throw e;
  }
}

/** Envoyer aussitôt. Un envoi qui échoue garde son échéance : l'alarme y revient. */
async function envoyerApres(x: Contexte, conversation: number): Promise<void> {
  try {
    await envoyer(x, conversation);
  } catch (e) {
    console.log(JSON.stringify({ entreprises: "envoi-en-panne", erreur: (e as Error)?.name ?? "inconnue" }));
  }
}

// ---------- La reprise ----------

/**
 * Un tour resté ouvert au-delà de sa borne : l'instance a redémarré pendant qu'il composait. Repris une fois ; la seconde, clos comme
 * une panne du modèle.
 */
export async function reprendre(x: Contexte, conversation: number): Promise<void> {
  const { m } = x;
  const t = m.sql<Tour & Record<string, SqlStorageValue>>("SELECT id, ref, conversation, personne, vu, reprises FROM tours WHERE conversation = ? AND clos_le IS NULL", conversation)[0];
  if (!t) return void oublier(m, conversation, "reprise");
  const p = await personneDuTour(m, t.personne);
  const maintenant = x.horloge();
  const reprise = m.ctx.storage.transactionSync(() => {
    if (!m.ecrites("UPDATE tours SET reprises = reprises + 1 WHERE id = ? AND clos_le IS NULL AND reprises = 0", t.id)) return false;
    // L'essai perdu a peut-être coûté : il compte sa réserve.
    depenser(m, maintenant, RESERVE_TOUR);
    echoir(m, conversation, "reprise", maintenant + BORNE_TOUR_MS, maintenant);
    return true;
  });
  if (reprise) return composer(x, { ...t, reprises: 1 }, p);
  const config = await m.config();
  await finir(x, t, manques(config).length ? { issue: "config_incomplete", raison: "config_incomplete", cout: RESERVE_TOUR } : panne("interrompu", RESERVE_TOUR), config, p);
}

// ---------- La composition ----------

/** L'historique et les messages du tour, du plus ancien au plus récent : ce que la personne a écrit, ce que l'agent ou un humain a répondu. */
async function fil(m: Magasin, t: Tour): Promise<Message[]> {
  const lignes = m.sql<{ id: number; sens: string; auteur: string; genre: string; texte_c: string | null; etat: string }>("SELECT id, sens, auteur, genre, texte_c, etat, le FROM messages WHERE conversation = ? AND id < ? ORDER BY id DESC LIMIT ?", t.conversation, t.vu + 1, FIL_MESSAGES);
  const garde = lignes.filter((l) => l.texte_c !== null && (l.sens === "entrant" || (["agent", "humain"].includes(l.auteur) && ["envoye", "remis", "lu"].includes(l.etat))));
  const lus = await Promise.all(garde.map(async (l) => ({ role: l.sens === "entrant" ? ("titulaire" as const) : ("clone" as const), texte: await m.d(l.texte_c!, `messages:${l.id}:texte`) })));
  const messages: Message[] = [];
  let signes = 0;
  for (const { role, texte } of lus) {
    if (role === "titulaire" && estStop(texte)) continue;
    signes += texte.length;
    if (messages.length && signes > FIL_SIGNES) break;
    // Deux messages du même côté à la suite n'en font qu'un : le modèle maison attend qu'ils alternent.
    if (messages[0]?.role === role) messages[0].blocs.unshift({ type: "texte", texte });
    else messages.unshift({ role, blocs: [{ type: "texte", texte }] });
  }
  if (messages[0]?.role === "clone") messages.shift();
  return messages.map((x) => ({ role: x.role, blocs: [{ type: "texte", texte: x.blocs.map((b) => (b.type === "texte" ? b.texte : "")).join("\n\n") }] }));
}

/** Ce que l'instance sait être un nom ou une coordonnée. Le nom de profil n'entre que là : ailleurs, il pèserait comme une consigne. */
function connus(c: ConfigEntreprise, nom: string | null): Connu[] {
  const de = (genre: Connu["genre"], l: string[]) => l.map((valeur) => ({ valeur, genre }));
  return [
    ...de("organisation", [c.noms.entreprise, ...c.noms.enseignes]),
    ...de("personne", [...c.noms.praticiens, ...c.noms.equipe, ...(nom ? [nom] : [])]),
    ...de("adresse", c.coordonnees.adresses),
    ...de("telephone", c.coordonnees.telephones),
    ...de("courriel", c.coordonnees.courriels),
  ];
}

const DELAI = Symbol("délai");
async function avantDelai<T>(appel: Promise<T>, delai: number): Promise<T | typeof DELAI> {
  let minuteur: ReturnType<typeof setTimeout> | undefined;
  // La réponse qui arrive après son délai n'est lue par personne ; son échec non plus.
  appel.catch(() => undefined);
  try {
    return await Promise.race([appel, new Promise<typeof DELAI>((r) => (minuteur = setTimeout(() => r(DELAI), delai)))]);
  } finally {
    clearTimeout(minuteur);
  }
}

/** Le coût rendu, ou la réserve s'il ne se lit pas : une dépense inconnue n'est jamais nulle. */
const coutDe = (r: Partial<ReponseModele> | null | undefined): number => (typeof r?.cout === "number" && Number.isFinite(r.cout) && r.cout >= 0 ? Math.ceil(r.cout) : RESERVE_TOUR);

/** Lire la réponse de la passerelle. Seule une réponse finie, écrite par un modèle maison, sans appel d'outil, va au contrôle. */
function lireReponse(r: ReponseModele, m: Magasin, t: Tour, config: ConfigEntreprise): Fin {
  const cout = coutDe(r);
  // La route d'abord : partie ailleurs, la demande a quitté ce que l'entreprise permet, quoi que dise la réponse.
  if (r?.route !== "maison") return { issue: "route_refusee", regle: "panne", raison: "route_refusee", oblige: true, route: r?.route === "exterieur" ? "exterieur" : "inconnue", cout };
  const route = "maison";
  // La passerelle a mis sa réponse neutre, écrite pour un titulaire, à la place d'une réponse qui nommait la technique.
  if (r.identite) return { issue: "identite", regle: "identite", route, cout };
  if (r.motif?.startsWith("plafond")) return panne("plafond_passerelle", cout, route);
  if (r.arret !== "fin" || !Array.isArray(r.blocs) || r.blocs.some((b) => b.type !== "texte")) return panne("panne", cout, route);
  const texte = r.blocs.map((b) => (b.type === "texte" ? b.texte : "")).join("\n").trim();
  if (!texte) return panne("panne", cout, route);

  const v = controler(texte, config);
  if (!v.ok) return { issue: "retenu", regle: "main", raison: "controle", retenue: { texte, motif: v.motif }, route, cout };
  const recu = conversationDe(m, t.conversation);
  // La coupure ne se juge pas ici : l'écriture de fin la relit.
  const d = reponseEntreprise({
    texte, personne: String(t.personne), conversation: String(t.conversation), recu: { personne: String(recu.personne), conversation: String(t.conversation) },
    regles: [], pause: false, controlee: v.ok,
  });
  return d.part ? { issue: "repondu", reponse: texte, route, cout } : { issue: "retenu", regle: "main", raison: "controle", retenue: { texte, motif: "decision" }, route, cout };
}

async function composer(x: Contexte, t: Tour, p: Personne): Promise<void> {
  const { m, env } = x;
  const config = await m.config();
  if (manques(config).length) {
    await noter(x, "configuration-incomplete");
    return finir(x, t, { issue: "config_incomplete", raison: "config_incomplete", cout: 0 }, config, p);
  }
  let f: Fin;
  let parti = false;
  try {
    const maintenant = x.horloge();
    const langue = p.langue?.slice(0, 2).toLowerCase() ?? null;
    const systeme = consignes(config);
    const variable = dossier({ maintenant, langue: langue && LANGUES.includes(langue) ? langue : null });
    const nouveaux = await fil(m, t);
    const [{ passerelle: titulaire }, tache] = await Promise.all([empreintesDe(env, m.entreprise), m.empreinteTour(t.ref)]);
    // Rien n'attend entre cette relecture et l'appel : coupée ou reprise par un humain, l'entreprise ne fait plus rien composer.
    verifier(m, t);
    if (perte(m, t)) return await abandonner(x, t, { issue: "coupure", cout: 0 }, p);
    parti = true;
    const r = await avantDelai(
      (async () => env.PASSERELLE.generer({ titulaire, tache, niveau: "strict", gamme: "standard", systeme, variable, outils: [], nouveaux, connus: connus(config, p.nom), sortieMax: SORTIE_MAX }))(),
      x.delai,
    );
    f = r === DELAI ? panne("delai", RESERVE_TOUR) : lireReponse(r, m, t, config);
  } catch (e) {
    if (e instanceof Tardif) return;
    f = panne("panne", parti ? RESERVE_TOUR : 0);
    await noter(x, "tour-en-panne", { erreur: e instanceof Error ? e.name : "inconnue" });
  }
  if (f.issue === "route_refusee") await noter(x, "route-refusee", { alerte: 1, route: f.route! });
  await finir(x, t, f, config, p);
}
