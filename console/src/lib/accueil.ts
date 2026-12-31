import "server-only";
import type { Rythme } from "@/lib/offres";
import type { ChoixDepassement, Depassement } from "./depassement";
import { notFound } from "next/navigation";
import { cache } from "react";
import { Refus } from "@/lib/agents";
import { codeMailAttendu, sessionDe } from "@/lib/auth";
import { pret } from "@/lib/base";
import { exiger, peut, voitClient, type Acces } from "./admin/acces";
import type { FactureEntreprise } from "./admin/facturation";
import { ATTENTE_ACTIVER_MS, ATTENTE_CLES_MS, ATTENTE_ESSAI_MS, ATTENTE_MS, entetesClient, lireErreur, oublier, RefusChamps } from "./admin/atelier";
import type { Alerte, ClientAtelier, Corps, Jours, Version } from "./admin/atelier";

export { entetesClient };
import { DROIT_ESPACE, gardeMembrePage, origineAdmise } from "./admin/garde";
import { accesDe, adresseAProuver } from "./admin/membres";
import { TA } from "./admin/textes";
import type { EtatVu } from "@/components/console/accueil-cartes";
import { T } from "./textes";

// L'accueil des entreprises (lot E2) : la console parle à l'agent d'accueil de l'atelier (atelier/routes_accueil.py) au nom
// du client, jamais au nom de MEGGA. Le jeton de la console reste côté serveur ; l'en-tête X-Megga-Client fait de chaque
// appel celui de ce client : l'atelier n'y accepte que ce que le client peut faire lui-même (atelier/app.py, identite).

/** Le droit qui ouvre l'accueil d'un client : celui de préparer ses versions (un externe l'a toujours). */
export const DROIT_ACCUEIL = DROIT_ESPACE;

/** L'état noté par l'agent d'accueil (GET /atelier/clients/{id}/accueil). */
export type EtatAccueil = {
  notes: Record<string, string>;
  modele: string | null;
  prenom: string | null;
  version: number | null;
  presentation: string;
  /** L'identifiant ElevenLabs de la voix choisie, les outils choisis : lus côté serveur seulement (etatVu ne les garde pas). */
  voix?: string | null;
  voix_a_poser?: boolean;
  outils?: string[];
  /** Les noms de ce que l'accueil a choisi (le modèle, la voix, les outils), tels que le client les a vus ; absent d'un atelier ancien. */
  noms?: { modele: string | null; voix: string | null; outils: string[] };
};

function racine(): string {
  const url = process.env.ATELIER_URL;
  if (!url) throw new RefusChamps(503, TA.moteurNonBranche);
  return url.replace(/\/+$/, "") + "/atelier";
}

/** L'adresse de l'agent d'accueil d'un client, pour CopilotKit (AG-UI). */
export function urlAccueil(client: string): string {
  return `${racine()}/clients/${encodeURIComponent(client)}/accueil`;
}

/**
 * Un appel à l'atelier au nom du client, borné comme ceux de l'admin ; un refus de l'atelier garde sa phrase. Une panne
 * (atelier injoignable ou muet) est dite simplement au client ; le journal du serveur garde la vraie cause.
 */
async function appel<T>(client: string, chemin: string, methode: "GET" | "POST" | "PUT" | "DELETE", corps?: unknown, attente = ATTENTE_MS): Promise<T> {
  const arret = new AbortController();
  const minuterie = setTimeout(() => arret.abort(), attente);
  try {
    const r = await fetch(`${racine()}/clients/${encodeURIComponent(client)}${chemin}`, {
      method: methode,
      headers: { ...entetesClient(client), ...(corps === undefined ? {} : { "content-type": "application/json" }) },
      body: corps === undefined ? undefined : JSON.stringify(corps),
      signal: arret.signal,
      cache: "no-store",
    });
    if (!r.ok) {
      const lu: unknown = await r.json().catch(() => null);
      // Au nom du client, un 403 est un refus de ses droits de client (« sa mise en service passe par MEGGA ») : il dit sa
      // raison. Seul un 401 (le jeton de la console refusé) est une panne du branchement (lireErreur en fait un 502).
      const raison = lu && typeof lu === "object" ? (lu as { erreur?: unknown }).erreur : null;
      if (r.status === 403 && typeof raison === "string" && raison) throw new RefusChamps(403, raison);
      const refus = lireErreur(r.status, lu);
      // Une panne de MEGGA (porte, base, modèle) reste technique : le client lit une phrase simple, le journal du serveur
      // garde la vraie. Un refus (400, 403, 404, 409) dit ce qui ne va pas : il passe tel quel.
      if (refus.statut >= 500) {
        console.error("accueil : refus de l'atelier", refus.statut, refus.message.slice(0, 200));
        throw new RefusChamps(refus.statut, T.serviceIndisponible);
      }
      throw refus;
    }
    const lu: unknown = await r.json().catch(() => null);
    if (!lu || typeof lu !== "object") {
      console.error("accueil : réponse illisible de l'atelier");
      throw new RefusChamps(502, T.serviceIndisponible);
    }
    return lu as T;
  } catch (e) {
    if (e instanceof RefusChamps) throw e;
    console.error("accueil :", arret.signal.aborted ? "pas de réponse à temps" : "atelier injoignable");
    throw new RefusChamps(arret.signal.aborted ? 504 : 502, T.serviceIndisponible);
  } finally {
    clearTimeout(minuterie);
  }
}

