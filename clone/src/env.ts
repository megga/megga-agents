import type { PasserelleRpc } from "../commun/modele";
import type { RelaisRpc } from "../commun/relais";
import type { Titulaire } from "./titulaire/instance";

export interface Env {
  TITULAIRES: DurableObjectNamespace<Titulaire>;
  ANNUAIRE: D1Database;
  /** La passerelle des modèles : un autre Worker, joint par une liaison de service ; il a seul les clés. */
  PASSERELLE: PasserelleRpc;
  /** Le relais des connecteurs : un autre Worker, seule sortie vers les services des titulaires ; il a seul les clés. */
  RELAIS: RelaisRpc;
  /** Le débit, compté par Cloudflare avant tout réveil d'une instance (src/porte/debit.ts). */
  DEBIT_ADRESSE: RateLimit;
  DEBIT_TITULAIRE: RateLimit;
  DEBIT_PHOTOS: RateLimit;
  /** Les naissances demandées par la console (src/porte/naissances.ts) : toutes ensemble, puis par adresse du visiteur. */
  DEBIT_NAISSANCES: RateLimit;
  DEBIT_NAISSANCES_ADRESSE: RateLimit;
  ZONES_OUVERTES: string;
  PLACES_GRATUITES: string;
  MODE: string;
  /** L'envoi des courriels (Cloudflare Email Service) : ceux du parrainage. Absent (les essais), rien ne part. */
  COURRIEL?: SendEmail;
  /** L'expéditeur des courriels, sur notifications.megga.ai. */
  COURRIEL_DE?: string;
  /**
   * L'adresse interne de MEGGA où partent les alertes des mesures de nuit (plan 29, lot S9, src/titulaire/mesures.ts) : une
   * application au-delà du seuil d'échecs techniques dans une zone ; et l'alerte de service (src/porte/alerte-service.ts).
   * Absente, la ligne de journal « alerte » seule.
   */
  ALERTES_A?: string;
  /** L'expéditeur des courriels de l'abonnement (lot 3 de l'audit, décision G) : compte@notifications.megga.ai, nom « MEGGA ». */
  COURRIEL_COMPTE_DE?: string;
  /**
   * Le paiement du clone (lot 3 de l'audit) : « coupe » (par défaut : la naissance en gratuit d'avant, aucun appel à Stripe),
   * « test » (la clé de test de Stripe) ou « reel » (la clé réelle, seulement avec l'accord de Julien). La clé doit être du même
   * mode, sinon le paiement reste coupé.
   */
  PAIEMENT?: string;
  /**
   * La veille des comptes sans abonnement, jamais abonnés compris (src/porte/veille.ts) : « fermee » (par défaut : le passage du
   * jour ne fait rien), « a-vide » (il compte ce qu'il ferait, sans rien écrire) ou « ouverte ». Seul le paiement réel est concerné.
   */
  VEILLE?: string;
  /**
   * L'avis des onze mois avant l'effacement (src/porte/effacement.ts) : « fermee » (par défaut), « a-vide » (le passage du jour
   * liste ce qu'il ferait, sans rien écrire ni envoyer) ou « ouverte ». Il n'efface jamais rien : il prévient.
   */
  AVIS_EFFACEMENT?: string;
  /**
   * L'effacement à douze mois sans retour (src/porte/effacement-douze.ts) : « fermee » (par défaut), « a-vide » (le passage du
   * jour compte ce qu'il effacerait, sans rien écrire) ou « ouverte ». Jamais ouvert par une session de la boucle, ni avant la
   * fermeture des comptes effacés dans la console (sa variable FERMETURE_EFFACES).
   */
  EFFACEMENT?: string;
  /** En « test » : les seuls titulaires qui passent par le paiement de test (identifiants opaques, séparés par des virgules). */
  PAIEMENT_TEST_TITULAIRES?: string;
  /** L'adresse de l'espace client, où Stripe ramène le titulaire (https://app.megga.ai). */
  ADRESSE_CONSOLE?: string;
  /** Composio (lot C4.6c) : « ferme » (par défaut), « essai » (les seuls titulaires de COMPOSIO_TITULAIRES) ou « ouvert ». */
  COMPOSIO?: string;
  COMPOSIO_TITULAIRES?: string;
  /**
   * Les applications à clé d'API (sous-lot 26.4) : « ferme » (par défaut), « essai » (les seuls titulaires de
   * APPLICATIONS_CLE_TITULAIRES) ou « ouvert ».
   */
  APPLICATIONS_CLE?: string;
  APPLICATIONS_CLE_TITULAIRES?: string;
  /**
   * Les applications fermées à tous les titulaires (sous-lot 26.0b) : des ids séparés par des virgules, en minuscules. Un id
   * ferme l'application chez le fournisseur de connexions (« c-<id> ») et à clé (« k-<id> ») ; vide, rien n'est fermé.
   */
  APPLICATIONS_FERMEES?: string;
  /**
   * Les applications en essai (sous-lot S6 du plan 29) : même format qu'APPLICATIONS_FERMEES. Ouvertes aux seuls titulaires
   * d'essai de leur voie (COMPOSIO_TITULAIRES pour « c-<id> », APPLICATIONS_CLE_TITULAIRES pour « k-<id> »), fermées aux
   * autres ; un id aussi dans APPLICATIONS_FERMEES est fermé à tous. Vide, rien n'est en essai.
   */
  APPLICATIONS_EN_ESSAI?: string;
  /**
   * Le retour d'une instance à un instant donné (plan F2, src/porte/restauration.ts) : « fermee » (par défaut) ou « essai »
   * (les seuls titulaires de RESTAURATION_TITULAIRES, identifiants opaques séparés par des virgules). Pas de mode ouvert.
   */
  RESTAURATION?: string;
  RESTAURATION_TITULAIRES?: string;
  /** Le choix de la voix d'un agent (src/titulaire/agents.ts) : « fermee » (par défaut) ou « ouverte ». */
  VOIX_AGENTS?: string;
  // Secrets.
  CLE_SESSION: string;
  /**
   * « 1 » : au plancher, un engagement ne se valide qu'après une preuve récente, que la session dit (docs/clone-agent/05) :
   * une authentification forte, ou le code reçu par e-mail d'un compte sans clé ni application (Q6 de l'audit).
   */
  PLANCHER_PREUVE?: string;
  /** « 1 » : la coupure générale (docs/clone-agent/22) ; chaque clone s'arrête comme coupé par MEGGA, les droits restent. */
  COUPURE_GENERALE?: string;
  /** Le contact du programme de signalement des failles (mailto: ou https:), pour security.txt (docs/clone-agent/22). */
  SECURITE_CONTACT?: string;
  /** La page publique de la politique de signalement, si elle existe. */
  SECURITE_POLITIQUE?: string;
  CLE_ANNUAIRE: string;
  CLE_ZONE_EUROPE: string;
  CLE_ZONE_ETATS_UNIS?: string;
  STRIPE_SIGNATURE: string;
  /** La clé restreinte de Stripe, réduite aux gestes du clone (décision B du lot 3) : rk_test_… en essai, rk_live_… en réel. */
  STRIPE_CLE?: string;
  /** Pour les essais seulement : le faux Stripe (test/faux-stripe.js). En ligne, absent : la porte parle à api.stripe.com. */
  STRIPE_API?: Fetcher;
  /**
   * La clé du service de transcription en direct, pour la dictée de l'onboarding (POST /dictee/jeton, src/porte/dictee.ts) :
   * la porte la garde et ne donne au navigateur qu'un jeton à usage unique. Absente, la dictée répond 503, rien n'est réservé.
   */
  DICTEE_CLE?: string;
  /** Pour les essais seulement : le faux service de transcription (test/faux-dictee.js). En ligne, absent. */
  DICTEE_API?: Fetcher;
  CLE_ADMIN: string;
  /** Le jeton de la console (app.megga.ai), seule à faire naître un titulaire et à lui ouvrir une session. */
  CLE_CONSOLE?: string;
  /**
   * La clé de la porte des agents d'entreprise (docs/pont-agent-clone.md) : elle n'ouvre que les routes /pont/, pour déposer
   * une question et relever une réponse validée. 32 signes au moins ; absente, le pont est fermé (401, comme sans session).
   */
  CLE_PONT?: string;
}
