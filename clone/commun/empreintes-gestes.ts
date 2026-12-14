// L'empreinte d'un geste (plan 29, lot S2d ; décision de Julien du 14.12.2026) : ce que l'état d'un workflow garde au lancement
// pour reconnaître, à la reprise et au « oui » d'une de ses propositions, une règle changée par un déploiement pendant la
// pause. Elle couvre l'en-tête du geste dans atelier/gabarits/catalogue/_gestes.json (tout sauf « applications » : son genre,
// son entrée, ses lus et toute autre clé, car un genre ou un schéma changé est une règle changée), sa correspondance pour
// l'application retenue, et le fichier atelier/gabarits/catalogue/_applications/<application>.json entier. Application
// inconnue au lancement : toutes celles du geste, chacune avec sa correspondance et son fichier ; une application sans fichier
// n'apporte que sa correspondance. Les correspondances des autres applications du geste n'y entrent pas.
//
// Calculée sur les JSON bruts, tels que livrés, jamais sur les tables rebâties par commun/gestes.ts : une valeur changée dans
// un fichier change l'empreinte même si la table qui la lit n'en garde qu'une part. Un geste retiré de la table, ou une
// application retirée du geste, a une empreinte différente de celle d'avant (son en-tête, ou sa correspondance, devient null).

import table from "../../atelier/gabarits/catalogue/_gestes.json";
import { empreinte } from "./empreinte";
import { FICHIERS_APPLICATIONS } from "./tables-applications";

/** Les données d'où se tire l'empreinte : la table brute des gestes et chaque fichier d'application, par son nom. */
export interface DonneesGestes {
  gestes: Readonly<Record<string, unknown>>;
  fichiers: ReadonlyMap<string, unknown>;
}

const objet = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * Ce que couvre l'empreinte d'un geste : son en-tête (toutes ses clés sauf « applications », null pour un geste absent), puis,
 * pour chaque application (celles qu'on donne, ou toutes celles du geste si `applications` est undefined), sa correspondance et
 * son fichier, null s'ils manquent. Les noms triés, sans doublon.
 */
export function contenuGeste(d: DonneesGestes, nomGeste: string, applications: readonly string[] | undefined): unknown {
  const geste = Object.hasOwn(d.gestes, nomGeste) ? d.gestes[nomGeste] : undefined;
  const correspondances = objet(geste) && objet(geste.applications) ? geste.applications : {};
  const noms = [...new Set(applications ?? Object.keys(correspondances))].sort();
  const entete = objet(geste) ? Object.fromEntries(Object.entries(geste).filter(([k]) => k !== "applications")) : null;
  return {
    geste: nomGeste,
    entete,
    applications: Object.fromEntries(
      noms.map((a) => [a, { correspondance: Object.hasOwn(correspondances, a) ? correspondances[a] : null, fichier: d.fichiers.has(a) ? d.fichiers.get(a) : null }]),
    ),
  };
}

/** L'empreinte d'un geste sur ces données (fonction pure : les essais lui passent des données changées). */
export function empreinteGesteDe(d: DonneesGestes, nomGeste: string, applications: readonly string[] | undefined): Promise<string> {
  return empreinte(contenuGeste(d, nomGeste, applications));
}

/** Les données livrées avec le code. */
export const DONNEES_LIVREES: DonneesGestes = Object.freeze({
  gestes: (table as unknown as { gestes: Record<string, unknown> }).gestes,
  fichiers: new Map(FICHIERS_APPLICATIONS),
});

/** Les empreintes déjà calculées : les données livrées ne changent pas tant que le code tourne. */
const cache = new Map<string, Promise<string>>();

/**
 * L'empreinte d'un geste sur les données livrées, pour ces applications (undefined : toutes celles du geste). Mise en cache ;
 * un calcul en échec n'y reste pas.
 */
export function empreinteGeste(nomGeste: string, applications: readonly string[] | undefined): Promise<string> {
  const cle = `${nomGeste}\n${applications === undefined ? "*" : [...new Set(applications)].sort().join("\n")}`;
  let p = cache.get(cle);
  if (!p) {
    p = empreinteGesteDe(DONNEES_LIVREES, nomGeste, applications);
    cache.set(cle, p);
    p.catch(() => cache.delete(cle));
  }
  return p;
}
