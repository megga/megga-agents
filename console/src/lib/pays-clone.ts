// Les pays proposés à l'inscription d'un clone : ceux de l'Union européenne et de l'EEE, et la Suisse, les seuls ouverts
// (conditions, § 2 ; toile O4b). Pas de liste d'attente (Julien, 01.12.2026) : un autre pays n'est pas proposé, et la porte
// le refuse.
// Les noms viennent du navigateur ou du serveur (Intl.DisplayNames), en français.

export const PAYS_CLONE = [
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL",
  "PL", "PT", "RO", "SK", "SI", "ES", "SE", "IS", "LI", "NO", "CH",
] as const;

export type Pays = (typeof PAYS_CLONE)[number];

export const estPays = (v: unknown): v is Pays => typeof v === "string" && (PAYS_CLONE as readonly string[]).includes(v);

/** Les pays, triés par leur nom en français. */
export function paysTries(): { code: Pays; nom: string }[] {
  const noms = new Intl.DisplayNames(["fr"], { type: "region" });
  return PAYS_CLONE.map((code) => ({ code, nom: noms.of(code) ?? code })).sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
}
