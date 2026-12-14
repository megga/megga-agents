import "server-only";
import type { Base } from "./donnees/base";

// Le changement d'adresse d'un clone (docs/clone-agent/24, « Changer d'e-mail ») : où en est la personne. Un code à l'adresse
// actuelle, puis un code à la nouvelle, puis la confirmation, dans la même session et en 15 minutes au plus. Une ligne par
// compte : recommencer efface l'étape d'avant. Rien de cela n'est une preuve hors de ce parcours.

/** Le temps d'un changement d'adresse, du premier code à la confirmation. */
export const CHANGEMENT_MS = 15 * 60_000;

export async function creerTableAdresse(b: Base): Promise<void> {
  await b.executer(`CREATE TABLE IF NOT EXISTS clone_adresse (
    utilisateur TEXT PRIMARY KEY,
    session TEXT NOT NULL,
    commence_le TEXT NOT NULL,
    actuelle_le TEXT,
    nouvelle TEXT,
    nouvelle_le TEXT
  )`);
}

/** Un changement en cours : l'adresse actuelle vérifiée (actuelle), la nouvelle saisie (nouvelle), puis vérifiée (nouvelleVerifiee). */
export type Changement = { actuelle: boolean; nouvelle: string | null; nouvelleVerifiee: boolean };

/** Le changement commence (ou recommence) : rien n'est encore vérifié. */
export async function commencer(b: Base, utilisateur: string, session: string, maintenant = new Date()): Promise<void> {
  await b.transaction(async (tx) => {
    await tx.ecrire("DELETE FROM clone_adresse WHERE utilisateur = ?", utilisateur);
    await tx.ecrire("INSERT INTO clone_adresse (utilisateur, session, commence_le) VALUES (?, ?, ?)", utilisateur, session, maintenant.toISOString());
  });
}

/** Le changement en cours de ce compte, dans cette session et depuis moins de 15 minutes ; sinon null. */
export async function changementDe(b: Base, utilisateur: string, session: string, maintenant = new Date()): Promise<Changement | null> {
  const l = await b.un<{ session: string; commence_le: string; actuelle_le: string | null; nouvelle: string | null; nouvelle_le: string | null }>(
    "SELECT session, commence_le, actuelle_le, nouvelle, nouvelle_le FROM clone_adresse WHERE utilisateur = ?",
    utilisateur,
  );
  if (!l || l.session !== session) return null;
  const debut = Date.parse(l.commence_le);
  if (!(debut <= maintenant.getTime() && maintenant.getTime() - debut < CHANGEMENT_MS)) return null;
  return { actuelle: !!l.actuelle_le, nouvelle: l.nouvelle, nouvelleVerifiee: !!l.nouvelle && !!l.nouvelle_le };
}

/**
 * Le code de l'adresse actuelle est bon : elle est vérifiée dans le changement de cette session. false quand le changement a
 * recommencé entre-temps (une autre session du compte, qui n'a pas reçu ce code) ou qu'il a fini.
 */
export async function actuelleVerifiee(b: Base, utilisateur: string, session: string, maintenant = new Date()): Promise<boolean> {
  const { changements } = await b.ecrire("UPDATE clone_adresse SET actuelle_le = ? WHERE utilisateur = ? AND session = ?", maintenant.toISOString(), utilisateur, session);
  return changements === 1;
}

/**
 * La nouvelle adresse saisie : elle remplace la précédente, qui n'est plus vérifiée. false quand le changement de cette session
 * n'a plus son adresse actuelle vérifiée (il a recommencé entre-temps, ou fini).
 */
export async function poserNouvelle(b: Base, utilisateur: string, session: string, nouvelle: string): Promise<boolean> {
  const { changements } = await b.ecrire(
    "UPDATE clone_adresse SET nouvelle = ?, nouvelle_le = NULL WHERE utilisateur = ? AND session = ? AND actuelle_le IS NOT NULL",
    nouvelle, utilisateur, session,
  );
  return changements === 1;
}

/**
 * Le code de la nouvelle adresse est bon : elle est vérifiée si elle est encore celle du changement de cette session. false
 * quand une autre adresse l'a remplacée entre-temps (poserNouvelle), ou que le changement a recommencé ou fini.
 */
export async function nouvelleVerifiee(b: Base, utilisateur: string, session: string, nouvelle: string, maintenant = new Date()): Promise<boolean> {
  const { changements } = await b.ecrire(
    "UPDATE clone_adresse SET nouvelle_le = ? WHERE utilisateur = ? AND session = ? AND nouvelle = ?",
    maintenant.toISOString(), utilisateur, session, nouvelle,
  );
  return changements === 1;
}

/** Le changement est fait, ou abandonné. */
export async function finir(b: Base, utilisateur: string): Promise<void> {
  await b.ecrire("DELETE FROM clone_adresse WHERE utilisateur = ?", utilisateur);
}

/** Une adresse à demi cachée, pour le courriel qui prévient l'ancienne : « c***@exemple.ch ». */
export function masquer(courriel: string): string {
  const [local, domaine] = courriel.split("@");
  return `${local.slice(0, 1)}***@${domaine}`;
}
