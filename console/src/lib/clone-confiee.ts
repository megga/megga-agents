import type { AgentVu } from "./clone-agents";
import { TC } from "./textes-clone";

// La tâche que le clone confie à l'un de ses agents, montrée dans le fil : une ligne pendant que l'agent travaille (GET
// /taches/en-cours, `confiee`), puis une carte dans l'échange du clone (`genre: "confiee"`). Relues champ par champ, sans
// confiance, à la route comme à l'écran. Des fonctions pures, sans React.

export type EtatConfiee = "finie" | "arretee" | "interrompue";
/** Une tâche confiée : à qui, et ce qu'elle est (« la relance des factures »), quand le clone l'a dit. */
export type Confiee = { agent: number; objet?: string };
/** demande : ce que le clone a écrit à l'agent ; reponse : ce que l'agent a rendu. Du texte brut, vide s'il n'y en a pas. */
export type CarteConfiee = Confiee & { genre: "confiee"; etat: EtatConfiee; demande: string; reponse: string };

const ETATS: readonly EtatConfiee[] = ["finie", "arretee", "interrompue"];
/** Les bornes du moteur : l'objet et les textes en signes, les cartes d'un échange. */
export const OBJET_MAX = 80;
export const TEXTE_MAX = 4000;
export const CONFIEES_MAX = 3;

const objetDe = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/** Un texte sans caractère invisible, borné ; vide s'il n'est pas un texte. Ses lignes restent. */
export function texteDe(v: unknown, max: number): string {
  if (typeof v !== "string") return "";
  const t = v.slice(0, max * 2).normalize("NFC").replace(/\r\n?/g, "\n").replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, (x) => (x === "\n" ? x : " "));
  return [...t.trim()].slice(0, max).join("");
}

/** À qui, et quoi ; null sans un agent lisible. Jamais le clone (1) : il ne se confie rien à lui-même. */
export function confieeDe(v: unknown): Confiee | null {
  const c = objetDe(v);
  if (!c || !Number.isInteger(c.agent) || (c.agent as number) < 2 || (c.agent as number) > 2 ** 31) return null;
  const objet = texteDe(texteDe(c.objet, OBJET_MAX * 4).replace(/\s+/g, " "), OBJET_MAX);
  return { agent: c.agent as number, ...(objet ? { objet } : {}) };
}

/** Les cartes des tâches confiées d'un échange, dans l'ordre du clone : CONFIEES_MAX au plus, les illisibles laissées. */
export function cartesConfiees(v: unknown): CarteConfiee[] {
  if (!Array.isArray(v)) return [];
  const l: CarteConfiee[] = [];
  for (const x of v.slice(0, 20)) {
    const c = objetDe(x);
    const etat = ETATS.find((e) => e === c?.etat);
    const confiee = c?.genre === "confiee" && etat ? confieeDe(c) : null;
    if (!c || !etat || !confiee) continue;
    l.push({ genre: "confiee", ...confiee, etat, demande: texteDe(c.demande, TEXTE_MAX), reponse: texteDe(c.reponse, TEXTE_MAX) });
    if (l.length === CONFIEES_MAX) break;
  }
  return l;
}

/** L'agent d'une tâche confiée dans la liste chargée ; undefined s'il n'y est pas (rien ne se montre alors). */
export const agentConfie = (c: Confiee, agents: readonly AgentVu[] | null) => agents?.find((a) => a.id === c.agent && !a.premier);

/** Faut-il lire la tâche en cours ? Pas quand la liste chargée ne contient que le clone : il n'a personne à qui confier. */
export const peutConfier = (agents: readonly AgentVu[] | null) => !agents || agents.some((a) => !a.premier);

/**
 * La ligne s'ouvre-t-elle ? Finie, s'il y a de quoi lire ; arrêtée, si l'agent avait déjà répondu ; interrompue, jamais.
 */
export const ouvrable = (c: CarteConfiee) => (c.etat === "finie" ? !!(c.demande || c.reponse) : c.etat === "arretee" && !!c.reponse);

/** Le mot de l'état, à droite de la ligne ; aucun pour une tâche finie. */
export const etatEnMots = (e: EtatConfiee): string | null => (e === "arretee" ? TC.confiee.arretee : e === "interrompue" ? TC.confiee.interrompue : null);

/** Ce que l'écran annonce avec la réponse : chaque ligne montrée et son état, une fois. */
export function annonceDesConfiees(l: readonly CarteConfiee[], clone: string, agents: readonly AgentVu[] | null): string[] {
  return l.flatMap((c) => {
    const a = agentConfie(c, agents);
    if (!a) return [];
    const etat = etatEnMots(c.etat);
    const phrase = TC.confiee.faite(clone, a.prenom, c.objet);
    return [etat ? `${phrase}, ${etat}` : phrase];
  });
}
