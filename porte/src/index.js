// La porte des agents MEGGA : le seul point public des zones Europe et États-Unis.
//
//   GET  /meta                     l'abonnement du webhook de l'app Meta « Alix MEGGA »
//   POST /meta                     un webhook : signature vérifiée, puis transmis tel quel
//                                  au conteneur de chaque client concerné
//   POST /api/:client/messages     un logiciel parle à l'agent d'un client (clé du logiciel, vérifiée
//                                  par le conteneur) : transmis tel quel ; la réponse, toujours en JSON,
//                                  n'est gardée nulle part (no-store, nosniff).
//                                  Adresse publique : https://api.megga.ai (API_HOTE), qui ne sert que
//                                  cette route ; workers.dev la sert aussi, en secours
//   POST /site/:client/(bien|demande|acces|notes|recherche)
//                                  le site d'un client (lot 7.4) : un bien entré en ligne, une demande d'information
//                                  d'une fiche, un avis sur ses accès nominatifs (une entrée, la fin d'un accès, des
//                                  mots de passe refusés), le rappel d'une note posé, changé ou retiré, une recherche de
//                                  client enregistrée (pour ces deux-là, l'alarme de l'objet avancée ensuite, comme après
//                                  /whatsapp) ; transmis tel quel, la clé du site (SITE_CLE) vérifiée par le conteneur
//   GET  /site/:client/journal[?jours=]
//                                  le journal des conversations, pour la page « Alix » de la gestion du site
//                                  (16.11.2026) ; même clé, vérifiée par le conteneur ; la réponse n'est gardée nulle part.
//                                  En-tête X-Gestion-Compte (v3) : le compte signé d'un gestionnaire, transmis au conteneur,
//                                  qui le vérifie et l'exige quand le réglage du client le demande (gestion.journal_signe)
//   GET  /site/:client/fiche-pdf?slug=&version=marque|anonyme&langue=fr|en, en-tête X-Gestion-Compte facultatif
//                                  la fiche PDF d'une annonce, pour le bouton « Télécharger le PDF » de la gestion du site
//                                  (10.12.2026) ; même clé ; paramètres vérifiés ici, PDF rendu tel quel en pièce jointe,
//                                  jamais gardé (no-store) ; 504 au-delà de 3 minutes de composition
//   POST /site/:client/fiche-pdf?carte=1, corps {slug, version, langue, fiche}, en-tête X-Gestion-Compte facultatif
//                                  la carte des pages d'un brouillon de fiche, pour l'éditeur de la gestion (17.12.2026) :
//                                  {pages, hauteur_utile, carte, photos}, rien d'écrit ; même clé, même délai ; corps de
//                                  256 Kio au plus, jamais gardé (no-store)
//   GET  /site/:client/conversation[?avant=], POST /site/:client/conversation {texte}, en-tête X-Gestion-Compte
//                                  le panneau d'Alix de la gestion du site (18.12.2026) : le fil du compte, 30 messages par
//                                  page, et un tour d'Alix ; même clé ; le compte signé par la gestion
//                                  (v3:<compte>:<exp>:<signature>, v2 pendant la transition), sa forme vérifiée ici, sa
//                                  signature par le conteneur, qui le relie à sa personne ; les paramètres de l'adresse
//                                  repartent au conteneur vérifiés et réencodés, la signature v3 les couvre ; rien n'est gardé ni journalisé ici (no-store) ; 32 Kio au plus ;
//                                  504 au-delà de 90 s (Alix endormie met 20 à 60 s à se réveiller)
//   POST /site/:client/conversation/trace {texte}, GET /site/:client/rappels, en-tête X-Gestion-Compte
//                                  le panneau d'Alix, lot 3 (18.12.2026) : la trace d'une action ajoutée au fil du compte, et
//                                  ses rappels ; même clé, même compte signé, même relais ; 504 au-delà de 90 s
//   GET  /site/:client/conversation/tour?tour=, GET /site/:client/conversation/piece?tour=&n=,
//   POST /site/:client/conversation/arreter {tour}, GET|POST /site/:client/envoi {geste, quand?}, en-tête X-Gestion-Compte
//                                  le panneau d'Alix, lot 4 (19.12.2026) : un tour en tâche de fond relu (étapes, puis la
//                                  réponse), une de ses pièces (les octets tels quels, nosniff), son arrêt, et l'envoi préparé
//                                  (le lire, l'envoyer ou l'annuler) ; tour (32 hexadécimaux) et n vérifiés ici, rien d'autre
//                                  de l'adresse ne passe ; même clé, même compte signé, même relais ; 504 au-delà de 90 s
//   POST /site/:client/match, en-tête X-Gestion-Compte
//                                  un bien envoyé au client depuis Match (24.12.2026) : même clé, même compte signé, même relais
//   GET  /site/:client/appels, en-tête X-Gestion-Compte
//                                  le panneau d'Alix, lot 5 (19.12.2026) : les visiteurs WhatsApp mis en relation qui
//                                  attendent un appel ; comme …/rappels, rien de l'adresse ne passe
//   POST /site/:client/dictee, POST /site/:client/dictee/propre
//                                  la dictée en direct des notes de la gestion du site (14.12.2026) : le jeton d'une session
//                                  de transcription, puis le texte dicté remis au propre ; même clé, vérifiée par le
//                                  conteneur ; en-tête X-Gestion-Compte facultatif (une adresse), pour le débit par compte ;
//                                  transmis tel quel, la réponse jamais gardée (no-store) ; 64 Kio au plus
//   POST /vocal/:client             un vocal que l'agent dit de lui-même à un gestionnaire, à la demande de l'équipe
//                                  (ancienne route /vocal d'Alix FSP) ; transmis tel quel, la clé (VOCAL_CLE) vérifiée par le conteneur
//   GET|POST /admin/clients/:id/cles, DELETE /admin/clients/:id/cles/:cle
//                                  les clés des logiciels, gardées en empreinte par le conteneur (jeton ADMIN_TOKEN)
//   PUT  /admin/clients/:id/secrets les secrets d'un client (jeton ADMIN_TOKEN), écriture seule
//   PUT  /admin/clients/:id/config  la configuration mise en service par l'atelier : annuaire,
//                                  puis redémarrage du conteneur du client (jeton ADMIN_TOKEN)
//   GET  /admin/clients[?id=]      les clients de l'annuaire et l'état de leur conteneur
//   GET  /admin/releves[?jours=&apres=]
//                                  le relevé chiffré des clients, jour par jour (92 jours au plus), par pages de 50,
//                                  lu dans l'annuaire seul (jeton ADMIN_TOKEN) ; chaque objet l'y range à son alarme ;
//                                  avec le dernier relevé de l'atelier (sa révision), rangé au déclencheur
//   GET  /admin/journal[?depuis=&jusqua=&clients=&perimetre=&membre=&genres=&resultats=&limite=&bornes=]
//                                  le journal central du moteur (src/journal.js) : gestes sur la base des cellules et envois
//                                  refusés par Meta, lus dans l'annuaire seul (jeton ADMIN_TOKEN), 90 jours gardés
//   POST /admin/clients/:id/enveloppe {vide} ses conversations du mois épuisées : l'agent se tait pour les visiteurs
//   GET  /admin/clients/:id/suivi[/conversations[/:personne]|/alertes]
//                                  le suivi d'un client, lu dans son conteneur (jeton ADMIN_TOKEN)
//   POST /admin/clients/:id/oublier          {personne} sa conversation repart à neuf, le fil reste (jeton ADMIN_TOKEN)
//   GET  /admin/clients/:id/rappels?personne= ses rappels en attente ; POST …/rappels/annuler {personne, id}
//   POST /admin/courriel           {a, donnees, theme?} un e-mail de l'atelier rendu par le gabarit (src/alertes.js), ou
//                                  {a, sujet, texte} en texte seul ; par Cloudflare Email Service
//                                  (liaison COURRIEL, expéditeur COURRIEL_DE ; jeton ADMIN_TOKEN)
//   PUT  /admin/atelier/secrets    les secrets de l'atelier (jeton ADMIN_TOKEN), écriture seule ; jamais une adresse de base
//   PUT  /admin/atelier/relais {a} l'adresse où l'atelier relaie les alertes de sa base (src/alertes.js), écriture seule ;
//                                  une adresse vide la retire ; POST /admin/atelier/relais/essai envoie un e-mail d'essai
//   GET  /admin/clients/:id/base   l'état de la base d'une cellule : gel, recopie de l'option B (sans secret), versions ;
//                                  sur chaque geste de la base, X-Megga-Qui (facultatif) : l'identifiant du membre qui agit,
//                                  noté au journal central
//   POST /admin/clients/:id/base/geler {raison}
//                                  le gel (docs/base-cloudflare/README.md, 5.6) puis l'arrêt doux : aucun service normal,
//                                  webhooks gardés, autres routes en 503 ; refusé (409) si l'objet n'a pas encore le
//                                  code de ce déploiement
//   POST /admin/clients/:id/base/degeler
//                                  le gel levé : le service repart, les webhooks gardés sont rejoués
//   POST /admin/clients/:id/base/acquitter
//                                  les alertes de la base (arrêt de dernier recours, refus, lignée neuve, témoin,
//                                  plafonds, webhooks), qu'un /sante sain ne résout pas, acquittées par une personne
//   GET|POST /admin/atelier/base[/geler|/degeler|/acquitter|/activer|/restaurer|/exporter]
//   GET  /admin/atelier/base/exports[/<genre>/<nom>]
//                                  la même chose pour l'atelier (phase 5 de la base) ; ni effacer (il ne garde aucune
//                                  personne), ni l'exercice (le client des exercices seul)
//   POST /admin/clients/:id/base/activer [{base_vide: true}]
//                                  passe une cellule neuve à l'option B : c'est ainsi que naissent tout client et l'atelier
//                                  (Neon est retiré depuis le 14.12.2026 ; une cellule ne tourne que sur l'option B) ;
//                                  refusé sous le gel, et pour une cellule qui garde l'adresse d'une base Neon jamais migrée,
//                                  sauf avec base_vide (une personne nommée par X-Megga-Qui, 400 sans elle, confirme qu'elle
//                                  part d'une base vide : les adresses sont retirées, l'export final de Neon reste sous neon/
//                                  du seau des exports) ; au journal
//   POST /admin/clients/:id/base/restaurer {quand} | {export, cle_donnees}
//                                  une restauration à un instant donné (ISO 8601, UTC) ou depuis un export (sa clé de données,
//                                  ouverte hors de la plateforme : noyau/sauvegarde.py cle-donnees), sur une lignée neuve,
//                                  sous le gel ; rend tout de suite, GET …/base en montre l'avancement
//   POST /admin/clients/:id/base/exercice {action: panne | perdre_rapport}
//                                  un exercice de reprise, seulement sur le client des exercices (CLIENT_EXERCICES) :
//                                  une panne brutale (destroy()), ou le prochain compte rendu de restauration perdu
//   POST /admin/clients/:id/base/effacer {personne}
//                                  l'effacement d'une personne : le registre d'effacements (une empreinte), puis la base
//   POST /admin/clients/:id/base/exporter {genre}
//                                  un export chiffré tout de suite (quotidien ou mensuel), comme celui de chaque nuit
//   GET  /admin/clients/:id/base/exports[/<genre>/<nom>]
//                                  la liste des exports de la cellule, ou l'en-tête d'un export (jamais son contenu)
//   POST /admin/redemarrer         après un déploiement : chaque conteneur allumé finit ses tours,
//                                  puis repart sur la nouvelle image (jeton ADMIN_TOKEN)
//   *    /atelier/…                l'API de l'atelier, transmise telle quelle à son conteneur,
//                                  qui vérifie lui-même les jetons (MEGGA ou client)
//   POST /stripe                   les événements de Stripe (paiements, recharges) : signés, vérifiés par l'atelier
//   POST /pilotage/…               le pilote d'une installation hors Cloudflare (chez le client, zone
//                                  suisse) : requête signée de sa clé, transmise à l'atelier qui la vérifie
//
// Toutes les 5 minutes, son déclencheur fait évaluer les alertes par l'atelier (src/alertes.js).
//
// Elle ne garde aucun message et ne journalise ni texte ni numéro de personne.
// Le routeur megga-whatsapp (megga-erp) et l'app « Alix FSP » ne passent pas ici.
import { RefusAnnuaire, clientParId, clientParNumero, idValide, incarnationDe, inscrire, lister } from "./annuaire.js";
import { defiAbonnement, egal, numerosDe, signatureValide } from "./meta.js";
import { EVALUATION_MAX_MS, adresseValide, envoyerCourriel, evaluerAlertes, evaluerRecharges, relayerAlertesAtelier } from "./alertes.js";
import { JOURS_LUS_MAX, lireReleves } from "./releves.js";
import { lireJournal as lireJournalCentral, quiValide } from "./journal.js";
import { detailExport } from "./agent.js";
import { passerLePont, reglage as reglageDuPont } from "./pont.js";
import { ZONES, agentDe } from "./zones.js";
import { LIAISONS, dossierDe } from "./recopie.js";
import { drapeaux, transmettreWebhook } from "./webhook.js";

