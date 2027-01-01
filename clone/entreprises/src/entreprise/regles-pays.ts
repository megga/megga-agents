// Les règles vérifiées d'un pays (loi, usage), lues par l'agent d'une entreprise. À ne pas confondre avec regles.ts, ce que le tour
// juge sans modèle. Les fiches sont celles que lit un agent du catalogue (src/titulaire/regles-pays.ts), rendues au caractère près :
// la passerelle ne les reconnaît qu'ainsi (passerelle/src/fiches.ts).
//
// L'outil ne s'offre qu'à un rôle qui a des gestes, dans une entreprise dont le métier a des fiches. Ce qu'il lit est à part de ce que
// rendent les gestes : une règle est de MEGGA, et aucun de ses nombres n'est le prix d'un bien.

import { normaliser } from "../../../commun/autonomie";
import type { OutilDef } from "../../../commun/modele";
import { contenuFiche, type Fiche, LIVREES } from "../../../commun/regles-pays";
import { definition, specialiste } from "../../../commun/specialistes";

/** Aucun geste ne porte ce nom : le modèle voit les leurs sous « t_ », et gestes.ts écarte celui qui le prendrait chez l'entreprise. */
export const LIRE_REGLE = "lire_regle";

const SUJET = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SUJET_MAX = 80;

/** Les fiches que sert ce métier du catalogue. */
export const fichesDe = (metier: string): readonly Fiche[] => {
  const siens = specialiste(definition(), metier)?.metiers ?? [];
  return LIVREES.filter((f) => siens.includes(f.metier));
};

/** L'outil de ce métier, seul dans sa liste, ou rien. Sa description est un texte de MEGGA. */
export function outilRegle(metier: string): OutilDef[] {
  const fiches = fichesDe(metier);
  if (!fiches.length) return [];
  const parPays = [...new Set(fiches.map((f) => f.pays))].map((p) => `${p}: ${fiches.filter((f) => f.pays === p).map((f) => f.sujet).join(", ")}`);
  return [{
    nom: LIRE_REGLE,
    description:
      "Reads the rule MEGGA verified for a country, with its official sources. Call it before you speak of a rule of law or tax, a cap on fees, a mandatory statement or a legal time limit. " +
      "The country is the one where the property is, never the company's or the person's. It counts as one lookup. " +
      "You get the general rule: it says nothing about the person's own case. When there is no rule here, hand the conversation over. " +
      `Subjects by country: ${parPays.join("; ")}.`,
    schema: {
      type: "object",
      properties: {
        pays: { type: "string", description: "Two-letter code of the country where the property is" },
        sujet: { type: "string", description: "One of the subjects listed for this country" },
      },
      required: ["pays", "sujet"],
      additionalProperties: false,
    },
  }];
}

export interface FicheLue {
  fiche: Fiche;
  /** Sa date de relecture est passée. */
  perimee: boolean;
}
/** Ce que l'outil a rendu dans ce tour, pour le contrôle de la réponse. */
export interface Lectures {
  lues: FicheLue[];
  /** Les demandes sans fiche. Une fiche lue ensuite, de ce pays s'il est dit, rachète la demande ; `depuis` : son premier rang. */
  manquees: { pays: string | null; depuis: number }[];
}
/** Une demande est-elle restée sans fiche ? `question` : la réponse n'est qu'une question, et une demande mal posée peut l'attendre. */
export const resteSansRegle = (l: Lectures, question = false): boolean =>
  l.manquees.some(({ pays, depuis }) => !(question && pays === null) && !l.lues.slice(depuis).some((x) => pays === null || x.fiche.pays === pays));

const LANGUES = ["fr", "en", "de", "it"];
/** Le pays qu'un geste a rendu, par son code ou par son nom, est-il celui-ci ? */
export const estPays = (valeur: string, code: string): boolean =>
  valeur.trim().toUpperCase() === code || LANGUES.some((l) => normaliser(new Intl.DisplayNames([l], { type: "region" }).of(code) ?? code) === normaliser(valeur));

const CHAMP_PAYS = /^(?:pays|country)(?:_|$)/i;
/** Les pays qu'ont rendus les gestes, chacun avec les références de l'objet qui le porte, ou de ceux qui contiennent celui-ci. */
export function paysDesBiens(contenus: readonly string[]): { pays: string; references: string[] }[] {
  const voir = (v: unknown, dessus: string[]): { pays: string; references: string[] }[] => {
    if (Array.isArray(v)) return v.flatMap((x) => voir(x, dessus));
    if (!v || typeof v !== "object") return [];
    const champs = Object.entries(v);
    const siennes = champs.flatMap(([k, x]) => (/^reference_/i.test(k) ? [x].flat().filter((r) => typeof r === "string" || typeof r === "number").map(String) : []));
    const references = siennes.length ? siennes : dessus;
    return champs.flatMap(([k, x]) => (CHAMP_PAYS.test(k) && typeof x === "string" && x.trim() ? [{ pays: x, references }] : voir(x, references)));
  };
  return contenus.flatMap((c) => voir(JSON.parse(c), []));
}

/** Comment une lecture s'est passée : les issues d'`appels_gestes` qui ne sont qu'à elle, avec « rendu » et « refus ». */
export const ISSUES_REGLE = ["sans_regle", "autre_pays"] as const;
export type IssueRegle = "rendu" | "refus" | (typeof ISSUES_REGLE)[number];

/**
 * Lire une règle, et noter dans `l` ce qu'elle a donné. `biens` : les pays que les gestes ont rendus dans ce tour ; `reste` : reste-t-il
 * une lecture à ce tour ? `jour` : aujourd'hui (AAAA-MM-JJ).
 */
export function lireRegle(metier: string, entree: Record<string, unknown>, l: Lectures, biens: readonly string[], reste: boolean, jour: string): { contenu: string; erreur?: true; issue: IssueRegle } {
  const pays = typeof entree.pays === "string" && /^[A-Za-z]{2}$/.test(entree.pays.trim()) ? entree.pays.trim().toUpperCase() : null;
  const sujet = typeof entree.sujet === "string" ? entree.sujet.trim() : "";
  const refuser = (contenu: string, issue: IssueRegle, depuis = l.lues.length, de: string | null = null) => {
    l.manquees.push({ pays: de, depuis });
    return { contenu, erreur: true as const, issue };
  };
  // Une règle de ce pays, lue avant, vaut encore : la réponse peut s'en tenir à elle.
  if (!reste) return refuser("Not done: no more lookups for this reply. State only a rule you have read, otherwise hand over.", "refus", 0, pays ?? "");
  if (!pays || sujet.length > SUJET_MAX || !SUJET.test(sujet)) return refuser("Not done: pays must be a two-letter code and sujet one of the listed subjects.", "refus");
  if (biens.length && !biens.some((b) => estPays(b, pays))) return refuser("Not done: the property you looked up is in another country. Ask for the country where the property is.", "autre_pays");
  const fiche = fichesDe(metier).find((f) => f.pays === pays && f.sujet === sujet);
  if (!fiche) {
    l.manquees.push({ pays, depuis: l.lues.length });
    return { contenu: JSON.stringify({ result: "no verified rule", country: pays }), issue: "sans_regle" };
  }
  const perimee = fiche.relire < jour;
  l.lues.push({ fiche, perimee });
  return { contenu: contenuFiche(fiche, perimee), issue: "rendu" };
}
