import "server-only";
import { facteursDe, sessionDe } from "./auth";
import { pret } from "./base";
import { cloneDe, type Lien } from "./clone";
import { ENTETE_COMPTE } from "./clone-premiers-pas";
import { forteLe } from "./preuve";

type Titulaire = { utilisateur: string; lien: Lien; forte?: number; preuve?: number };

/**
 * Le titulaire d'une requête de l'espace du clone : une session et un clone (la double authentification est facultative).
 * Sinon null (la route répond 401, sans rien dire de plus). `forte` : l'heure de la dernière authentification forte de cette
 * session (clé d'accès, code de l'application, jamais un code de secours), si elle a moins de 12 heures ; la porte en a besoin
 * au plancher (auCloneFort). `preuve` : l'heure de sa dernière preuve d'identité (preuveLe), bornée de même.
 */
export async function titulaireDe(requete: Request): Promise<Titulaire | null> {
  const s = await sessionDe(requete);
  if (!s) return null;
  const lien = await cloneDe(await pret(), s.user.id);
  const marques = s.session as { forteLe?: unknown; preuveLe?: unknown };
  const forte = forteLe(marques.forteLe);
  const preuve = forteLe(marques.preuveLe);
  return lien ? { utilisateur: s.user.id, lien, ...(forte === undefined ? {} : { forte }), ...(preuve === undefined ? {} : { preuve }) } : null;
}

/**
 * La preuve que la console dit à la porte au plancher (auCloneFort, un engagement à valider) : l'authentification forte de la
 * session (clé d'accès, code de l'application). Un compte sans clé ni application n'en a pas : sa preuve est le code reçu à
 * son courriel (preuveLe, api/clone/preuve ; décision de Julien du 29.11.2026, Q6 de l'audit). Un compte qui a une clé ou
 * l'application prouve toujours par elle : un code de secours ou par courriel n'y vaut jamais. La porte exige moins de 10
 * minutes.
 */
export async function preuvePlancher(t: Titulaire): Promise<number | undefined> {
  if (t.forte !== undefined || t.preuve === undefined) return t.forte;
  const f = await facteursDe(await pret(), t.utilisateur);
  return f.cle || f.code ? undefined : t.preuve;
}

/**
 * Le titulaire, seulement pour le compte que l'écran dit (l'en-tête ENTETE_COMPTE de l'onboarding) : un onglet ouvert pour un
 * autre compte n'agit jamais sur celui de la session. Sans l'en-tête : comme titulaireDe, ou null si `exige`.
 */
export async function titulaireDuCompte(requete: Request, exige = false): Promise<Awaited<ReturnType<typeof titulaireDe>>> {
  const compte = requete.headers.get(ENTETE_COMPTE);
  if (exige && compte === null) return null;
  const t = await titulaireDe(requete);
  return t && (compte === null || compte === t.utilisateur) ? t : null;
}