/** Un extrait de voix (audio/mpeg), lu au nom du client ; une panne de MEGGA reste une phrase simple. */
async function extrait(client: string, voix: string): Promise<ArrayBuffer> {
  const arret = new AbortController();
  const minuterie = setTimeout(() => arret.abort(), ATTENTE_ESSAI_MS);
  try {
    const r = await fetch(`${racine()}/clients/${encodeURIComponent(client)}/voix/${encodeURIComponent(voix)}/extrait`, {
      method: "POST",
      headers: entetesClient(client),
      signal: arret.signal,
      cache: "no-store",
    });
    if (!r.ok) {
      const refus = lireErreur(r.status, await r.json().catch(() => null));
      if (refus.statut >= 500) throw new RefusChamps(refus.statut, T.extraitIndisponible);
      throw refus;
    }
    if (!(r.headers.get("content-type") ?? "").startsWith("audio/")) throw new RefusChamps(502, T.extraitIndisponible);
    return await r.arrayBuffer();
  } catch (e) {
    if (e instanceof RefusChamps) throw e;
    console.error("accueil : extrait", arret.signal.aborted ? "pas de réponse à temps" : "atelier injoignable");
    throw new RefusChamps(arret.signal.aborted ? 504 : 502, T.extraitIndisponible);
  } finally {
    clearTimeout(minuterie);
  }
}

