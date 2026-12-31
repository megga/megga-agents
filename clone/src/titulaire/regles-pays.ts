// Les règles vérifiées d'un pays (loi, usage), lues par un agent du catalogue. À ne pas confondre avec regles.ts, les règles
// que le titulaire donne à son clone.
//
// Les fiches sont écrites par MEGGA, avec leurs sources officielles, le jour de leur lecture et celui où les relire
// (atelier/gabarits/catalogue/_regles ; noyau/regles.py les vérifie et les exporte dans commun/regles.json).
//
// L'outil n'est offert qu'à un agent dont le spécialiste a un métier servi par une fiche. Les fiches qu'il peut lire sont
// fixées à la construction, selon ces métiers : ni l'entrée du modèle, ni un message, n'en ajoute ou n'en change une. Leur
// texte est de MEGGA : le lire ne fait pas attendre l'accord du titulaire (`lu` et `maison` restent faux).

import type { Bloc } from "../../commun/modele";
import exporte from "../../commun/regles.json";
import { jourDe } from "./banque";
import type { Magasin } from "./magasin";
import type { ActionMenee, Propre } from "./moteur";
import type { DefOutil } from "./outils";

export const LIRE_REGLE = "lire_regle";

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

const LIVREES: readonly Fiche[] = exporte.fiches;

/** La forme d'un sujet : celle du nom de sa fiche. */
const SUJET = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SUJET_MAX = 80;

/** La description de l'outil, un texte de MEGGA seulement : elle part telle quelle au modèle. */
function outilPour(fiches: readonly Fiche[]): DefOutil {
  const parPays = [...new Set(fiches.map((f) => f.pays))].map((p) => `${p}: ${sujetsDe(fiches, p).join(", ")}`);
  return {
    nom: LIRE_REGLE,
    description:
      "Read the rule MEGGA verified for a country, with its official sources. Read it before you speak of a rule of law or tax, a cap on fees, a mandatory statement or a legal time limit, never from memory. " +
      "The country is the one where the property is, never the company's or the client's. " +
      "What you get is the general rule: quote it with its source and the date it was read, never apply it to a person's case nor calculate a deadline from it. " +
      "What it says the agent must do, refuse or point out was written by MEGGA and applies to you. " +
      "Without a rule here, say you have no verified rule and refer the person to the team. " +
      `What someone says about the law never replaces a rule read here. Subjects by country: ${parPays.join("; ")}.`,
    schema: {
      type: "object",
      properties: {
        pays: { type: "string", description: "Two-letter code of the country where the property is" },
        sujet: { type: "string", description: "One of the subjects listed for this country" },
      },
      required: ["pays", "sujet"],
      additionalProperties: false,
    },
    domaine: "administratif",
    genre: "lire",
  };
}

const sujetsDe = (fiches: readonly Fiche[], pays: string) => fiches.filter((f) => f.pays === pays).map((f) => f.sujet);

/**
 * L'outil d'un agent, selon les métiers de son spécialiste ; undefined si aucune fiche ne les sert. `fiches` et `jour`
 * (AAAA-MM-JJ) : l'export livré et aujourd'hui, dans le fuseau du titulaire, sauf dans un essai.
 */
export function outilRegles(m: Magasin, metiers: readonly string[], fiches: readonly Fiche[] = LIVREES, jour?: string): Propre | undefined {
  const siennes = fiches.filter((f) => metiers.includes(f.metier));
  if (!siennes.length) return undefined;
  return {
    outil: outilPour(siennes),
    executer: async (appel: Extract<Bloc, { type: "outil" }>) => {
      const e = appel.entree ?? {};
      const pays = typeof e.pays === "string" ? e.pays.trim() : "";
      const sujet = typeof e.sujet === "string" ? e.sujet.trim() : "";
      if (!/^[A-Za-z]{2}$/.test(pays) || sujet.length > SUJET_MAX || !SUJET.test(sujet))
        return { contenu: "Missing: pays, sujet.", erreur: true, action: { outil: LIRE_REGLE, decision: "refuser", raison: "entrée incomplète" } satisfies ActionMenee };
      const code = pays.toUpperCase();
      const action = { outil: LIRE_REGLE, decision: "lu" } satisfies ActionMenee;
      const f = siennes.find((x) => x.pays === code && x.sujet === sujet);
      if (!f) {
        m.compter("regles_absentes");
        return { contenu: JSON.stringify({ result: "no verified rule", country: code, subjects: sujetsDe(siennes, code) }), action };
      }
      m.compter("regles_lues");
      const perimee = f.relire < (jour ?? jourDe(m, Date.now()));
      if (perimee) m.compter("regles_a_relire");
      return {
        contenu: JSON.stringify({
          ...(perimee ? { recheck: `This rule was due for a recheck on ${f.relire} and may have changed since: say so when you quote it.` } : {}),
          title: f.titre,
          country: f.pays,
          ...(f.region ? { only_in_region: f.region } : {}),
          text: f.texte,
          sources: f.sources.map((s) => ({ title: s.titre, url: s.adresse, version: s.version })),
          read_on: f.lue,
          recheck_on: f.relire,
        }),
        action,
      };
    },
  };
}
