import "server-only";
import { facteursDe, sessionDe } from "./auth";
import { pret } from "./base";
import { cloneDe, type Lien } from "./clone";
import { ENTETE_COMPTE } from "./clone-premiers-pas";
import { type Facteurs, forteLe } from "./preuve";

type Titulaire = { utilisateur: string; lien: Lien; forte?: number; courriel?: number };

/**
 * Le titulaire d'une requête de l'espace du clone : une session et un clone (la double authentification est facultative).
 * Sinon null (la route répond 401, sans rien dire de plus) ; null aussi quand l'écran dit un autre compte que la session
 * (l'en-tête ENTETE_COMPTE, que portent les gestes du logiciel : components/clone/compte-onglet.ts). `forte` : l'heure de la
 * dernière authentification forte de cette session (clé d'accès, code de l'application, jamais un code de secours), si elle
 * a moins de 12 heures ; la porte en a besoin au plancher (auCloneFort). `courriel` : l'heure du dernier code reçu par courriel et donné dans cette session (courrielLe,
 * api/clone/preuve), bornée de même.
 */
export async function titulaireDe(requete: Request): Promise<Titulaire | null> {
  const s = await sessionDe(requete);
  if (!s) return null;
  const compte = requete.headers.get(ENTETE_COMPTE);
  if (compte !== null && compte !== s.user.id) return null;
  const lien = await cloneDe(await pret(), s.user.id);
  const marques = s.session as { forteLe?: unknown; courrielLe?: unknown };
  const forte = forteLe(marques.forteLe);
  const courriel = forteLe(marques.courrielLe);
  return lien ? { utilisateur: s.user.id, lien, ...(forte === undefined ? {} : { forte }), ...(courriel === undefined ? {} : { courriel }) } : null;
}

/** Ce que le titulaire peut donner comme preuve, lu à l'instant (une clé posée ou retirée dans un autre onglet compte). */
export async function facteursDuTitulaire(t: Titulaire): Promise<Facteurs> {
  return facteursDe(await pret(), t.utilisateur);
}

/**
 * La preuve que la console dit à la porte au plancher (auCloneFort, un engagement à valider). Un compte qui a une clé
 * d'accès ou l'application prouve par elle (forte) : jamais un code de secours ni un code par courriel. Un compte qui n'a ni
 * l'une ni l'autre prouve par le code reçu à son courriel (courriel ; décision de Julien du 29.11.2026, Q6 de l'audit) : sa
 * marque à part, jamais preuveLe (qu'un code de secours ou l'inscription posent aussi), et jamais une ancienne forte (la clé
 * ou l'application retirée depuis). La porte exige moins de 10 minutes.
 */
export async function preuvePlancher(t: Titulaire): Promise<number | undefined> {
  const f = await facteursDuTitulaire(t);
  return f.cle || f.code ? t.forte : t.courriel;
}

/**
 * Le titulaire, seulement pour le compte que l'écran dit (l'en-tête ENTETE_COMPTE de l'onboarding) : un onglet ouvert pour un
 * autre compte n'agit jamais sur celui de la session. Sans l'en-tête : comme titulaireDe, ou null si `exige`.
 */
export async function titulaireDuCompte(requete: Request, exige = false): Promise<Awaited<ReturnType<typeof titulaireDe>>> {
  if (exige && requete.headers.get(ENTETE_COMPTE) === null) return null;
  return titulaireDe(requete);
}