export const accueil = {
  client: (client: string, attente?: number) => appel<ClientAtelier & { config: Corps | null }>(client, "", "GET", undefined, attente),
  etat: (client: string) => appel<EtatAccueil>(client, "/accueil", "GET"),
  essai: (client: string, version: number, message: string, conversation: string) =>
    appel<{ reponse: string }>(client, `/versions/${version}/essai`, "POST", { message, conversation }, ATTENTE_ESSAI_MS),
  extrait,
  outils: (client: string) => appel<{ outils: { id: string; titre: string; description: string; branche: boolean }[] }>(client, "/outils", "GET"),
  debrancherOutil: (client: string, outil: string) => appel<unknown>(client, `/outils/${encodeURIComponent(outil)}/compte`, "DELETE", undefined, ATTENTE_ACTIVER_MS),
  lienOutil: (client: string, outil: string, retour: string | null) =>
    appel<{ lien: string }>(client, `/outils/${encodeURIComponent(outil)}/lien`, "POST", retour ? { retour } : {}),
  // pilotage : hors Cloudflare, un ordre signé part à l'installation, qui l'applique à son prochain relevé.
  activer: (client: string, version: number) =>
    appel<{ version_en_service: number; pilotage?: { ordre?: unknown; installation?: unknown } }>(client, `/versions/${version}/activer`, "POST", {},
      ATTENTE_ACTIVER_MS),
  // L'espace du client (lot E4.1) : au nom du client, l'atelier ne rend jamais les coûts (réservés à MEGGA). installation :
  // hors Cloudflare, l'état de son dernier relevé.
  suivi: (client: string, jours: Jours) => appel<{ activite?: unknown; installation?: unknown }>(client, `/suivi?jours=${jours}`, "GET"),
  alertes: (client: string, jours: Jours) => appel<{ periode_jours: number; alertes: Alerte[] }>(client, `/alertes?jours=${jours}`, "GET"),
  versions: (client: string) => appel<{ versions: Version[] }>(client, "/versions", "GET"),
  version: (client: string, n: number) => appel<Version>(client, `/versions/${n}`, "GET"),
  // Les réglages (lot E4.2) : corriger ce que l'agent d'accueil a noté, puis préparer le brouillon depuis les notes.
  regler: (client: string, corps: { sujet: string; texte: string } | { prenom: string }) =>
    appel<EtatAccueil>(client, "/accueil/reglages", "PUT", corps),
  preparer: (client: string) =>
    appel<{ version: number; manques?: string[]; a_brancher?: string[]; mise_en_service?: string }>(client, "/accueil/preparer", "POST", {}),
  // L'abonnement (lot E4.3) : sans revenu, coût ni marge ; le paiement et le portail chez Stripe, pour le client seul.
  abonnement: (client: string) => appel<Abonnement>(client, "/abonnement", "GET"),
  /** Le paiement à l'usage ou l'arrêt, une fois ses conversations épuisées (atelier/depassement.py). */
  choisirDepassement: (client: string, corps: { choix: ChoixDepassement; plafond?: number | null }) => appel<{ choix: ChoixDepassement }>(client, "/depassement", "PUT", corps),
  /** Les forfaits qu'il peut demander, et sa demande : lus avec offresLues (lib/offres.ts). */
  offres: (client: string) => appel<unknown>(client, "/offres", "GET"),
  /** Demander, ou retirer : l'équipe MEGGA le lit aussitôt, sa liste des abonnements gardée en mémoire (admin/atelier.ts) est oubliée. */
  demanderForfait: (client: string, corps: { forfait: string; rythme: Rythme }) => appel<unknown>(client, "/demande-forfait", "PUT", corps).finally(oublier),
  retirerDemandeForfait: (client: string) => appel<unknown>(client, "/demande-forfait", "DELETE").finally(oublier),
  /** Ses factures, lues chez Stripe : jamais un brouillon ni une facture à zéro (25.12.2026). */
  factures: (client: string) => appel<{ client: string; factures: FactureEntreprise[] }>(client, "/factures", "GET"),
  lienStripe: (client: string, quoi: "lien" | "portail", retour: string | null) =>
    appel<{ url?: unknown }>(client, `/stripe/${quoi}`, "POST", retour ? { retour } : {}),
  // Le parrainage (docs/parrainage.md) : son code et ses nombres, un nouveau code, le code de l'entreprise qui l'a
  // recommandé ; au client seul, comme l'abonnement. Chacune rend la vue du client, lue avec vueAtelier (lib/parrainage.ts).
  parrainage: (client: string) => appel<unknown>(client, "/parrainage", "GET"),
  nouveauCodeParrainage: (client: string) => appel<unknown>(client, "/parrainage/code", "POST", {}),
  saisirParrain: (client: string, code: string) => appel<unknown>(client, "/parrain", "PUT", { code }),
  // Les clés d'API de ses logiciels (atelier/routes_cles.py) : au nom du client, l'atelier en borne le nombre et le débit.
  // Chacune réveille l'agent s'il dormait (ATTENTE_CLES_MS).
  cles: (client: string) => appel<{ cles?: unknown }>(client, "/cles", "GET", undefined, ATTENTE_CLES_MS),
  creerCle: (client: string, logiciel: string) => appel<{ cle: string }>(client, "/cles", "POST", { logiciel }, ATTENTE_CLES_MS),
  retirerCle: (client: string, cle: string) =>
    appel<{ retiree?: unknown }>(client, `/cles/${encodeURIComponent(cle)}`, "DELETE", undefined, ATTENTE_CLES_MS),
  // Les conversations (lot E4.2) : l'atelier ne les rend qu'au client ; la console n'ouvre l'écran qu'à ses comptes.
  conversations: (client: string) =>
    appel<{ conversations: { personne: string; messages: number; derniere: number | null }[] }>(client, `/conversations?limite=${LIMITE_CONVERSATIONS}`, "GET"),
  echanges: (client: string, personne: string) =>
    appel<{ personne: string; messages: { quand: number | null; sens: string; genre: string; texte: string }[] }>(client,
      `/conversations/${encodeURIComponent(personne)}?limite=100`, "GET"),
};

