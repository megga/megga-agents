// La tâche confiée, visible dans le fil (docs/clones-et-agents.md, levier 1) : une carte par délégation lancée, gardée avec la
// réponse du clone, dans l'app seulement (delegation.ts la pose, instance.ts la garde, lectures.ts la lit).
//
// Gardée avec l'agent et l'état en clair ; l'objet, la demande et la réponse dans un seul chiffré (`confiee_c`), jamais rendu.
// Elle ne sort que vers le titulaire (la conversation, l'export) : ni le fil redonné au modèle, ni la recherche, ni les
// vecteurs ne lisent echanges.cartes pour elle. Elle s'efface avec son échange (purges.ts), et avec un agent qui a travaillé pour
// sa demande ou un document que cette demande a lu (oublierConfiees).

import { envoiAnnule } from "./arret";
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
const chiffrer = (m: Magasin, t: Textes) => m.c(JSON.stringify(t), CONTEXTE);

/**
 * Un article ou un nombre en tête, que l'objet suive une phrase : « confie à Léa La question » se lit « la question ». Un sigle, un
 * prénom ou un objet en capitales reste tel quel ; un nom qui commence par un article (« La Poste ») perd sa majuscule, rien ne l'en distingue.
 */
const TETE = /^(?:(?:les?|la|une?|des|du|the|an?|der|die|das|den|dem|eine?|el|los|las|una?|il|lo|gli|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|two|three|four|five|six|seven|eight|nine|ten)(?= )|l['’](?=\p{L}))/iu;

/** L'objet écrit par le modèle, sur une ligne ; absent, trop long ou porteur d'un secret : rien, la délégation a lieu quand même. */
export function objetDe(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  const l = v.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ").replace(/\s+/g, " ").trim();
  if (!l || [...l].length > OBJET_MAX || contientSecret(v) || contientSecret(l)) return undefined;
  return TETE.test(l) && !/^(?:\p{Lu}{2}|[\p{Lu}\P{L}]+$)/u.test(l) ? l[0].toLowerCase() + l.slice(1) : l;
}

/**
 * La réponse de l'agent telle que la carte la garde. Vide, comme le fil d'une tâche (moteur.ts, garderFil), quand l'agent a lu
 * un contenu alors qu'une boîte est connue : le corps d'un mail ne reste pas dans l'instance. Un secret : le texte entier est
 * remplacé, comme un message de la conversation.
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
    m.cartes.push({ genre: "confiee", agent: x.agent, etat: x.etat, confiee_c: await chiffrer(m, textes) });
  } catch {
    m.compter("confiees_pannes");
  }
}

/**
 * Les cartes du tour d'une demande : arrêtée, sa dernière tâche confiée se dit arrêtée, même si l'agent venait de finir, et la
 * réponse déjà rendue reste lisible. Sauf si un mail de la demande a été annulé : aucune de ses cartes ne garde de réponse,
 * elle peut annoncer cet envoi (comme celle du clone, arret.relire).
 */
export async function cartesDuTour(m: Magasin, tache: string, cartes: Carte[], arretee?: boolean): Promise<Carte[]> {
  if (!arretee) return [...cartes];
  const derniere = cartes.findLastIndex((c) => c.genre === "confiee");
  const muettes = envoiAnnule(m, tache);
  return Promise.all(
    cartes.map(async (c, i): Promise<Carte> => {
      if (c.genre !== "confiee") return c;
      const lue = muettes ? await lireConfiee(m, c) : null;
      return {
        ...c,
        ...(i === derniere ? { etat: "arretee" as const } : {}),
        ...(lue ? { confiee_c: await chiffrer(m, { ...(lue.objet ? { objet: lue.objet } : {}), demande: lue.demande ?? "", reponse: "" }) } : {}),
      };
    }),
  );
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
 * qu'il rendait dans une autre tâche confiée de la même demande. Une copie dans une demande suivante reste : rien ne relie les
 * deux. Ces demandes : celles où l'agent a une carte, celles que `taches` relie à lui, et celles de documents_lus (qui en garde
 * trace après la purge des tâches). À appeler avant que documents_lus ne s'efface. La réponse du clone et les autres cartes
 * restent. Seuls les échanges de ces demandes sont lus ; des cartes illisibles partent, elles ne font pas échouer la suppression.
 */
export function oublierConfiees(m: Magasin, par: "agent" | "document", valeur: number): void {
  const confiees = `agent = 1 AND cartes LIKE '%"genre":"confiee"%'`;
  const lecteurs = `SELECT tache FROM documents_lus WHERE ${par} = ?1`;
  const siennes =
    par === "agent"
      ? ` UNION SELECT trace FROM taches WHERE agent = ?1
          UNION SELECT tache FROM echanges WHERE ${confiees} AND CASE WHEN json_valid(cartes) THEN EXISTS (
            SELECT 1 FROM json_each(cartes) WHERE json_extract(value, '$.genre') = 'confiee' AND json_extract(value, '$.agent') = ?1) END`
      : "";
  const lignes = m.sql<{ id: number; cartes: string }>(
    `SELECT id, cartes FROM echanges WHERE ${confiees} AND tache IN (${lecteurs} UNION SELECT trace FROM taches WHERE id IN (${lecteurs})${siennes})`,
    valeur,
  );
  for (const l of lignes) {
    const reste = lireCartes(l.cartes).filter((c) => c.genre !== "confiee");
    m.sql("UPDATE echanges SET cartes = ? WHERE id = ?", reste.length ? JSON.stringify(reste) : null, l.id);
  }
}

function lireCartes(texte: string): Carte[] {
  try {
    return JSON.parse(texte) as Carte[];
  } catch {
    return [];
  }
}
