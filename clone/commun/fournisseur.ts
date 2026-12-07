// Le secret (sous-lot 26.1 du plan 26) : le nom du fournisseur de connexions aux applications, et celui des intégrations des
// applications à clé, n'atteignent jamais le titulaire ni le modèle. Le code garde ces noms dans ses identifiants internes ;
// tout texte venu d'un tiers ou d'une erreur qui part vers l'écran ou vers le modèle passe par sansFournisseur.

/** Les deux noms, avec ce qui les entoure (un domaine, un paquet, un identifiant). */
const FOURNISSEUR = /[\w.@/-]*(?:composio|activepieces)[\w.@/-]*/gi;

/** Le texte nomme-t-il le fournisseur ? */
export const nommeFournisseur = (t: string): boolean => new RegExp(FOURNISSEUR.source, "i").test(t);

/** Le texte sans ces noms : chacun devient « app ». */
export const sansFournisseur = (t: string): string => t.replace(FOURNISSEUR, "app");
