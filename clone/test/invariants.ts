// Les invariants des essais (plan 29, lot S3) : ce qu'un essai disait d'une liste figée (un total, une position, « aucun autre
// workflow ne… »), dit sur chaque entrée. Ajouter un workflow ou une application ne demande plus de retoucher l'essai : seule
// une entrée qui rompt la règle le fait échouer. Chaque fonction lève InvariantRompu, avec les entrées en cause ;
// test/invariants.test.ts la passe sur la vraie donnée, puis sur une copie cassée exprès.

import type { CoupeReponseDef } from "../commun/coupes";
import { FORMES_FERMEES, gesteDe, type Geste } from "../commun/gestes";
import { LECTURES_WORKFLOW, litUneApplication, reserveAuTitulaire, toutesLesEtapes, type Graphe } from "../commun/workflows";

type Json = Record<string, any>;

export class InvariantRompu extends Error {}

const rompu = (quoi: string, enCause: readonly string[]): void => {
  if (enCause.length) throw new InvariantRompu(`${quoi} : ${enCause.join(", ")}`);
};

/** Les outils d'un graphe, dans l'ordre de toutesLesEtapes. */
export const outilsDe = (g: Graphe): string[] => toutesLesEtapes(g).flatMap((e) => (e.type === "tool" ? [e.toolId] : []));

// ---- les copies des workflows ------------------------------------------------------------------------------------------

/**
 * Les identifiants que le catalogue doit porter : chaque workflow d'un fichier de spécialiste, et une copie de chaque workflow
 * partagé sous chacun de ses spécialistes (« <spécialiste>.<nom> »).
 */
export function copiesAttendues(fichiers: Record<string, unknown>, partages: readonly Json[]): string[] {
  return [
    ...Object.values(fichiers).flatMap((c) => (c as Json[]).map((g) => g.id as string)),
    ...partages.flatMap((x) => (x.specialistes as string[]).map((s) => `${s}.${x.nom}`)),
  ];
}

/** Le catalogue porte chaque copie attendue une fois, et rien d'autre. */
export function verifierCopies(attendus: readonly string[], reels: Iterable<string>): void {
  const vus = [...reels];
  const doubles = (l: readonly string[]) => l.filter((x, i) => l.indexOf(x) !== i);
  rompu("copie attendue deux fois", doubles(attendus));
  rompu("copie présente deux fois", doubles(vus));
  rompu("copie absente", attendus.filter((x) => !vus.includes(x)));
  rompu("copie en trop", vus.filter((x) => !attendus.includes(x)));
}

/** Les copies d'un spécialiste : celles des fichiers rangés sous lui et des partagés qui le nomment. */
export const copiesDe = (specialiste: string, attendus: readonly string[]): string[] => attendus.filter((x) => x.startsWith(`${specialiste}.`));

// ---- l'ordre d'une liste -----------------------------------------------------------------------------------------------

/**
 * Les éléments attendus sont dans la liste, chacun une fois, dans cet ordre ; d'autres peuvent venir entre eux, avant ou
 * après. Avec `suivis`, rien ne vient entre eux. Avec `pasEnTete`, aucun n'est le premier de la liste.
 */
export function verifierOrdre(liste: readonly string[], attendus: readonly string[], options: { suivis?: boolean; pasEnTete?: boolean } = {}): void {
  rompu("absent", attendus.filter((x) => !liste.includes(x)));
  rompu("présent deux fois", attendus.filter((x) => liste.indexOf(x) !== liste.lastIndexOf(x)));
  const places = attendus.map((x) => liste.indexOf(x));
  rompu(
    "hors de l'ordre",
    attendus.filter((_, i) => i > 0 && places[i] < places[i - 1]),
  );
  if (options.suivis) rompu("pas à la suite", attendus.filter((_, i) => i > 0 && places[i] !== places[i - 1] + 1));
  if (options.pasEnTete) rompu("en tête", attendus.filter((_, i) => places[i] === 0));
}

// ---- les outils épinglés ----------------------------------------------------------------------------------------------

/** Un fichier de test/outils/ : une application du fournisseur de connexions, sa version et ses outils listés. */
export interface FichierOutils {
  application: string;
  version: string;
  outils: Json[];
}

const VERSION_OUTILS = /^\d{8}_\d{2}$/;
const CLES_OUTIL = ["slug", "name", "description", "input_parameters", "tags", "is_deprecated"];

/** Les chemins d'outil qu'une correspondance remplit : ses champs, ses constantes et son identité. */
/** Tous les chemins d'outil d'une correspondance : champs, libres, constantes, dates, entiers, préfixes, identité, formes fermées. */
const cheminsDe = (c: Json): string[] => [
  ...Object.values((c.champs ?? {}) as Record<string, string>),
  ...((c.libres ?? []) as string[]),
  ...Object.keys(c.constantes ?? {}),
  ...Object.keys(c.dates ?? {}),
  ...((c.entiers ?? []) as string[]),
  ...Object.keys(c.prefixes ?? {}),
  ...Object.keys(c.identite ?? {}),
  ...Object.keys(FORMES_FERMEES).flatMap((f) => ((c[f] ?? []) as string[])),
];

