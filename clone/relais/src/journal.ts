// La ligne de journal de chaque appel d'outil d'application par le relais (plan 29, lot S9), sur le modèle des lignes
// « { relais: ... } » : la même liste fermée d'issues que l'instance (commun/mesures.ts).

import type { ReponseTiers } from "../../commun/tiers";
import { type IssueGeste, issueDuMessage, NON_CONFIGURE, outilJournal } from "../../commun/mesures";

/**
 * La ligne de journal d'un appel d'outil d'application (plan 29, lot S9) : l'application quand le relais la connaît, l'outil
 * (un nom sûr, sinon null), l'issue de la liste fermée et la durée ; jamais un argument, un texte rendu ni un titulaire.
 * Une réponse en erreur de l'application, une panne, un délai et une réponse hors de sa forme sont des échecs techniques ;
 * une demande refusée avant l'appel ou une connexion à refaire, des refus.
 */
export async function journalAppel(application: string | null, outil: string, appel: () => Promise<ReponseTiers>): Promise<ReponseTiers> {
  const debut = Date.now();
  const ligne = (issue: IssueGeste) =>
    console.log(JSON.stringify({ relais: "appel", application: application === null ? null : outilJournal(application), outil: outilJournal(outil), issue, duree_ms: Date.now() - debut }));
  try {
    const r = await appel();
    ligne(r.erreur ? "erreur_application" : "ok");
    return r;
  } catch (x) {
    ligne(issueRelais(x));
    throw x;
  }
}

/** Les lieux du relais où un secret ou une liaison peuvent manquer : des noms fixes du code, jamais une valeur. */
export type LieuNonConfigure = "outilsApplication" | "verifierCle" | "appelerApplication" | "deposerFichier" | "accordApplication" | "connexions";

/**
 * Un secret ou une liaison absents du relais (plan 29, lot S9) : une ligne « non-configure » avec le lieu seul, pour qu'ils
 * laissent une trace même hors d'un appel d'outil (journalAppel), puis l'erreur à lever, une panne pour l'alerte.
 */
export function nonConfigure(lieu: LieuNonConfigure): Error {
  console.log(JSON.stringify({ relais: "non-configure", lieu }));
  return new Error(NON_CONFIGURE);
}

/** L'issue d'un appel qui a levé : celle de son message (commun/mesures.ts, la même liste que l'instance) ; sinon une panne. */
export function issueRelais(x: unknown): IssueGeste {
  return issueDuMessage(String((x as Error)?.message ?? "")) ?? "erreur_application";
}
