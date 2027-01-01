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
  /** Un geste a rendu quelque chose dans un tour d'avant, et aucun bien n'est relu dans celui-ci : aucune règle ne se lit. */
  rappel?: boolean;
  /** Une règle vient d'être refusée pour cela dans cette réponse du modèle : les suivantes y attendent aussi. */
  refusee?: boolean;
  /** Ce que la personne vient d'écrire. Elle peut nommer le pays d'un autre bien. */
  message?: string;
  /** Les demandes sans fiche. Une fiche lue ensuite, de ce pays s'il est dit, rachète la demande ; `depuis` : son premier rang. */
  manquees: { pays: string | null; depuis: number }[];
}
/** Une demande est-elle restée sans fiche ? `question` : la réponse n'est qu'une question, et une demande mal posée peut l'attendre. */
export const resteSansRegle = (l: Lectures, question = false): boolean =>
  l.manquees.some(({ pays, depuis }) => !(question && pays === null) && !l.lues.slice(depuis).some((x) => pays === null || x.fiche.pays === pays));

/** Les noms d'un pays dans les cinq langues, en mots simples. */
export const nomsDuPays = (code: string): string[] => ["fr", "en", "de", "it", "es"].map((l) => normaliser(new Intl.DisplayNames([l], { type: "region" }).of(code) ?? code));
/** Le pays qu'un geste a rendu, par son code ou par son nom, est-il celui-ci ? */
export const estPays = (valeur: string, code: string): boolean => valeur.trim().toUpperCase() === code || nomsDuPays(code).includes(normaliser(valeur));

/** Le pays d'un bien : `pays`, `country`, `code_pays`, `countryCode`, `pays_du_bien`. Ni `pays_residence`, ni `pays_de_construction`. */
const CHAMP_PAYS = /^(?:(?:code|iso)?(?:pays|country)(?:code|iso|name|nom|(?:du)?bien)?|(?:property|bien)(?:pays|country))$/;
/** Un champ ou un objet qui parle de quelqu'un ou de ce qu'on cherche : son pays n'est pas celui du bien. */
const DE_QUELQU_UN = /(?:agence|agency|agent|vend(?:eu|u|or)|proprietaire|owner|seller|bailleur|landlord|mandant|acheteur|buyer|client|contact|courtier|broker|notaire|notary|critere|criteria|recherche|search|filtre|filter|query)/;
/** Ce qui, dans un objet qui porte une référence, peut en dire le pays. */
const LIEU = /(?:adresse|address|lieu|place|location|localisation|situation|commune|ville|city|region|bien|property|properties)/;
const REFERENCE = /^reference_/i;
const champsDe = (v: object) => Object.entries(v).map(([k, x]) => [k.toLowerCase().replace(/[_-]/g, ""), x, k] as const);
const referencesDe = (v: object): string[] => champsDe(v).flatMap(([c, x, k]) => (REFERENCE.test(k) && !DE_QUELQU_UN.test(c) ? [x].flat().filter((r) => (typeof r === "string" && r.trim()) || typeof r === "number").map(String) : []));
/** Les pays qu'ont rendus les gestes, chacun avec les références de l'objet qui le porte, ou de ceux qui contiennent celui-ci. */
export function paysDesBiens(contenus: readonly string[]): { pays: string; references: string[] }[] {
  // `situe` : ce qui contient cet objet a dit le pays, ou parle d'autre chose. Sans référence à lui, il ne situe alors aucun bien.
  const voir = (v: unknown, dessus: string[], situe: boolean): { pays: string; references: string[] }[] => {
    if (Array.isArray(v)) return v.flatMap((x) => voir(x, dessus, situe));
    if (!v || typeof v !== "object") return [];
    const champs = champsDe(v);
    const siennes = referencesDe(v);
    const references = siennes.length ? siennes : dessus;
    const ailleurs = !siennes.length && (situe || champs.some(([c, , k]) => REFERENCE.test(k) && DE_QUELQU_UN.test(c)));
    const ici = ailleurs ? [] : champs.flatMap(([c, x]) => (CHAMP_PAYS.test(c) && typeof x === "string" && x.trim() ? [x] : []));
    return [...ici.map((pays) => ({ pays, references })), ...champs.flatMap(([c, x]) => voir(x, references, ici.length > 0 || ailleurs || DE_QUELQU_UN.test(c) || (references.length > 0 && !LIEU.test(c))))];
  };
  const tous = contenus.flatMap((c) => voir(JSON.parse(c), [], false));
  // Un bien qui porte sa référence l'emporte sur un pays dit sans elle.
  return tous.some((b) => b.references.length) ? tous.filter((b) => b.references.length) : tous;
}
/** Les gestes ont-ils rendu un bien ? Son pays, ou du moins sa référence. */
export function bienRelu(contenus: readonly string[]): boolean {
  const reference = (v: unknown): boolean => (Array.isArray(v) ? v.some(reference) : !!v && typeof v === "object" && (referencesDe(v).length > 0 || Object.values(v).some(reference)));
  return paysDesBiens(contenus).length > 0 || contenus.some((c) => reference(JSON.parse(c)));
}

