// Le curseur d'autonomie et la décision avant chaque action (docs/clone-agent/05-actions.md).
//
// Le titulaire règle, domaine par domaine et genre par genre : observer, proposer, agir. La décision passe, dans
// l'ordre : la pause, ses règles dures, le plancher de MEGGA (engager reste à valider), son curseur, puis le contrôle
// de cohérence, qui fait repasser en « proposer » une action venue d'un contenu, vers un destinataire jamais vu, ou
// faite pour la première fois.

import { enForme } from "./formes-unicode";

export const DOMAINES = ["mails", "agenda", "memoire", "administratif"] as const;
export const GENRES = ["lire", "preparer", "agir", "envoyer", "engager"] as const;
export const NIVEAUX = ["observer", "proposer", "agir"] as const;

export type Domaine = (typeof DOMAINES)[number];
export type Genre = (typeof GENRES)[number];
export type NiveauAutonomie = (typeof NIVEAUX)[number];
export type Autonomie = Record<Domaine, Record<Genre, NiveauAutonomie>>;

/** Le départ prudent proposé à l'onboarding : tout ce qui part vers un tiers est d'abord proposé. */
export function autonomieDeDepart(): Autonomie {
  const parDomaine = (): Record<Genre, NiveauAutonomie> => ({ lire: "agir", preparer: "agir", agir: "agir", envoyer: "proposer", engager: "proposer" });
  return Object.fromEntries(DOMAINES.map((d) => [d, parDomaine()])) as Autonomie;
}

/** Les domaines qui ont un curseur à l'écran (la mémoire n'en a pas : elle ne s'écrit que sur la demande du titulaire). */
export const DOMAINES_CURSEUR = ["mails", "agenda", "administratif"] as const satisfies readonly Domaine[];

/**
 * Le curseur d'un domaine, à trois positions (docs/clone-agent/03, « Régler l'autonomie ») : observer (lit et résume, ne
 * prépare rien), proposer (prépare tout, attend le oui), agir et rendre compte. Engager reste toujours à valider.
 */
export function niveauxDuCurseur(n: NiveauAutonomie): Record<Genre, NiveauAutonomie> {
  if (n === "observer") return { lire: "agir", preparer: "observer", agir: "observer", envoyer: "observer", engager: "observer" };
  if (n === "agir") return { lire: "agir", preparer: "agir", agir: "agir", envoyer: "agir", engager: "proposer" };
  return { lire: "agir", preparer: "agir", agir: "agir", envoyer: "proposer", engager: "proposer" };
}

/**
 * La position du curseur d'un domaine, lue dans son réglage genre par genre (le départ prudent est « proposer ») ; null
 * pour un réglage fait genre par genre qui ne correspond à aucune des trois positions.
 */
export function positionDuCurseur(g: Record<Genre, NiveauAutonomie>): NiveauAutonomie | null {
  return NIVEAUX.find((n) => GENRES.every((x) => niveauxDuCurseur(n)[x] === g[x])) ?? null;
}

export interface Action {
  domaine: Domaine;
  genre: Genre;
  /** D'où vient la tâche : le titulaire lui-même, une mission qu'il a confiée, ou un contenu reçu (un mail). */
  origine: "titulaire" | "mission" | "contenu";
  /** Les destinataires que le titulaire n'a jamais contactés ni nommés. */
  inconnus: string[];
  /** Le clone a-t-il déjà fait, pour ce titulaire, ce genre d'action dans ce domaine ? */
  dejaFait: boolean;
  /** Le texte de l'action, pour les règles dures. */
  texte: string;
}

export interface RegleDure {
  id: number;
  domaine: string | null;
  motif: string | null;
  /**
   * Une règle dite en langage naturel, traduite mais pas encore confirmée par le titulaire (lot C4.3, regles.ts) : une
   * action qu'elle toucherait attend son accord, jamais refusée sur une traduction qu'il n'a pas vue.
   */
  provisoire?: boolean;
}