/** Les conversations lues au plus (la liste) ; au-delà, l'écran dit qu'il montre les plus récentes. */
export const LIMITE_CONVERSATIONS = 100;

/** L'abonnement tel que le client le voit (GET /atelier/clients/{id}/abonnement). */
export type Abonnement = {
  forfait: string | null;
  rythme: string;
  statut: string;
  prix_du_mois: number | null;
  devise: string;
  enveloppe: number;
  consommees: number | null;
  /** Les conversations des recharges du mois, déjà comptées dans l'enveloppe ; absent d'un atelier d'avant le 25.12.2026, comme les trois autres. */
  recharges_conversations?: number;
  /** encaissement : par carte ou sur facture ; fin_prevue : la fin d'un abonnement résilié pour la fin de sa période (secondes). */
  stripe: { relie: boolean; encaissement?: "carte" | "facture" | null; fin_prevue?: number | null };
  /** Le premier jour du retard de paiement (secondes). */
  retard_depuis?: number | null;
  /** Absent d'un atelier d'avant le 28.12.2026. */
  depassement?: Depassement | null;
  /** Payer par carte : un forfait, aucun abonnement chez Stripe, en essai ou résilié (l'atelier en décide). */
  peut_payer: boolean;
  /** Gérer son paiement chez Stripe : un abonnement chez Stripe, ou résilié après en avoir eu un. */
  peut_gerer: boolean;
};

/**
 * Ce que le navigateur reçoit de l'état d'accueil : les notes, le modèle, le prénom, la version. Jamais l'identifiant de la
 * voix (ElevenLabs), ni les outils de l'offre, ni la présentation : la page n'en a pas besoin.
 */
export function etatVu(e: EtatAccueil): EtatVu {
  return { notes: e.notes, modele: e.modele, prenom: e.prenom, version: e.version };
}

/** La fiche du client, lue une fois par rendu : la mise en page de l'espace et sa page la demandent chacune (cache de React). */
export const ficheDuRendu = cache((client: string) => accueil.client(client));

/**
 * La règle de l'espace d'un client (lot E4.1), pour ses écrans comme pour ses routes : voir ce client (clients.voir, comme sa
 * fiche dans l'admin, qui en montre les mêmes données) et préparer ses versions (DROIT_ACCUEIL). Une route garde le second
 * (garde), puis exige le premier ici : 403, comme garde.
 */
export function exigerEspace(a: Acces): void {
  exiger(a, "clients.voir");
}

/** Un geste au client seul, jamais à l'équipe de MEGGA : la règle de l'espace, et un compte du client. */
export function exigerClientSeul(a: Acces): void {
  exigerEspace(a);
  if (!a.externe) throw new Refus(403, TA.sansDroit);
}

export { arriveeDuClient, espaceDArrivee, espacesDuClient } from "./admin/garde"; // l'arrivée d'un client, décidée avec la garde des pages de l'admin

/** Un écran de l'espace : sa mise en page et chacune de ses pages ; sinon 404. */
export async function gardeEspace(client: string): Promise<Acces> {
  const a = await gardeMembrePage("clients.voir", client);
  if (!peut(a, DROIT_ACCUEIL)) notFound();
  return a;
}

/**
 * Qui peut parler à l'accueil d'un client : un membre en cours, qui voit ce client (périmètre et clients.voir) et peut
 * préparer ses versions, la règle de l'espace. Hors GET,
 * la requête vient de la console (même règle que l'admin). Pour la route de CopilotKit, dont le corps doit rester intact.
 */
export async function accesAccueil(requete: Request, client: string): Promise<Acces> {
  const s = await sessionDe(requete);
  if (!s) throw new Refus(401, TA.connectezVous);
  // Entré par son mot de passe seul, un membre n'agit qu'après le code reçu par e-mail (comme la garde de l'admin).
  if (codeMailAttendu(s)) throw new Refus(401, TA.codeMailAttendu);
  const b = await pret();
  if (await adresseAProuver(b, s.user.id)) throw new Refus(401, TA.codeMailAttendu);
  const a = await accesDe(b, s.user);
  if (!a || !voitClient(a, client) || !peut(a, DROIT_ACCUEIL) || !peut(a, "clients.voir")) throw new Refus(404, TA.introuvable);
  if (requete.method !== "GET" && requete.method !== "HEAD" && !origineAdmise(requete)) throw new Refus(403, TA.origineRefusee);
  return a;
}