/** Un bien ou son achat, devant le nom d'un pays : « une maison en France », « acheter en France ». */
const BIEN_OU_ACHAT =
  "(?:biens?|maisons?|appartements?|villas?|logements?|studios?|terrains?|immeubles?|chalets?|acheter|achat|acquerir|louer|vendre|property|properties|houses?|homes?|flats?|apartments?|buy|buying|purchase|rent|sell|wohnung(?:en)?|haus|hauser|immobilien?|grundstucke?|kauf|kaufen|mieten|verkaufen|casa|case|appartament[oi]|immobil[ei]|terren[oi]|comprare|acquistare|acquisto|affittare|vendere|pisos?|casas|viviendas?|departamentos?|apartamentos?|propiedad(?:es)?|inmuebles?|comprar|compra|alquilar|alquiler|vender)";
/** Ce qui fait du pays nommé celui de la personne, ou le met de côté. */
const A_SOI =
  / (?:habit\p{L}*|vis|vit|vivons|resid\p{L}*|suis|sommes|etant|travaill\p{L}*|depuis|comme|pas|ai|avons|possed\p{L}*|mon|ma|mes|notre|nos|i|my|our|we|live|living|based|from|like|not|have|own|ich|mein\p{L}*|unser\p{L}*|wohn(?:e|en|haft)|lebe\p{L}*|habe\p{L}*|aus|wie|nicht|kein\p{L}*|abit[oi]\p{L}*|viv[oi](?!enda)\p{L}*|ho|abbiamo|mi[oa]|nostr[oa]|dalla|come|non|soy|somos|estoy|tengo|tenemos|nuestr[oa]s?|desde|mi (?:casa|piso|vivienda|departamento|pais)|no (?:busco|quiero|es|estoy|vivo)) /u;
/** La personne vient-elle de nommer ce pays comme celui d'un bien ? « J'habite en Suisse, quelles règles pour l'acheter ? » n'en dit rien. */
const nommeUnBien = (message: string, code: string): boolean =>
  message.split(/[.,;:!?\n¿¡]|(?<!\p{L})(?:et|mais|and|but|und|aber|e|pero|y(?= (?:para|en|un|una|si|no|de|que|busco|quiero) ))(?!\p{L})/iu).some((brut) => {
    const p = ` ${normaliser(brut)} `;
    return !A_SOI.test(p) && new RegExp(` ${BIEN_OU_ACHAT}(?: \\p{L}+){0,3}? (?:en|in|in der|in the) (?:${nomsDuPays(code).join("|")}) `, "u").test(p);
  });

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
  if ((l.rappel || l.refusee) && !(pays && nommeUnBien(l.message ?? "", pays))) {
    l.refusee = true;
    return refuser("Not done: something was looked up earlier in this conversation, and you asked for a rule before looking a property up again for this reply. Look it up again if you have not, then ask for the rule of its country in your next call. If the question is about no property you can look up, ask the person where the property is, or hand over.", "refus");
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