export { AgentEtatsUnis, AgentEurope, Atelier } from "./agent.js";
// La réserve de la recopie (option B) : l'interception sortante que l'objet pose au démarrage d'une cellule passée à l'option B.
export { Reserve } from "./reserve.js";
// L'entrée des exports (option B) : posée seulement là où le seau des exports de la juridiction est lié (phase 3).
export { Exports } from "./exports.js";

const texte = (t, status = 200) => new Response(t, { status, headers: { "content-type": "text/plain; charset=utf-8" } });
const json = (v, status = 200) => Response.json(v, { status });
// Une réponse de l'API : du JSON que personne ne garde, et dont le type ne se devine pas.
const SANS_GARDE = { "cache-control": "no-store", "x-content-type-options": "nosniff" };
const jsonApi = (v, statut, plus = {}) => Response.json(v, { status: statut, headers: { ...SANS_GARDE, ...plus } });
const autorise = (requete, env) => Boolean(env.ADMIN_TOKEN) && egal((requete.headers.get("authorization") ?? "").replace(/^Bearer /, ""), env.ADMIN_TOKEN);
// L'entrée par API : une clé bien formée (noyau/api.py), un corps de 16 Kio au plus.
const CLE_API = /^Bearer mga_[A-Za-z0-9_-]{43}$/;
const TAILLE_API = 16 * 1024;
const HOTE_API = "api.megga.ai";
// Le site d'un client (lot 7.4) : une clé d'au moins 32 caractères, un corps de 16 Kio au plus.
const CLE_SITE = /^Bearer [\x21-\x7e]{32,200}$/;
// La dictée de la gestion : un texte de 10 000 caractères et ses mots-clés, 64 Kio au plus (noyau/dictee.py).
const TAILLE_DICTEE = 64 * 1024;
// La taille d'un envoi à l'atelier : l'historique d'une conversation d'accueil y tient largement (atelier/routes_accueil.py).
const ATELIER_CORPS_MAX = 10_000_000;
// L'atelier est unique, en zone Europe.
const atelierDe = (env) => env.ATELIER?.jurisdiction("eu").getByName("megga") ?? null;
// Le pilotage : l'heure d'une requête signée, à 5 minutes près, et un relevé de 256 Kio au plus.
const FENETRE_PILOTAGE_S = 300;
const TAILLE_PILOTAGE = 256 * 1024;
const TAILLE_STRIPE = 256 * 1024;

