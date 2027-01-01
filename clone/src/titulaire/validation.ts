// La file « À valider » et le journal, tels que le titulaire les lit (lot C4.1) : chaque action dite par ses éléments
// (la console en fait une phrase), ce qui l'a provoquée, l'aperçu exact de ce qui partira, et le lot pour un genre déjà sûr.
// Repris du lot 9.1 : une proposition ne se tranche qu'une fois, son entrée est vidée dès qu'elle est close, son expiration
// est écrite au journal. Rien de tout cela ne sort de l'instance : MEGGA n'en voit que des nombres.

import { adresseExpediteur } from "../../commun/expediteur";
import { repos } from "./agents";
import { decider, type Domaine, type Genre } from "./autonomie";
import { b64url, ecritureBoite } from "./comptes";
import { controleGarde } from "./controle";
import { citerDesigne, numero } from "./entetes";
import { type Piece, piecesVues } from "./documents";
import { signature } from "./mains";
import type { Magasin } from "./magasin";
import type { Cause, Motif } from "./moteur";
import { adresseSeule, destinatairesInconnus, reglesDures, texteDe, textesPourRegles } from "./moteur";
import * as photos from "./photos";
import { apresDecision } from "./reprise";
import { aEnvoyer, ecritureLueDuSas, estTiers, nomBrutVu, outilVuDehors } from "./tiers";
import { nommer, type Noms, pairesRelues, type Vu } from "./noms-vus";

/** Le nombre de décisions du titulaire, toutes « oui » sans retouche, qui rendent un genre d'action sûr pour le lot. */
export const LOT_APRES = 5;

export type Contact = { adresse: string; nom: string | null };
export type MailVu = { de: Contact; sujet: string } | null;
export type EvenementVu = { titre: string; debut: string; fin: string; avec: string[] } | null;

export type Apercu =
  /** pieces (sous-lot W4) : les pièces jointes, chacune par son nom, son type et sa taille en octets. */
  | { outil: "envoyer_mail"; a: Contact; sujet: string; corps: string; reponseA: MailVu; signature?: string; pieces?: Omit<Piece, "id">[] }
  | { outil: "archiver_mail"; mail: MailVu }
  | { outil: "creer_evenement"; titre: string; debut: string; fin: string; avec: Contact[] }
  | { outil: "etiqueter_mail"; mail: MailVu; etiquette: string }
  | { outil: "modifier_evenement"; evenement: EvenementVu; titre?: string; debut?: string; fin?: string }
  | { outil: "repondre_invitation"; evenement: EvenementVu; reponse: string }
  /**
   * Un appel tiers : ses arguments exacts, ce qui partira ; noms (sous-lot 26.6, noms-vus.ts) : pour un argument dont la
   * valeur est un identifiant lu dans le même service par la même tâche, le nom lu avec lui (pour un tableau, un nom par
   * élément, null sans nom).
   */
  | { outil: string; serveur: string; nom: string; arguments: Record<string, unknown>; noms?: Noms }
  /**
   * La réponse à la question d'une entreprise (docs/pont-agent-clone.md) : la question en entier, qui la pose, et la réponse
   * que le titulaire valide ou corrige. Tout ce qui partira se lit sur la carte.
   */
  | { outil: "repondre_question"; question: string; de: string | null; sujet: string | null; corps: string }
  | { outil: string };

export type CauseLisible =
  | { genre: "demande"; texte: string }
  | { genre: "mail"; de: Contact; sujet: string }
  | { genre: "mail" }
  | { genre: "mission" }
  /** Une routine (lot E) : son titre, s'il en a un (la routine dite, schéma 25), jamais sa consigne. */
  /** `relais` : l'agent dont le clone a repris le travail (la routine à relais) ; il a pu lire des contenus d'autres. */
  | { genre: "routine"; titre?: string; relais?: number }
  | { genre: "regle" }
  /** L'agent d'une entreprise a passé la question d'un visiteur au titulaire (docs/pont-agent-clone.md). */
  | { genre: "entreprise" };

