// Les pays proposés à l'inscription d'un clone : ceux de l'Union européenne et de l'EEE, la Suisse, et les premiers pays de
// la feuille de route (docs/clone-agent/13, « Le monde »). La porte décide : une zone ouverte, sinon la liste d'attente.
// Les noms viennent du navigateur ou du serveur (Intl.DisplayNames), en français.

export const PAYS_CLONE = [
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL",
  "PL", "PT", "RO", "SK", "SI", "ES", "SE", "IS", "LI", "NO", "CH", "GB", "US", "CA", "AU", "JP",
] as const;

export type Pays = (typeof PAYS_CLONE)[number];

export const estPays = (v: unknown): v is Pays => typeof v === "string" && (PAYS_CLONE as readonly string[]).includes(v);

/** Les pays, triés par leur nom en français. */
export function paysTries(): { code: Pays; nom: string }[] {
  const noms = new Intl.DisplayNames(["fr"], { type: "region" });
  return PAYS_CLONE.map((code) => ({ code, nom: noms.of(code) ?? code })).sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
}