export async function recevoir(requete, env, ctx) {
  const url = new URL(requete.url);
  const api = url.pathname.match(/^\/api\/([^/]+)\/messages$/);
  // Sur l'hôte de l'API, rien d'autre : ni Meta, ni l'administration, ni l'atelier, ni le pilotage.
  if (url.hostname === (env.API_HOTE || HOTE_API)) return api ? messageApi(requete, env, api[1]) : jsonApi({ erreur: "introuvable" }, 404);
  if (url.pathname === "/" && requete.method === "GET") return texte("ok");
  if (url.pathname === "/meta" && requete.method === "GET") {
    const defi = defiAbonnement(requete.url, env.META_VERIFY_TOKEN);
    return defi === null ? texte("refusé", 403) : texte(defi);
  }
  if (url.pathname === "/meta" && requete.method === "POST") return webhook(requete, env, ctx);
  if (api) return messageApi(requete, env, api[1]);
  const site = url.pathname.match(/^\/site\/([^/]+)\/(bien|demande|acces|notes|recherche)$/);
  if (site) return messageSite(requete, env, site[1], `/site/${site[2]}`);
  const vocal = url.pathname.match(/^\/vocal\/([^/]+)$/);
  if (vocal) return messageSite(requete, env, vocal[1], "/vocal");
  const journalSite = url.pathname.match(/^\/site\/([^/]+)\/journal$/);
  if (journalSite) return lireJournal(requete, env, journalSite[1], url);
  const fichePdf = url.pathname.match(/^\/site\/([^/]+)\/fiche-pdf$/);
  if (fichePdf) return lireFichePdf(requete, env, fichePdf[1], url);
  const conversationSite = url.pathname.match(/^\/site\/([^/]+)\/(conversation|conversation\/(?:trace|tour|piece|arreter)|rappels|appels|envoi|match)$/);
  if (conversationSite) return conversation(requete, env, conversationSite[1], url, conversationSite[2]);
  const dictee = url.pathname.match(/^\/site\/([^/]+)\/(dictee|dictee\/propre)$/);
  if (dictee) return messageSite(requete, env, dictee[1], `/site/${dictee[2]}`, { taille: TAILLE_DICTEE, sansGarde: true, compte: true });
  const cles = url.pathname.match(/^\/admin\/clients\/([^/]+)\/cles(\/[^/]+)?$/);
  if (cles) return clesApi(requete, env, cles[1], cles[2] ?? "");
  const admin = url.pathname.match(/^\/admin\/clients\/([^/]+)\/(secrets|config)$/);
  if (admin && requete.method === "PUT") return admin[2] === "secrets" ? secrets(requete, env, admin[1]) : configuration(requete, env, admin[1]);
  if (url.pathname === "/admin/clients" && requete.method === "GET") return clients(requete, env, url.searchParams.get("id"));
  if (url.pathname === "/admin/releves" && requete.method === "GET") return releves(requete, env, url.searchParams);
  if (url.pathname === "/admin/journal" && requete.method === "GET") return journal(requete, env, url.searchParams);
  if (url.pathname === "/admin/courriel" && requete.method === "POST") {
    return autorise(requete, env) ? envoyerCourriel(requete, env) : texte("refusé", 401);
  }
  const entretien = url.pathname.match(/^\/admin\/clients\/([^/]+)\/(oublier|rappels|rappels\/annuler)$/);
  if (entretien) return entretenir(requete, env, entretien[1], entretien[2], url);
  const enveloppe = url.pathname.match(/^\/admin\/clients\/([^/]+)\/enveloppe$/);
  if (enveloppe && requete.method === "POST") return enveloppeVide(requete, env, enveloppe[1]);
  const suivi = url.pathname.match(/^\/admin\/clients\/([^/]+)\/suivi(\/.*)?$/);
  if (suivi && requete.method === "GET") return suivre(requete, env, suivi[1], suivi[2] ?? "", url.searchParams);
  if (url.pathname === "/admin/atelier/secrets" && requete.method === "PUT") return secretsAtelier(requete, env);
  if (url.pathname === "/admin/atelier/relais" && requete.method === "PUT") return relaisAtelier(requete, env);
  if (url.pathname === "/admin/atelier/relais/essai" && requete.method === "POST") return essaiRelais(requete, env);
  const base = url.pathname.match(/^\/admin\/(?:clients\/([^/]+)|atelier)\/base(?:\/(geler|degeler|acquitter|activer|restaurer|effacer|exporter|exports|exercice)(\/.*)?)?$/);
  if (base) return baseCellule(requete, env, base[1] ?? null, base[2] ?? "", base[3] ?? "");
  if (url.pathname === "/admin/redemarrer" && requete.method === "POST") return redemarrerTout(requete, env);
  if (url.pathname === "/pilotage" || url.pathname.startsWith("/pilotage/")) return pilote(requete, env);
  if (url.pathname === "/stripe") return stripe(requete, env);
  if (url.pathname === "/atelier" || url.pathname.startsWith("/atelier/")) {
    // Sans jeton, rien ne réveille le conteneur de l'atelier ; c'est lui qui vérifie le jeton.
    if (!/^Bearer \S+$/.test(requete.headers.get("authorization") ?? "")) return texte("jeton attendu", 401);
    // L'atelier lit tout le corps avant de vérifier le jeton : un envoi démesuré s'arrête ici, et un envoi en flux (sans
    // longueur annoncée) aussi, comme pour le pilote (relecture du 21.11.2026).
    if (requete.body) {
      const longueur = requete.headers.get("content-length") ?? "";
      if (!/^[0-9]{1,9}$/.test(longueur)) return texte("longueur attendue", 411);
      if (Number(longueur) > ATELIER_CORPS_MAX) return texte("envoi trop gros", 413);
    }
    const atelier = atelierDe(env);
    return atelier ? atelier.fetch(requete) : texte("atelier absent", 503);
  }
  return texte("introuvable", 404);
}

/**
 * Une requête de pilote bien formée : installation, heure récente, nonce et signature (noyau/pilotage.py).
 * La porte ne connaît pas les clés des installations : l'atelier vérifie la signature elle-même.
 */
export function pilotageBienForme(entetes, maintenant = Date.now()) {
  const heure = entetes.get("x-megga-heure") ?? "";
  return (
    idValide(entetes.get("x-megga-installation")) &&
    /^[0-9]{1,12}$/.test(heure) &&
    Math.abs(maintenant / 1000 - Number(heure)) <= FENETRE_PILOTAGE_S &&
    /^[0-9a-f]{32}$/.test(entetes.get("x-megga-nonce") ?? "") &&
    /^[A-Za-z0-9_-]{86}$/.test(entetes.get("x-megga-signature") ?? "")
  );
}

/** Le pilote d'une installation : sans requête bien formée, récente et de taille bornée, rien ne réveille l'atelier. */
async function pilote(requete, env) {
  if (requete.method !== "POST") return texte("méthode", 405);
  if (!pilotageBienForme(requete.headers)) return texte("requête signée attendue", 401);
  // Une longueur annoncée, et bornée : sans elle (corps en flux), le relevé n'est pas transmis.
  const longueur = requete.headers.get("content-length") ?? "";
  if (!/^[0-9]{1,9}$/.test(longueur)) return texte("longueur attendue", 411);
  if (Number(longueur) > TAILLE_PILOTAGE) return texte("relevé trop gros", 413);
  const atelier = atelierDe(env);
  return atelier ? atelier.fetch(requete) : texte("atelier absent", 503);
}

/**
 * Un message d'un logiciel pour l'agent d'un client. La porte ne garde rien et ne journalise aucun texte :
 * elle vérifie la forme (clé, taille), puis transmet au conteneur, qui vérifie la clé et répond.
 */
/**
 * Le site d'un client : un bien entré en ligne, une demande d'information, un avis sur ses accès. La porte ne connaît
 * pas la clé du site : le conteneur la vérifie ; sans clé bien formée, rien ne réveille le conteneur.
 */
async function messageSite(requete, env, id, chemin, { taille = TAILLE_API, sansGarde = false, compte = false } = {}) {
  if (requete.method !== "POST") return json({ erreur: "méthode : POST" }, 405);
  if (!CLE_SITE.test(requete.headers.get("authorization") ?? "")) return json({ erreur: "clé refusée" }, 401);
  // La dictée : le compte de la gestion qui dicte (facultatif), pour le débit par compte du conteneur.
  const quiDicte = compte ? requete.headers.get("x-gestion-compte") ?? "" : "";
  if (quiDicte && !COMPTE_FICHE.test(quiDicte)) return json({ erreur: "en-tête X-Gestion-Compte : une adresse e-mail ou rien" }, 400);
  const longueur = requete.headers.get("content-length") ?? "";
  if (!/^[0-9]{1,9}$/.test(longueur)) return json({ erreur: "longueur attendue" }, 411);
  if (Number(longueur) > taille) return json({ erreur: "requête trop grosse" }, 413);
  const client = idValide(id) ? await clientParId(env.ANNUAIRE, id) : null;
  const agent = client && agentDe(env, client);
  if (!agent) return json({ erreur: "agent inconnu" }, 404);
  try {
    const r = await agent.fetch(
      new Request(`http://agent${chemin}`, {
        method: "POST",
        body: await requete.arrayBuffer(),
        headers: { authorization: requete.headers.get("authorization"), "content-type": "application/json", ...(quiDicte ? { "x-gestion-compte": quiDicte } : {}) },
      }),
    );
    const entetes = { "content-type": r.headers.get("content-type") ?? "application/json" };
    if (sansGarde) entetes["cache-control"] = "no-store";
    if (sansGarde && r.headers.get("retry-after")) entetes["retry-after"] = r.headers.get("retry-after");
    return new Response(r.body, { status: r.status, headers: entetes });
  } catch (e) {
    console.error("message du site en échec", id, String(e?.message ?? e).slice(0, 200));
    return json({ erreur: "agent injoignable" }, 503);
  }
}

