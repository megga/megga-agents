import CODES_ISO from "./admin/pays-codes.json";

// Les pays proposés à l'inscription d'un clone : tous (Julien, 17.12.2026), les mêmes que la console (pays-codes.json, un
// drapeau chacun). La porte range l'Union européenne et l'EEE en Europe, les autres en Europe avec l'accord pour l'Union
// européenne que l'inscription donne (clone/src/porte/zones.ts). Pas de liste d'attente (Julien, 01.12.2026).
// Les noms viennent du navigateur ou du serveur (Intl.DisplayNames), en français.

export const PAYS_CLONE: readonly string[] = CODES_ISO;
const CONNUS: ReadonlySet<string> = new Set(CODES_ISO);

export type Pays = string;

export const estPays = (v: unknown): v is Pays => typeof v === "string" && CONNUS.has(v);

// La liste montrée à l'écran 2 et au repli (pré-production du 20.12.2026, décision de Julien : « il faut mettre tous les
// pays ») : les 249 codes ISO 3166-1 alpha-2, sans XK (le Kosovo, un code provisoire que pays-codes.json garde pour la console),
// leur nom CLDR en français, Hong Kong et Macao sous leur nom court (le CLDR dit « R.A.S. chinoise de… »), dans l'ordre
// alphabétique français.
const HORS_LISTE: ReadonlySet<string> = new Set(["XK"]);
const NOMS_COURTS: Readonly<Record<string, string>> = { HK: "Hong Kong", MO: "Macao" };

/** Les pays de l'inscription, triés par leur nom en français (Intl.Collator('fr'), accents compris). */
export function paysTries(): { code: Pays; nom: string }[] {
  const noms = new Intl.DisplayNames(["fr"], { type: "region", fallback: "code" });
  const ordre = new Intl.Collator("fr");
  return PAYS_CLONE.filter((code) => !HORS_LISTE.has(code))
    .map((code) => ({ code, nom: NOMS_COURTS[code] ?? noms.of(code) ?? code }))
    .sort((a, b) => ordre.compare(a.nom, b.nom));
}

/** Un nom sans accents ni majuscules : la recherche des pays (« etats » trouve États-Unis). */
export const pourChercherPays = (t: string) => t.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("fr");

/** Les pays dont le nom contient la recherche, accents et casse ignorés ; tous quand elle est vide. */
export function filtrerPays<P extends { nom: string }>(pays: readonly P[], recherche: string): readonly P[] {
  const q = pourChercherPays(recherche.trim());
  return q ? pays.filter((p) => pourChercherPays(p.nom).includes(q)) : pays;
}