/** Le nom de chaque adresse confirmée du portrait. */
export async function annuaire(m: Magasin): Promise<Map<string, string>> {
  const a = new Map<string, string>();
  // Les personnes confirmées seulement : un nom tiré d'un mail reçu est écrit par son expéditeur. La première gagne.
  for (const p of m.sql<{ nom_c: string; courriel_c: string | null }>("SELECT nom_c, courriel_c FROM personnes WHERE courriel_c IS NOT NULL AND confirme = 1 ORDER BY id")) {
    const courriel = (await m.d(p.courriel_c as string, "personnes:courriel")).trim().toLowerCase();
    if (courriel && !a.has(courriel)) a.set(courriel, await m.d(p.nom_c, "personnes:nom"));
  }
  return a;
}

const nomme = (adresse: string, annu: Map<string, string>): Contact => ({ adresse, nom: annu.get(adresse.toLowerCase()) ?? null });

/**
 * L'expéditeur d'un mail, « Julie Martin <julie@x.fr> » ou « julie@x.fr » : l'adresse, et le nom confirmé du portrait, sinon
 * aucun. Jamais le nom écrit dans le champ : l'expéditeur l'écrit comme il veut (« Votre banque »). Sans adresse lisible, vide.
 */
export const contact = (champ: string, annu: Map<string, string>): Contact => nomme(adresseExpediteur(champ) ?? "", annu);
/** Un destinataire ou un invité, de même : son champ a passé moteur.adresseSeule avant d'être proposé. */
const destinataire = (champ: string, annu: Map<string, string>): Contact => nomme(adresseSeule(champ) ?? champ.trim(), annu);

/** Un mail par son numéro ; `fige`, son identifiant noté à la proposition (mains.figer) : un autre mail ne se montre pas à sa place. */
async function mailVu(m: Magasin, id: unknown, annu: Map<string, string>, fige?: unknown): Promise<MailVu> {
  const x = m.sql<{ externe: string | null; de_c: string; sujet_c: string }>("SELECT externe, de_c, sujet_c FROM mails WHERE id = ?", numero(id))[0];
  // Des en-têtes vidés (entetes.ts) : un mail, sans rien à en montrer.
  if (!x || (fige !== undefined && x.externe !== fige) || (x.de_c === "" && x.sujet_c === "")) return null;
  return { de: contact(await m.d(x.de_c, "mails:de"), annu), sujet: await m.d(x.sujet_c, "mails:sujet") };
}

const s = (v: unknown) => (typeof v === "string" ? v : "");

/** Un événement de l'agenda par son numéro : titre, heures et invités, tels que l'instance les connaît. */
async function evenementVu(m: Magasin, id: unknown, avant?: unknown): Promise<EvenementVu> {
  // Figé à rien à la proposition (un numéro qui ne menait à aucun événement) : aucun événement, jamais un autre.
  if (avant === null) return null;
  const v = m.sql<{ titre_c: string; debut: string; fin: string; avec_c: string | null }>("SELECT titre_c, debut, fin, avec_c FROM evenements WHERE id = ?", numero(id))[0];
  // Figé à la proposition (figer) : l'événement tel qu'il était avant l'action, même une fois changé.
  const a = avant && typeof avant === "object" ? (avant as { titre?: unknown; debut?: unknown; fin?: unknown }) : null;
  // Vidé depuis (entetes.ts), et rien de figé : aucun événement à montrer.
  if (!a && (!v || v.titre_c === "")) return null;
  return {
    titre: typeof a?.titre === "string" ? a.titre : v ? await m.d(v.titre_c, "evenements:titre") : "",
    debut: typeof a?.debut === "string" ? a.debut : (v?.debut ?? ""),
    fin: typeof a?.fin === "string" ? a.fin : (v?.fin ?? ""),
    avec: Array.isArray((a as { avec?: unknown } | null)?.avec)
      ? ((a as { avec: unknown[] }).avec.map(String))
      : v?.avec_c
        ? (JSON.parse(await m.d(v.avec_c, "evenements:avec")) as string[])
        : [],
  };
}