/**
 * Le journal des conversations d'un client, pour la gestion de son site : lu dans le conteneur, rendu tel quel, jamais
 * gardé (no-store). Sans clé bien formée, rien ne réveille le conteneur.
 */
async function lireJournal(requete, env, id, url) {
  if (requete.method !== "GET") return json({ erreur: "méthode : GET" }, 405);
  if (!CLE_SITE.test(requete.headers.get("authorization") ?? "")) return json({ erreur: "clé refusée" }, 401);
  // Le compte signé par la gestion, quand elle le présente : mal formé, rien ne réveille le conteneur. Le noyau le vérifie,
  // et l'exige quand le réglage du client le demande (gestion.journal_signe).
  const compte = requete.headers.get("x-gestion-compte");
  if (compte !== null && !COMPTE_PANNEAU.test(compte)) return json({ erreur: "compte refusé" }, 403);
  // La signature (v3) porte les paramètres de l'adresse : « jours » passe tel que la gestion l'a écrit, ou pas du tout.
  // Sans compte signé, comme avant : un « jours » absent ou mal écrit vaut 1.
  const voulu = url.searchParams.get("jours");
  const lisible = voulu !== null && /^[0-9]{1,2}$/.test(voulu);
  if (compte !== null && voulu !== null && !lisible) return json({ erreur: "jours : un nombre de 0 à 99" }, 400);
  const jours = lisible ? voulu : compte !== null ? null : "1";
  const client = idValide(id) ? await clientParId(env.ANNUAIRE, id) : null;
  const agent = client && agentDe(env, client);
  if (!agent) return json({ erreur: "agent inconnu" }, 404);
  try {
    const adresse = jours === null ? "http://agent/site/journal" : `http://agent/site/journal?${new URLSearchParams({ jours })}`;
    const r = await agent.fetch(new Request(adresse, {
      headers: { authorization: requete.headers.get("authorization"), ...(compte !== null ? { "x-gestion-compte": compte } : {}) },
    }));
    return new Response(r.body, { status: r.status, headers: { "content-type": r.headers.get("content-type") ?? "application/json", "cache-control": "no-store" } });
  } catch (e) {
    console.error("journal du site en échec", id, String(e?.message ?? e).slice(0, 200));
    return json({ erreur: "agent injoignable" }, 503);
  }
}

// Le panneau d'Alix de la gestion : le compte signé par la gestion (X-Gestion-Compte : v3, un identifiant de la gestion,
// jamais un numéro, l'échéance en secondes, le HMAC-SHA256 hexadécimal que vérifie le noyau, qui porte aussi la route et
// les paramètres de l'adresse ; v2, sans eux, pendant la transition),
// la borne d'une page plus ancienne (le « quand » d'un message, en secondes), un corps de 4 000 caractères et sa forme,
// et le temps d'un tour, réveil du conteneur compris.
const COMPTE_PANNEAU = /^v[23]:[a-z0-9][a-z0-9._-]{0,79}:[1-9][0-9]{0,11}:[0-9a-f]{64}$/;
const AVANT_PANNEAU = /^[0-9]{1,12}(\.[0-9]{1,17})?$/;
const TAILLE_CONVERSATION = 32 * 1024;
const CONVERSATION_MS = 90_000;
// La trace d'une action (POST seul) et les rappels du compte (GET seul) : ni tour ni modèle, mais le réveil d'un conteneur
// endormi prend de 20 à 60 s ; le même délai qu'un tour.
// Lot 4 (19.12.2026) : la relecture d'un tour en tâche de fond et de ses pièces, son arrêt, et l'envoi préparé (GET, et le
// geste « Envoyer » ou « Annuler ») ; le même délai. `parametres` : ce qui passe de l'adresse, vérifié ici.
const TOUR_PANNEAU = /^[0-9a-f]{32}$/;
const PIECE_PANNEAU = /^[1-9][0-9]{0,2}$/;
const ROUTES_PANNEAU = {
  conversation: { methodes: ["GET", "POST"], delai: CONVERSATION_MS },
  "conversation/trace": { methodes: ["POST"], delai: CONVERSATION_MS },
  "conversation/tour": { methodes: ["GET"], delai: CONVERSATION_MS, parametres: { tour: TOUR_PANNEAU } },
  "conversation/piece": { methodes: ["GET"], delai: CONVERSATION_MS, parametres: { tour: TOUR_PANNEAU, n: PIECE_PANNEAU } },
  "conversation/arreter": { methodes: ["POST"], delai: CONVERSATION_MS },
  rappels: { methodes: ["GET"], delai: CONVERSATION_MS },
  appels: { methodes: ["GET"], delai: CONVERSATION_MS },
  envoi: { methodes: ["GET", "POST"], delai: CONVERSATION_MS },
  // Un bien envoyé au client depuis Match (24.12.2026) : le conteneur répond avant d'envoyer, l'état suit par la gestion.
  match: { methodes: ["POST"], delai: CONVERSATION_MS },
};

/**
 * Le panneau d'Alix de la gestion du site d'un client : le fil d'un compte (GET), un tour d'Alix (POST), la trace d'une
 * action (POST …/trace) ou ses rappels (GET …/rappels), un tour en tâche de fond relu (GET …/tour), une de ses pièces
 * (GET …/piece, les octets tels quels), son arrêt (POST …/arreter) et l'envoi préparé (GET et POST …/envoi), relayés au
 * conteneur (noyau, /site/conversation…, /site/rappels, /site/envoi) avec la clé du site et le compte signé, qu'il vérifie,
 * et rendus tels quels, jamais gardés. La porte ne lit ni ne
 * journalise aucun texte, ni le compte. Sans clé ou sans compte signé bien formés, rien ne réveille le conteneur ; au-delà
 * du délai de la route (ROUTES_PANNEAU), 504 (le tour, lui, peut finir dans le conteneur : sa réponse entre dans le fil).
 */
async function conversation(requete, env, id, url, quoi = "conversation") {
  const methode = requete.method;
  const route = ROUTES_PANNEAU[quoi];
  if (!route.methodes.includes(methode)) return json({ erreur: `méthode : ${route.methodes.join(" ou ")}` }, 405);
  if (!CLE_SITE.test(requete.headers.get("authorization") ?? "")) return json({ erreur: "clé refusée" }, 401);
  const compte = requete.headers.get("x-gestion-compte") ?? "";
  if (!COMPTE_PANNEAU.test(compte)) return json({ erreur: "en-tête X-Gestion-Compte : le compte signé par la gestion" }, 400);
  let chemin = `/site/${quoi}`;
  let corps;
  if (methode === "GET" && quoi === "conversation") {
    const avant = url.searchParams.get("avant") ?? "";
    if (avant && !AVANT_PANNEAU.test(avant)) return json({ erreur: "paramètres : avant (un nombre) facultatif" }, 400);
    if (avant) chemin += `?${new URLSearchParams({ avant })}`;
  } else if (route.parametres) {
    const valeurs = {};
    for (const [nom, forme] of Object.entries(route.parametres)) {
      valeurs[nom] = url.searchParams.get(nom) ?? "";
      if (!forme.test(valeurs[nom])) return json({ erreur: `paramètres : ${Object.keys(route.parametres).join(", ")}` }, 400);
    }
    chemin += `?${new URLSearchParams(valeurs)}`;
  } else if (methode === "POST") {
    const longueur = requete.headers.get("content-length") ?? "";
    if (!/^[0-9]{1,9}$/.test(longueur)) return json({ erreur: "longueur attendue" }, 411);
    if (Number(longueur) > TAILLE_CONVERSATION) return json({ erreur: "requête trop grosse" }, 413);
    corps = await requete.arrayBuffer();
    if (corps.byteLength > TAILLE_CONVERSATION) return json({ erreur: "requête trop grosse" }, 413);
  }
  const client = idValide(id) ? await clientParId(env.ANNUAIRE, id) : null;
  const agent = client && agentDe(env, client);
  if (!agent) return json({ erreur: "agent inconnu" }, 404);
  let minuterie;
  try {
    const attente = new Promise((resoudre) => (minuterie = setTimeout(() => resoudre(null), route.delai)));
    const entetes = { authorization: requete.headers.get("authorization"), "x-gestion-compte": compte };
    if (corps) entetes["content-type"] = "application/json";
    const r = await Promise.race([agent.fetch(new Request(`http://agent${chemin}`, { method: methode, body: corps, headers: entetes })), attente]);
    if (r === null) return json({ erreur: "agent trop long à répondre" }, 504);
    const sortie = { "content-type": r.headers.get("content-type") ?? "application/json", "cache-control": "no-store" };
    if (r.headers.get("retry-after")) sortie["retry-after"] = r.headers.get("retry-after");
    // Une pièce (un PDF, une photo) : ses octets tels quels, jamais interprétés par le navigateur sous un autre type.
    if (quoi === "conversation/piece") sortie["x-content-type-options"] = "nosniff";
    return new Response(r.body, { status: r.status, headers: sortie });
  } catch (e) {
    console.error("conversation du site en échec", id, String(e?.message ?? e).slice(0, 200));
    return json({ erreur: "agent injoignable" }, 503);
  } finally {
    clearTimeout(minuterie);
  }
}

