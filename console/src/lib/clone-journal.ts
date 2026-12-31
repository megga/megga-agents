// Le Journal par tâche (lot J3) : ce que rend le clone (GET /journal/taches, le contrat du lot J2), relu champ par champ, et
// les mots de chaque ligne. Le clone n'écrit aucun texte : des clés (titres, étapes, issues, causes) et des données ; les
// phrases sont dans textes-clone.ts. Rien d'autre que ce qui est relu ici ne va au navigateur.

import { estMascotte } from "./clone-agents";
import { applicationDe } from "./clone-cle";
import { ID_OUTIL, logoAdmis } from "./clone-outils";
import type { Mascotte } from "./clone-premiers-pas";
import { motsDe } from "./clone-savoir-faire";
import { LOGOS } from "./clone-utilisation";
import { lienSur } from "./clone-validation";
import { TC } from "./textes-clone";

export const ETATS_TACHE = ["echec", "verifier", "arretee", "bloque", "refuse", "expire", "annule"] as const;
export type EtatTache = (typeof ETATS_TACHE)[number];
const ISSUES = ["fait", "valide", "valide_lot", "retouche", "propose", "refuse", "expire", "bloque", "echec", "verifier", "annule", "en_attente", "delegue", "lu"] as const;
export type Issue = (typeof ISSUES)[number];
const MOMENTS = ["nuit", "matin", "apres_midi", "soir"] as const;
export type Moment = (typeof MOMENTS)[number];
const ATTENTES = ["validation", "question", "connexion"] as const;

export type TitreTache =
  | { genre: "demande"; texte: string }
  | { genre: "routine"; titre: string }
  | { genre: "tri"; moment: Moment }
  | { genre: "mail"; de?: string; sujet?: string }
  | { genre: "mission" }
  | { genre: "illisible" };

/**
 * Une étape : sa clé, son issue, combien d'actions elle regroupe et son heure. `a`, `de` : la personne, par son nom confirmé
 * sinon son adresse. `episode` : l'action d'une étape seule (jamais d'une étape regroupée). `raison` : la clé de sa cause.
 */
export type EtapeTache = { cle: string; issue: Issue; n: number; le: string; agent?: number; service?: string; a?: string; de?: string; titre?: string; reponse?: string; episode?: number; raison?: string };

export type LigneTache = {
  id: string;
  agent: number;
  titre: TitreTache;
  applications: string[];
  etat: EtatTache | null;
  /** La clé de la cause d'un « Échec » ou d'un « À vérifier ». */
  raison?: string;
  le: string;
  etapes: EtapeTache[];
  confidentialite: { exterieur: boolean; masques: number };
  /** Les mails encore dans leur fenêtre d'annulation : l'action à annuler, et quand elle part. */
  envois: { episode: number; part: string }[];
  cours?: "marche" | "attend";
  attend?: (typeof ATTENTES)[number];
};

/** L'agent d'une ligne tel que la page le donne : null, un agent supprimé. */
export type AgentJournal = { prenom: string | null; mascotte: Mascotte | null } | null;
export type PageJournal = { enCours: LigneTache[]; lignes: LigneTache[]; suite: number | null; agents: Record<number, AgentJournal> };