/** Un objet JSON, ou {} pour tout le reste (illisible, null, tableau, texte). */
function objet(t: string): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(t);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/**
 * Ce que le journal garde d'une action qui n'est pas partie (refusée, expirée) : à qui et quoi, jamais le texte (repris du
 * lot 9.1 : l'entrée d'une demande close est vidée).
 */
export function sansTexte(e: Record<string, unknown>): Record<string, unknown> {
  const { corps: _corps, ...reste } = e;
  return reste;
}

/** L'agent qui a mené une tâche (lot A du multi-agents) : le clone (1) pour une tâche sans agent ou introuvable. */
export const agentDeTache = (m: Magasin, tache: string | null): number =>
  (tache ? m.sql<{ agent: number | null }>("SELECT agent FROM taches WHERE id = ?", tache)[0]?.agent : null) ?? 1;

/**
 * Ce qui partira, tel quel : pour un mail, l'adresse, le sujet et le texte entiers, et ses pièces jointes (sous-lot W4) lues
 * chez `agent`, celui qui envoie.
 */
export async function apercu(m: Magasin, outil: string, e: Record<string, unknown>, annu: Map<string, string>, agent = 1): Promise<Apercu> {
  switch (outil) {
    case "envoyer_mail": {
      const pieces = Array.isArray(e.pieces) && e.pieces.length ? (await piecesVues(m, agent, e.pieces)).map(({ nom, type, taille }) => ({ nom, type, taille })) : [];
      return {
        outil,
        a: destinataire(s(e.a), annu),
        sujet: s(e.sujet),
        corps: s(e.corps),
        reponseA: e.en_reponse_a === undefined ? null : await mailVu(m, e.en_reponse_a, annu, e.gmail_reponse),
        // Chez Gmail (lot C4.2), la signature discrète part avec le texte : l'aperçu la montre.
        ...((await ecritureBoite(m, "mail")) ? { signature: signature(m) } : {}),
        ...(pieces.length ? { pieces } : {}),
      };
    }
    case "archiver_mail":
      return { outil, mail: await mailVu(m, e.id, annu, e.gmail) };
    case "etiqueter_mail":
      return { outil, mail: await mailVu(m, e.id, annu, e.gmail), etiquette: s(e.etiquette) };
    case "modifier_evenement":
      return {
        outil,
        evenement: await evenementVu(m, e.id, e.avant),
        ...(s(e.titre) ? { titre: s(e.titre) } : {}),
        ...(s(e.debut) ? { debut: s(e.debut) } : {}),
        ...(s(e.fin) ? { fin: s(e.fin) } : {}),
      };
    case "repondre_invitation":
      return { outil, evenement: await evenementVu(m, e.id, e.avant), reponse: s(e.reponse) };
    case "creer_evenement":
      return { outil, titre: s(e.titre), debut: s(e.debut), fin: s(e.fin), avec: Array.isArray(e.avec) ? e.avec.map((x) => destinataire(s(x), annu)) : [] };
    case "repondre_question": {
      // La question est relue dans la table du pont, par le rang que le moteur a posé : jamais un texte de l'entrée.
      const q = m.sql<{ question_c: string; nom_c: string | null; sujet_c: string | null }>("SELECT question_c, nom_c, sujet_c FROM pont_questions WHERE id = ?", Number(e.ref))[0];
      return {
        outil,
        question: q ? await m.d(q.question_c, "pont:question").catch(() => "") : "",
        de: q?.nom_c ? await m.d(q.nom_c, "pont:nom").catch(() => null) : null,
        sujet: q?.sujet_c ? await m.d(q.sujet_c, "pont:sujet").catch(() => null) : null,
        corps: s(e.corps),
      };
    }
    default: {
      // Un appel tiers (lot C4.6a) : le serveur, l'outil et les arguments exacts qui partiront, rien de plus.
      const t = estTiers(outil) ? aEnvoyer(m, outil, e) : null;
      return t ? { outil, serveur: t.serveur, nom: t.outil, arguments: t.arguments } : { outil };
    }
  }
}

