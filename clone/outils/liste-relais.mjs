// Contrôle la liste fermée des entreprises avant de la poser sur le relais (plan 26.E, E3 ; le secret ENTREPRISES_RELAIS). Lancé par
// secrets.sh --liste-relais, ou seul :
//
//   node outils/liste-relais.mjs < <fichier de la liste>
//
// La lecture est celle du Worker (relais/src/liste.ts). Aucune adresse, aucun compte, aucune empreinte ne s'affiche : une faute se dit
// par le rang de l'entreprise dans la liste. Sortie 0 si la liste est juste, 1 sinon, 2 si elle est mal appelée.

import { readFileSync } from "node:fs";
import { lireListe } from "../relais/src/liste.ts";

/** Un secret d'un Worker tient dans 5 Ko (developers.cloudflare.com/workers/platform/limits, lu le 01.01.2027) ; comptés à 1 000 octets. */
const TAILLE_MAX = 5_000;

if (process.argv.length > 2) {
  console.error("usage : node outils/liste-relais.mjs < <fichier>. La liste ne passe jamais en argument.");
  process.exit(2);
}
const brut = readFileSync(0, "utf8");
const taille = Buffer.byteLength(brut);
const l = lireListe(brut);
const faute = "faute" in l ? l.faute : taille > TAILLE_MAX ? "elle ne tient pas dans un secret" : null;
const mesure = `${taille} octets sur ${TAILLE_MAX}`;
if (faute) {
  console.error(`La liste du relais est refusée : ${faute} (${mesure}).`);
  process.exit(1);
}
console.log(`La liste du relais est juste : ${l.entreprises.length} entreprise(s), ${mesure}.`);
