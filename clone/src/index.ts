// La porte du clone : inscription, sessions, routage vers l'instance du titulaire, facturation, effacement
// (docs/clone-agent/13). Elle ne garde aucun contenu : l'annuaire ne connaît qu'un identifiant opaque, un pays,
// une zone et une offre.

import { fuseauConnu } from "../commun/config";
import type { Env } from "./env";
import { signer, verifier } from "./porte/session";
import { parAdresse, parTitulaire } from "./porte/debit";
import * as admin from "./porte/admin";
import { lire as lireFacturation } from "./porte/facturation";
import * as tresorerie from "./porte/tresorerie";
import { instanceDe } from "./porte/instances";
import { zoneDe } from "./porte/zones";
import type { Domaine, Genre, NiveauAutonomie } from "./titulaire/autonomie";
import { egal, hmac } from "./titulaire/chiffrement";

export { Titulaire } from "./titulaire/instance";

const CORPS_MAX = 64 * 1024;
const COURRIEL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;

const reponse = (corps: unknown, statut = 200) =>
  new Response(JSON.stringify(corps), {
    status: statut,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" },
  });
const erreur = (message: string, statut = 400) => reponse({ erreur: message }, statut);

class Refus extends Error {
  constructor(
    message: string,
    readonly statut = 400,
  ) {
    super(message);
  }
}

/** Le corps d'une requête, lu morceau par morceau : au-delà de `max` octets, la lecture s'arrête (même sans content-length). */
async function lireBorne(r: Request, max: number): Promise<string> {
  if (Number(r.headers.get("content-length") ?? 0) > max) throw new Refus("requête trop grande", 413);
  if (!r.body) return "";
  const lecteur = r.body.getReader();
  const morceaux: Uint8Array[] = [];
  let taille = 0;
  for (;;) {
    const { done, value } = await lecteur.read();
    if (done) break;
    taille += value.byteLength;
    if (taille > max) {
      await lecteur.cancel();
      throw new Refus("requête trop grande", 413);
    }
    morceaux.push(value);
  }
  const tout = new Uint8Array(taille);
  let i = 0;
  for (const m of morceaux) {
    tout.set(m, i);
    i += m.byteLength;
  }
  return new TextDecoder().decode(tout);
}

async function lireCorps(r: Request, max = CORPS_MAX): Promise<Record<string, unknown>> {
  const brut = await lireBorne(r, max);
  if (!brut) return {};
  try {
    const v = JSON.parse(brut);
    if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error();
    return v as Record<string, unknown>;
  } catch {
    throw new Refus("JSON attendu");
  }
}

const texte = (v: unknown, nom: string, max = 4000): string => {
  if (typeof v !== "string" || !v.trim()) throw new Refus(`${nom} attendu`);
  if (v.length > max) throw new Refus(`${nom} trop long`);
  return v.trim();
};

const instance = instanceDe;

/**
 * La naissance d'un titulaire : son clone, sa zone, sa place dans l'annuaire. Appelée par la console (/interne/titulaires),
 * une fois le compte créé et protégé chez elle ; et, en essai seulement, directement (/inscription, avec une session).
 */
