// Les familles des Workers d'applications à clé (sous-lot 26.4, docs/clone-agent/27-applications-a-cle.md), sans aucun
// import : commun/applications.ts les reprend, vitest.config.ts les lit pour joindre le Worker de chaque famille.

/**
 * Les Workers d'applications. Un par famille, découpés par isolation (lot S8, doc 27, « Le démarrage ») : la famille « a »
 * joint des hôtes fixes chez les éditeurs ; la famille « b », l'hôte lu dans la clé de chaque appel (hoteDe).
 */
export const FAMILLES = ["a", "b"] as const;
export type FamilleApplications = (typeof FAMILLES)[number];

/** La liaison de service du relais vers le Worker d'une famille (relais/wrangler.jsonc) : APPLICATIONS_ et la famille en majuscules. */
export type LiaisonApplications = `APPLICATIONS_${Uppercase<FamilleApplications>}`;
export const liaisonApplications = (f: FamilleApplications) => `APPLICATIONS_${f.toUpperCase()}` as LiaisonApplications;

/** Le nom déployé du Worker d'une famille (applications/<famille>.jsonc). */
export const workerApplications = (f: FamilleApplications) => `megga-clone-applications-${f}` as const;