/**
 * Les fichiers des outils épinglés suivent la table des gestes. Un fichier par application, à son nom, de la forme fermée ;
 * chaque outil préfixé du nom de l'application, une fois. Chaque correspondance qui épingle une version (la voie du
 * fournisseur de connexions) a le fichier de son application, à cette version, avec son outil, non déprécié, dont le schéma
 * d'entrée a la tête de chaque chemin qu'elle remplit. Chaque fichier sert à au moins une correspondance.
 */
export function verifierOutilsEpingles(gestes: Record<string, Json>, fichiers: Record<string, FichierOutils>): void {
  const formes: string[] = [];
  for (const [nom, f] of Object.entries(fichiers)) {
    const cles = Object.keys(f ?? {}).sort().join(",");
    if (cles !== "application,outils,version" || f.application !== nom || !VERSION_OUTILS.test(f.version) || !Array.isArray(f.outils) || !f.outils.length) {
      formes.push(nom);
      continue;
    }
    const prefixe = `${nom.toUpperCase()}_`;
    for (const o of f.outils) {
      const bon =
        o !== null && typeof o === "object" && Object.keys(o).every((k) => CLES_OUTIL.includes(k)) && typeof o.slug === "string" && o.slug.startsWith(prefixe) &&
        typeof o.name === "string" && typeof o.description === "string" && o.input_parameters?.type === "object" && Array.isArray(o.tags) &&
        (o.is_deprecated === undefined || typeof o.is_deprecated === "boolean");
      if (!bon) formes.push(`${nom}/${o?.slug ?? "?"}`);
    }
    const slugs = f.outils.map((o) => o?.slug);
    formes.push(...slugs.filter((s, i) => slugs.indexOf(s) !== i).map((s) => `${nom}/${s} deux fois`));
  }
  rompu("fichier d'outils hors de sa forme", formes);

  const ecarts: string[] = [];
  const servis = new Set<string>();
  for (const [geste, x] of Object.entries(gestes))
    for (const [app, c] of Object.entries((x.applications ?? {}) as Record<string, Json>)) {
      if (c.version === undefined) continue;
      const ici = `${geste}/${app}`;
      const f = Object.hasOwn(fichiers, app) ? fichiers[app] : undefined;
      if (!f) {
        ecarts.push(`${ici} : pas de fichier`);
        continue;
      }
      servis.add(app);
      if (f.version !== c.version) ecarts.push(`${ici} : version ${c.version}, fichier ${f.version}`);
      const o = f.outils.find((y) => y.slug === c.outil);
      if (!o) {
        ecarts.push(`${ici} : ${c.outil} absent`);
        continue;
      }
      if (o.is_deprecated === true) ecarts.push(`${ici} : ${c.outil} déprécié`);
      const proprietes = (o.input_parameters.properties ?? {}) as Record<string, unknown>;
      for (const chemin of cheminsDe(c)) if (!Object.hasOwn(proprietes, chemin.split(".")[0])) ecarts.push(`${ici} : « ${chemin} » hors du schéma de ${c.outil}`);
    }
  rompu("outil épinglé sans son schéma", ecarts);
  rompu("fichier d'outils qu'aucun geste n'épingle", Object.keys(fichiers).filter((a) => !servis.has(a)));
}

// ---- les coupes des réponses ------------------------------------------------------------------------------------------

/**
 * Chaque coupe nommée par une correspondance existe, pour la même application et le même outil, sur une lecture. Chaque
 * coupe de la voie du fournisseur de connexions sert à au moins une correspondance ; une coupe d'une application à clé peut
 * attendre son geste (Invoice Ninja, dont la lecture est à déclarer au bloc N du plan 29).
 */
export function verifierCoupes(gestes: Iterable<[string, Geste]>, coupes: Readonly<Record<string, CoupeReponseDef>>): void {
  const ecarts: string[] = [];
  const servies = new Set<string>();
  for (const [nom, x] of gestes)
    for (const [app, c] of Object.entries(x.applications)) {
      if (c.coupe === undefined) continue;
      const d = Object.hasOwn(coupes, c.coupe) ? coupes[c.coupe] : undefined;
      if (!d) ecarts.push(`${nom}/${app} : coupe ${c.coupe} inconnue`);
      else if (d.application !== app || d.outil !== c.outil) ecarts.push(`${nom}/${app} : coupe ${c.coupe} d'un autre outil`);
      else if (x.genre !== "lire") ecarts.push(`${nom}/${app} : coupe sur une écriture`);
      else servies.add(c.coupe);
    }
  rompu("coupe mal nommée", ecarts);
  rompu("coupe qu'aucun geste ne nomme", Object.keys(coupes).filter((c) => !servies.has(c) && coupes[c].cle !== true));
}