const objet = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const liste = (v: unknown, max: number): unknown[] => (Array.isArray(v) ? v.slice(0, max) : []);
/** Un texte sur une ligne, sans caractère invisible, coupé à `max` signes. */
function texte(v: unknown, max: number): string {
  if (typeof v !== "string") return "";
  return [...v.slice(0, max * 2).normalize("NFC").replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ").replace(/\s+/g, " ").trim()].slice(0, max).join("");
}
const instant = (v: unknown): string | null => (typeof v === "string" && v.length <= 40 && !Number.isNaN(Date.parse(v)) ? v : null);
const numero = (v: unknown, max = 2 ** 31): number | null => (Number.isInteger(v) && (v as number) > 0 && (v as number) <= max ? (v as number) : null);
const parmi = <T extends string>(l: readonly T[], v: unknown): T | null => l.find((x) => x === v) ?? null;
/** La clé d'une ligne (une racine, ou « tri:jour:moment:agent »), d'une étape, d'une cause. */
const CLE = /^[\w:-]{1,200}$/;
const cle = (v: unknown): string | null => (typeof v === "string" && CLE.test(v) ? v : null);
/** Une personne : son nom confirmé, sinon son adresse. Une chaîne (l'expéditeur d'un titre) passe telle quelle. */
function personne(v: unknown): string {
  if (typeof v === "string") return texte(v, 120);
  const c = objet(v);
  return texte(c?.nom, 120) || texte(c?.adresse, 120);
}

function titreDe(v: unknown): TitreTache {
  const t = objet(v);
  if (t?.genre === "demande" && texte(t.texte, 300)) return { genre: "demande", texte: texte(t.texte, 300) };
  if (t?.genre === "routine" && texte(t.titre, 120)) return { genre: "routine", titre: texte(t.titre, 120) };
  const moment = parmi(MOMENTS, t?.moment);
  if (t?.genre === "tri" && moment) return { genre: "tri", moment };
  if (t?.genre === "mail") {
    const de = personne(t.de);
    const sujet = texte(t.sujet, 200);
    return { genre: "mail", ...(de ? { de } : {}), ...(sujet ? { sujet } : {}) };
  }
  return t?.genre === "mission" ? { genre: "mission" } : { genre: "illisible" };
}

function etapeDe(v: unknown): EtapeTache | null {
  const e = objet(v);
  const c = cle(e?.cle);
  const issue = parmi(ISSUES, e?.issue);
  const le = instant(e?.le);
  if (!e || !c || !issue || !le) return null;
  const d = objet(e.donnees) ?? {};
  const agent = numero(e.agent, 1e9);
  const episode = numero(e.episode);
  const service = typeof e.service === "string" && ID_OUTIL.test(e.service) ? e.service : null;
  const a = personne(d.a);
  const de = personne(d.de);
  const titre = texte(d.titre, 200);
  const reponse = cle(d.reponse);
  const raison = cle(objet(e.raison)?.cle);
  return {
    cle: c,
    issue,
    n: numero(e.n, 100_000) ?? 1,
    le,
    ...(agent ? { agent } : {}),
    ...(service ? { service } : {}),
    ...(a ? { a } : {}),
    ...(de ? { de } : {}),
    ...(titre ? { titre } : {}),
    ...(reponse ? { reponse } : {}),
    ...(episode ? { episode } : {}),
    ...(raison ? { raison } : {}),
  };
}

function ligneDe(v: unknown): LigneTache | null {
  const l = objet(v);
  const id = cle(l?.id);
  const agent = numero(l?.agent, 1e9);
  const le = instant(l?.le);
  if (!l || !id || !agent || !le) return null;
  const c = objet(l.confidentialite);
  const raison = cle(objet(l.raison)?.cle);
  const cours = parmi(["marche", "attend"] as const, l.cours);
  const attend = cours === "attend" ? parmi(ATTENTES, l.attend) : null;
  return {
    id,
    agent,
    titre: titreDe(l.titre),
    applications: [...new Set(liste(l.applications, 20).filter((s): s is string => typeof s === "string" && ID_OUTIL.test(s)))],
    etat: parmi(ETATS_TACHE, l.etat),
    ...(raison ? { raison } : {}),
    le,
    etapes: liste(l.etapes, 400).flatMap((e) => etapeDe(e) ?? []),
    confidentialite: { exterieur: c?.exterieur === true, masques: Number.isInteger(c?.masques) && (c?.masques as number) > 0 ? Math.min(c?.masques as number, 1_000_000) : 0 },
    envois: liste(l.envois, 20).flatMap((x) => {
      const o = objet(x);
      const episode = numero(o?.episode);
      const part = instant(o?.part);
      return episode && part ? [{ episode, part }] : [];
    }),
    ...(cours ? { cours } : {}),
    ...(attend ? { attend } : {}),
  };
}

/** La page rendue par le clone, champ par champ ; null si elle n'a pas la forme d'une page. Chaque ligne une seule fois. */
export function pageJournalDe(v: unknown): PageJournal | null {
  const p = objet(v);
  if (!p || !Array.isArray(p.jours)) return null;
  const vues = new Set<string>();
  const unique = (l: LigneTache) => !vues.has(l.id) && !!vues.add(l.id);
  const enCours = liste(p.en_cours, 200).flatMap((l) => ligneDe(l) ?? []).filter(unique);
  const lignes = liste(p.jours, 400)
    .flatMap((j) => liste(objet(j)?.lignes, 400))
    .slice(0, 1000)
    .flatMap((l) => ligneDe(l) ?? [])
    .filter(unique);
  const agents: Record<number, AgentJournal> = {};
  for (const [k, a] of Object.entries(objet(p.agents) ?? {}).slice(0, 200)) {
    const id = numero(Number(k), 1e9);
    if (!id) continue;
    const o = objet(a);
    agents[id] = o ? { prenom: texte(o.prenom, 60) || null, mascotte: estMascotte(o.image) ? o.image : null } : null;
  }
  return { enCours, lignes, suite: Number.isSafeInteger(p.suite) && (p.suite as number) > 0 ? (p.suite as number) : null, agents };
}

/** `avant` et `agent` d'une lecture : un entier positif, ou rien. Autre chose : la lecture est refusée (false). */
export function bornePage(v: string | null, max: number): number | null | false {
  if (v === null) return null;
  return /^[1-9]\d{0,15}$/.test(v) && Number(v) <= max ? Number(v) : false;
}

// ---------- Ce que l'écran garde : la première page, relue, et les suivantes ----------

/** `tete` : la première page ; `fond` : ce qui a été lu plus bas ; `suite` : d'où lire la page suivante (null : la fin). */
export type Fil = { tete: LigneTache[]; fond: LigneTache[]; enCours: LigneTache[]; suite: number | null; agents: Record<number, AgentJournal> };

export const filDe = (p: PageJournal): Fil => ({ tete: p.lignes, fond: [], enCours: p.enCours, suite: p.suite, agents: p.agents });

/**
 * La première page relue. Ce qui était affiché plus bas reste : les pages suivantes déjà lues, et les lignes que la première
 * page ne couvre plus (plus anciennes que sa dernière ligne). Une ligne absente de la page relue, dans ce qu'elle couvre, s'en va.
 */
export function apresRelecture(f: Fil, p: PageJournal): Fil {
  const ids = new Set(p.lignes.map((l) => l.id));
  const plancher = Math.min(...p.lignes.map((l) => Date.parse(l.le)));
  const fond = p.suite === null ? [] : [...f.tete.filter((l) => !ids.has(l.id) && Date.parse(l.le) < plancher), ...f.fond.filter((l) => !ids.has(l.id))];
  return { tete: p.lignes, fond, enCours: p.enCours, suite: p.suite === null ? null : f.fond.length ? f.suite : p.suite, agents: { ...f.agents, ...p.agents } };
}

/** La page suivante, lue depuis `f.suite` : ses lignes s'ajoutent en bas, chacune une seule fois. */
export function apresSuite(f: Fil, p: PageJournal): Fil {
  const ids = new Set([...f.tete, ...f.fond].map((l) => l.id));
  return { ...f, fond: [...f.fond, ...p.lignes.filter((l) => !ids.has(l.id))], suite: p.suite, agents: { ...p.agents, ...f.agents } };
}

/** La ligne où se trouve une action (la recherche vise une action) : dans une étape seule, ou un mail encore dans sa fenêtre. */
export function ligneDeLAction(lignes: readonly LigneTache[], action: number): string | null {
  return lignes.find((l) => l.envois.some((x) => x.episode === action) || l.etapes.some((e) => e.episode === action))?.id ?? null;
}

// ---------- Les applications ----------

export type ApplicationVue = { nom: string; logo: string | null };
/** Ce qui n'est pas une application à montrer : la conversation, la boîte d'exemple. */
const SANS_LOGO = new Set(["conversation", "demo"]);
/** Un nom de marque que son identifiant ne donne pas. */
const MARQUES: Record<string, string> = { whatsapp: "WhatsApp" };
/** L'accueil des applications où « Ouvrir » sait mener (les deux hôtes que `lienSur` admet). */
const ACCUEILS: Record<string, string> = { gmail: "https://mail.google.com/mail/", google_agenda: "https://www.google.com/calendar/" };

/**
 * Le nom et le logo d'une application du Journal, par son identifiant de service. Le nom : celui que le clone donne à ses
 * serveurs d'outils (`noms`, GET /outils), celui d'un compte direct, sinon l'identifiant rendu lisible. Le logo : sa copie
 * sur notre domaine, si elle existe (l'écran montre l'initiale quand l'image manque).
 */
export function applicationVue(id: string, noms: Readonly<Record<string, string>> = {}): ApplicationVue | null {
  if (!ID_OUTIL.test(id) || SANS_LOGO.has(id)) return null;
  const court = applicationDe(id) ?? (id.startsWith("c-") ? id.slice(2) : id);
  const lisible = court.replace(/[_-]+/g, " ").replace(/(^|\s)\p{Ll}/gu, (c) => c.toUpperCase());
  const propre = (o: Readonly<Record<string, string>>) => (Object.hasOwn(o, id) && o[id] ? o[id] : undefined);
  const nom = propre(noms) ?? propre(TC.services) ?? propre(MARQUES) ?? lisible;
  return { nom, logo: propre(LOGOS) ?? logoAdmis(`/logos/${court}.svg`) };
}

/** Où « Ouvrir » mène pour une application : son accueil, pour celles que la console sait ouvrir ; sinon rien. */
export const lienApplication = (id: string | undefined): string | null => (id && Object.hasOwn(ACCUEILS, id) ? lienSur(ACCUEILS[id]) : null);

// ---------- Les mots ----------

const P = TC.journalPropose;

/** Le titre d'une ligne : la demande ou la routine, à l'infinitif ; un passage de tri par son moment ; un mail par son expéditeur. */
export function titreEnMots(t: TitreTache): string {
  if (t.genre === "demande") return t.texte;
  if (t.genre === "routine") return t.titre;
  if (t.genre === "tri") return P.tri[t.moment];
  if (t.genre === "mail") return t.de ? TC.causes.mail(t.de, t.sujet ?? "") : TC.causes.mailRecu;
  return t.genre === "mission" ? TC.causes.mission : P.sansTitre;
}

/** Le mot d'état d'une ligne close et son ton (la toile, ETATS) ; rien pour une réussite. */
export function etatEnMots(etat: EtatTache | null): { mot: string; ton: "rouge" | "encre" | "gris" } | null {
  switch (etat) {
    case "echec":
      return { mot: TC.resultats.echec, ton: "rouge" };
    case "bloque":
      return { mot: TC.resultats.refuser, ton: "rouge" };
    case "refuse":
      return { mot: TC.resultats.refuse, ton: "rouge" };
    case "verifier":
      return { mot: TC.resultats.incertain, ton: "encre" };
    case "arretee":
      return { mot: TC.journalArretee, ton: "gris" };
    case "expire":
      return { mot: TC.resultats.expire, ton: "gris" };
    case "annule":
      return { mot: TC.resultats.annule, ton: "gris" };
    default:
      return null;
  }
}

/** Les issues d'une étape qui a abouti : elle se dit au passé, sans mot de plus. */
const ABOUTIES = new Set<Issue>(["fait", "valide", "valide_lot", "retouche", "lu", "delegue"]);
/** Le mot d'une issue qui n'a pas abouti : ceux des résultats, et « À valider » pour une proposition. */
const MOT_ISSUE: Partial<Record<Issue, string>> = {
  propose: TC.aValider,
  en_attente: TC.resultats.en_attente,
  refuse: TC.resultats.refuse,
  expire: TC.resultats.expire,
  annule: TC.resultats.annule,
  bloque: TC.resultats.refuser,
  echec: TC.resultats.echec,
  verifier: TC.resultats.incertain,
};

export type Contexte = { noms?: Readonly<Record<string, string>>; prenom?: (agent: number) => string | null };

/**
 * Une étape en mots, ou null quand aucune phrase ne peut la dire (une clé sans texte et sans application, un workflow
 * retiré du catalogue) : elle n'est alors pas montrée. Aboutie, elle se dit au passé ; sinon, l'action comme À valider la dit,
 * puis son issue. Un geste d'une application, ou l'étape d'un workflow, n'a pas encore son texte : « Action dans » son application.
 */
export function etapeEnMots(e: EtapeTache, ctx: Contexte = {}): string | null {
  const abouti = ABOUTIES.has(e.issue);
  const mot = MOT_ISSUE[e.issue]?.toLocaleLowerCase("fr-FR");
  const sinon = (action: string) => (mot ? (e.n > 1 ? P.etapeIssuePlusieurs(action, mot, e.n) : P.etapeIssue(action, mot)) : action);
  switch (e.cle) {
    case "envoyer_mail":
      return abouti ? P.etapes.envoyer_mail(e.a ?? "", e.n) : sinon(e.a ? TC.actions.ecrire(e.a) : TC.actions.autre);
    case "archiver_mail":
      return abouti ? P.etapes.archiver_mail(e.de ?? "", e.n) : sinon(e.de ? TC.actions.archiverDe(e.de) : TC.actions.archiver);
    case "etiqueter_mail":
      return abouti ? P.etapes.etiqueter_mail(e.de ?? "", e.n) : sinon(e.de ? TC.actions.etiqueterDe(e.de) : TC.actions.etiqueter);
    case "creer_evenement":
      return abouti ? P.etapes.creer_evenement(e.titre ?? "", e.n) : sinon(e.titre ? TC.actions.creer(e.titre) : TC.actions.autre);
    case "modifier_evenement":
      return abouti ? P.etapes.modifier_evenement(e.titre ?? "", e.n) : sinon(e.titre ? TC.actions.modifier(e.titre) : TC.actions.modifierUn);
    case "repondre_invitation":
      if (abouti) return P.etapes.repondre_invitation(e.titre ?? "", e.n);
      return sinon(e.reponse && Object.hasOwn(TC.actions.repondreInvitation, e.reponse) ? TC.actions.repondreInvitation[e.reponse](e.titre ?? "") : TC.actions.autre);
    case "lire_mail":
      return P.etapes.lire_mail(e.n);
    case "confier":
      return P.etapes.confier((e.agent ? ctx.prenom?.(e.agent) : null) ?? "");
    case "workflow":
      return null;
  }
  const [genre, nom, etape] = e.cle.split(":");
  if (genre === "workflow" && nom && !etape) {
    const titre = motsDe(nom)?.titre;
    return titre ? (abouti ? titre : sinon(titre)) : null;
  }
  const application = e.service ? applicationVue(e.service, ctx.noms)?.nom : undefined;
  if (!application) return null;
  const action = P.etapes.application(application, e.n);
  return abouti || !mot ? action : P.etapeIssue(action, mot);
}

/** L'étape qui porte la cause d'une ligne : la dernière dont la raison est la sienne. */
const etapeEnCause = (l: LigneTache): EtapeTache | undefined => (l.raison ? [...l.etapes].reverse().find((e) => e.raison === l.raison) : undefined);

/**
 * La cause d'un « Échec » ou d'un « À vérifier », dite en dernière étape ; null pour un autre état, une cause sans phrase, ou
 * une cause que le clone ne garde plus (au-delà de 30 jours). L'application nommée est celle de l'étape en cause.
 */
export function causeDeTache(l: LigneTache, noms?: Readonly<Record<string, string>>): string | null {
  if (!l.raison || (l.etat !== "echec" && l.etat !== "verifier")) return null;
  const service = etapeEnCause(l)?.service;
  const application = (service ? applicationVue(service, noms)?.nom : undefined) ?? "";
  if (l.raison === "sans_reponse" && l.etat === "verifier") return P.causes.sans_reponse_a_verifier(application);
  const c: Readonly<Record<string, string | ((application: string) => string)>> = P.causes;
  if (!Object.hasOwn(c, l.raison) || l.raison === "sans_reponse_a_verifier") return null;
  const t = c[l.raison];
  return typeof t === "function" ? t(application) : t;
}

/** « Ouvrir » d'un « À vérifier » : l'accueil de l'application de l'étape en cause, quand la console sait y mener. */
export function ouvrirDeTache(l: LigneTache): string | null {
  return l.etat === "verifier" ? lienApplication(etapeEnCause(l)?.service) : null;
}

/** La ligne de confidentialité d'une tâche finie (la toile) ; une tâche en cours se tait : sa valeur peut encore monter. */
export function confidentialiteEnMots(l: LigneTache): string | null {
  if (l.cours) return null;
  return l.confidentialite.exterieur ? TC.journalVuePartenaire(l.confidentialite.masques) : TC.journalResteeChezMegga;
}