/** Ce qui a provoqué une tâche, lisible. */
async function causeDe(m: Magasin, tache: string | null, annu: Map<string, string>): Promise<CauseLisible | null> {
  if (!tache) return null;
  const t = m.sql<{ origine: string; cause_c: string | null }>("SELECT origine, cause_c FROM taches WHERE id = ?", tache)[0];
  if (!t) return null;
  let c: Cause | null = null;
  try {
    c = t.cause_c ? (JSON.parse(await m.d(t.cause_c, "taches:cause")) as Cause) : null;
  } catch {
    // Illisible : la carte se montre sans sa cause.
  }
  // La question d'une entreprise (pont.ts) : sa tâche n'a pas de cause rangée, la table du pont la reconnaît. Avant le reste :
  // une tâche née d'un contenu passerait sinon pour un mail reçu.
  if (m.sql("SELECT 1 FROM pont_questions WHERE tache = ?", tache).length) return { genre: "entreprise" };
  if (c?.genre === "demande") return { genre: "demande", texte: c.texte };
  if (c?.genre === "mail") {
    const v = await mailVu(m, c.ref, annu);
    return v ? { genre: "mail", ...v } : { genre: "mail" };
  }
  // Une routine (lot E) : sa cause propre, jamais le texte de sa consigne ; son titre, lu dans la routine de la tâche
  // (routines_taches), tant qu'elle existe et qu'il se lit.
  if (c?.genre === "routine") {
    const r = m.sql<{ titre_c: string | null }>("SELECT r.titre_c FROM routines_taches rt JOIN routines r ON r.id = rt.routine WHERE rt.tache = ? LIMIT 1", tache)[0];
    const titre = r?.titre_c ? await m.d(r.titre_c, "routines:titre").catch(() => "") : "";
    return { genre: "routine", ...(titre ? { titre } : {}), ...(Number.isSafeInteger(c.relais) ? { relais: c.relais } : {}) };
  }
  if (t.origine === "mission" || c?.genre === "mission") return { genre: "mission" };
  if (t.origine === "contenu") return { genre: "mail" };
  return null;
}

const groupe = (domaine: string, genre: string) => `${domaine}:${genre}`;

/**
 * Un genre d'action est sûr quand les LOT_APRES dernières décisions du titulaire sur lui, prises une à une, ont toutes été
 * « oui » sans retouche. Un « oui » en lot (valide_lot) ne compte pas : les lots ne se nourrissent pas d'eux-mêmes. Un envoi
 * annulé dans sa fenêtre compte comme un « non ».
 */
export function sur(m: Magasin, domaine: string, genre: string): boolean {
  const l = m.sql<{ resultat: string }>(
    "SELECT resultat FROM episodes WHERE domaine = ? AND genre = ? AND resultat IN ('valide','retouche','refuse','annule') ORDER BY id DESC LIMIT ?",
    domaine,
    genre,
    LOT_APRES,
  );
  return l.length === LOT_APRES && l.every((x) => x.resultat === "valide");
}

/**
 * Ce que décideraient aujourd'hui les règles dures et l'autonomie du titulaire pour une proposition : refuser (une règle
 * l'interdit), observer (domaine en observation, pause), ou proposer et agir ; et ses destinataires devenus inconnus (une
 * personne retirée du portrait). Les adresses nommées dans la demande du titulaire restent connues.
 */
