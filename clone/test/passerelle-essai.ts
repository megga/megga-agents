// La passerelle des essais (`npm run construire-passerelle`) : celle de la production, qui connaît en plus les fiches d'essai des
// règles par pays. L'ordre des deux premières lignes compte : l'export est lu au chargement de la passerelle.

import "./fiches-essai-poser";
export * from "../passerelle/src/index";
export { default } from "../passerelle/src/index";