// La fiche PDF d'une annonce : ses paramètres, et le temps de la composer (photos lues, couverture choisie, service de fiche
// borné à 90 s dans le conteneur) ; au-delà, la porte rend 504 sans attendre davantage.
const SLUG_FICHE = /^[a-z0-9-]{1,120}$/;
const COMPTE_FICHE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{1,63}$/;
const FICHE_PDF_MS = 180_000;
// Le brouillon d'une fiche : 40 000 caractères de texte au plus pour le compositeur, ses blocs et ses chemins de photo.
const TAILLE_BROUILLON_FICHE = 256 * 1024;

/**
 * La fiche PDF d'une annonce, pour la gestion du site d'un client : composée dans le conteneur (noyau, GET /site/fiche-pdf),
 * rendue telle quelle, jamais gardée. Sans clé ni paramètres bien formés, rien ne réveille le conteneur.
 */
async function lireFichePdf(requete, env, id, url) {
  if (requete.method === "POST") return apercuFiche(requete, env, id, url);
  if (requete.method !== "GET") return json({ erreur: "méthode : GET ou POST" }, 405);
  if (!CLE_SITE.test(requete.headers.get("authorization") ?? "")) return json({ erreur: "clé refusée" }, 401);
  const p = url.searchParams;
  const slug = p.get("slug") ?? "";
  const version = p.get("version") ?? "";
  const langue = p.get("langue") ?? "";
  // Le compte (une adresse) voyage dans un en-tête : jamais de nom dans l'adresse, qui finit dans les journaux.
  const compte = requete.headers.get("x-gestion-compte") ?? "";
  if (!SLUG_FICHE.test(slug) || !["marque", "anonyme"].includes(version) || !["fr", "en"].includes(langue) || (compte && !COMPTE_FICHE.test(compte))) {
    return json({ erreur: "paramètres : slug, version (marque ou anonyme), langue (fr ou en), en-tête X-Gestion-Compte (une adresse e-mail ou rien)" }, 400);
  }
  const client = idValide(id) ? await clientParId(env.ANNUAIRE, id) : null;
  const agent = client && agentDe(env, client);
  if (!agent) return json({ erreur: "agent inconnu" }, 404);
  let minuterie;
  try {
    const attente = new Promise((resoudre) => (minuterie = setTimeout(() => resoudre(null), FICHE_PDF_MS)));
    const r = await Promise.race([
      agent.fetch(new Request(`http://agent/site/fiche-pdf?${new URLSearchParams({ slug, version, langue })}`, {
        headers: { authorization: requete.headers.get("authorization"), "x-gestion-compte": compte },
      })),
      attente,
    ]);
    if (r === null) return json({ erreur: "fiche trop longue à composer" }, 504);
    const entetes = { "content-type": r.headers.get("content-type") ?? "application/json", "cache-control": "no-store" };
    const piece = r.headers.get("content-disposition");
    if (r.ok && piece) entetes["content-disposition"] = piece;
    return new Response(r.body, { status: r.status, headers: entetes });
  } catch (e) {
    console.error("fiche PDF du site en échec", id, String(e?.message ?? e).slice(0, 200));
    return json({ erreur: "agent injoignable" }, 503);
  } finally {
    clearTimeout(minuterie);
  }
}

/**
 * La carte des pages d'un brouillon de fiche, pour l'éditeur de la gestion du site : le corps {slug, version, langue, fiche}
 * vérifié dans sa forme ici, la fiche elle-même par le conteneur (noyau, POST /site/fiche-pdf?carte=1), qui la compose
 * sans rien écrire. Réponse rendue telle quelle (JSON), jamais gardée ; 504 au-delà de FICHE_PDF_MS.
 */
async function apercuFiche(requete, env, id, url) {
  if (!CLE_SITE.test(requete.headers.get("authorization") ?? "")) return json({ erreur: "clé refusée" }, 401);
  if (url.searchParams.get("carte") !== "1") return json({ erreur: "paramètre : carte=1" }, 400);
  const compte = requete.headers.get("x-gestion-compte") ?? "";
  if (compte && !COMPTE_FICHE.test(compte)) return json({ erreur: "en-tête X-Gestion-Compte : une adresse e-mail ou rien" }, 400);
  const longueur = requete.headers.get("content-length") ?? "";
  if (!/^[0-9]{1,9}$/.test(longueur)) return json({ erreur: "longueur attendue" }, 411);
  if (Number(longueur) > TAILLE_BROUILLON_FICHE) return json({ erreur: "fiche trop grosse" }, 413);
  const brut = await requete.arrayBuffer();
  if (brut.byteLength > TAILLE_BROUILLON_FICHE) return json({ erreur: "fiche trop grosse" }, 413);
  let corps;
  try {
    corps = JSON.parse(new TextDecoder().decode(brut));
  } catch {
    corps = null;
  }
  const { slug, version, langue, fiche } = corps && typeof corps === "object" && !Array.isArray(corps) ? corps : {};
  if (typeof slug !== "string" || !SLUG_FICHE.test(slug) || !["marque", "anonyme"].includes(version) || !["fr", "en"].includes(langue)
    || !fiche || typeof fiche !== "object" || Array.isArray(fiche)) {
    return json({ erreur: "corps : slug, version (marque ou anonyme), langue (fr ou en), fiche" }, 400);
  }
  const client = idValide(id) ? await clientParId(env.ANNUAIRE, id) : null;
  const agent = client && agentDe(env, client);
  if (!agent) return json({ erreur: "agent inconnu" }, 404);
  let minuterie;
  try {
    const attente = new Promise((resoudre) => (minuterie = setTimeout(() => resoudre(null), FICHE_PDF_MS)));
    const r = await Promise.race([
      agent.fetch(new Request("http://agent/site/fiche-pdf?carte=1", {
        method: "POST",
        body: brut,
        headers: { authorization: requete.headers.get("authorization"), "content-type": "application/json", "x-gestion-compte": compte },
      })),
      attente,
    ]);
    if (r === null) return json({ erreur: "fiche trop longue à composer" }, 504);
    return new Response(r.body, { status: r.status, headers: { "content-type": r.headers.get("content-type") ?? "application/json", "cache-control": "no-store" } });
  } catch (e) {
    console.error("aperçu de fiche en échec", id, String(e?.message ?? e).slice(0, 200));
    return json({ erreur: "agent injoignable" }, 503);
  } finally {
    clearTimeout(minuterie);
  }
}

