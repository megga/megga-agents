// Les fiches des règles par pays (commun/regles.json) dans les résultats d'outils : un texte de MEGGA, sans rien du titulaire, comme
// un gabarit du catalogue (catalogue.ts). Une loi parle de tribunal, d'avocat ou de diagnostic : sans cela, la lire ferait passer
// la tâche en classe A. Le résultat entier doit être celui d'une fiche, au caractère près ; un mot de plus, et il se juge comme
// tout texte. Qui le recopie n'y gagne rien : il n'a écrit que notre fiche.

import { estLoyer } from "../../commun/loyers";
import { contenuFiche, LIVREES } from "../../commun/regles-pays";
import { neutraliserJetons } from "./pseudonymes";

// Une fiche qui porte un jeton (« [ADRESSE_1] ») n'en est jamais : recopié par le modèle, il prendrait la vraie valeur au retour.
// noyau/regles.py la refuse déjà.
const CONNUES = new Set(LIVREES.flatMap((f) => [contenuFiche(f, false), contenuFiche(f, true)]).filter((c) => neutraliserJetons(c) === c));

// Un résultat de loyer_reference (commun/loyers.ts) est de MEGGA aussi : son calcul est refait et comparé au caractère près. Sans
// cela, le numéro d'un arrêté y passe pour un téléphone ou une carte, et l'adresse officielle devient un jeton.
export const estFiche = (contenu: unknown): boolean => typeof contenu === "string" && (CONNUES.has(contenu) || estLoyer(contenu));

/**
 * Ce que le contrôle de sortie lit d'un texte reconnu : rien d'une fiche ; d'un loyer, les faits qu'il répète. Une valeur masquée
 * que le modèle y a glissée (un numéro de dossier dans `construction`) garde la tâche chez MEGGA. Le reste n'est pas lu, même
 * `missing` et `sector`, qui dépendent aussi de l'appel : ce sont des phrases de MEGGA, choisies selon le lieu, sans mot de l'appel.
 */
export function faitsDe(contenu: string): string {
  const { facts } = JSON.parse(contenu) as { facts?: unknown };
  return facts ? JSON.stringify(facts) : "";
}
