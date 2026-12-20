// Le pays du titulaire décide de sa zone, donc de l'endroit où dorment ses données (docs/clone-agent/13, « Le monde »).

const UE_EEE = new Set(
  "AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE IS LI NO".split(" "),
);

export interface Zone {
  nom: "europe" | "etats-unis";
  juridiction: "eu" | "us";
}

export const ZONES: Record<Zone["nom"], Zone> = {
  europe: { nom: "europe", juridiction: "eu" },
  "etats-unis": { nom: "etats-unis", juridiction: "us" },
};

export type Choix = { zone: Zone } | { refus: string };

/**
 * La zone d'un pays ; sinon un refus, jamais une liste d'attente (Julien, 01.12.2026). Tous les pays sont ouverts (Julien,
 * 17.12.2026) : l'Union européenne et l'EEE vont en Europe ; les États-Unis dans leur zone si elle est ouverte ; tout autre
 * pays, la Suisse comprise, va en Europe avec l'accord du titulaire pour l'Union européenne (que les conditions acceptées et la
 * politique, § 7, donnent à l'inscription), sinon il est refusé.
 */
export function zoneDe(pays: string, ouvertes: string[], accordUe = false): Choix {
  const p = pays.toUpperCase();
  if (!/^[A-Z]{2}$/.test(p)) return { refus: "pays non ouvert" };
  let nom: Zone["nom"];
  if (UE_EEE.has(p)) nom = "europe";
  else if (p === "US" && ouvertes.includes("etats-unis")) nom = "etats-unis";
  else {
    if (!accordUe) return { refus: "pays non ouvert : l'accord pour l'Union européenne est attendu" };
    nom = "europe";
  }
  if (!ouvertes.includes(nom)) return { refus: "pays non ouvert" };
  return { zone: ZONES[nom] };
}
