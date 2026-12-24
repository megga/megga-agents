// La tâche confiée, visible dans le fil (docs/clones-et-agents.md, levier 1) : une carte par délégation lancée, gardée avec la
// réponse du clone, dans l'app seulement (delegation.ts la pose, instance.ts la garde, lectures.ts la lit).
//
// Gardée avec l'agent et l'état en clair ; l'objet, la demande et la réponse dans un seul chiffré (`confiee_c`), jamais rendu.
// Elle ne sort que vers le titulaire (la conversation, l'export) : ni le fil redonné au modèle, ni la recherche, ni les
// vecteurs ne lisent echanges.cartes pour elle. Elle s'efface avec son échange (purges.ts), et avec un agent qui a travaillé pour
// sa demande ou un document que cette demande a lu (oublierConfiees).

import { boiteConnue } from "./mains";
import type { Magasin } from "./magasin";
import type { ResultatTache } from "./moteur";
import type { Carte } from "./outils";
import { contientSecret, sansSecret } from "./secrets";

export type Confiee = Extract<Carte, { genre: "confiee" }>;
type Textes = { objet?: string; demande: string; reponse: string };

/** L'objet d'une tâche confiée, en signes au plus. */
export const OBJET_MAX = 80;
const CONTEXTE = "echanges:confiee";

/** L'objet écrit par le modèle, sur une ligne ; absent, trop long ou porteur d'un secret : rien, la délégation a lieu quand même. */
export function objetDe(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  const l = v.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ").replace(/\s+/g, " ").trim();
  if (!l || [...l].length > OBJET_MAX || contientSecret(v) || contientSecret(l)) return undefined;
  return l;
}

/**
 * La réponse de l'agent telle que la carte la garde. Vide, comme le fil d'une tâche (moteur.ts, garderFil), quand l'agent a lu un contenu alors qu'une boîte est connue : le
 * corps d'un mail ne reste pas dans l'instance. Un secret : le texte entier est remplacé, comme un message de la conversation.
 */
export async function reponseGardee(m: Magasin, r: ResultatTache, max: number): Promise<string> {
  if (!r.reponse || (r.lu?.aLu && (await boiteConnue(m)))) return "";
  const { texte, retire } = sansSecret(r.reponse, m.config().langue);
  if (retire) m.compter("secrets_retires");
  return texte.slice(0, max);
}

/**
 * Poser la carte d'une délégation. La réponse n'est gardée que d'un agent qui a fini : sinon, son texte est un message d'état.
 * Une panne ici ne fait pas tomber la demande : la carte manque, comptée.
 */
export async function poserConfiee(m: Magasin, x: { agent: number; etat: Confiee["etat"]; objet?: string; demande: string; reponse?: () => Promise<string> }): Promise<void> {
  try {
    const textes: Textes = { ...(x.objet ? { objet: x.objet } : {}), demande: x.demande, reponse: x.etat === "finie" && x.reponse ? await x.reponse() : "" };
    m.cartes.push({ genre: "confiee", agent: x.agent, etat: x.etat, confiee_c: await m.c(JSON.stringify(textes), CONTEXTE) });
  } catch {
    m.compter("confiees_pannes");
  }
}

/**
 * Les cartes du tour d'une demande : arrêtée, sa dernière tâche confiée se dit arrêtée, même si l'agent venait de finir. Son
 * chiffré ne change pas : la réponse déjà rendue par l'agent reste lisible.
 */
export function cartesDuTour(cartes: Carte[], arretee?: boolean): Carte[] {
  const i = arretee ? cartes.findLastIndex((c) => c.genre === "confiee") : -1;
  return cartes.map((c, j) => (j === i && c.genre === "confiee" ? { ...c, etat: "arretee" } : c));
}

/** La carte telle que l'app la lit, sans son chiffré ; null si elle ne se lit pas. */
export async function lireConfiee(m: Magasin, c: Confiee): Promise<Confiee | null> {
  try {
    const x = JSON.parse(await m.d(c.confiee_c as string, CONTEXTE)) as Textes;
    if (typeof x.demande !== "string" || typeof x.reponse !== "string") return null;
    return { genre: "confiee", agent: c.agent, etat: c.etat, ...(x.objet ? { objet: x.objet } : {}), demande: x.demande, reponse: x.reponse };
  } catch {
    return null;
  }
}

/**
 * Retirer du fil du clone les cartes confiées des demandes où cet agent a travaillé (il est supprimé), ou qui ont lu ce document :
 * toutes, quel que soit leur agent, dans chaque échange de la demande (ses reprises comprises), car le clone a pu recopier ce
 * qu'il rendait dans une demande suivante. Ces demandes : celles où l'agent a une carte, celles que `taches` relie à lui, et celles
 * de documents_lus (qui en garde trace après la purge des tâches). À appeler avant que documents_lus ne s'efface. La réponse
 * du clone et les autres cartes restent.
 */
export function oublierConfiees(m: Magasin, par: "agent" | "document", valeur: number): void {
  const lecteurs = `SELECT tache AS t FROM documents_lus WHERE ${par} = ?1`;
  const demandes = new Set(
    m.sql<{ t: string }>(
      `${lecteurs} UNION SELECT trace FROM taches WHERE trace IS NOT NULL AND (id IN (${lecteurs})${par === "agent" ? " OR agent = ?1" : ""})`,
      valeur,
    ).map((x) => x.t),
  );
  const lignes = m
    .sql<{ id: number; tache: string | null; cartes: string }>(`SELECT id, tache, cartes FROM echanges WHERE agent = 1 AND cartes LIKE '%"genre":"confiee"%'`)
    .map((l) => ({ ...l, cartes: JSON.parse(l.cartes) as Carte[] }));
  const sienne = (c: Carte) => par === "agent" && c.genre === "confiee" && c.agent === valeur;
  for (const l of lignes) if (l.tache && l.cartes.some(sienne)) demandes.add(l.tache);
  for (const l of lignes) {
    const liee = l.tache !== null && demandes.has(l.tache);
    const reste = l.cartes.filter((c) => c.genre !== "confiee" || !(liee || sienne(c)));
    if (reste.length < l.cartes.length) m.sql("UPDATE echanges SET cartes = ? WHERE id = ?", reste.length ? JSON.stringify(reste) : null, l.id);
  }
}
