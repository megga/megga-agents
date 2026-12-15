// L'application par défaut de chaque famille d'applications (plan 29, lot S1, décision 9 de Julien du 13.12.2026) : celle que le
// titulaire a branchée en premier parmi celles qui portent un geste de la famille (relecture du 15.12.2026), qu'il peut changer
// ensuite pour une autre qui en porte un. Un workflow nomme une famille de gestes, jamais une application ;
// quand deux applications d'une même famille sont branchées, c'est elle qui sert, sans rien demander (lancer, workflows.ts).
//
// Elle est écrite par le branchement d'une application et par la route du titulaire (PUT /applications/defaut), jamais par le
// modèle ni par un contenu lu. Des noms courts de MEGGA seulement : rien du titulaire n'y entre.

import { familleDuGeste, GESTES } from "../../commun/gestes";
import { definition } from "../../commun/specialistes";
import type { Magasin } from "./magasin";
import { servicePermis } from "./tiers";

/** Une famille d'applications branchées : celle qui sert par défaut, et toutes celles qui sont branchées, la première d'abord. */
export interface DefautDeFamille {
  famille: string;
  /** Celle qui sert quand le titulaire n'en nomme aucune. */
  application: string;
  /** Les applications branchées de la famille, dans l'ordre où elles l'ont été. */
  branchees: string[];
}

/** Les familles d'une application branchée (un serveur), avec le nom court de l'application dans chacune. */
function famillesDe(serveur: string): { famille: string; application: string }[] {
  const trouvees: { famille: string; application: string }[] = [];
  for (const [famille, applications] of Object.entries(definition().familles)) {
    const application = applications.find((a) => servicePermis(serveur, [a]));
    if (application) trouvees.push({ famille, application });
  }
  return trouvees;
}

/**
 * Les applications de chaque famille qui portent au moins un de ses gestes (relecture du déploiement du 15.12.2026). Une
 * application sans geste n'est jamais posée comme défaut : posée, elle deviendrait le défaut en silence le jour où une vague
 * lui donnerait un geste, devant celle que le titulaire utilisait (Meta Ads devant Google Ads, Reddit devant LinkedIn).
 */
const AVEC_GESTE: ReadonlyMap<string, ReadonlySet<string>> = (() => {
  const t = new Map<string, Set<string>>();
  for (const [nom, g] of GESTES) {
    const f = familleDuGeste(nom);
    const s = t.get(f) ?? new Set<string>();
    for (const a of Object.keys(g.applications)) s.add(a);
    t.set(f, s);
  }
  return t;
})();
/** La première application branchée de la liste qui porte un geste de la famille, ou undefined. */
const premiereAvecGeste = (famille: string, liste: readonly string[]): string | undefined => liste.find((a) => AVEC_GESTE.get(famille)?.has(a));

/** Les serveurs actifs, dans l'ordre où ils ont été branchés. */
const actifs = (m: Magasin): string[] => m.sql<{ id: string }>("SELECT id FROM serveurs WHERE etat = 'actif' ORDER BY cree_le, id").map((x) => x.id);

/** Les applications branchées de chaque famille, dans l'ordre où elles l'ont été. */
function branchees(m: Magasin): Map<string, string[]> {
  const parFamille = new Map<string, string[]>();
  for (const serveur of actifs(m))
    for (const { famille, application } of famillesDe(serveur)) {
      const liste = parFamille.get(famille) ?? [];
      if (!liste.includes(application)) parFamille.set(famille, [...liste, application]);
    }
  return parFamille;
}

/**
 * Celle qui sert pour une famille, parmi des applications branchées (`communes`, dans l'ordre où elles l'ont été) : le défaut du
 * titulaire s'il en fait partie, sinon la première branchée. Rend undefined s'il n'y en a aucune. `communes` ne compte que les
 * applications dont l'outil est utilisable : un défaut devenu inutilisable cède donc la place à la première utilisable, sans
 * que la ligne stockée change (elle sert de nouveau dès que l'outil l'est).
 */
export function retenue(m: Magasin, famille: string, communes: readonly string[]): string | undefined {
  const defaut = m.sql<{ application: string }>("SELECT application FROM applications_defaut WHERE famille = ?", famille)[0]?.application;
  return defaut !== undefined && communes.includes(defaut) ? defaut : communes[0];
}

