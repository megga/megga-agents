// La banque des séances du mode Learning (docs/clone-agent/20-learning.md, « La banque qui se renouvelle »).
//
// Elle ne s'épuise pas : à la banque fixe s'ajoutent les questions du moment (chaque semaine, chaque mois), les lacunes du
// modèle de soi (une personne qu'il lit souvent sans savoir qui elle est, un rendez-vous qui revient dans l'agenda), les
// rappels (une réponse vieille de six mois, encore vraie ?) et des mises en situation composées (une situation, un
// interlocuteur). Tout est composé dans l'instance, sans modèle : rien ne sort, aucun crédit.
//
// Une question se reconnaît à son identifiant, qui ne contient jamais de donnée du titulaire (un numéro de ligne, une
// période, des rangs) : son texte se recompose à chaque fois, et seule une question ouverte maintenant peut être répondue.

import { contientA, contientAMetier } from "../../passerelle/src/classes";
import type { Dimension } from "../../commun/apprentissage";
import { oublierQuestions } from "./consolidation";
import { debutDuJour } from "./conversations";
import type { Magasin } from "./magasin";
import { contientSecret } from "./secrets";
import { oublierVecteur } from "./sens";

export type DimensionSeance = Exclude<Dimension, "fidelite">;

/**
 * Où va une réponse. expire : pour une question du moment, la fin de sa période (ms) ; la réponse sort des consignes une fois
 * la période passée, et s'efface la nuit qui suit (choix de Julien du 21.12.2026).
 */
export type Stockage =
  | { genre: "exemple"; contexte: string }
  | { genre: "decision"; domaine: string; expire?: number }
  /** remplace : la clé d'une réponse qui remplace la précédente (une question du moment, un rappel). */
  | { genre: "fait"; attribut: string; source: "seance" | "seance_habitude"; remplace?: string; expire?: number }
  /**
   * Une personne lue souvent : la réponse devient un fait sur elle. La personne n'est pas confirmée pour autant (la question
   * ne montre que son nom) : le « oui » du point du jour, qui montre son adresse, la confirme ; corriger son lien dans le
   * Portrait ne confirme qu'une personne sans adresse (faire.ts).
   */
  | { genre: "personne"; personne: number; attribut: string };

/** D'où vient une question ; l'ordre dit aussi sa priorité dans une séance. */
export const ORIGINES = ["moment", "lacune", "fixe", "rappel", "situation"] as const;
export type Origine = (typeof ORIGINES)[number];

export interface Question {
  id: string;
  dimension: DimensionSeance;
  origine: Origine;
  texte: string;
  stockage: Stockage;
  /** La réponse la plus courte acceptée (une réponse écrite doit ressembler à un vrai message). */
  minimum: number;
  /** Un rappel : ce que le titulaire avait répondu. */
  ancienne?: string;
}

/** Ce que la banque lit de l'état du mode : les questions répondues (quand) et la ligne gardée pour chaque clé. */
export interface Memoire {
  repondues: Record<string, number>;
  lignes: Record<string, number>;
}

const JOUR_MS = 86_400_000;
/** Une réponse sur un fait ou une habitude se redemande après ce délai : la personne change. */
export const RAPPEL_APRES = 180 * JOUR_MS;

/** Le jour (AAAA-MM-JJ) dans le fuseau du titulaire. */
export function jourDe(m: Magasin, t: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: m.config().fuseau, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(t));
}

/** Le lundi de la semaine (AAAA-MM-JJ), dans le fuseau du titulaire. */
function semaineDe(m: Magasin, t: number): string {
  const jour = new Intl.DateTimeFormat("en-GB", { timeZone: m.config().fuseau, weekday: "short" }).format(new Date(t));
  const rang = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(jour);
  return jourDe(m, t - Math.max(0, rang) * JOUR_MS);
}

/**
 * La fin de la période d'un instant, chez le titulaire : le lundi suivant à minuit pour la semaine, le 1er du mois suivant à
 * minuit pour le mois. Compté sur la date du jour, jamais en heures : un changement d'heure ne la déplace pas.
 */
export function finDePeriode(m: Magasin, periode: "semaine" | "mois", t: number): number {
  const jour = jourDe(m, t);
  const minuit = Date.parse(`${jour}T00:00:00Z`);
  const [annee, mois] = jour.split("-").map(Number);
  const fin =
    periode === "semaine"
      ? new Date(minuit + (7 - ((new Date(minuit).getUTCDay() + 6) % 7)) * JOUR_MS).toISOString().slice(0, 10)
      : new Date(Date.UTC(annee, mois, 1)).toISOString().slice(0, 10);
  return debutDuJour(fin, m.config().fuseau) ?? Date.parse(`${fin}T00:00:00Z`);
}