async function naissance(env: Env, c: Record<string, unknown>, avecSession: boolean): Promise<Response> {
  const courriel = texte(c.courriel, "courriel", 254).toLowerCase();
  if (!COURRIEL.test(courriel)) throw new Refus("courriel invalide");
  const prenom = texte(c.prenom, "prénom", 40);
  if (!/^[\p{L}][\p{L}' -]{0,39}$/u.test(prenom)) throw new Refus("prénom invalide");
  const pays = texte(c.pays, "pays", 2);
  const consentements = (c.consentements ?? {}) as Record<string, unknown>;
  if (consentements.traitement !== true || consentements.comptes !== true)
    throw new Refus("Deux accords sont nécessaires : le traitement de vos données pour créer votre clone, et la lecture des comptes que vous brancherez.");

  let fuseau: string | undefined;
  if (c.fuseau !== undefined) {
    fuseau = texte(c.fuseau, "fuseau", 64);
    // La même règle que la configuration (commun/config.ts) : un nom de fuseau, pas un décalage.
    try {
      fuseauConnu(fuseau);
    } catch {
      throw new Refus("fuseau horaire inconnu");
    }
  }

  const empreinte = await hmac(env.CLE_ANNUAIRE, `courriel:${courriel}`);
  // Pour la console, la naissance se rejoue sans dommage : un appel dont la réponse s'est perdue retrouve le même titulaire.
  if (!avecSession) {
    const deja = await env.ANNUAIRE.prepare("SELECT id, zone FROM titulaires WHERE empreinte_courriel = ? AND etat = 'actif'").bind(empreinte).first<{ id: string; zone: string }>();
    if (deja) return reponse({ titulaire: deja.id, zone: deja.zone, deja: true });
  }
  const choix = zoneDe(pays, env.ZONES_OUVERTES.split(","), c.accord_ue === true);
  if ("attente" in choix) return reponse({ liste_attente: true, message: choix.attente }, 202);

  // La valve du gratuit : les places gratuites du mois sont comptées (docs/clone-agent/13, « La trésorerie »), dans la
  // même requête que l'écriture, pour que des naissances simultanées ne dépassent jamais le nombre de places.
  const debutMois = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1);
  const titulaire = `t_${[...crypto.getRandomValues(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, "0")).join("")}`;
  let ecrit: D1Result;
  try {
    ecrit = await env.ANNUAIRE.prepare(
      "INSERT INTO titulaires (id, empreinte_courriel, pays, zone, offre, cree_le) SELECT ?, ?, ?, ?, 'free', ? WHERE (SELECT COUNT(*) FROM titulaires WHERE offre = 'free' AND cree_le >= ?) < ?",
    )
      .bind(titulaire, empreinte, pays.toUpperCase(), choix.zone.nom, Date.now(), debutMois, Number(env.PLACES_GRATUITES))
      .run();
  } catch {
    throw new Refus("Un compte existe déjà pour ce courriel.", 409);
  }
  if (!ecrit.meta.changes) return reponse({ liste_attente: true, message: "Les places gratuites du mois sont prises. Vous êtes sur la liste d'attente." }, 202);
  try {
    const stub = await instance(env, titulaire, choix.zone.nom);
    await stub.initialiser({ titulaire, zone: choix.zone.nom, prenom, courriel, offre: "free", fuseau });
  } catch (e) {
    await env.ANNUAIRE.prepare("DELETE FROM titulaires WHERE id = ?").bind(titulaire).run();
    throw e;
  }
  return reponse({ titulaire, zone: choix.zone.nom, ...(avecSession ? { jeton: await signer(env.CLE_SESSION, titulaire, choix.zone.nom) } : {}) }, 201);
}

/**
 * La console seule : un jeton qu'elle seule détient (CLE_CONSOLE, 32 caractères au moins). Les comptes des titulaires vivent
 * chez elle (mot de passe, double authentification) ; la porte ne connaît que l'identifiant opaque qu'elle lui a donné.
 * Ce secret donne tout pouvoir sur les titulaires : il ne vit que dans les secrets de Cloudflare des deux côtés, jamais dans un
 * journal ; une signature de chaque requête (horodatage et corps) est à ajouter si la console change d'hébergeur.
 */
async function consoleAutorisee(env: Env, r: Request): Promise<boolean> {
  if (!env.CLE_CONSOLE || env.CLE_CONSOLE.length < 32) {
    console.log(JSON.stringify({ porte: "cle-console-absente" }));
    return false;
  }
  const entete = r.headers.get("authorization") ?? "";
  if (!entete.startsWith("Bearer ")) return false;
  return egal(await hmac(env.CLE_CONSOLE, entete.slice(7)), await hmac(env.CLE_CONSOLE, env.CLE_CONSOLE));
}

/** Les sessions données à la console sont courtes : elle les renouvelle tant que son compte est connecté. */
const SESSION_CONSOLE_MS = 15 * 60_000;

type Ligne = { id: string; zone: string; generation: number; vu_le: number | null };
const ligneActive = (env: Env, titulaire: string) =>
  env.ANNUAIRE.prepare("SELECT id, zone, generation, vu_le FROM titulaires WHERE id = ? AND etat = 'actif'").bind(titulaire).first<Ligne>();

/**
 * Les gestes de la console sur un titulaire qu'elle a fait naître : lui ouvrir une session (courte), révoquer toutes ses
 * sessions (déconnexion, mot de passe ou double authentification changés), ou l'effacer avec son compte.
 */
async function gesteDeLaConsole(env: Env, r: Request, geste: "session" | "revoquer" | "effacer"): Promise<Response> {
  const corps = await lireCorps(r);
  const titulaire = texte(corps.titulaire, "titulaire", 64);
  const ligne = await ligneActive(env, titulaire);
  if (!ligne) return erreur("titulaire introuvable", 404);
  if (geste === "session") {
    // Un renouvellement présente la session encore valide du même titulaire ; toute autre ouverture est une connexion,
    // notée dans l'instance et visible du titulaire : personne ne peut ouvrir sa session sans qu'il le voie.
    const actuelle = await verifier(env.CLE_SESSION, typeof corps.session === "string" ? corps.session : null);
    if (!actuelle || actuelle.t !== ligne.id || (actuelle.g ?? 0) !== ligne.generation) await (await instance(env, ligne.id, ligne.zone)).noterConnexion();
    return reponse({ jeton: await signer(env.CLE_SESSION, ligne.id, ligne.zone, Date.now(), { g: ligne.generation, dureeMs: SESSION_CONSOLE_MS }) });
  }
  if (geste === "revoquer") {
    await env.ANNUAIRE.prepare("UPDATE titulaires SET generation = generation + 1 WHERE id = ?").bind(ligne.id).run();
    return reponse({ revoque: true });
  }
  const recu = await (await instance(env, ligne.id, ligne.zone)).effacer();
  await effacerDeLAnnuaire(env, ligne.id);
  return reponse(recu);
}

/** Un titulaire effacé : sa ligne de l'annuaire et sa tranche en attente, s'il en a une. */
const effacerDeLAnnuaire = (env: Env, id: string) =>
  env.ANNUAIRE.batch([env.ANNUAIRE.prepare("DELETE FROM tranches WHERE titulaire = ?").bind(id), env.ANNUAIRE.prepare("DELETE FROM titulaires WHERE id = ?").bind(id)]);

/**
 * Les tranches de dépassement à prélever (docs/clone-agent/22), pour la console seule : le titulaire, son client Stripe, le
 * montant, la date de la demande. La console prélève chacune d'avance, avec la clé d'idempotence `tranche:<titulaire>:<date>`
 * (deux lectures de la même demande ne prélèvent qu'une fois) et les métadonnées { titulaire, tranche: "1" } sur la facture.
 */
async function tranchesAPrelever(env: Env): Promise<Response> {
  const l = await env.ANNUAIRE.prepare(
    "SELECT t.titulaire, a.stripe_client AS client, t.montant, t.demandee_le FROM tranches t JOIN titulaires a ON a.id = t.titulaire WHERE a.etat = 'actif' ORDER BY t.demandee_le LIMIT 100",
  ).all<{ titulaire: string; client: string | null; montant: number; demandee_le: number }>();
  return reponse(l.results);
}

/** Les événements de Stripe, signés (`stripe-signature: t=…,v1=…`, HMAC de `t.corps`), refusés au-delà de 5 minutes. */
async function stripe(env: Env, r: Request): Promise<Response> {
  // Sans secret de signature, aucun événement n'est reçu : il se vérifierait avec la clé « undefined ».
  if (!env.STRIPE_SIGNATURE) return erreur("introuvable", 404);
  // Un événement de Stripe pèse quelques kilo-octets : au-delà de 64 Kio, la lecture s'arrête.
  let brut: string;
  try {
    brut = await lireBorne(r, 65_536);
  } catch {
    return erreur("trop grand", 413);
  }
  const parties = Object.fromEntries((r.headers.get("stripe-signature") ?? "").split(",").map((p) => p.split("=") as [string, string]));
  const t = Number(parties.t);
  if (!t || Math.abs(Date.now() / 1000 - t) > 300 || !parties.v1 || !egal(parties.v1, await hmac(env.STRIPE_SIGNATURE, `${t}.${brut}`))) return erreur("signature invalide", 401);
  let evt: unknown;
  try {
    evt = JSON.parse(brut);
  } catch {
    return erreur("JSON attendu", 400);
  }
  // Ce que l'événement fait à l'offre : src/porte/facturation.ts (docs/clone-agent/22).
  const lu = lireFacturation((evt ?? {}) as Record<string, unknown>);
  if (!lu) return erreur("événement sans identifiant", 400);
  if (!lu.geste) return reponse({ recu: true });
  // Le titulaire, par les métadonnées ; sinon par son client Stripe (un renouvellement dont la facture ne les porte pas).
  const ligne = lu.titulaire
    ? await env.ANNUAIRE.prepare("SELECT id, zone FROM titulaires WHERE id = ? AND etat = 'actif'").bind(lu.titulaire).first<{ id: string; zone: string }>()
    : lu.client
      ? await env.ANNUAIRE.prepare("SELECT id, zone FROM titulaires WHERE stripe_client = ? AND etat = 'actif'").bind(lu.client).first<{ id: string; zone: string }>()
      : null;
  if (!ligne) {
    console.log(JSON.stringify({ porte: "stripe-sans-titulaire", genre: lu.geste.genre }));
    return reponse({ ignore: true });
  }
  const stub = await instance(env, ligne.id, ligne.zone);
  // L'instance applique l'événement une seule fois et rend son offre ; l'annuaire la recopie ensuite. Un événement relivré
  // (Stripe le signe à nouveau) ne change donc rien, et une écriture de l'annuaire manquée se rattrape à la relivraison.
  const offre = await stub.appliquerFacturation(lu.id, lu.geste, lu.quand);
  const paiement = lu.geste.genre === "payee" || lu.geste.genre === "recharge";
  await env.ANNUAIRE.prepare("UPDATE titulaires SET offre = ?, stripe_client = COALESCE(?, stripe_client) WHERE id = ?")
    .bind(offre, paiement ? (lu.client ?? null) : null, ligne.id)
    .run();
  // La tranche payée ou refusée n'est plus à prélever.
  if (lu.geste.genre === "tranche" || lu.geste.genre === "tranche_refusee") await env.ANNUAIRE.prepare("DELETE FROM tranches WHERE titulaire = ?").bind(ligne.id).run();
  if (lu.geste.genre === "impaye" || lu.geste.genre === "fin") console.log(JSON.stringify({ porte: "stripe", genre: lu.geste.genre, offre }));
  return reponse({ recu: true });
}

/** Le relevé chiffré de tous les titulaires, pour MEGGA : des nombres, jamais de contenu. */
async function adminAutorise(env: Env, r: Request): Promise<boolean> {
  const jeton = (r.headers.get("authorization") ?? "").replace(/^Bearer /, "");
  return !!env.CLE_ADMIN && egal(await hmac(env.CLE_ADMIN, jeton), await hmac(env.CLE_ADMIN, env.CLE_ADMIN));
}

/** Les routes de MEGGA sur les clones (src/porte/admin.ts) : la clé d'administration, puis des nombres seulement. */
async function routeAdmin(env: Env, r: Request, chemin: string): Promise<Response> {
  if (!(await adminAutorise(env, r))) return erreur("non autorisé", 401);
  if (r.method === "GET" && chemin === "/interne/admin/totaux") return reponse(await admin.totaux(env));
  // La recette du jour des payants contre la dépense du jour en modèles (docs/clone-agent/22) : des nombres seulement.
  if (r.method === "GET" && chemin === "/interne/admin/tresorerie") return reponse(await tresorerie.bilan(env));
  if (r.method === "GET" && chemin === "/interne/admin/titulaire") {
    const f = await admin.fiche(env, (new URL(r.url).searchParams.get("id") ?? "").slice(0, 64));
    return f ? reponse(f) : erreur("titulaire introuvable", 404);
  }
  if (r.method === "POST" && (chemin === "/interne/admin/couper" || chemin === "/interne/admin/relancer")) {
    const titulaire = texte((await lireCorps(r)).titulaire, "titulaire", 64);
    return (await admin.couper(env, titulaire, chemin.endsWith("couper"))) ? reponse({ coupe: chemin.endsWith("couper") }) : erreur("titulaire introuvable", 404);
  }
  if (r.method === "POST" && chemin === "/interne/admin/reenvelopper") {
    const apres = (await lireCorps(r)).apres;
    return reponse(await admin.reenvelopper(env, typeof apres === "string" ? apres.slice(0, 64) : ""));
  }
  return erreur("introuvable", 404);
}

async function releves(env: Env, r: Request): Promise<Response> {
  if (!(await adminAutorise(env, r))) return erreur("non autorisé", 401);
  const lignes = await env.ANNUAIRE.prepare("SELECT id, zone, offre FROM titulaires WHERE etat = 'actif' ORDER BY cree_le LIMIT 50").all<{ id: string; zone: string; offre: string }>();
  const l = [];
  for (const x of lignes.results) l.push({ titulaire: x.id, zone: x.zone, releve: await (await instance(env, x.id, x.zone)).releve() });
  return reponse(l);
}

async function route(env: Env, r: Request): Promise<Response> {
  const url = new URL(r.url);
  const chemin = url.pathname;
  // Déployée avant que ses secrets soient posés (docs/clone-agent/15, étapes 4 et 5), la porte ne répond à rien : une
  // session signée avec une clé absente se signerait avec « undefined ».
  if (env.MODE !== "essai" && [env.CLE_SESSION, env.CLE_ANNUAIRE, env.CLE_ZONE_EUROPE].some((c) => !c)) {
    console.log(JSON.stringify({ porte: "secrets-absents" }));
    return erreur("indisponible", 503);
  }
  const tropVite = () => {
    const rep = erreur("trop de requêtes", 429);
    rep.headers.set("retry-after", "60");
    return rep;
  };
  if ((r.method === "POST" && (chemin === "/inscription" || chemin === "/connexion")) || chemin === "/interne/releves" || chemin.startsWith("/interne/admin/")) {
    const d = await parAdresse(env, r);
    if (d === "sans-adresse") {
      console.log(JSON.stringify({ porte: "debit-sans-adresse" }));
      return erreur("requête refusée");
    }
    if (d === "trop") return tropVite();
  }
  // L'inscription directe ne sert qu'aux essais : en ligne, un titulaire naît par la console, compte protégé d'abord.
  if (r.method === "POST" && chemin === "/inscription") return env.MODE === "essai" ? naissance(env, await lireCorps(r), true) : erreur("introuvable", 404);
  // Les routes des essais (docs/clone-agent/17-essais-c3.md) : en ligne, elles n'existent pas, avant même la session.
  if (chemin.startsWith("/essais/") && env.MODE !== "essai") return erreur("introuvable", 404);
  if (r.method === "POST" && ["/interne/titulaires", "/interne/session", "/interne/revoquer", "/interne/effacer"].includes(chemin)) {
    if (!(await consoleAutorisee(env, r))) return erreur("non autorisé", 401);
    if (chemin !== "/interne/titulaires") return gesteDeLaConsole(env, r, chemin.slice("/interne/".length) as "session" | "revoquer" | "effacer");
    // Les naissances ont leur propre débit : une console en boucle ne vide pas les places gratuites du mois d'un coup.
    // En essai, les parcours font naître bien plus de 5 titulaires par minute : la limite n'y joue pas.
    if (env.MODE !== "essai" && !(await env.DEBIT_NAISSANCES.limit({ key: "console" })).success) {
      console.log(JSON.stringify({ porte: "naissances-trop-vite" }));
      return tropVite();
    }
    return naissance(env, await lireCorps(r), false);
  }
  if (r.method === "GET" && chemin === "/interne/tranches") return (await consoleAutorisee(env, r)) ? tranchesAPrelever(env) : erreur("non autorisé", 401);
  if (r.method === "POST" && chemin === "/connexion")
    return erreur("introuvable", 404);
  if (r.method === "POST" && chemin === "/stripe") return stripe(env, r);
  if (r.method === "GET" && chemin === "/interne/releves") return releves(env, r);
  if (chemin.startsWith("/interne/admin/")) return routeAdmin(env, r, chemin);

  const session = await verifier(env.CLE_SESSION, (r.headers.get("authorization") ?? "").replace(/^Bearer /, "") || null);
  if (!session) return erreur("session absente ou expirée", 401);
  if (!(await parTitulaire(env, session.t))) return tropVite();
  const ligne = await ligneActive(env, session.t);
  // Une session d'une génération passée (révoquée par la console) ne vaut plus rien.
  if (!ligne || ligne.zone !== session.z || (session.g ?? 0) !== ligne.generation) return erreur("compte introuvable", 401);
  // Le jour de la dernière visite (les actifs de la console de MEGGA) : écrit une fois par jour au plus.
  const jour = admin.debutDuJour();
  // Une panne de ce compteur ne fait jamais échouer la requête du titulaire.
  if ((ligne.vu_le ?? 0) < jour) await env.ANNUAIRE.prepare("UPDATE titulaires SET vu_le = ? WHERE id = ?").bind(jour, ligne.id).run().catch(() => undefined);
  const moi = await instance(env, ligne.id, ligne.zone);
  // Un numéro au bout du chemin, ou avant un dernier mot (« /journal/12/annuler »).
  const cle = `${r.method} ${chemin.replace(/\/\d+(?=\/[a-z]+$|$)/, "/:id")}`;
  const id = Number(chemin.match(/\/(\d+)(?:\/[a-z]+)?$/)?.[1]);

  switch (cle) {
    case "GET /moi":
      return reponse(await moi.etat());
    case "POST /accueil":
      return reponse(await moi.accueil(texte((await lireCorps(r)).message, "message")));
    case "POST /accueil/agui": {
      // L'accueil en AG-UI (lot C2.3) : la console y branche CopilotKit, avec la session du titulaire. Seul le dernier
      // message du titulaire compte ; le reste de la conversation est gardé ici, jamais repris de la console.
      // CopilotKit renvoie toute la conversation à chaque tour : 80 messages d'accueil au plus, cartes comprises.
      const c = await lireCorps(r, 1024 * 1024);
      // Le dernier message doit être du titulaire : un tour relancé sans message neuf (régénérer) ne rejoue jamais l'ancien.
      const dernier = Array.isArray(c.messages) ? (c.messages as { role?: unknown; content?: unknown }[]).at(-1) : undefined;
      if (dernier?.role !== "user") throw new Refus("message attendu");
      const contenu = dernier.content;
      const brut = typeof contenu === "string" ? contenu : Array.isArray(contenu) ? contenu.map((p) => (p && typeof p === "object" && (p as { type?: unknown }).type === "text" ? String((p as { text?: unknown }).text ?? "") : "")).join("") : "";
      const id = (v: unknown) => (typeof v === "string" && /^[\w-]{1,100}$/.test(v) ? v : crypto.randomUUID());
      const flux = await moi.accueilFlux(texte(brut.trim(), "message"), { threadId: id(c.threadId), runId: id(c.runId) });
      return new Response(flux, { headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store" } });
    }
    case "GET /accueil":
      return reponse(await moi.etatAccueil());
    case "GET /depassement":
      return reponse(await moi.depassement());
    case "PUT /depassement": {
      const c = await lireCorps(r);
      if (typeof c.actif !== "boolean") throw new Refus("actif : oui ou non");
      if (c.plafond !== undefined && c.plafond !== null && typeof c.plafond !== "number") throw new Refus("plafond : un nombre, ou null pour aucun");
      return reponse(await moi.reglerDepassement({ actif: c.actif, ...(c.plafond !== undefined ? { plafond: c.plafond as number | null } : {}) }));
    }
    case "GET /portrait":
      return reponse(await moi.portrait());
    case "POST /portrait/corriger": {
      const c = await lireCorps(r);
      await moi.corriger({ genre: c.genre as "fait", id: Number(c.id), valeur: typeof c.valeur === "string" ? c.valeur.slice(0, 2000) : undefined, supprimer: c.supprimer === true });
      return reponse({ ok: true });
    }
    case "POST /comptes":
      return reponse(await moi.brancher(texte((await lireCorps(r)).fournisseur, "fournisseur", 40)), 201);
    case "GET /sources":
      return reponse(await moi.sources());
    case "PUT /sources": {
      const c = await lireCorps(r);
      await moi.choisirSource(texte(c.genre, "genre", 40), c.mois === undefined ? undefined : Number(c.mois));
      return reponse(await moi.sources());
    }
    case "POST /sources/arreter": {
      const c = await lireCorps(r);
      await moi.arreterSource(texte(c.genre, "genre", 40), c.effacer === true);
      return reponse(await moi.sources());
    }
    case "POST /comptes/lien": {
      const c = await lireCorps(r);
      return reponse(await moi.lienCompte(texte(c.service, "service", 40), c.ecriture === true));
    }
    case "POST /comptes/retour": {
      const c = await lireCorps(r);
      return reponse(await moi.retourCompte(texte(c.code, "code", 4000), texte(c.etat, "etat", 200)));
    }
    case "GET /ingestion":
      return reponse(await moi.ingestion());
    case "GET /brouillons":
      return reponse(await moi.brouillons());
    case "POST /brouillons":
      return reponse(await moi.preparerBrouillons());
    case "POST /brouillons/:id": {
      const c = await lireCorps(r);
      await moi.deciderBrouillon(id, texte(c.etat, "etat", 20), c.texte === undefined ? undefined : texte(c.texte, "texte", 8000));
      return reponse({ ok: true });
    }
    case "GET /jeu":
      return reponse(await moi.jeu());
    case "POST /jeu":
      return reponse(await moi.commencerJeu());
    case "POST /jeu/tour":
      return reponse(await moi.tourDuJeu());
    case "POST /jeu/repondre": {
      const c = await lireCorps(r);
      if (!Number.isInteger(c.tour) || (c.choix !== "a" && c.choix !== "b")) throw new Refus("tour ou choix invalide");
      return reponse(await moi.repondreJeu(c.tour as number, texte(c.choix, "choix", 1), c.remarque === undefined ? undefined : texte(c.remarque, "remarque", 300)));
    }
    case "POST /essais/ecart": {
      // Les essais seulement (docs/clone-agent/17-essais-c3.md) : en ligne, la route n'existe pas (plus haut).
      const n = Number((await lireCorps(r)).n);
      return reponse(await moi.ecart(Number.isInteger(n) && n > 0 && n <= 20 ? n : 10));
    }
    case "GET /questions":
      return reponse(await moi.questions());
    case "POST /questions/repondre": {
      const c = await lireCorps(r);
      if (!Number.isInteger(c.id) || typeof c.oui !== "boolean") throw new Error("réponse invalide");
      await moi.repondreQuestion(c.id as number, c.oui);
      return reponse({ ok: true });
    }
    case "DELETE /comptes/google":
      return reponse(await moi.debrancher("google"));
    case "GET /outils":
      return reponse(await moi.outilsTiers());
    case "POST /outils": {
      const b = await moi.brancherOutils(texte((await lireCorps(r)).id, "id", 100));
      return reponse(b, "url" in b ? 200 : 201);
    }
    case "GET /applications": {
      const q = new URL(r.url).searchParams;
      return reponse(await moi.applications(q.get("recherche")?.slice(0, 100) || undefined, q.get("curseur")?.slice(0, 500) || undefined));
    }
    case "POST /applications":
      return reponse(await moi.brancherApplication(texte((await lireCorps(r)).slug, "slug", 60)));
    case "POST /applications/retour": {
      const c = await lireCorps(r);
      // Un échec chez Composio peut revenir sans compte : l'essai est quand même clos (et son compte retiré).
      return reponse(await moi.retourApplication(texte(c.etat, "etat", 200), typeof c.compte === "string" ? c.compte.slice(0, 120) : "", texte(c.statut, "statut", 20)), 201);
    }
    case "POST /outils/retour": {
      const c = await lireCorps(r);
      return reponse(await moi.retourOutils(texte(c.code, "code", 4000), texte(c.etat, "etat", 200)), 201);
    }
    case "POST /outils/accepter": {
      const c = await lireCorps(r);
      return reponse(await moi.accepterOutils(texte(c.id, "id", 100), texte(c.empreinte, "empreinte", 64)));
    }
    case "POST /outils/retirer":
      return reponse(await moi.retirerOutils(texte((await lireCorps(r)).id, "id", 100)));
    case "DELETE /comptes/microsoft":
      return reponse(await moi.debrancher("microsoft"));
    case "PUT /autonomie/domaine": {
      const c = await lireCorps(r);
      return reponse(await moi.reglerCurseur(String(c.domaine), String(c.niveau)));
    }
    case "PUT /autonomie": {
      const c = await lireCorps(r);
      return reponse(await moi.reglerAutonomie(c.domaine as Domaine, c.genre as Genre, c.niveau as NiveauAutonomie));
    }
    case "POST /regles": {
      const c = await lireCorps(r);
      return reponse({ id: await moi.ajouterRegle({ texte: texte(c.texte, "texte", 500), domaine: typeof c.domaine === "string" ? c.domaine : undefined, motif: typeof c.motif === "string" ? c.motif : undefined }) }, 201);
    }
    case "POST /messages":
      return reponse(await moi.message(texte((await lireCorps(r)).texte, "texte")));
    case "GET /a-valider":
      return reponse(await moi.aValider());
    case "POST /a-valider/lot": {
      const c = await lireCorps(r);
      if (typeof c.domaine !== "string" || typeof c.genre !== "string") throw new Refus("domaine et genre attendus");
      if (!Array.isArray(c.ids) || !c.ids.length || c.ids.length > 200 || !c.ids.every((x) => Number.isInteger(x) && (x as number) > 0))
        throw new Refus("ids : la liste des propositions vues");
      return reponse(await moi.validerLot(c.domaine, c.genre, c.ids as number[]));
    }
    case "POST /a-valider/:id": {
      const c = await lireCorps(r);
      if (!["oui", "non", "modifier"].includes(String(c.decision))) throw new Refus("décision : oui, non ou modifier");
      return reponse(await moi.trancher(id, c.decision as "oui", typeof c.corps === "string" ? c.corps.slice(0, 20000) : undefined));
    }
    case "GET /conversation": {
      const avant = Number(url.searchParams.get("avant"));
      return reponse(await moi.conversation(Number.isInteger(avant) && avant > 0 ? avant : undefined));
    }
    case "GET /connexions":
      return reponse(await moi.connexions());
    case "GET /journal":
      return reponse(await moi.journal());
    case "POST /journal/:id/annuler":
      return reponse(await moi.annulerEnvoi(id));
    case "GET /notifications":
      return reponse(await moi.notifications());
    case "POST /pause":
      await moi.regler({ pause: (await lireCorps(r)).pause === true });
      return reponse(await moi.etat());
    case "POST /confidentialite": {
      const niveau = (await lireCorps(r)).niveau;
      if (niveau !== "standard" && niveau !== "strict") throw new Refus("niveau : standard ou strict");
      await moi.regler({ niveau });
      return reponse(await moi.etat());
    }
    case "GET /export":
      return reponse(await moi.exporter());
    case "DELETE /compte": {
      const recu = await moi.effacer();
      await effacerDeLAnnuaire(env, ligne.id);
      return reponse({ ...recu, message: "Votre clone et toutes ses données sont effacés. Les copies de récupération de l'hébergeur expirent sous 30 jours." });
    }
    case "POST /demo/mail-entrant": {
      // Simule la notification d'un nouveau mail ; jamais ouverte en production.
      if (env.MODE !== "essai") return erreur("introuvable", 404);
      const c = await lireCorps(r);
      return reponse(await moi.mailEntrant({ de: texte(c.de, "de", 300), sujet: texte(c.sujet, "sujet", 300), corps: texte(c.corps, "corps", 20000) }));
    }
  }
  return erreur("introuvable", 404);
}

export default {
  async fetch(r: Request, env: Env): Promise<Response> {
    try {
      return await route(env, r);
    } catch (e) {
      if (e instanceof Refus) return erreur(e.message, e.statut);
      const m = e instanceof Error ? e.message : String(e);
      // Les erreurs venues de l'instance (réglage inconnu, proposition déjà traitée…) sont des refus lisibles ; le
      // reste ne montre aucun détail.
      // Trop de messages en une minute (instance.ts, debit) : 429, comme le débit de la porte.
      if (m.startsWith("trop de messages")) return erreur(m, 429);
      if (m.startsWith("plafond d'outils tiers")) return erreur(m, 429);
      // Composio en panne, ou la clé de MEGGA refusée : la faute n'est pas au titulaire (502).
      if (/^application : (Composio indisponible|Composio injoignable|clé de MEGGA refusée)/.test(m)) return erreur(m, 502);
      if (/attendu|inconnu|introuvable|déjà|trop|invalide|non disponible|seul le texte|coupé par MEGGA|pas encore sûr|interdit par une règle|non autorisées|à rebrancher|déjà parti|non branché|refusé|n'a pas confirmé|en pause|débranché|incertain|délai|événement introuvable|niveau strict|a changé|injoignable|indisponible|pas de réponse|illisible|redirection|connexion refusée|plafond|accès interdit|^application :|application inconnue/.test(m)) return erreur(m);
      console.log(JSON.stringify({ porte: "erreur", genre: e instanceof Error ? e.name : "inconnue" }));
      return erreur("erreur interne", 500);
    }
  },
  // Chaque heure (triggers de wrangler.jsonc) : la recette du jour posée dans la passerelle, le bilan et l'alerte de trésorerie.
  async scheduled(_c: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(tresorerie.veiller(env).then(() => undefined));
  },
} satisfies ExportedHandler<Env>;