/**
 * La clé d'une décision (lot J2), d'une liste fermée, à côté de sa phrase : le Journal garde celle d'un blocage (refuser,
 * observer, moteur.ts). `regle` : le numéro de la règle en cause.
 */
export const CLES_DECISION = [
  "pause", "regle", "regle_illisible", "regle_provisoire", "observation", "engagement", "proposer", "message_recu", "destinataire_nouveau", "premiere_fois", "permis",
] as const;
export type CleDecision = (typeof CLES_DECISION)[number];
type Cle = { cle?: CleDecision; regle?: number };

export type Decision =
  | ({ decision: "agir"; raison: string } & Cle)
  | ({ decision: "proposer"; raison: string; renforcee?: boolean; provisoire?: boolean } & Cle)
  | ({ decision: "observer"; raison: string } & Cle)
  | ({ decision: "refuser"; raison: string } & Cle);

/** Les lettres cyrilliques et grecques qui ressemblent à des lettres latines (« virеment » avec un е cyrillique). */
const SOSIES: Record<string, string> = {
  а: "a", в: "b", е: "e", ё: "e", к: "k", м: "m", н: "h", о: "o", р: "p", с: "c", т: "t", у: "y", х: "x", і: "i", ї: "i", ј: "j", ѕ: "s", ԁ: "d", ԛ: "q", ԝ: "w", ү: "y", һ: "h", ӏ: "l",
  ı: "i", ȷ: "j", α: "a", β: "b", ε: "e", η: "n", ι: "i", κ: "k", μ: "u", ν: "v", ο: "o", ρ: "p", τ: "t", υ: "u", χ: "x", ω: "w", ϲ: "c",
};

/**
 * Ce qu'une règle compare : des mots de lettres et de chiffres, séparés par une espace. Formes de compatibilité ramenées
 * (NFKC : pleine chasse, ligatures), sans accents ni majuscules, sans invisibles ni remplissages, les sosies ramenés à
 * leur lettre latine ; tout autre signe (blancs, ponctuation, U+2800) sépare deux mots.
 */
export const normaliser = (t: string) =>
  enForme(enForme(t, "NFKC"), "NFD")
    .replace(/[\p{M}\p{Default_Ignorable_Code_Point}]/gu, "")
    .toLowerCase()
    .replace(/[^\x00-\x7f]/g, (c) => SOSIES[c] ?? c)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** Au-delà de cette longueur, un terme est aussi cherché sans séparateurs (« v.ire-ment ») : plus court, il se trouverait à cheval sur deux mots (« tva » dans « est vachement »). */
const COMPACT_MIN = 6;

/** Un terme trouvé dans un texte normalisé : en mots entiers, ou, s'il est assez long, sans aucun séparateur. */
function trouve(texte: string, compact: string, terme: string): boolean {
  if (` ${texte} `.includes(` ${terme} `)) return true;
  const t = terme.replaceAll(" ", "");
  return t.length >= COMPACT_MIN && compact.includes(t);
}

/**
 * Les termes d'un motif de règle : des mots ou des expressions séparés par « | » (« virement|iban »), cherchés tels quels
 * dans tout le texte, sans tenir compte des majuscules ni des accents. Jamais une expression régulière : une recherche de
 * mots ne peut pas faire exploser le temps (relecture de C1.7a). 200 signes au plus ; null si le motif ne vaut rien.
 */
export function termesDuMotif(motif: string): string[] | null {
  if (motif.length > 200) return null;
  const bruts = motif.split("|");
  // L'ancienne syntaxe (parenthèses, \b, ^, $, *, +, ?, crochets) ne chercherait rien d'utile : refusée.
  if (bruts.some((x) => /[()\\[\]^$*+?]/.test(x))) return null;
  const termes = bruts.map(normaliser);
  return termes.every((x) => x.replaceAll(" ", "").length >= 2) ? termes : null;
}

