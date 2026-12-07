// Le cadre des intégrations, tel que les sources de Notion l'attendent (sous-lot 26.4). Elles sont écrites pour la version
// du cadre de leur dépôt, plus récente que celle publiée (0.32.0), qui diffère en deux points. On les rattrape ici, sans
// toucher aux sources ; le cadre publié est importé par son chemin de fichier, que l'alias de a.jsonc ne reprend pas.
//  - Quatre noms y sont passés dans @activepieces/shared : MarkdownVariant, PieceCategory, AppConnectionType, isNil.
//  - createAction y garde le classement de l'action (lecture, recherche, écriture, destruction), que le sas lit ; la
//    version publiée le jette.

import * as publie from "../../node_modules/@activepieces/pieces-framework/src/index.js";

export * from "../../node_modules/@activepieces/pieces-framework/src/index.js";
export { AppConnectionType, isNil, MarkdownVariant, PieceCategory } from "@activepieces/shared";

type Parametres = { classification?: string } & Record<string, unknown>;

export const createAction = (p: Parametres) => {
  const a = (publie as unknown as { createAction: (p: Parametres) => Record<string, unknown> }).createAction(p);
  if (typeof p.classification === "string") a.classification = p.classification;
  return a;
};
