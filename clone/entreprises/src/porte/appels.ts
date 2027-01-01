// Les routes des appels signés (plan 26.E, E4) : une par ligne de la table de l'instance (entreprise/appels.ts), sous la même portée. La
// porte a reconnu la clé ; l'enveloppe, le corps et l'action sont à l'instance. Ici, seulement ce que son issue devient en HTTP.

import { ENTETE_ENVELOPPE, ENTETE_SIGNATURE } from "../../../commun/enveloppe";
import { ROUTES_SIGNEES, type Sorte } from "../entreprise/appels";
import type { Appel, Route } from "./entree";
import { erreur, reponse, tropVite } from "./http";
import { instanceDe } from "./routage";

const STATUTS: Record<Exclude<Sorte, "debit">, [statut: number, message: string]> = {
  enveloppe: [401, "appel refusé"],
  portee: [403, "hors de la portée de cette clé"],
  corps: [400, "corps non valable"],
  inconnu: [404, "inconnu"],
  etat: [409, "l'état ne le permet pas"],
};

async function traiter({ env, requete, corps, entreprise, portee }: Appel): Promise<Response> {
  const i = await instanceDe(env, entreprise.id, entreprise.zone);
  const r = await i.appeler({
    portee, corps, methode: requete.method, chemin: new URL(requete.url).pathname,
    enveloppe: requete.headers.get(ENTETE_ENVELOPPE) ?? "", signature: requete.headers.get(ENTETE_SIGNATURE) ?? "",
  });
  if ("corps" in r) return reponse(JSON.parse(r.corps));
  if (r.refus === "pas_prete") return erreur("indisponible", 503);
  if (r.refus === "debit") return tropVite({ motif: r.motif });
  const [statut, message] = STATUTS[r.refus];
  return erreur(message, statut, { motif: r.motif });
}

export const APPELS: readonly Route[] = Object.entries(ROUTES_SIGNEES).map(([chemin, { portee, corpsMax }]) => ({ methode: "POST", chemin, portee, corpsMax, traiter }));
