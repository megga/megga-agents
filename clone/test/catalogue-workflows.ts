// La bibliothèque de workflows vue des essais : les entrées telles qu'écrites dans les fichiers, les rattachements d'avant les
// métiers, et ce que la règle de production (commun/workflows.ts, convient) donne.

import { definition } from "../commun/specialistes";
import { convient, PARTAGES_PAR_FAMILLE, WORKFLOWS } from "../commun/workflows";
import avant from "./workflows-rattachements-avant.json";

type Json = Record<string, any>;

/** Les entrées du fichier d'une famille, dans son ordre. */
export const deFamille = (famille: string): Json[] => (PARTAGES_PAR_FAMILLE[famille] as { workflows: Json[] }).workflows;
/** Toutes les entrées livrées, dans l'ordre de la table. */
export const ENTREES: Json[] = Object.keys(PARTAGES_PAR_FAMILLE).flatMap(deFamille);
export const entreeDe = (nom: string): Json => ENTREES.find((x) => x.nom === nom)!;
/**
 * Les 837 rattachements d'un workflow à un spécialiste écrits à la main avant les métiers (31.12.2026), le premier de chaque
 * liste étant celui dont le clone voyait la copie. Une référence : la règle doit rendre au moins ceux-là.
 */
export const AVANT: Readonly<Record<string, readonly string[]>> = avant;
/** Les spécialistes à qui un workflow est offert, dans l'ordre du catalogue. */
export const offertA = (nom: string): string[] => definition().specialistes.filter((s) => convient(WORKFLOWS.get(nom)!, s.id)).map((s) => s.id);
/** Les garde-fous que tous les métiers d'un workflow portent : ceux de sa rédaction quand le clone le lance, sans rôle (consigneRedaction). */
export const gardeFousDesMetiers = (nom: string): string[] => {
  const [premier, ...autres] = (entreeDe(nom).metiers as string[]).map((x) => definition().metiers[x].garde_fous);
  return premier.filter((x) => autres.every((y) => y.includes(x)));
};