// ---- les règles sur chaque workflow -----------------------------------------------------------------------------------

/** Les graphes qui ne tiennent pas la règle : leurs identifiants, dans l'ordre. */
export function verifierChacun(graphes: Iterable<Graphe>, regle: string, tient: (g: Graphe) => boolean): void {
  rompu(regle, [...graphes].filter((g) => !tient(g)).map((g) => g.id));
}

const estLectureDuClone = (outil: string | undefined) => LECTURES_WORKFLOW.some((o) => outil === `clone_${o}`);

/**
 * W6 : un workflow qui lit une application porte la marque « parLeTitulaire » et lit en premier, par un geste qui lit. Un
 * workflow marqué lit d'abord une application, ou la boîte ou l'agenda du clone (W14 : le rappel et le suivi des
 * rendez-vous, les pièces manquantes).
 */
/**
 * Un workflow qu'une routine peut lancer n'appelle aucun geste d'application : seulement des outils du clone. La règle ne lit
 * pas reserveAuTitulaire : passée sur les workflows qu'une routine reçoit vraiment, elle attrape un changement de celle-ci qui
 * laisserait filer vers les routines un workflow qui lit ou écrit chez une application.
 */
export const routineSansApplication = (g: Graphe): boolean => outilsDe(g).every((o) => o.startsWith("clone_"));

export const marqueDesLisants = (g: Graphe): boolean => {
  const premier = outilsDe(g)[0];
  if (litUneApplication(g) && (g.metadata.parLeTitulaire !== true || gesteDe(premier)?.geste.genre !== "lire")) return false;
  return g.metadata.parLeTitulaire !== true || litUneApplication(g) || estLectureDuClone(premier);
};

/** L'appelle-t-il ce geste ? */
export const appelle = (g: Graphe, geste: string): boolean => outilsDe(g).includes(`geste_${geste}`);

/**
 * W12 : un workflow qui ajoute une ligne à une table est réservé au titulaire (son entrée remplit des identifiants) et ne
 * lit aucune application : ses identifiants ne viennent jamais d'un contenu lu.
 */
export const ajouteUneLigneCommeW12 = (g: Graphe): boolean => !appelle(g, "tableurs_bases__ajouter_ligne") || (reserveAuTitulaire(g) && !litUneApplication(g));

/** W13 : un workflow qui lit une table est marqué « parLeTitulaire » et la lit en premier. */
export const litUneTableCommeW13 = (g: Graphe): boolean =>
  !appelle(g, "tableurs_bases__lire_table") || (g.metadata.parLeTitulaire === true && outilsDe(g)[0] === "geste_tableurs_bases__lire_table");

/** W15 : un workflow qui cherche une ligne est marqué « parLeTitulaire » et la cherche en premier, comme la lecture d'une table. */
export const chercheUneLigneCommeW15 = (g: Graphe): boolean =>
  !appelle(g, "tableurs_bases__chercher_ligne") || (g.metadata.parLeTitulaire === true && outilsDe(g)[0] === "geste_tableurs_bases__chercher_ligne");

/** W15 : un workflow qui modifie une ligne est réservé au titulaire et ne lit aucune application, comme l'ajout d'une ligne. */
export const modifieUneLigneCommeW15 = (g: Graphe): boolean => !appelle(g, "tableurs_bases__modifier_ligne") || (reserveAuTitulaire(g) && !litUneApplication(g));

// ---- la couverture des spécialistes -----------------------------------------------------------------------------------

/** Les spécialistes qui ont au moins un workflow livré, et ceux qui en ont un que leur agent peut se voir offrir. */
export function couverture(graphes: Iterable<Graphe>): { tous: number; agents: number } {
  const tous = new Set<string>();
  const agents = new Set<string>();
  for (const g of graphes) {
    tous.add(g.metadata.specialiste);
    if (g.metadata.parLeTitulaire !== true) agents.add(g.metadata.specialiste);
  }
  return { tous: tous.size, agents: agents.size };
}

/** La couverture ne descend pas sous son plancher : un workflow ou un rattachement de plus ne la baisse jamais. */
export function verifierCouverture(graphes: Iterable<Graphe>, plancher: { tous: number; agents: number }): void {
  const c = couverture(graphes);
  rompu("couverture sous son plancher", [
    ...(c.tous < plancher.tous ? [`tous ${c.tous} < ${plancher.tous}`] : []),
    ...(c.agents < plancher.agents ? [`agents ${c.agents} < ${plancher.agents}`] : []),
  ]);
}
