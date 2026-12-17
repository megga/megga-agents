import CODES_ISO from "./admin/pays-codes.json";

// Les pays proposés à l'inscription d'un clone : tous (Julien, 17.12.2026), les mêmes que la console (pays-codes.json, un
// drapeau chacun). La porte range l'Union européenne et l'EEE en Europe, les autres en Europe avec l'accord pour l'Union
// européenne que l'inscription donne (clone/src/porte/zones.ts). Pas de liste d'attente (Julien, 01.12.2026).
// Les noms viennent du navigateur ou du serveur (Intl.DisplayNames), en français.

export const PAYS_CLONE: readonly string[] = CODES_ISO;
const CONNUS: ReadonlySet<string> = new Set(CODES_ISO);

export type Pays = string;

export const estPays = (v: unknown): v is Pays => typeof v === "string" && CONNUS.has(v);

/** Les pays, triés par leur nom en français. */
export function paysTries(): { code: Pays; nom: string }[] {
  const noms = new Intl.DisplayNames(["fr"], { type: "region", fallback: "code" });
  return PAYS_CLONE.map((code) => ({ code, nom: noms.of(code) ?? code })).sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
}
