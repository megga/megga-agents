// Les essais des règles tenues par les deux bases (regles-routage.test.ts, regles-instance.test.ts) : une règle est une suite de
// lignes, chacune une écriture et son issue. Un refus nomme sa cause, telle que l'erreur de la base la dit : une écriture
// refusée pour une autre raison fait tomber l'essai.

import { expect } from "vitest";
import REQUETES from "./requetes.json";

export type Valeur = string | number | null;
export type Ecriture = [requete: string, ...params: Valeur[]];
export type Issue = "passe" | { refus: string } | Valeur[][];
/** Une écriture, ou plusieurs dans un lot, puis l'issue : elle passe, elle est refusée, ou elle rend ces lignes. */
export type Etape = [Ecriture | Ecriture[], Issue];
export type Regle = [regle: string, ...etapes: Etape[]];
export type Resultat = { lignes: Record<string, unknown>[] } | { erreur: string };

export const refus = (cause: string): Issue => ({ refus: cause });
/** Rien d'écrit, rien de rendu. */
export const RIEN: Valeur[][] = [];
/** Une empreinte de la bonne forme. */
export const empreinte = (c: string) => c.repeat(64);

/** L'insertion d'une ligne d'essai ; une colonne `undefined` n'est pas écrite. */
export const ligne =
  (table: string, base: Record<string, Valeur>) =>
  (change: Record<string, Valeur | undefined> = {}): Ecriture => {
    const colonnes = Object.entries({ ...base, ...change }).filter((c): c is [string, Valeur] => c[1] !== undefined);
    return [`INSERT INTO ${table} (${colonnes.map(([c]) => c).join(", ")}) VALUES (${colonnes.map(() => "?").join(", ")})`, ...colonnes.map(([, v]) => v)];
  };

/** Une requête du tableau des index (requetes.json), par le début de son usage ou d'elle-même. */
export const duTableau =
  (base: "routage" | "instance") =>
  (debut: string, ...params: Valeur[]): Ecriture => {
    const trouvees = REQUETES.filter((r) => r.base === base && (r.usage.startsWith(debut) || r.requete.startsWith(debut)));
    if (trouvees.length !== 1) throw new Error(`${trouvees.length} requêtes du tableau pour « ${debut} »`);
    return [trouvees[0].requete, ...params];
  };

export async function jouer([regle, ...etapes]: Regle, ecrire: (lot: Ecriture[]) => Promise<Resultat>): Promise<void> {
  for (const [i, [ecriture, issue]] of etapes.entries()) {
    const lot = (Array.isArray(ecriture[0]) ? ecriture : [ecriture]) as Ecriture[];
    const r = await ecrire(lot);
    const ou = `${regle}, ligne ${i + 1} : ${JSON.stringify(ecriture)}`;
    if (typeof issue === "object" && "refus" in issue) expect("erreur" in r ? r.erreur : "acceptée", ou).toContain(issue.refus);
    else if ("erreur" in r) expect(r.erreur, ou).toBe("");
    else if (issue !== "passe") expect(r.lignes.map((l) => Object.values(l)), ou).toEqual(issue);
  }
}