export function decider(a: Action, autonomie: Autonomie, regles: RegleDure[], pause: boolean): Decision {
  if (pause && a.genre !== "lire") return { decision: "observer", raison: "Votre clone est en pause.", cle: "pause" };

  const texte = normaliser(a.texte);
  const compact = texte.replaceAll(" ", "");
  let illisible: number | undefined;
  let provisoire: number | undefined;
  for (const r of regles) {
    if (r.domaine && r.domaine !== a.domaine) continue;
    if (!r.motif) continue;
    const termes = termesDuMotif(r.motif);
    // Un motif qui ne vaut rien (écrit avant cette règle) est noté ; les autres règles sont lues jusqu'au bout (un refus
    // l'emporte), puis l'action attend l'accord du titulaire : elle ne passe jamais seule.
    if (!termes) {
      illisible ??= r.id;
      continue;
    }
    if (!termes.some((t) => trouve(texte, compact, t))) continue;
    if (r.provisoire) {
      provisoire ??= r.id;
      continue;
    }
    return { decision: "refuser", raison: `Une de vos règles l'interdit (règle ${r.id}).`, cle: "regle", regle: r.id };
  }
  if (illisible !== undefined && a.genre !== "lire") return { decision: "observer", raison: `Une de vos règles est illisible (règle ${illisible}).`, cle: "regle_illisible", regle: illisible };
  // Une règle pas encore confirmée qui toucherait l'action : elle attend l'accord du titulaire (ou rien, en observation).
  if (provisoire !== undefined && a.genre !== "lire") {
    if (autonomie[a.domaine]?.[a.genre] === "observer") return { decision: "observer", raison: "Vous m'avez demandé de seulement observer ici.", cle: "observation" };
    return { decision: "proposer", raison: `Une règle que vous m'avez donnée pourrait l'interdire (règle ${provisoire}) : confirmez-la dans votre portrait.`, provisoire: true, cle: "regle_provisoire", regle: provisoire };
  }

  // Le plancher de MEGGA en v1 : payer, signer, supprimer définitivement restent à valider, quoi qu'il arrive.
  // Un domaine en « observer » ne prépare rien, pas même un engagement.
  if (a.genre === "engager") {
    if (autonomie[a.domaine]?.engager === "observer") return { decision: "observer", raison: "Vous m'avez demandé de seulement observer ici.", cle: "observation" };
    return { decision: "proposer", raison: "Un engagement attend toujours votre accord.", renforcee: true, cle: "engagement" };
  }

  const niveau = autonomie[a.domaine]?.[a.genre] ?? "proposer";
  if (niveau === "observer") return { decision: "observer", raison: "Vous m'avez demandé de seulement observer ici.", cle: "observation" };
  if (niveau === "proposer") return { decision: "proposer", raison: "Vous m'avez demandé de vous proposer ce genre d'action.", cle: "proposer" };

  if (a.genre === "envoyer") {
    if (a.origine === "contenu") return { decision: "proposer", raison: "Cette demande vient d'un message reçu, pas de vous.", cle: "message_recu" };
    if (a.inconnus.length) return { decision: "proposer", raison: "Un destinataire est nouveau pour moi.", cle: "destinataire_nouveau" };
  }
  // La première fois est toujours proposée (docs/clone-agent/05), pour tout ce qui change quelque chose : archiver, étiqueter,
  // créer un événement, un outil tiers, pas seulement envoyer (décision de Thomas du 26.11.2026).
  if (!a.dejaFait && a.genre !== "lire" && a.genre !== "preparer") return { decision: "proposer", raison: "C'est la première fois que je le fais pour vous.", cle: "premiere_fois" };
  return { decision: "agir", raison: "Dans ce que vous m'avez permis.", cle: "permis" };
}