async function messageApi(requete, env, id) {
  if (requete.method !== "POST") return jsonApi({ erreur: "méthode : POST" }, 405);
  // Sans clé bien formée, rien ne réveille le conteneur.
  if (!CLE_API.test(requete.headers.get("authorization") ?? "")) return jsonApi({ erreur: "clé refusée" }, 401);
  const longueur = requete.headers.get("content-length") ?? "";
  if (!/^[0-9]{1,9}$/.test(longueur)) return jsonApi({ erreur: "longueur attendue" }, 411);
  if (Number(longueur) > TAILLE_API) return jsonApi({ erreur: "requête trop grosse" }, 413);
  try {
    const client = idValide(id) ? await clientParId(env.ANNUAIRE, id) : null;
    const agent = client && agentDe(env, client);
    if (!agent) return jsonApi({ erreur: "agent inconnu" }, 404);
    const corps = await requete.arrayBuffer();
    const r = await agent.fetch(
      new Request("http://agent/api/messages", {
        method: "POST",
        body: corps,
        headers: { authorization: requete.headers.get("authorization"), "content-type": "application/json" },
      }),
    );
    // Seuls le statut, le type et l'attente passent : rien d'autre du conteneur ne sort.
    const type = r.headers.get("content-type") ?? "";
    const attente = r.headers.get("retry-after");
    const entetes = attente ? { "retry-after": attente } : {};
    // Le logiciel lit du JSON : une réponse d'un autre type (l'objet d'une cellule gelée répond en texte) n'est pas relayée.
    if (!/^application\/json\s*(;|$)/i.test(type)) {
      await r.body?.cancel();
      return jsonApi({ erreur: "agent injoignable" }, r.status < 400 ? 502 : r.status, entetes); // jamais un succès
    }
    return new Response(r.body, { status: r.status, headers: { "content-type": type, ...SANS_GARDE, ...entetes } });
  } catch (e) {
    console.error("message par API en échec", id, String(e?.message ?? e).slice(0, 200));
    return jsonApi({ erreur: "agent injoignable" }, 503);
  }
}

/** Les clés des logiciels d'un client : la porte transmet à son conteneur, qui les garde en empreinte. */
async function clesApi(requete, env, id, chemin) {
  if (!autorise(requete, env)) return texte("refusé", 401);
  const permis = chemin ? requete.method === "DELETE" : ["GET", "POST"].includes(requete.method);
  if (!permis) return texte("méthode", 405);
  if (chemin && !/^\/[0-9a-f]{12}$/.test(chemin)) return texte("identifiant de clé", 400);
  const client = await clientParId(env.ANNUAIRE, id);
  const agent = client && agentDe(env, client);
  if (!agent) return texte("client inconnu", 404);
  let corps = null;
  if (requete.method === "POST") {
    try {
      corps = await requete.json();
    } catch {
      return texte("corps", 400);
    }
  }
  try {
    const { statut, donnees } = await agent.cles(requete.method, chemin, corps);
    return json(donnees, statut);
  } catch (e) {
    console.error("clés en échec", id, String(e?.message ?? e).slice(0, 200));
    return json({ erreur: "conteneur injoignable" }, 503);
  }
}

async function webhook(requete, env, ctx) {
  if (!env.META_APP_SECRET) return texte("configuration", 503);
  const corps = await requete.arrayBuffer();
  const signature = requete.headers.get("x-hub-signature-256");
  if (!(await signatureValide(corps, signature, env.META_APP_SECRET))) return texte("signature", 401);
  let evenement;
  try {
    evenement = JSON.parse(new TextDecoder().decode(corps));
  } catch {
    return texte("corps", 400);
  }
  let transmis = 0;
  for (const numero of numerosDe(evenement)) {
    const client = await clientParNumero(env.ANNUAIRE, numero);
    const agent = client && agentDe(env, client);
    if (!agent) {
      console.warn("numéro sans client servi ici");
      continue;
    }
    // Meta veut une réponse rapide : le conteneur peut mettre quelques secondes à se réveiller.
    // Une liaison neuve à chaque essai (webhook.js).
    const envoi = transmettreWebhook(() => agentDe(env, client), corps, signature, undefined, client.id).catch((e) => console.error("transmission en échec", client.id, String(e?.message ?? e).slice(0, 200), drapeaux(e)));
    ctx?.waitUntil ? ctx.waitUntil(envoi) : await envoi;
    transmis++;
  }
  return texte(`reçu ${transmis}`);
}

async function secrets(requete, env, id) {
  if (!autorise(requete, env)) return texte("refusé", 401);
  if (!idValide(id)) return texte("identifiant", 400);
  const client = await clientParId(env.ANNUAIRE, id);
  const agent = client && agentDe(env, client);
  if (!agent) return texte("client inconnu", 404);
  let corps;
  try {
    corps = await requete.json();
  } catch {
    return texte("corps", 400);
  }
  try {
    const noms = await agent.poserSecrets(corps);
    return texte(`rangés : ${noms.join(", ")}`);
  } catch (e) {
    return texte(String(e?.message ?? e).slice(0, 100), 400);
  }
}

/** La configuration mise en service par l'atelier : l'annuaire d'abord, puis le conteneur redémarre. */
async function configuration(requete, env, id) {
  if (!autorise(requete, env)) return texte("refusé", 401);
  if (!idValide(id)) return texte("identifiant", 400);
  let corps;
  try {
    corps = await requete.json();
  } catch {
    return texte("corps", 400);
  }
  const agent = agentDe(env, { id, zone: corps?.config?.zone });
  if (!agent) return texte("zone non servie ici", 400);
  try {
    await inscrire(env.ANNUAIRE, id, corps);
  } catch (e) {
    if (e instanceof RefusAnnuaire) return texte(e.message, e.statut);
    throw e;
  }
  // Le conteneur relit sa configuration au démarrage : il redémarre dès qu'il a fini ses tours.
  // L'annuaire est déjà à jour : un échec ici n'annule rien, il est rendu à l'atelier.
  try {
    const redemarre = await agent.redemarrer();
    return json({ ok: true, id, version: corps.version, redemarre });
  } catch (e) {
    console.error("redémarrage en échec", id, String(e?.message ?? e).slice(0, 200));
    return json({ ok: true, id, version: corps.version, redemarre: null, alerte: "redémarrage en échec : la configuration s'appliquera au prochain réveil" });
  }
}

async function clients(requete, env, seul) {
  if (!autorise(requete, env)) return texte("refusé", 401);
  const tous = (await lister(env.ANNUAIRE)).filter((c) => !seul || c.id === seul);
  const etats = await Promise.all(
    tous.map((c) => (agentDe(env, c)?.etat() ?? Promise.resolve(null)).catch(() => null)),
  );
  return json({ clients: tous.map((c, i) => ({ ...c, conteneur: etats[i] })) });
}

/** Les relevés chiffrés de tous les clients (releves.js), lus dans l'annuaire seul : aucun conteneur n'est réveillé. */
async function releves(requete, env, params) {
  if (!autorise(requete, env)) return texte("refusé", 401);
  const jours = params.get("jours") ?? "7";
  const apres = params.get("apres") ?? "";
  if (!/^[0-9]{1,2}$/.test(jours) || Number(jours) < 1 || Number(jours) > JOURS_LUS_MAX) return texte(`jours : de 1 à ${JOURS_LUS_MAX}`, 400);
  if (apres && !idValide(apres)) return texte("apres : un identifiant de client", 400);
  return json(await lireReleves(env.ANNUAIRE, Number(jours), apres));
}

/**
 * Le journal central du moteur (src/journal.js) : les gestes sur la base de chaque cellule et les envois refusés, lus dans
 * l'annuaire seul, sans réveiller aucun conteneur. L'atelier le lit pour l'onglet Moteur de la console.
 */
async function journal(requete, env, params) {
  if (!autorise(requete, env)) return texte("refusé", 401);
  try {
    return json(await lireJournalCentral(env.ANNUAIRE, params));
  } catch (e) {
    if (e instanceof RangeError) return texte(`paramètre mal formé : ${e.message}`, 400);
    throw e;
  }
}

/** {vide} : l'agent d'un client cesse de répondre aux visiteurs, ses conversations du mois épuisées, ou reprend (atelier/depassement.py). */
async function enveloppeVide(requete, env, id) {
  if (!autorise(requete, env)) return texte("refusé", 401);
  const client = await clientParId(env.ANNUAIRE, id);
  const agent = client && agentDe(env, client);
  if (!agent) return texte("client inconnu", 404);
  const corps = await requete.json().catch(() => null);
  if (typeof corps?.vide !== "boolean") return texte("vide : vrai ou faux", 400);
  try {
    return json(await agent.enveloppe(corps.vide));
  } catch {
    return json({ erreur: "conteneur injoignable" }, 503);
  }
}

/** Le suivi d'un client : la porte ne lit rien elle-même, elle transmet à son conteneur et rend la réponse. */
/**
 * L'entretien d'une conversation (jeton ADMIN_TOKEN, audit du 17.11.2026) : POST …/oublier {personne}, GET
 * …/rappels?personne=+…, POST …/rappels/annuler {personne, id}. Transmis au conteneur avec le jeton interne.
 */