/**
 * Pose la première application branchée de chaque famille qui n'a pas encore de défaut, parmi celles qui portent un geste. Appelée après un branchement et après
 * un retrait ; rejouée, elle ne change rien. Une instance d'avant la migration 29 n'a aucune ligne : ses applications déjà
 * branchées passent dans leur ordre de branchement, avant la dernière arrivée.
 */
export function completer(m: Magasin): void {
  const maintenant = Date.now();
  for (const [famille, liste] of branchees(m)) {
    // La première branchée qui porte un geste de la famille ; aucune ligne tant qu'aucune n'en porte (AVEC_GESTE).
    const premiere = premiereAvecGeste(famille, liste);
    if (premiere !== undefined) m.sql("INSERT OR IGNORE INTO applications_defaut (famille, application, maj_le) VALUES (?, ?, ?)", famille, premiere, maintenant);
  }
}

/**
 * Après un branchement : la première application de chaque famille qui porte un geste est son défaut tant que le titulaire n'en
 * a pas choisi une.
 */
export const apresBranchement = (m: Magasin): void => completer(m);

/**
 * Avant le retrait d'un serveur : un défaut qui ne serait plus branché s'efface, et la première branchée des autres le remplace
 * (apresRetrait). Le serveur retiré doit encore être là.
 */
export function avantRetrait(m: Magasin, serveur: string): void {
  for (const { famille, application } of famillesDe(serveur))
    if (!actifs(m).some((s) => s !== serveur && servicePermis(s, [application]))) m.sql("DELETE FROM applications_defaut WHERE famille = ? AND application = ?", famille, application);
}

/** Après le retrait d'un serveur : la première branchée de chaque famille sans défaut. */
export const apresRetrait = (m: Magasin): void => completer(m);

/**
 * Les familles dont au moins une application est branchée, avec celle qui sert par défaut. Lue, elle pose aussi le défaut des
 * familles qui n'en ont pas (une instance d'avant la migration 29).
 */
export function lire(m: Magasin): DefautDeFamille[] {
  completer(m);
  const choisies = new Map(m.sql<{ famille: string; application: string }>("SELECT famille, application FROM applications_defaut").map((x) => [x.famille, x.application]));
  return [...branchees(m)].map(([famille, liste]) => {
    const defaut = choisies.get(famille);
    // Un défaut écrit avant la relecture du 15.12.2026 pour une application sans geste n'est pas montré : il ne sert pas
    // (retenue ne garde qu'une application qui porte le geste), et l'écran dit celle qui sert.
    const sert = defaut !== undefined && liste.includes(defaut) && AVEC_GESTE.get(famille)?.has(defaut);
    return { famille, application: sert ? defaut : (premiereAvecGeste(famille, liste) ?? liste[0]), branchees: liste };
  });
}

/**
 * Le choix du titulaire : l'application de cette famille qui servira désormais. Refusé si la famille est inconnue, si
 * l'application n'est pas branchée dans cette famille, ou si elle n'y porte aucun geste (elle ne servirait pas : relecture du
 * 15.12.2026). Les workflows déjà lancés gardent celle de leur lancement.
 */
export function choisir(m: Magasin, famille: unknown, application: unknown): DefautDeFamille[] {
  if (typeof famille !== "string" || typeof application !== "string" || !Object.hasOwn(definition().familles, famille)) throw new Error("famille inconnue");
  if (!branchees(m).get(famille)?.includes(application)) throw new Error("application non branchée dans cette famille");
  if (!AVEC_GESTE.get(famille)?.has(application)) throw new Error("application sans geste dans cette famille");
  m.sql("INSERT INTO applications_defaut (famille, application, maj_le) VALUES (?, ?, ?) ON CONFLICT (famille) DO UPDATE SET application = excluded.application, maj_le = excluded.maj_le", famille, application, Date.now());
  return lire(m);
}

/** Ce que l'export du titulaire rend : une ligne par famille, ses noms courts et l'heure du dernier changement. */
export const exporter = (m: Magasin): { famille: string; application: string; maj_le: number }[] =>
  m.sql<{ famille: string; application: string; maj_le: number }>("SELECT famille, application, maj_le FROM applications_defaut ORDER BY famille");