export async function revoir(m: Magasin, tache: string, domaine: string, genre: string, outil: string, e: Record<string, unknown>) {
  const t = m.sql<{ cause_c: string | null }>("SELECT cause_c FROM taches WHERE id = ?", tache)[0];
  let demande = "";
  try {
    const c = t?.cause_c ? (JSON.parse(await m.d(t.cause_c, "taches:cause")) as Cause) : null;
    if (c?.genre === "demande") demande = c.texte;
  } catch {
    // Illisible : aucune adresse nommée.
  }
  const inconnus = await destinatairesInconnus(m, outil, e, demande ? [texteDe(demande)] : []);
  // Une écriture contrôlée, gardée convertie (W11) : ses règles se cherchent aussi dans sa lecture, comme à la proposition.
  const tiers = estTiers(outil);
  const lue = tiers ? ecritureLueDuSas(m, outil, e) : undefined;
  const d = decider(
    { domaine: domaine as Domaine, genre: genre as Genre, origine: "titulaire", inconnus, dejaFait: true, texte: textesPourRegles(e, tiers) + (lue ? `\n${textesPourRegles(lue, tiers)}` : "") },
    m.config().clone.autonomie,
    await reglesDures(m),
    m.reglage("pause") === "1",
  );
  // provisoire : une règle dite en mots, pas encore confirmée, la toucherait (« Tout valider pour ce workflow » l'écarte).
  return { decision: d.decision, raison: d.raison, inconnus, provisoire: d.decision === "proposer" && !!d.provisoire };
}

/** Une proposition peut-elle partir en lot : son motif est un réglage du titulaire, et son genre est sûr. */
export const enLot = (m: Magasin, v: { domaine: string; genre: string; motif: string | null }) => v.motif === ("reglage" satisfies Motif) && sur(m, v.domaine, v.genre);

/** Les paires gardées avec une proposition (sous-lot 26.6) ; aucune si elles ne se lisent pas. */
async function nomsDe(m: Magasin, c: string | null): Promise<Vu[]> {
  if (!c) return [];
  try {
    return pairesRelues(JSON.parse(await m.d(c, "a_valider:noms")));
  } catch {
    return [];
  }
}

/** L'aperçu d'un appel tiers, avec les noms de ses arguments tels qu'ils sont (le titulaire voit ce qui partira). */
function avecNoms(m: Magasin, a: Apercu, paires: Vu[]): Apercu {
  if (!paires.length || !("arguments" in a)) return a;
  // Le même nom qu'à la création (moteur.ts, pairesPour) : la sorte d'un objet se lit dans le nom chez le serveur.
  const noms = nommer(paires, a.arguments, nomBrutVu(m, a.outil) ?? a.outil);
  return noms ? { ...a, noms } : a;
}

/**
 * La file : les propositions qui attendent encore (une proposition échue n'y est plus, même avant son alarme ; celle dont les
 * photos sont en route y reste).
 */
export async function attente(m: Magasin) {
  const annu = await annuaire(m);
  const surs = new Map<string, boolean>();
  const l = [];
  for (const v of m.sql<{ id: number; tache: string; domaine: string; genre: string; outil: string; entree_c: string; raison: string; motif: string | null; cree_le: number; expire_le: number; noms_c: string | null; controle_c: string | null; signaux: string | null }>(
    "SELECT * FROM a_valider WHERE etat = 'en_attente' AND (expire_le > ? OR id IN (SELECT proposition FROM photos_envois WHERE etat = 'en_route')) ORDER BY id",
    Date.now(),
  )) {
    const entree = objet(await m.d(v.entree_c, "a_valider:entree").catch(() => ""));
    const carte = await photos.carte(m, v.id, entree);
    const g = groupe(v.domaine, v.genre);
    if (!surs.has(g)) surs.set(g, sur(m, v.domaine, v.genre));
    // Qui a préparé l'action : le clone (1), ou l'agent de la tâche (docs/clones-et-agents.md, règle 5). Son seul identifiant :
    // l'écran le nomme d'après la liste des agents, et un agent supprimé depuis n'a plus de nom à montrer.
    const agent = agentDeTache(m, v.tache);
    const apercuLu = avecNoms(m, await apercu(m, v.outil, entree, annu, agent).catch((): Apercu => ({ outil: v.outil })), await nomsDe(m, v.noms_c));
    l.push({
      id: v.id,
      agent,
      domaine: v.domaine,
      genre: v.genre,
      outil: v.outil,
      entree,
      apercu: apercuLu,
      cause: await causeDe(m, v.tache, annu).catch(() => null),
      motif: v.motif,
      // Ce que la carte dit de vérifier (moteur.ts, signaux).
      ...(v.signaux ? { signaux: v.signaux.split(",") } : {}),
      // Ce que le contrôle d'avant la proposition a laissé à vérifier, ou son silence (controle.ts).
      ...(v.controle_c ? { controle: await controleGarde(m, v.controle_c) } : {}),
      // Les photos d'une annonce, dans l'ordre, et où en est leur envoi (photos-envoi.ts).
      ...(carte ? { photos: carte } : {}),
      raison: v.raison,
      // Jamais en lot pour un agent en pause ou archivé (lot M1 de la barre) : son « oui » est refusé. Ni pour des photos.
      lot: !carte && v.motif === "reglage" && !!surs.get(g) && !repos(m, agent),
      cree: new Date(v.cree_le).toISOString(),
      expire: new Date(v.expire_le).toISOString(),
    });
  }
  return l;
}

