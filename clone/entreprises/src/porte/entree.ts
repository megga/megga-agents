// La porte publique (plan 26.E, section 5) : tout ce qui vient d'Internet, hors administration.
//
// Un appel d'une entreprise passe, dans l'ordre : le chemin connu, l'appelant qui n'est pas en dépassement, le corps lu jusqu'à sa
// borne, la forme de la clé (avant tout calcul de son empreinte), le routage, le débit de l'entreprise, la taille du corps, l'état de
// l'entreprise, la portée. L'entreprise vient de la clé, jamais du corps. L'enveloppe signée est vérifiée ensuite, par l'instance.
//
// Un corps trop grand est refusé quelle que soit la clé ; la clé dit seulement à qui il se compte, comme pour tout autre appel : à
// l'entreprise, ou à l'appelant si rien ne la reconnaît.

import type { Env } from "../env";
import { administrer, estAdministration } from "./administration";
import { APPELS } from "./appels";
import { cleAppelant, CompteDesRefus, debitEntreprise, Depassements, type Motif } from "./debit";
import { clePresentee, erreur, introuvable, lireBorne, Refus, tropVite } from "./http";
import { type Entree, formeCle, type Portee, Routage, sha256 } from "./routage";

export interface Appel {
  env: Env;
  ctx: ExecutionContext;
  requete: Request;
  /** Les octets du corps, tels qu'ils sont arrivés : la signature les couvre. */
  corps: Uint8Array<ArrayBuffer>;
  /** L'entreprise de la clé, ouverte. */
  entreprise: Entree;
  portee: Portee;
}

export interface Route {
  methode: string;
  chemin: string;
  portee: Portee;
  /** Le plus grand corps qu'elle lit ; sans lui, celui de la porte. */
  corpsMax?: number;
  traiter(appel: Appel): Promise<Response>;
}

/** Les appels signés des entreprises (appels.ts). Les autres naissent avec leur sous-lot (E7). */
export const ROUTES: readonly Route[] = APPELS;

/** Ce que l'isolat garde d'une requête à l'autre. */
export class Memoire {
  readonly routage = new Routage();
  readonly depassements = new Depassements();
  readonly refus = new CompteDesRefus();
}
const DE_L_ISOLAT = new Memoire();

/** Sans l'un d'eux, une empreinte ou une clé se tirerait d'une valeur vide : la porte ne répond à rien. */
const SECRETS = ["CLE_ANNUAIRE_ENTREPRISES", "CLE_EMPREINTES_ENTREPRISES", "CLE_ZONE_ENTREPRISES_EUROPE"] as const;

export async function recevoir(
  env: Env,
  ctx: ExecutionContext,
  requete: Request,
  routes: readonly Route[] = ROUTES,
  memoire: Memoire = DE_L_ISOLAT,
  horloge: () => number = Date.now,
): Promise<Response> {
  if (SECRETS.some((s) => !env[s])) {
    console.log(JSON.stringify({ porte: "secrets-absents" }));
    return erreur("indisponible", 503);
  }
  const { pathname } = new URL(requete.url);
  try {
    if (estAdministration(pathname)) return await administrer(env, requete, horloge, (motif) => memoire.refus.noter(env, ctx, motif, horloge()));
    const route = routes.find((x) => x.chemin === pathname && x.methode === requete.method);
    return route ? await appeler(env, ctx, requete, route, memoire, horloge) : introuvable();
  } catch (e) {
    // Le nom de l'erreur seul : son message peut citer ce qu'elle portait.
    console.log(JSON.stringify({ porte: "panne", erreur: (e as Error)?.name ?? "inconnue" }));
    return erreur("indisponible", 503);
  }
}

async function appeler(env: Env, ctx: ExecutionContext, requete: Request, route: Route, memoire: Memoire, horloge: () => number): Promise<Response> {
  const appelant = await cleAppelant(env, requete);
  // Hors essai, Cloudflare donne toujours l'adresse d'une requête venue d'Internet.
  if (!appelant && env.MODE !== "essai") {
    console.log(JSON.stringify({ porte: "appel-sans-adresse" }));
    return erreur("requête refusée");
  }
  const noter = (motif: Motif) => memoire.refus.noter(env, ctx, motif, horloge());
  /** Un refus d'un appelant que rien n'a reconnu : il compte dans sa limite. */
  const refuser = async (motif: Motif, r: Response) => {
    noter(motif);
    if (appelant) await memoire.depassements.compter(env, appelant, horloge);
    return r;
  };
  const inconnue = () => erreur("clé refusée", 401);

  if (appelant && memoire.depassements.tient(appelant, horloge())) {
    noter("appelant_en_depassement");
    return tropVite();
  }
  const corps = await lireBorne(requete, route.corpsMax).catch((e: unknown) => {
    if (e instanceof Refus) return e;
    throw e;
  });
  const tropGrand = (r: Refus) => erreur(r.message, r.statut);
  const refuserCle = (motif: Motif) => (corps instanceof Refus ? refuser("corps_trop_grand", tropGrand(corps)) : refuser(motif, inconnue()));
  const cle = clePresentee(requete);
  if (!formeCle(cle)) return refuserCle("cle_forme");
  const trouvee = await memoire.routage.trouverCle(env, await sha256(cle), horloge);
  if (!trouvee) return refuserCle("cle_inconnue");
  // La clé est reconnue : tout ce qui suit compte sous son entreprise et sa portée, jamais sous l'appelant, que d'autres partagent peut-être.
  if (!(await debitEntreprise(env, trouvee.entreprise.id, trouvee.portee))) {
    noter("debit_entreprise");
    return tropVite();
  }
  if (corps instanceof Refus) {
    noter("corps_trop_grand");
    return tropGrand(corps);
  }
  // À l'essai ou coupée : la réponse d'une clé inconnue, quelle que soit la portée. La limite, elle, diffère : qui tient une vraie
  // clé peut voir qu'elle est reconnue, et c'est le prix pour ne pas fermer la porte aux voisins de son adresse.
  if (trouvee.entreprise.etat !== "ouvert") {
    noter("entreprise_fermee");
    return inconnue();
  }
  if (trouvee.portee !== route.portee) {
    noter("cle_hors_portee");
    return erreur("hors de la portée de cette clé", 403);
  }
  return route.traiter({ env, ctx, requete, corps, entreprise: trouvee.entreprise, portee: route.portee });
}
