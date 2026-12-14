// La ligne de journal de chaque appel d'outil d'application par le relais (plan 29, lot S9), sur le modèle des lignes
// « { relais: ... } » : la même liste fermée d'issues que l'instance (commun/mesures.ts).

import type { ReponseTiers } from "../../commun/tiers";
import { type IssueGeste, outilJournal } from "../../commun/mesures";
import { TABLES_CHANGEES } from "../../commun/empreinte";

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

/** L'issue d'un appel qui a levé : celle de son message, d'une liste connue ; un message inconnu est une panne. */
export function issueRelais(x: unknown): IssueGeste {
  const m = String((x as Error)?.message ?? "");
  if (m.startsWith("incertain")) return "delai";
  if (m === TABLES_CHANGEES) return "gestes_changes";
  if (/hors de sa forme|non coupée|trop grande|illisible/.test(m)) return "hors_forme";
  if (/demande invalide|connexion à refaire|accès refusé|accès interdit|compte étranger|compte introuvable|fermée|inconnue|adresse du serveur invalide|redirection refusée/.test(m)) return "refus";
  return "erreur_application";
}