async function entretenir(requete, env, id, quoi, url) {
  if (!autorise(requete, env)) return texte("refusé", 401);
  const methode = quoi === "rappels" ? "GET" : "POST";
  if (requete.method !== methode) return texte("méthode", 405);
  const client = await clientParId(env.ANNUAIRE, id);
  const agent = client && agentDe(env, client);
  if (!agent) return texte("client inconnu", 404);
  let corps = {};
  if (methode === "POST") {
    try {
      corps = (await requete.json()) ?? {};
    } catch {
      return texte("corps", 400);
    }
  }
  const personne = quoi === "rappels" ? (url.searchParams.get("personne") ?? "") : String(corps.personne ?? "");
  const action = quoi === "oublier" ? "oublier" : quoi === "rappels" ? "rappels" : "annuler";
  try {
    const { statut, donnees } = await agent.entretenir(action, personne, String(corps.id ?? ""));
    return json(donnees, statut);
  } catch (e) {
    const message = String(e?.message ?? e).slice(0, 200);
    const mal = ["personne", "identifiant de rappel"].includes(message);
    return json({ erreur: mal ? message : "conteneur injoignable" }, mal ? 400 : 503);
  }
}

async function suivre(requete, env, id, chemin, params) {
  if (!autorise(requete, env)) return texte("refusé", 401);
  const client = await clientParId(env.ANNUAIRE, id);
  const agent = client && agentDe(env, client);
  if (!agent) return texte("client inconnu", 404);
  const gardes = new URLSearchParams();
  for (const k of ["depuis", "limite"]) {
    const v = params.get(k);
    if (v !== null && /^\d{1,12}(\.\d+)?$/.test(v)) gardes.set(k, v);
  }
  const recherche = gardes.size ? `?${gardes}` : "";
  let lu;
  try {
    lu = decodeURIComponent(chemin);
  } catch {
    return texte("chemin de suivi", 400);
  }
  try {
    const { statut, donnees } = await agent.suivre(lu, recherche);
    return json(donnees, statut);
  } catch (e) {
    const message = String(e?.message ?? e).slice(0, 200);
    return json({ erreur: message === "chemin de suivi" ? message : "conteneur injoignable" }, message === "chemin de suivi" ? 400 : 503);
  }
}

/**
 * La base d'une cellule (un client, ou l'atelier si `id` est null) : son état, le gel et le dégel. Avant de geler ou de
 * dégeler, l'objet doit tourner le code de ce déploiement : après un déploiement, il garde un moment l'ancien.
 */
async function baseCellule(requete, env, id, action, suite = "") {
  if (!autorise(requete, env)) return texte("refusé", 401);
  let agent;
  let client = null;
  if (id === null) agent = atelierDe(env);
  else {
    client = await clientParId(env.ANNUAIRE, id);
    agent = client && agentDe(env, client);
  }
  if (!agent) return texte(id === null ? "atelier absent" : "client inconnu", 404);
  // L'atelier a les outils des cellules depuis la phase 5 (plan, 6.4) : la restauration, les exports, et sa naissance sur
  // l'option B (activer). Ni l'effacement d'une personne (il n'en garde aucune), ni l'exercice (le client des exercices seul).
  if (["effacer", "exercice"].includes(action) && id === null) return texte("pas pour l'atelier", 404);
  if (action !== "exports" && suite) return texte("introuvable", 404);
  if (!action) return requete.method === "GET" ? json(await agent.base()) : texte("méthode", 405);
  if (action === "exports") return requete.method === "GET" ? exportsCellule(env, client, agent, suite) : texte("méthode", 405);
  if (requete.method !== "POST") return texte("méthode", 405);
  const objet = await agent.versions();
  const ici = env.VERSION_PORTE?.id ?? null;
  if (ici && objet.porte !== ici) return json({ erreur: "l'objet n'a pas encore le code de ce déploiement : réessayer dans quelques instants (jusqu'à 5 minutes)", objet: objet.porte, porte: ici }, 409);
  // Chaque action d'administration sur la base entre au journal de la cellule (plan, 5.10 ; troisième relecture : le
  // gel, le dégel, l'acquittement et l'export à la demande n'y entraient pas). Qui a agi : l'identifiant du membre que
  // l'appelant donne (X-Megga-Qui), noté au journal central ; un en-tête mal formé est ignoré.
  const qui = quiValide(requete.headers.get("x-megga-qui"));
  const auditer = async (quoi, resultat, detail = null) => {
    try {
      await agent.auditer(quoi, resultat, { qui, detail });
    } catch {
      // le journal ne bloque jamais l'action
    }
  };
  if (action === "degeler") {
    try {
      // Le compte ne bloque jamais le dégel (un objet d'avant ce code ne sait pas le donner).
      const gardes = await Promise.resolve().then(() => agent.webhooksGardesAuGel()).catch(() => null);
      const r = await agent.degeler();
      await auditer("dégeler", r.degele ? "dégelée" : "pas gelée", { webhooks_a_rejouer: r.degele ? gardes : 0 });
      return json(r);
    } catch (e) {
      await auditer("dégeler", `refusé : ${String(e?.message ?? e)}`);
      return json({ erreur: String(e?.message ?? e).slice(0, 200) }, 409);
    }
  }
  if (action === "acquitter") {
    const r = await agent.acquitter();
    await auditer("acquitter", `${r.acquittees} alerte(s)`, { alertes: r.acquittees });
    return json(r);
  }
  let corps = {};
  try {
    corps = (await requete.json()) ?? {};
  } catch {
    // un gel sans raison écrite
  }
  // Les refus de la demande (instant hors de la fenêtre, export mal formé, cellule hors de l'option B) : 409, avec la raison.
  const essayer = async (f) => {
    try {
      return json(await f());
    } catch (e) {
      return json({ erreur: String(e?.message ?? e).slice(0, 200) }, 409);
    }
  };
  if (action === "activer") {
    // Un refus entre au journal aussi : une cellule qui garde une adresse Neon, une cellule gelée, base_vide sans personne
    // nommée (X-Megga-Qui).
    if (corps.base_vide === true && !qui) {
      await auditer("activer", "refusé : base_vide sans X-Megga-Qui");
      return json({ erreur: "base_vide : nommer qui confirme (X-Megga-Qui)" }, 400);
    }
    return essayer(async () => {
      try {
        return await agent.activerOptionB(qui, { base_vide: corps.base_vide === true });
      } catch (e) {
        await auditer("activer", `refusé : ${String(e?.message ?? e)}`);
        throw e;
      }
    });
  }
  if (action === "restaurer") {
    if (corps.quand !== undefined) {
      const quand = typeof corps.quand === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?Z$/.test(corps.quand) ? Date.parse(corps.quand) : NaN;
      if (!Number.isFinite(quand)) return json({ erreur: "quand : un instant ISO 8601 en UTC (2026-11-28T10:00:00Z)" }, 400);
      return essayer(() => agent.restaurer({ quand }, qui));
    }
    return essayer(() => agent.restaurer({ export: String(corps.export ?? ""), cle_donnees: String(corps.cle_donnees ?? "") }, qui));
  }
  if (action === "effacer") return essayer(() => agent.effacerPersonne(String(corps.personne ?? ""), qui));
  if (action === "exporter") {
    const genre = String(corps.genre ?? "quotidien");
    return essayer(async () => {
      try {
        const r = await agent.exporter(genre);
        await auditer("exporter", `${genre}, ${r.octets ?? "?"} octets`, detailExport(genre, "a_la_demande", r));
        return r;
      } catch (e) {
        await auditer("exporter", `${genre}, échec : ${String(e?.message ?? e)}`, detailExport(genre, "a_la_demande"));
        throw e;
      }
    });
  }
  // Les exercices de reprise (plan, 5.12) : seulement sur le client des exercices, une cellule sans donnée réelle
  // (CLIENT_EXERCICES, vide par défaut : la route refuse tout).
  if (action === "exercice") {
    if (!env.CLIENT_EXERCICES || id !== env.CLIENT_EXERCICES) return texte("seulement pour le client des exercices", 403);
    return essayer(() => agent.exercice(String(corps.action ?? ""), qui));
  }
  const raison = String(corps.raison ?? "").slice(0, 200);
  const r = await agent.geler(raison);
  await auditer("geler", raison || "sans raison écrite", { raison: raison || null });
  return json(r);
}

