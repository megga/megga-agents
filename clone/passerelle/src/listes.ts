// Les listes fermées (enum) des schémas des outils tiers, dans le sas (V1, G3 du plan de Thomas).
//
// Le serveur d'un outil tiers les écrit (src/titulaire/tiers.ts, schemaPropre : vingt valeurs par champ au plus, des chaînes
// de cinquante signes ou des nombres) : un nom de client, un IBAN, un numéro de carte peuvent y être. Le modèle rend la valeur
// choisie dans son appel, que le relais envoie au serveur : elle doit lui revenir exacte.
//
// Chaque valeur est jugée sans toucher la table de la tâche (le sas tourne sur une copie) :
// - une chaîne qui porte la forme d'un jeton neutralisé (« (COURRIEL_1) ») est retirée : un modèle qui lui remettrait ses
//   crochets ferait ré-identifier une vraie donnée vers le serveur ;
// - une chaîne que le sas laisse telle quelle et sans donnée de classe A part telle quelle ;
// - une autre chaîne part sous un jeton lié à elle seule, au signe près (jetonsDeValeurs) : celui que la table lui donne déjà
//   telle quelle, sinon un [VALEUR_n] neuf ; deux valeurs distinctes, deux jetons, et le retour rend la valeur de la liste ;
//   au-delà du plafond de jetons [VALEUR_n] de la tâche, elle est retirée ;
// - un nombre que le sas masquerait, ou de classe A, écrit en texte, est retiré (un jeton changerait son type) ;
// - toute autre valeur (ni chaîne, ni nombre fini) est retirée.
// Une liste vidée perd sa clé enum. Les listes des outils de MEGGA ne passent pas ici.

import { contientA } from "./classes";
import { composer, jetonsDeValeurs, porteJetonNeutre, type Table } from "./pseudonymes";

/** Une valeur d'une liste fermée. */
export type ValeurListe = string | number;

/** Les valeurs des listes fermées d'un schéma, à toute profondeur, dans l'ordre : les chaînes et les nombres finis. */
export function valeursEnum(schema: unknown): ValeurListe[] {
  const l: ValeurListe[] = [];
  const voir = (v: unknown): void => {
    if (Array.isArray(v)) v.forEach(voir);
    else if (v && typeof v === "object")
      for (const [k, x] of Object.entries(v)) {
        if (k === "enum" && Array.isArray(x)) l.push(...x.filter((y): y is ValeurListe => typeof y === "string" || (typeof y === "number" && Number.isFinite(y))));
        else voir(x);
      }
  };
  voir(schema);
  return l;
}

/**
 * Le séparateur des valeurs pseudonymisées en un seul appel (pValeurs) : ni blanc, ni lettre, ni chiffre, ni signe d'un
 * format, aucun motif du sas ne le traverse, et ses fins de ligne valent un début ou une fin de texte pour chacun.
 */
const ENTRE_VALEURS = "\n\u0000\n";

/**
 * Les valeurs passées par `p` en un seul appel (l'étape 4 du sas compile un motif par jeton de la table à chaque appel : mille
 * valeurs une par une coûtent des dizaines de millisecondes par tour). Une valeur qui porte le séparateur, ou un lot qui ne
 * se redécoupe pas en autant de valeurs, n'est pas rendue : elle passe seule.
 */
export function pValeurs(valeurs: Iterable<string>, p: (s: string) => string): Map<string, string> {
  const uniques = [...new Set(valeurs)].filter((v) => !v.includes("\u0000"));
  const rendues = new Map<string, string>();
  if (!uniques.length) return rendues;
  const l = p(uniques.join(ENTRE_VALEURS)).split(ENTRE_VALEURS);
  if (l.length === uniques.length) uniques.forEach((v, i) => rendues.set(v, l[i]));
  return rendues;
}

export interface Jugement {
  /** Ce que devient chaque valeur : elle-même, un jeton, ou null (retirée). */
  sortie: Map<ValeurListe, ValeurListe | null>;
  /** Les valeurs jugées sûres, parties telles quelles (le contrôle de sortie ne les rejuge pas). */
  sures: Set<string>;
  /** Les jetons [VALEUR_n] posés dans la table à ce tour, avec leur valeur : les textes déjà passés par le sas doivent les masquer. */
  nouveaux: [string, string][];
}

/**
 * Le jugement des valeurs des listes tierces d'un tour. `pCopie` : le sas sur une copie de la table (les valeurs connues,
 * celles du détecteur, les formats, les valeurs déjà masquées dans la tâche), dont on ne regarde que si la valeur change ;
 * `estA` : contientA, ou son verdict déjà rendu dans le tour.
 * Les jetons des valeurs à masquer sont posés dans `table`, au plus `max` [VALEUR_n] pour la tâche ; une valeur à masquer
 * au-delà est retirée de sa liste. Le plafond borne la table (et le coût de chaque texte qui la relit), jamais la route.
 */
export function jugerListes(valeurs: Iterable<ValeurListe>, pCopie: (s: string) => string, table: Table, max: number, estA: (t: string) => boolean = contientA): Jugement {
  const uniques = [...new Set(valeurs)];
  const textes = uniques.map(String).filter((t) => !porteJetonNeutre(t));
  const lot = pValeurs(textes, pCopie);
  const sure = (t: string) => (lot.get(t) ?? pCopie(t)) === composer(t) && !estA(t);
  const sortie = new Map<ValeurListe, ValeurListe | null>();
  const sures = new Set<string>();
  const aMasquer: string[] = [];
  for (const v of uniques) {
    const t = String(v);
    if (typeof v === "string" && porteJetonNeutre(t)) sortie.set(v, null);
    else if (sure(t)) {
      sortie.set(v, v);
      sures.add(t);
    } else if (typeof v === "number") sortie.set(v, null);
    else aMasquer.push(v);
  }
  const { jetons, nouveaux } = jetonsDeValeurs(table, aMasquer, max);
  for (const v of aMasquer) sortie.set(v, jetons.get(v) ?? null);
  return { sortie, sures, nouveaux };
}

/** Le schéma d'un outil tiers, ses listes fermées passées par `sortie` ; une liste vidée perd sa clé. */
export function appliquerListes(schema: Record<string, unknown>, sortie: Jugement["sortie"]): Record<string, unknown> {
  const refaire = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(refaire);
    if (!v || typeof v !== "object") return v;
    const o: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) {
      if (k === "enum" && Array.isArray(x)) {
        const l = x.flatMap((y) => {
          if (typeof y !== "string" && !(typeof y === "number" && Number.isFinite(y))) return [];
          const s = sortie.get(y);
          return s === null || s === undefined ? [] : [s];
        });
        if (l.length) o[k] = l;
      } else o[k] = refaire(x);
    }
    return o;
  };
  return refaire(schema) as Record<string, unknown>;
}

/** La garde du contrôle de sortie : une valeur sortante d'une liste tierce, hors de celles jugées sûres, est-elle de classe A ? */
export const listeA = (sortantes: Iterable<ValeurListe>, sures: Set<string>, estA: (t: string) => boolean = contientA): boolean => {
  for (const v of sortantes) {
    const t = String(v);
    if (!sures.has(t) && estA(t)) return true;
  }
  return false;
};