// ---------- La banque fixe ----------

const ex = (contexte: string): Stockage => ({ genre: "exemple", contexte });
const de = (domaine: string): Stockage => ({ genre: "decision", domaine });
const fa = (attribut: string): Stockage => ({ genre: "fait", attribut, source: "seance" });
const ha = (attribut: string): Stockage => ({ genre: "fait", attribut, source: "seance_habitude" });

type Fixe = Omit<Question, "origine" | "minimum">;

/** Quarante questions, dix par dimension : courtes, sans sujet sensible (santé, finances, opinions). */
export const FIXES: Fixe[] = [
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

/** Une réponse écrite comme un message : au moins tant de caractères. */
const MINIMUM_ECRIT = 15;
const minimumDe = (s: Stockage) => (s.genre === "exemple" ? MINIMUM_ECRIT : 2);

// ---------- Les mises en situation composées ----------

interface Interlocuteur {
  qui: string;
  Qui: string;
  a: string;
  registre: "pro" | "proche";
}

const INTERLOCUTEURS: Interlocuteur[] = [
  { qui: "un client", Qui: "Un client", a: "à un client", registre: "pro" },
  { qui: "une collègue", Qui: "Une collègue", a: "à une collègue", registre: "pro" },
  { qui: "votre responsable", Qui: "Votre responsable", a: "à votre responsable", registre: "pro" },
  { qui: "un fournisseur", Qui: "Un fournisseur", a: "à un fournisseur", registre: "pro" },
  { qui: "un ami", Qui: "Un ami", a: "à un ami", registre: "proche" },
  { qui: "votre sœur", Qui: "Votre sœur", a: "à votre sœur", registre: "proche" },
];

/** Huit situations à écrire, pour chaque interlocuteur : quarante-huit messages. */
const ECRITS: ((i: Interlocuteur) => string)[] = [
  (i) => `${i.Qui} vous propose un rendez-vous mardi à 9 h, mais vous n'êtes pas disponible. Répondez.`,
  (i) => `${i.Qui} vous remercie pour un service rendu. Répondez.`,
  (i) => `Vous devez demander un document ${i.a}. Écrivez le message.`,
  (i) => `${i.Qui} vous relance pour une réponse que vous aviez oubliée. Répondez.`,
  (i) => `Vous annoncez ${i.a} que vous serez absent la semaine prochaine. Écrivez le message.`,
  (i) => `${i.Qui} vous demande un service que vous ne pouvez pas rendre. Refusez à votre façon.`,
  (i) => `Vous félicitez ${i.qui} pour une bonne nouvelle. Écrivez le message.`,
  (i) => `${i.Qui} vous envoie une information inexacte. Corrigez-la à votre façon.`,
];

/** Des situations à trancher, chacune pour les interlocuteurs qui lui vont. */
const DECISIONS: { domaine: string; pour: "pro" | "tous"; texte: (i: Interlocuteur) => string }[] = [
  { domaine: "mails", pour: "tous", texte: (i) => `${i.Qui} vous écrit un samedi soir pour une question qui n'est pas urgente. Répondez-vous tout de suite ?` },
  { domaine: "mails", pour: "tous", texte: (i) => `${i.Qui} vous envoie un long mail confus. Que faites-vous ?` },
  { domaine: "mails", pour: "tous", texte: (i) => `${i.Qui} vous invite à un événement qui ne vous tente pas. Que faites-vous ?` },
  { domaine: "mails", pour: "pro", texte: (i) => `${i.Qui} vous demande un geste sur le prix. Que faites-vous ?` },
  { domaine: "agenda", pour: "tous", texte: (i) => `${i.Qui} vous demande de déplacer un rendez-vous pour la troisième fois. Que faites-vous ?` },
  { domaine: "agenda", pour: "tous", texte: (i) => `${i.Qui} vous propose un appel « rapide », sans ordre du jour. Acceptez-vous ?` },
  { domaine: "agenda", pour: "tous", texte: (i) => `${i.Qui} vous propose un créneau à l'heure du déjeuner. Acceptez-vous ?` },
  { domaine: "administratif", pour: "pro", texte: (i) => `${i.Qui} vous envoie une facture plus élevée que prévu. Que faites-vous ?` },
  { domaine: "administratif", pour: "tous", texte: (i) => `${i.Qui} vous demande de signer un document que vous n'avez pas lu en entier. Que faites-vous ?` },
];

/** Un ordre mêlé mais stable, pour ne pas servir les mises en situation dans l'ordre de la liste. */
function brassage(id: string): number {
  let h = 2166136261;
  for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

function situations(): Question[] {
  const l: Question[] = [];
  ECRITS.forEach((t, a) =>
    INTERLOCUTEURS.forEach((i, n) => l.push({ id: `x:e:${a}:${n}`, dimension: "ecriture", origine: "situation", texte: t(i), stockage: ex(`mail:${i.registre}`), minimum: MINIMUM_ECRIT })),
  );
  DECISIONS.forEach((d, s) =>
    INTERLOCUTEURS.forEach((i, n) => {
      if (d.pour === "pro" && i.registre !== "pro") return;
      l.push({ id: `x:d:${s}:${n}`, dimension: "decisions", origine: "situation", texte: d.texte(i), stockage: de(d.domaine), minimum: 2 });
    }),
  );
  return l.sort((a, b) => brassage(a.id) - brassage(b.id));
}

const SITUATIONS = situations();

// ---------- Les questions du moment ----------

/**
 * Chaque semaine et chaque mois, des questions neuves : ce qui change dans la vie du titulaire. Chaque réponse remplace la
 * précédente, et ne vaut que pour sa période : elle porte sa fin (expire).
 */
function moment(m: Magasin, maintenant: number): Question[] {
  const s = semaineDe(m, maintenant);
  const mois = jourDe(m, maintenant).slice(0, 7);
  const semaine = finDePeriode(m, "semaine", maintenant);
  const finMois = finDePeriode(m, "mois", maintenant);
  return [
    { id: `m:s1:${s}`, dimension: "connaissances", origine: "moment", texte: "Qu'est-ce qui vous occupe le plus cette semaine ?", stockage: { genre: "fait", attribut: "cette semaine", source: "seance", remplace: "m:s1", expire: semaine }, minimum: 2 },
    {
      id: `m:s2:${s}`,
      dimension: "habitudes",
      origine: "moment",
      texte: "Avez-vous des contraintes particulières cette semaine : absences, déplacements, échéances ?",
      stockage: { genre: "fait", attribut: "contraintes de la semaine", source: "seance_habitude", remplace: "m:s2", expire: semaine },
      minimum: 2,
    },
    { id: `m:m1:${mois}`, dimension: "connaissances", origine: "moment", texte: "Quels sont vos objectifs pour ce mois-ci ?", stockage: { genre: "fait", attribut: "objectifs du mois", source: "seance", remplace: "m:m1", expire: finMois }, minimum: 2 },
    {
      id: `m:m2:${mois}`,
      dimension: "habitudes",
      origine: "moment",
      texte: "Votre rythme change-t-il ce mois-ci : horaires, congés, déplacements ?",
      stockage: { genre: "fait", attribut: "rythme du mois", source: "seance_habitude", remplace: "m:m2", expire: finMois },
      minimum: 2,
    },
    { id: `m:m3:${mois}`, dimension: "decisions", origine: "moment", texte: "Quelle décision avez-vous prise récemment, et pourquoi ?", stockage: { genre: "decision", domaine: "memoire", expire: finMois }, minimum: 2 },
  ];
}

// ---------- Les lacunes du modèle de soi ----------

/** Les personnes au plus, et les rendez-vous lus au plus, pour composer les lacunes. */
const PERSONNES_MAX = 8;
const EVENEMENTS_LUS = 400;
/** Un rendez-vous qui revient tant de fois mérite une question. */
const RECURRENCE = 3;

const ACTIONS_PERSONNE = ["lui proposer un rendez-vous", "le remercier", "le relancer sur un sujet en attente"];

async function lacunes(m: Magasin): Promise<Question[]> {
  const l: Question[] = [];
  // Les personnes qu'il connaît le mieux (confirmées, ou lues dans au moins trois de ses mails envoyés). Jamais une personne
  // lue seulement dans des reçus : un tiers peut signer du nom d'un vrai contact, et la question ne montre que le nom.
  const personnes = m.sql<{ id: number; nom_c: string; lien_c: string | null; tutoiement: number }>(
    "SELECT id, nom_c, lien_c, tutoiement FROM personnes WHERE confirme = 1 OR (vu >= 3 AND source = 'gmail_envoyes') ORDER BY confirme DESC, vu DESC, id LIMIT ?",
    PERSONNES_MAX,
  );
  for (const p of personnes) {
    const nom = (await m.d(p.nom_c, "personnes:nom")).replace(/\s+/g, " ").trim();
    if (!nom || nom.length > 60 || contientA(nom)) continue;
    // Qui est-elle ? Seulement quand son lien est inconnu.
    if (!p.lien_c)
      l.push({
        id: `p:${p.id}`,
        dimension: "connaissances",
        origine: "lacune",
        texte: `Qui est ${nom} pour vous, et comment lui parlez-vous ?`,
        stockage: { genre: "personne", personne: p.id, attribut: `à propos de ${nom}` },
        minimum: 2,
      });
    // Lui écrire : le style avec cette personne, sur le registre que le clone lui connaît.
    ACTIONS_PERSONNE.forEach((action, a) =>
      l.push({
        id: `w:${p.id}:${a}`,
        dimension: "ecriture",
        origine: "lacune",
        texte: `Écrivez un court message à ${nom} pour ${action}.`,
        stockage: ex(p.tutoiement ? "mail:proche" : "mail:pro"),
        minimum: MINIMUM_ECRIT,
      }),
    );
  }
  // Les rendez-vous qui reviennent dans l'agenda : ce qu'ils sont, et s'ils se déplacent.
  const groupes = new Map<string, { id: number; titre: string; n: number }>();
  for (const e of m.sql<{ id: number; titre_c: string }>("SELECT id, titre_c FROM evenements ORDER BY id DESC LIMIT ?", EVENEMENTS_LUS)) {
    const titre = (await m.d(e.titre_c, "evenements:titre")).replace(/\s+/g, " ").trim();
    if (!titre || titre.length > 80) continue;
    const cle = titre.toLowerCase();
    const g = groupes.get(cle);
    // Le groupe garde la plus ancienne ligne (lues de la plus récente à la plus ancienne), et son titre.
    if (g) {
      g.n++;
      g.id = e.id;
      g.titre = titre;
    } else groupes.set(cle, { id: e.id, titre, n: 1 });
  }
  // Un rendez-vous déjà expliqué ne revient pas, même si sa plus ancienne ligne lue a changé (la fenêtre glisse).
  const dejaDits = new Set<string>();
  if (groupes.size)
    for (const f of m.sql<{ attribut_c: string }>("SELECT attribut_c FROM faits WHERE source = 'seance_habitude'"))
      dejaDits.add((await m.d(f.attribut_c, "faits:attribut")).toLowerCase());
  for (const g of groupes.values()) {
    // Jamais un rendez-vous sensible (santé, par exemple) ni un titre qui porte un secret.
    if (g.n < RECURRENCE || contientA(g.titre) || contientSecret(g.titre)) continue;
    if (dejaDits.has(`rendez-vous récurrent : ${g.titre}`.toLowerCase())) continue;
    l.push({
      id: `a:${g.id}`,
      dimension: "habitudes",
      origine: "lacune",
      texte: `« ${g.titre} » revient souvent dans votre agenda. De quoi s'agit-il, et peut-on le déplacer facilement ?`,
      stockage: { genre: "fait", attribut: `rendez-vous récurrent : ${g.titre}`, source: "seance_habitude", remplace: `a:${g.id}` },
      minimum: 2,
    });
  }
  return l;
}

// ---------- Toutes les questions ouvertes ----------

/** La ligne gardée pour une clé de remplacement, si elle existe encore (et vient bien d'une séance). */
async function ancienneLigne(m: Magasin, mem: Memoire, cle: string): Promise<{ id: number; valeur: string } | null> {
  const id = mem.lignes[cle];
  if (id === undefined) return null;
  // Un fait dit à l'onboarding de la console (source accueil) se remplace aussi à son rappel : jamais deux « métier ».
  const f = m.sql<{ valeur_c: string }>("SELECT valeur_c FROM faits WHERE id = ? AND source IN ('seance', 'seance_habitude', 'accueil')", id)[0];
  return f ? { id, valeur: await m.d(f.valeur_c, "faits:valeur") } : null;
}

/**
 * Les questions ouvertes maintenant : du moment pas encore répondues cette période, lacunes, fixes jamais répondues, rappels
 * (une réponse sur un fait vieille de six mois), mises en situation. Une question déjà répondue ne revient que par un rappel.
 */
export async function ouvertes(m: Magasin, mem: Memoire, maintenant = Date.now()): Promise<Question[]> {
  const pas = (id: string) => mem.repondues[id] === undefined;
  const l: Question[] = [...moment(m, maintenant).filter((q) => pas(q.id)), ...(await lacunes(m)).filter((q) => pas(q.id))];
  for (const f of FIXES) {
    // Une réponse sur un fait se remplace à son rappel : sa clé est l'identifiant de la question.
    const stockage: Stockage = f.stockage.genre === "fait" ? { ...f.stockage, remplace: f.id } : f.stockage;
    const q: Question = { ...f, stockage, origine: "fixe", minimum: minimumDe(f.stockage) };
    const le = mem.repondues[f.id];
    if (le === undefined) l.push(q);
    else if (f.stockage.genre === "fait" && maintenant - le >= RAPPEL_APRES) {
      const avant = await ancienneLigne(m, mem, f.id);
      l.push(avant ? { ...q, origine: "rappel", ancienne: avant.valeur, texte: `Il y a quelques mois, vous m'avez dit : « ${avant.valeur} ». Est-ce toujours vrai ? ${f.texte}` } : { ...q, origine: "rappel" });
    }
  }
  l.push(...SITUATIONS.filter((q) => pas(q.id)));
  return l;
}

export async function retrouver(m: Magasin, mem: Memoire, id: string, maintenant = Date.now()): Promise<Question | null> {
  if (typeof id !== "string" || id.length > 40) return null;
  return (await ouvertes(m, mem, maintenant)).find((q) => q.id === id) ?? null;
}

/**
 * Écrire une réponse là où elle va. Une réponse qui remplace (question du moment, rappel, rendez-vous récurrent) efface la
 * précédente ; rend la ligne écrite, quand c'est un fait.
 */
export async function ecrire(m: Magasin, mem: Memoire, q: Question, t: string): Promise<void> {
  const maintenant = Date.now();
  const st = q.stockage;
  // Le métier dit n'est pas un fait sensible, comme à l'onboarding (choix de Julien, PR 648).
  const sensible = (st.genre === "fait" && st.attribut === "métier" ? contientAMetier(t) : contientA(t)) ? 1 : 0;
  if (st.genre === "exemple")
    m.sql("INSERT INTO exemples (contexte, texte_c, source, cree_le, qualite) VALUES (?, ?, 'seance', ?, 1)", st.contexte, await m.c(t, "exemples:texte"), maintenant);
  else if (st.genre === "decision")
    // Dite par le titulaire (dit) : elle entre dans le dossier du tour et dans la recherche par le sens, certitude 1 pour
    // toujours ; une décision du moment, jusqu'à la fin de sa période.
    m.sql(
      "INSERT INTO decisions (domaine, situation_c, choix_c, source, vu, certitude, cree_le, dit, expire_le) VALUES (?, ?, ?, 'seance', 2, 1, ?, 1, ?)",
      st.domaine,
      await m.c(q.texte, "decisions:situation"),
      await m.c(t, "decisions:choix"),
      maintenant,
      st.expire ?? null,
    );
  else if (st.genre === "personne") {
    const [attribut, valeur] = [await m.c(st.attribut, "faits:attribut"), await m.c(t, "faits:valeur")];
    // Relu au moment d'écrire : elle a pu être oubliée entre-temps.
    if (!m.sql("SELECT 1 FROM personnes WHERE id = ?", st.personne).length) throw new Error("question inconnue");
    m.sql(
      "INSERT INTO faits (attribut_c, valeur_c, source, certitude, confirme, sensible, cree_le, personne) VALUES (?, ?, 'seance', 1, 1, ?, ?, ?)",
      attribut,
      valeur,
      sensible,
      maintenant,
      st.personne,
    );
  } else {
    const cle = st.remplace;
    const avant = cle ? await ancienneLigne(m, mem, cle) : null;
    if (avant) {
      m.sql("DELETE FROM faits WHERE id = ?", avant.id);
      // Ni sa question ni son vecteur ne restent.
      oublierQuestions(m, "fait", avant.id);
      oublierVecteur(m, "fait", avant.id);
    }
    m.sql(
      "INSERT INTO faits (attribut_c, valeur_c, source, certitude, confirme, sensible, cree_le, expire_le) VALUES (?, ?, ?, 1, 1, ?, ?, ?)",
      await m.c(st.attribut, "faits:attribut"),
      await m.c(t, "faits:valeur"),
      st.source,
      sensible,
      maintenant,
      st.expire ?? null,
    );
    if (cle) mem.lignes[cle] = m.dernier();
  }
}
