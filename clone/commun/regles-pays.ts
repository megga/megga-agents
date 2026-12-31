// Les fiches des règles par pays et ce que l'outil lire_regle en rend (src/titulaire/regles-pays.ts). La passerelle recompose ces
// mêmes textes pour les reconnaître (passerelle/src/fiches.ts) : une seule écriture, ici, pour que les deux ne s'écartent pas.

import exporte from "./regles.json";

/** Une fiche, telle que noyau/regles.py l'exporte. `region` : la seule partie du pays où elle vaut ; null, tout le pays. */
export interface Fiche {
  metier: string;
  pays: string;
  sujet: string;
  titre: string;
  region: string | null;
  /** Le jour où ses sources ont été lues, et celui où les relire (AAAA-MM-JJ). */
  lue: string;
  relire: string;
  sources: { titre: string; adresse: string; version: string }[];
  texte: string;
}

export const LIVREES: readonly Fiche[] = exporte.fiches;

/** Une fiche rendue au modèle ; `perimee` : sa date de relecture est passée. Rien d'autre que la fiche n'y entre. */
export const contenuFiche = (f: Fiche, perimee: boolean): string =>
  JSON.stringify({
    ...(perimee ? { recheck: `This rule was due for a recheck on ${f.relire} and may have changed since: say so when you quote it.` } : {}),
    title: f.titre,
    country: f.pays,
    ...(f.region ? { only_in_region: f.region } : {}),
    text: f.texte,
    sources: f.sources.map((s) => ({ title: s.titre, url: s.adresse, version: s.version })),
    read_on: f.lue,
    recheck_on: f.relire,
  });
