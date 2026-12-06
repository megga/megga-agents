import { filtrerClients, type Acces } from "./acces";
import type { atelier as Atelier } from "./atelier";
import { estObjet } from "./champs";
import type { Poste } from "./entreprises";

// Les modèles rangés en postes pour Argent (Tarifs, le mois), comme postesDe le fait pour une entreprise : le principal et le
// secours d'un agent raisonnent, tout autre modèle (l'oral, le fil, le juge des photos) est le rapide ; la voix et l'écoute
// restent ce qu'elles sont. Aucun réglage du noyau ne désigne un modèle de vision (le juge des photos est le petit modèle) :
// le poste Vision de la toile n'a donc aucun modèle à montrer. Le modèle reste la clé des données, jamais rendu à l'écran.

/** L'ordre de la toile : Raisonnement, Rapide, Voix, Écoute. */
const ORDRE: readonly Poste[] = ["raisonnement", "rapide", "voix", "ecoute"];

/** Les modèles qui raisonnent : le principal et le secours de chaque configuration lue. */
export function modelesQuiRaisonnent(configs: readonly (Record<string, unknown> | null | undefined)[]): Set<string> {
  const s = new Set<string>();
  for (const c of configs) {
    const m = estObjet(c?.modeles) ? c.modeles : {};
    for (const cle of ["principal", "secours"] as const) if (typeof m[cle] === "string" && m[cle]) s.add(m[cle]);
  }
  return s;
}

/** Le poste d'un modèle (ou de la voix, de l'écoute). */
export function posteDuModele(modele: string, raisonnent: ReadonlySet<string>): Poste {
  if (modele === "voix" || modele === "ecoute") return modele;
  return raisonnent.has(modele) ? "raisonnement" : "rapide";
}

/** Les postes d'une liste de modèles, sans doublon, dans l'ordre de la toile. */
export function postesDistincts(modeles: readonly string[], raisonnent: ReadonlySet<string>): Poste[] {
  const vus = new Set(modeles.map((m) => posteDuModele(m, raisonnent)));
  return ORDRE.filter((p) => vus.has(p));
}

/** Des coûts par modèle regroupés par poste, le plus cher d'abord. */
export function coutsParPoste(postes: readonly { poste: string; cout: number }[], raisonnent: ReadonlySet<string>): { poste: Poste; cout: number }[] {
  const somme = new Map<Poste, number>();
  for (const x of postes) {
    const p = posteDuModele(x.poste, raisonnent);
    somme.set(p, (somme.get(p) ?? 0) + x.cout);
  }
  return [...somme.entries()].map(([poste, cout]) => ({ poste, cout })).sort((x, y) => y.cout - x.cout || ORDRE.indexOf(x.poste) - ORDRE.indexOf(y.poste));
}

/**
 * Les modèles qui raisonnent chez les entreprises du périmètre en service (la configuration de leur version en service), au
 * plus `parallele` lectures à la fois. Une configuration illisible est passée : ses modèles comptent alors pour le rapide.
 */
export async function lireRaisonnent(a: Acces, l: Pick<typeof Atelier, "clients" | "client">, parallele = 4): Promise<Set<string>> {
  const { clients } = await l.clients();
  const enService = filtrerClients(a, clients).filter((c) => c.version_en_service != null);
  const configs: (Record<string, unknown> | null)[] = [];
  let suivant = 0;
  async function lecteur() {
    while (suivant < enService.length) {
      const c = enService[suivant++];
      try {
        configs.push((await l.client(c.id)).config);
      } catch {
        // illisible : passée
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(parallele, enService.length) }, lecteur));
  return modelesQuiRaisonnent(configs);
}
