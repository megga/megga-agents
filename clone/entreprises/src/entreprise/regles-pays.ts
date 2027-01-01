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
  /** Un bien vu dans un tour d'avant, et aucun lu dans celui-ci : la première demande le rappelle au modèle, une fois. */
  rappel?: boolean;
  /** Les demandes sans fiche. Une fiche lue ensuite, de ce pays s'il est dit, rachète la demande ; `depuis` : son premier rang. */
  manquees: { pays: string | null; depuis: number }[];
}
/** Une demande est-elle restée sans fiche ? `question` : la réponse n'est qu'une question, et une demande mal posée peut l'attendre. */
export const resteSansRegle = (l: Lectures, question = false): boolean =>
  l.manquees.some(({ pays, depuis }) => !(question && pays === null) && !l.lues.slice(depuis).some((x) => pays === null || x.fiche.pays === pays));

/** Les noms d'un pays dans les quatre langues, en mots simples. */
export const nomsDuPays = (code: string): string[] => ["fr", "en", "de", "it"].map((l) => normaliser(new Intl.DisplayNames([l], { type: "region" }).of(code) ?? code));
/** Le pays qu'un geste a rendu, par son code ou par son nom, est-il celui-ci ? */
export const estPays = (valeur: string, code: string): boolean => valeur.trim().toUpperCase() === code || nomsDuPays(code).includes(normaliser(valeur));

/** Le pays du bien lui-même (`pays`, `country`, `code_pays`, `countryCode`, `pays_du_bien`), puis tout autre champ de pays. */
const CHAMP_DU_BIEN = /^(?:(?:code|iso)?(?:pays|country)(?:code|iso|name|nom|(?:du)?bien)?|(?:property|bien)(?:pays|country))$/;
const CHAMP_PAYS = /^(?:pays|country)/;
/** Un champ ou un objet qui parle de quelqu'un : son pays n'est pas celui du bien. */
const DE_QUELQU_UN = /(?:agence|agency|agent|vendeu|proprietaire|owner|seller|bailleur|landlord|mandant|acheteur|buyer|client|contact|courtier|broker|notaire|notary)/;
/** Les pays qu'ont rendus les gestes, chacun avec les références de l'objet qui le porte, ou de ceux qui contiennent celui-ci. */
export function paysDesBiens(contenus: readonly string[]): { pays: string; references: string[] }[] {
  // `situe` : ce qui contient cet objet a dit le pays, ou parle de quelqu'un. Sans référence à lui, il ne situe alors aucun bien.
  const voir = (v: unknown, dessus: string[], situe: boolean): { pays: string; references: string[] }[] => {
    if (Array.isArray(v)) return v.flatMap((x) => voir(x, dessus, situe));
    if (!v || typeof v !== "object") return [];
    const champs = Object.entries(v).map(([k, x]) => [k.toLowerCase().replace(/[_-]/g, ""), x, k] as const);
    const siennes = champs.flatMap(([, x, k]) => (/^reference_/i.test(k) ? [x].flat().filter((r) => typeof r === "string" || typeof r === "number").map(String) : []));
    const references = siennes.length ? siennes : dessus;
    const dits = (champ: RegExp) => champs.flatMap(([k, x]) => (champ.test(k) && !DE_QUELQU_UN.test(k) && typeof x === "string" && x.trim() ? [x] : []));
    const ici = situe && !siennes.length ? [] : [dits(CHAMP_DU_BIEN), dits(CHAMP_PAYS)].find((l) => l.length) ?? [];
    return [...ici.map((pays) => ({ pays, references })), ...champs.flatMap(([k, x]) => voir(x, references, ici.length > 0 || DE_QUELQU_UN.test(k) || (situe && !siennes.length)))];
  };
  return contenus.flatMap((c) => voir(JSON.parse(c), [], false));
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
  const refuser = (contenu: string, issue: IssueRegle, de: string | null = null) => {
    l.manquees.push({ pays: de, depuis: 0 });
    return { contenu, erreur: true as const, issue };
  };
  // Refusée, une demande laisse la réponse s'en tenir à une règle lue avant ; passé la borne, à une règle du même pays.
  if (!reste) return refuser("Not done: no more lookups for this reply. State only a rule you have read, otherwise hand over.", "refus", pays ?? "");
  if (l.rappel) {
    l.rappel = false;
    return refuser("Not done yet: you looked up a property earlier in this conversation, and none for this reply. If the question is about it, look it up again first, then ask for the rule of its country. If not, ask for the rule again.", "refus");
  }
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