/** Une distance simple entre deux textes (0 : identiques, 1 : tout a changé), pour mesurer les retouches. */
export function distance(a: string, b: string): number {
  if (a === b) return 0;
  const x = a.split(/\s+/);
  const y = b.split(/\s+/);
  const prec = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    let diag = prec[0];
    prec[0] = i;
    for (let j = 1; j <= y.length; j++) {
      const haut = prec[j];
      prec[j] = Math.min(prec[j] + 1, prec[j - 1] + 1, diag + (x[i - 1] === y[j - 1] ? 0 : 1));
      diag = haut;
    }
  }
  return Math.min(1, prec[y.length] / Math.max(x.length, y.length));
}

// ---------- Le profil « entreprise » ----------
// Une entreprise n'a personne pour dire « oui » : une sortie part, ou ne part pas, avec une clé d'une liste fermée. Tout doute
// ne part pas. Le code d'un titulaire ne nomme rien de ce qui suit (test/sas-profils.test.ts).

/** Une sortie d'un agent d'entreprise : elle part, ou la raison pour laquelle elle ne part pas. */
export type SortieEntreprise<Cle extends string> = { part: true } | { part: false; cle: Cle };

/** Pourquoi une réponse ne part pas : la clé de la décision (CLES_DECISION), ou l'une des trois conditions de l'écart. */
export const CLES_REPONSE_ENTREPRISE = [...CLES_DECISION, "autre_personne", "autre_conversation", "non_controlee"] as const;
export type CleReponseEntreprise = (typeof CLES_REPONSE_ENTREPRISE)[number];

export interface ReponseEntreprise {
  /** La réponse telle qu'elle partirait. */
  texte: string;
  /** À qui elle part, et dans quelle conversation. */
  personne: string;
  conversation: string;
  /** Le message reçu : qui l'a écrit, et dans quelle conversation. Jamais un identifiant donné par un modèle. */
  recu: { personne: string; conversation: string };
  /** Les règles dures de l'entreprise : sans domaine, chacune vaut partout. */
  regles: readonly Pick<RegleDure, "id" | "motif" | "provisoire">[];
  pause: boolean;
  /** Le contrôle de la réponse, passé. */
  controlee: boolean;
}

/** Le même identifiant, écrit des deux côtés : deux absences ne sont pas une égalité. */
const memeIdentifiant = (a: unknown, b: unknown): boolean => typeof a === "string" && a !== "" && a === b;

/**
 * La réponse d'un agent d'entreprise à la personne qui lui écrit. La décision est celle d'un titulaire (decider), pour un envoi
 * demandé par un contenu, le curseur sur « agir ». L'écart ne remplace qu'un verdict : « cette demande vient d'un message reçu »
 * (message_recu). Tout autre verdict ne part pas. La réponse part alors seule, à la seule personne qui a écrit, dans la même
 * conversation, après le contrôle de la réponse.
 */
export function reponseEntreprise(r: ReponseEntreprise): SortieEntreprise<CleReponseEntreprise> {
  const agir = Object.fromEntries(DOMAINES.map((d) => [d, niveauxDuCurseur("agir")])) as Autonomie;
  const regles = r.regles.map((x) => ({ id: x.id, motif: x.motif, provisoire: x.provisoire, domaine: null }));
  const d = decider({ domaine: "mails", genre: "envoyer", origine: "contenu", inconnus: [], dejaFait: false, texte: r.texte }, agir, regles, r.pause !== false);
  if (d.cle !== "message_recu") return { part: false, cle: d.cle ?? "observation" };
  // Une règle sans motif : decider la saute, et la consigne d'un titulaire la porte. Ici, personne ne la relit : un doute.
  if (regles.some((x) => !x.motif)) return { part: false, cle: "regle_illisible" };
  if (!memeIdentifiant(r.personne, r.recu.personne)) return { part: false, cle: "autre_personne" };
  if (!memeIdentifiant(r.conversation, r.recu.conversation)) return { part: false, cle: "autre_conversation" };
  if (r.controlee !== true) return { part: false, cle: "non_controlee" };
  return { part: true };
}
