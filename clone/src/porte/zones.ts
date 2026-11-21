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

export type Choix = { zone: Zone } | { attente: string };

/**
 * La zone d'un pays, si elle est ouverte. La Suisse n'a pas encore sa zone : ses titulaires vont en Europe s'ils
 * l'acceptent (la Suisse reconnaît la protection de l'UE), sinon en liste d'attente.
 */
export function zoneDe(pays: string, ouvertes: string[], accordUe = false): Choix {
  const p = pays.toUpperCase();
  let nom: Zone["nom"] | null = null;
  if (UE_EEE.has(p)) nom = "europe";
  else if (p === "US") nom = "etats-unis";
  else if (p === "CH") {
    if (!accordUe) return { attente: "La zone Suisse n'est pas encore ouverte. Vos données peuvent rester dans l'Union européenne si vous l'acceptez." };
    nom = "europe";
  }
  if (!nom) return { attente: "Clone Agent n'est pas encore ouvert dans votre pays." };
  if (!ouvertes.includes(nom)) return { attente: "Clone Agent n'est pas encore ouvert dans votre région." };
  return { zone: ZONES[nom] };
}