/** Ce que Google dit d'une ligne du journal (lot C4.2) : son état, et le lien vers l'objet (chiffré dans l'instance). */
async function sortieDe(m: Magasin, episode: number) {
  const s = m.sql<{ etat: string; lien: string | null; part_le: number; signature: string | null }>(
    "SELECT etat, lien, part_le, signature FROM sorties WHERE episode = ? ORDER BY id DESC LIMIT 1",
    episode,
  )[0];
  if (!s) return null;
  return {
    etat: s.etat,
    lien: s.lien ? await m.d(s.lien, "sorties:lien").catch(() => null) : null,
    // Un mail dans sa fenêtre : l'heure où il part (l'écran se relit alors) ; la signature partie avec lui.
    ...(s.etat === "en_attente" ? { part: new Date(s.part_le).toISOString() } : {}),
    ...(s.signature ? { signature: s.signature } : {}),
  };
}

/** L'aperçu d'une ligne du journal : la signature est celle partie avec le mail, ou aucune. */
async function apercuJournal(m: Magasin, outil: string, e: Record<string, unknown>, annu: Map<string, string>, signe: string | null, agent: number): Promise<Apercu> {
  const a = await apercu(m, outil, e, annu, agent).catch((): Apercu => ({ outil }));
  if (a.outil !== "envoyer_mail") return a;
  const { signature: _actuelle, ...reste } = a as Extract<Apercu, { outil: "envoyer_mail" }>;
  return signe ? { ...reste, signature: signe } : reste;
}

/** Les résultats d'une action vraiment partie. */
const PARTIES = new Set(["fait", "valide", "valide_lot", "retouche"]);

/** Le journal lisible, du plus récent au plus ancien : chaque action, ce qui l'a provoquée, son résultat. */
export async function journal(m: Magasin, limite = 100) {
  const annu = await annuaire(m);
  const l = [];
  for (const e of m.sql<{ id: number; tache: string | null; domaine: string; genre: string; resume_c: string; resultat: string; distance: number | null; le: number }>(
    "SELECT * FROM episodes ORDER BY id DESC LIMIT ?",
    limite,
  )) {
    // Le résumé d'un épisode : le nom de l'outil, puis son entrée en JSON (moteur.ts).
    const resume = await m.d(e.resume_c, "episodes:resume").catch(() => "");
    const blanc = resume.indexOf(" ");
    const outil = blanc < 0 ? resume : resume.slice(0, blanc);
    // Un résumé d'une autre forme : l'outil seul.
    const entree = blanc < 0 ? {} : objet(resume.slice(blanc + 1));
    // Le texte d'un mail ne va à l'écran que s'il est vraiment parti : ni observé, ni bloqué, ni annulé, ni en échec, ni encore
    // dans sa fenêtre. La signature, celle qui est partie avec lui (jamais celle d'aujourd'hui).
    const sortie = await sortieDe(m, e.id);
    const parti = PARTIES.has(e.resultat) && (!sortie || sortie.etat === "parti");
    if (!parti) delete entree.corps;
    // Un outil tiers par son service et son genre, comme dans « À valider » (V2) : jamais son nom brut.
    const apercuLu = await apercuJournal(m, outil, entree, annu, parti ? (sortie?.signature ?? null) : null, agentDeTache(m, e.tache));
    l.push({
      id: e.id,
      // La tâche qui l'a faite (P4, le Journal) : la ligne qu'ouvre « Voir » d'une routine (sa derniere_tache). Un identifiant,
      // que le titulaire lit déjà dans ses routines ; null pour une ligne d'avant les tâches.
      tache: e.tache,
      domaine: e.domaine,
      genre: e.genre,
      apercu: { ...apercuLu, outil: outilVuDehors(apercuLu.outil, e.genre) },
      cause: await causeDe(m, e.tache, annu).catch(() => null),
      resultat: e.resultat,
      // Ce que Google en dit (lot C4.2) : en_attente (annulable), parti, annule, echec ; et le lien vers l'objet.
      sortie,
      distance: e.distance,
      le: new Date(e.le).toISOString(),
    });
  }
  return l;
}