/**
 * Les exports d'une cellule (un client, ou l'atelier si `client` est null), lus par la porte dans le seau de sa
 * juridiction : la liste (clés, tailles, heures), ou l'en-tête d'un export, en clair et sans contenu, que
 * noyau/sauvegarde.py cle-donnees ouvre avec la clé privée.
 */
async function exportsCellule(env, client, agent, suite) {
  // L'atelier : sa famille, son nom d'objet et sa juridiction, ceux de sa classe (src/agent.js, Atelier).
  const proprietaire = client ? { famille: "clients", identifiant: client.id, juridiction: ZONES[client.zone]?.juridiction } : { famille: "atelier", identifiant: "megga", juridiction: "eu" };
  const seau = proprietaire.juridiction && env[LIAISONS[proprietaire.juridiction]?.exports];
  if (!seau) return json({ erreur: "seau des exports absent pour cette zone" }, 503);
  // L'incarnation de l'objet, sinon celle de l'annuaire (un objet perdu ne la connaît plus ; troisième relecture) ;
  // l'atelier n'est pas dans l'annuaire.
  const incarnation = (await agent.base()).recopie?.incarnation ?? (client ? await incarnationDe(env.ANNUAIRE, client.id) : null);
  if (!incarnation) return json({ exports: [] });
  const dossier = dossierDe({ famille: proprietaire.famille, identifiant: proprietaire.identifiant, incarnation });
  if (!suite) {
    const exports = [];
    for (const genre of ["quotidien", "mensuel"]) {
      let curseur;
      do {
        const l = await seau.list({ prefix: `${genre}/${dossier}/`, cursor: curseur, limit: 1000 });
        for (const o of l.objects) exports.push({ cle: `${genre}/${o.key.split("/").at(-1)}`, octets: o.size, quand: o.uploaded.toISOString() });
        curseur = l.truncated ? l.cursor : undefined;
      } while (curseur);
    }
    return json({ exports });
  }
  const m = /^\/(quotidien|mensuel)\/([0-9]{8}T[0-9]{6}Z-[0-9a-f]{16}\.export)$/.exec(suite);
  if (!m) return json({ erreur: "export inconnu" }, 404);
  const o = await seau.get(`${m[1]}/${dossier}/${m[2]}`, { range: { offset: 0, length: 16 * 1024 } });
  if (!o) return json({ erreur: "export inconnu" }, 404);
  const debut = new Uint8Array(await o.arrayBuffer());
  const fin = debut.indexOf(10, debut.indexOf(10) + 1);
  if (fin < 0) return json({ erreur: "en-tête illisible" }, 422);
  return new Response(debut.slice(0, fin + 1), { headers: { "content-type": "application/octet-stream", "cache-control": "no-store" } });
}

/**
 * Après un déploiement, un conteneur déjà allumé garde l'ancienne image jusqu'à son sommeil.
 * Celui de chaque client actif redémarre en douceur (ses tours finis) ; celui de l'atelier, tout de suite.
 */
async function redemarrerTout(requete, env) {
  if (!autorise(requete, env)) return texte("refusé", 401);
  const actifs = (await lister(env.ANNUAIRE)).filter((c) => c.actif);
  const clients = await Promise.all(
    actifs.map(async (c) => {
      const agent = agentDe(env, c);
      if (!agent) return { id: c.id, redemarre: null, erreur: "zone non servie ici" };
      try {
        return { id: c.id, redemarre: await agent.redemarrer() };
      } catch {
        return { id: c.id, redemarre: null, erreur: "objet injoignable" };
      }
    }),
  );
  let atelier = null;
  try {
    atelier = (await atelierDe(env)?.redemarrer()) ?? null;
  } catch {
    atelier = null;
  }
  return json({ clients, atelier });
}

async function secretsAtelier(requete, env) {
  if (!autorise(requete, env)) return texte("refusé", 401);
  const atelier = atelierDe(env);
  if (!atelier) return texte("atelier absent", 503);
  let corps;
  try {
    corps = await requete.json();
  } catch {
    return texte("corps", 400);
  }
  try {
    const noms = await atelier.poserSecrets(corps);
    return texte(`rangés : ${noms.join(", ")}`);
  } catch (e) {
    return texte(String(e?.message ?? e).slice(0, 100), 400);
  }
}

/** PUT /admin/atelier/relais {a} : l'adresse du relais des alertes de l'atelier, jamais rendue ; vide, elle est retirée. */
async function relaisAtelier(requete, env) {
  if (!autorise(requete, env)) return texte("refusé", 401);
  const atelier = atelierDe(env);
  if (!atelier) return texte("atelier absent", 503);
  let corps;
  try {
    corps = await requete.json();
  } catch {
    return texte("corps", 400);
  }
  if (typeof corps?.a !== "string") return texte("{a} attendu", 400);
  if (corps.a !== "" && !adresseValide(corps.a)) return texte("adresse invalide", 400);
  // Une erreur de l'objet (un ancien code juste après un déploiement, l'objet injoignable) n'est pas une adresse refusée.
  try {
    return texte((await atelier.poserRelais(corps.a)) ? "adresse posée" : "adresse retirée");
  } catch (e) {
    console.error("relais de l'atelier, pose de l'adresse :", String(e?.name ?? "erreur").slice(0, 60));
    return texte("atelier injoignable : réessayer dans une minute", 503);
  }
}

/** POST /admin/atelier/relais/essai : un e-mail d'essai à l'adresse du relais (503 sans adresse, 502 refusé). */
async function essaiRelais(requete, env) {
  if (!autorise(requete, env)) return texte("refusé", 401);
  const atelier = atelierDe(env);
  if (!atelier) return texte("atelier absent", 503);
  let r;
  try {
    r = await atelier.envoyerRelais("Atelier : essai du relais des alertes", "Le relais des alertes de l'atelier marche.");
  } catch (e) {
    console.error("relais de l'atelier, essai :", String(e?.name ?? "erreur").slice(0, 60));
    return texte("atelier injoignable : réessayer dans une minute", 503);
  }
  if (r === null) return texte("relais non réglé", 503);
  return r.envoye ? texte("envoyé") : texte(`envoi refusé (${r.code})`, 502);
}

/**
 * Toutes les 5 minutes (triggers.crons) : l'évaluation des alertes, le relais des alertes de l'atelier (après elle, ou
 * deux minutes sans réponse), le relevé de l'atelier (après elle, qui a réveillé son conteneur ; au plus tous les quarts
 * d'heure, releves.js), puis les recharges sous le seuil (Stripe). Et le pont avec les clones des gestionnaires (pont.js),
 * s'il est réglé.
 */
export function declencher(_controle, env, ctx) {
  const atelier = atelierDe(env);
  const evaluation = evaluerAlertes(env, atelier);
  ctx.waitUntil(evaluation);
  ctx.waitUntil(relayerAlertesAtelier(atelier, evaluation));
  if (atelier) {
    // Au plus EVALUATION_MAX_MS, comme le relais : une évaluation qui ne répond pas ne retient pas le relevé.
    let minuteur;
    const delai = new Promise((ok) => (minuteur = setTimeout(ok, EVALUATION_MAX_MS)));
    ctx.waitUntil(Promise.race([evaluation, delai]).finally(() => clearTimeout(minuteur)).then(() => atelier.relever()).catch(() => null));
  }
  ctx.waitUntil(evaluerRecharges(env, atelier));
  if (reglageDuPont(env)) ctx.waitUntil(passerLePont(env));
}

/** Un événement de Stripe bien formé : une signature (t=…,v1=…) et une longueur annoncée, bornée. L'atelier la vérifie. */
export function stripeBienForme(entetes) {
  const longueur = entetes.get("content-length") ?? "";
  return (
    /^t=[0-9]{1,12},(.*,)?v1=[0-9a-f]{64}(,.*)?$/.test(entetes.get("stripe-signature") ?? "") &&
    /^[0-9]{1,9}$/.test(longueur) &&
    Number(longueur) <= TAILLE_STRIPE
  );
}

/** Les événements de Stripe : sans signature bien formée, rien ne réveille l'atelier, qui vérifie la signature lui-même. */
async function stripe(requete, env) {
  if (requete.method !== "POST") return texte("méthode", 405);
  if (!stripeBienForme(requete.headers)) return texte("événement signé attendu", 400);
  const atelier = atelierDe(env);
  return atelier ? atelier.fetch(requete) : texte("atelier absent", 503);
}

export default { fetch: recevoir, scheduled: declencher };