/**
 * Toutes les propositions échues, même si leur alarme s'est perdue (un redémarrage, une panne) : écrites au journal, closes.
 * `maintenant` : l'heure d'avant la file ; un « oui » reçu avant l'échéance peut y attendre derrière (instance.ts, trancher).
 */
export async function expirerEchues(m: Magasin, maintenant = Date.now()): Promise<number> {
  let n = 0;
  // Une proposition dont les photos sont en route n'échoit pas : son envoi la clôt, ou lui rend du temps (photos-envoi.ts).
  for (const { id } of m.sql<{ id: number }>("SELECT id FROM a_valider WHERE etat = 'en_attente' AND expire_le <= ?", maintenant)) if (!photos.enRoute(m, id) && (await expirer(m, id))) n++;
  return n;
}

/** L'identifiant du « oui » donné à une proposition : SHA-256 du titulaire, de son numéro et de sa date, en base64url (43 signes). */
export async function identifiantDuOui(m: Magasin, id: number, creeLe: number): Promise<string> {
  return b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${m.titulaire}:${id}:${creeLe}`))));
}

/** Close une proposition : son état, son entrée, ses noms et son contrôle vidés (ce qui est parti reste au journal, chiffré) ; les originaux de ses photos s'effacent. */
export function clore(m: Magasin, id: number, etat: string): void {
  m.sql("UPDATE a_valider SET etat = ?, entree_c = '', noms_c = NULL, controle_c = NULL WHERE id = ?", etat, id);
  photos.close(m, id);
}

/** Une proposition échue : rien ne part ; elle est écrite au journal, puis close. Sans effet si elle n'attend plus. */
export async function expirer(m: Magasin, id: number): Promise<boolean> {
  const v = m.sql<{ tache: string; domaine: string; genre: string; outil: string; entree_c: string; etat: string; etape: string | null }>("SELECT * FROM a_valider WHERE id = ?", id)[0];
  if (!v || v.etat !== "en_attente") return false;
  const entree = photos.envoiDe(m, id) ? {} : sansTexte(objet(await m.d(v.entree_c, "a_valider:entree").catch(() => "")));
  const resume = await m.c(`${v.outil} ${JSON.stringify(entree)}`, "episodes:resume");
  // Des photos dont le rattachement est resté sans réponse : il a pu se faire, le journal le dit.
  const perdu = photos.sansIssue(m, id);
  const raison = perdu ? await m.c(JSON.stringify({ cle: "sans_reponse" }), "episodes:raison") : null;
  const le = Date.now();
  m.sql(
    "INSERT INTO episodes (tache, domaine, genre, resume_c, resultat, le, raison_c, etape) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    v.tache,
    v.domaine,
    v.genre,
    resume,
    perdu ? "incertain" : "expire",
    le,
    raison,
    v.etape,
  );
  // Le Journal nomme le mail aussi longtemps que cette ligne.
  citerDesigne(m, v.outil, entree, le);
  clore(m, id, perdu ? "incertain" : "expire");
  m.compter("propositions_expirees");
  // La demande reprend peut-être (lot C, reprise.ts) : sa dernière proposition close, s'il y a eu un oui.
  await apresDecision(m, v.tache);
  return true;
}
