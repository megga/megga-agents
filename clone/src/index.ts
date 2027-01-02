// La porte du clone : inscription, sessions, routage vers l'instance du titulaire, facturation, effacement
// (docs/clone-agent/13). Elle ne garde aucun contenu : l'annuaire ne connaît qu'un identifiant opaque, un pays,
// une zone et une offre.

import { fuseauConnu } from "../commun/config";
import { estOffre, estPayante, type Offre } from "../commun/offres";
import type { Env } from "./env";
import { preuveRecente, signer, verifier } from "./porte/session";
import { parAdresse, parPhotos, parTitulaire } from "./porte/debit";
import * as admin from "./porte/admin";
import * as alerteService from "./porte/alerte-service";
import * as argent from "./porte/argent";
import * as restauration from "./porte/restauration";
import { debitNaissances } from "./porte/naissances";
import * as parrainage from "./porte/parrainage";
import * as paiement from "./porte/paiement";
import * as veille from "./porte/veille";
import * as effacement from "./porte/effacement";
import * as effacementDouze from "./porte/effacement-douze";
import * as dictee from "./porte/dictee";
import * as portraitPorte from "./porte/portrait";
import * as quotaPortrait from "./porte/quota-portrait";
import * as pont from "./porte/pont";
import { modePaiement, modeVoulu, PanneStripe } from "./porte/stripe";
import { instanceDe } from "./porte/instances";
import { zoneDe } from "./porte/zones";
import type { Domaine, Genre, NiveauAutonomie } from "./titulaire/autonomie";
import { egal, hmac } from "./titulaire/chiffrement";
import { voixOuverte } from "./titulaire/agents";
import { BORNES_DOCUMENTS } from "./titulaire/documents";
import { BORNES_PHOTOS, IDENTIFIANT_PHOTO } from "../commun/photos";
import { BORNES_PIECES, type RefusPiece, refusPiece } from "../commun/pieces";
import { BORNES_TRANSMIS, lireTransmis } from "../commun/transmis";
import { LANGUES_VOIX, VITESSE, VOIX_MONTREES } from "../commun/voix";
import { CORPS_PHOTO, estMultipart, lireMultipart, lirePhoto, MARGE_MULTIPART, reserverEnVol } from "./porte/pieces";
import type { Titulaire } from "./titulaire/instance";
import { estGarde } from "./titulaire/garde";
import type { Ecriture as EcritureGroupes } from "./titulaire/groupes";
import { estTheme } from "./titulaire/theme";
import { sansFournisseur } from "../commun/fournisseur";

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

/** L'identifiant d'une tâche, lu dans un corps (lot G) : la même forme que pour GET /trace. */
function idTache(v: unknown): string {
  if (typeof v !== "string" || !/^[\w-]{1,100}$/.test(v)) throw new Refus("tache invalide");
  return v;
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

/**
 * Les textes transmis d'un agent dans un message (commun/transmis.ts) : validés et bornés comme « texte » ; aucun, undefined.
 * En formulaire, la liste arrive en JSON dans un champ.
 */
function transmisDe(v: unknown, enJson = false): string[] | undefined {
  let brut = v;
  if (enJson && typeof v === "string") {
    if (v.length > BORNES_TRANSMIS.json) throw new Refus("transmis invalide");
    try {
      brut = JSON.parse(v);
    } catch {
      throw new Refus("transmis invalide");
    }
    // Une liste, jamais une chaîne JSON prise pour un champ absent.
    if (brut === undefined || brut === null) throw new Refus("transmis invalide");
  }
  const l = lireTransmis(brut);
  if (!l) throw new Refus("transmis invalide");
  return l.length ? l : undefined;
}

const instance = instanceDe;

/**
 * Le corps brut d'une requête, lu une fois : null au-delà de `max` octets, annoncés (content-length) ou reçus (la lecture
 * s'arrête au premier morceau de trop).
 */
async function lireOctets(r: Request, max: number): Promise<Uint8Array | null> {
  const annonce = Number(r.headers.get("content-length") ?? NaN);
  if (annonce > max) return null;
  if (!r.body) return new Uint8Array(0);
  const lecteur = r.body.getReader();
  // La taille annoncée n'est pas crue (elle ne sert qu'à refuser d'emblée) : le tampon part de 64 Kio et grandit par
  // doublement jusqu'à `max`, au fil de ce qui arrive vraiment.
  let tampon = new Uint8Array(Math.min(max, 64 * 1024));
  let taille = 0;
  for (;;) {
    const { done, value } = await lecteur.read();
    if (done) break;
    if (taille + value.byteLength > max) {
      await lecteur.cancel().catch(() => undefined);
      return null;
    }
    if (taille + value.byteLength > tampon.length) {
      const plus = new Uint8Array(Math.min(max, Math.max(tampon.length * 2, taille + value.byteLength)));
      plus.set(tampon.subarray(0, taille));
      tampon = plus;
    }
    tampon.set(value, taille);
    taille += value.byteLength;
  }
  return taille === tampon.length ? tampon : tampon.slice(0, taille);
}

/**
 * Les dépôts de documents en cours, par titulaire, dans cet isolat de la porte (partagé entre titulaires) : chacun garde
 * jusqu'à 10 Mio en mémoire le temps d'être lu ; au-delà de ENVOIS_SIMULTANES, refusé (429).
 */
const envoisEnCours = new Map<string, number>();
const ENVOIS_SIMULTANES = 2;
/** Les lectures qui ont leur propre débit (porte/debit.ts, parPhotos). */
const LECTURES_PHOTOS = new Set(["GET /photos/:photo", "GET /photos/:photo/vignette", "GET /a-valider/:id/photos"]);

/** Le nom d'un fichier dans l'en-tête x-nom, encodé en URI : null s'il manque, s'il est trop long ou mal encodé. */
function nomEnTete(r: Request, max: number): string | null {
  const brut = r.headers.get("x-nom");
  // Un caractère encodé tient en douze signes au plus (quatre octets en %XX).
  if (!brut || brut.length > max * 12) return null;
  try {
    return decodeURIComponent(brut);
  } catch {
    return null;
  }
}

/** Le refus d'une pièce jointe (lot H, commun/pieces.ts) : son code, le champ, et la place de la pièce quand il la vise. */
const refusDePiece = (x: RefusPiece) => reponse({ erreur: x.erreur, champ: x.champ, ...(x.rang === undefined ? {} : { rang: x.rang }) }, x.statut);

/**
 * Une demande avec des pièces jointes (lot H, commun/pieces.ts), au clone (l'agent 1) ou à l'un de ses agents : le corps
 * multipart lu et borné avant d'être découpé, puis passé tel quel à l'instance, qui seule en tire le texte et les dépose. Le texte suit les
 * règles du JSON ; vide, il faut au moins une pièce. Comme un dépôt de document, il compte dans les envois en cours.
 */
async function demandeAvecPieces(r: Request, moi: DurableObjectStub<Titulaire>, titulaire: string, agent: number): Promise<Response> {
  const enCours = envoisEnCours.get(titulaire) ?? 0;
  if (enCours >= ENVOIS_SIMULTANES) return erreur("trop de messages : réessayez dans une minute", 429);
  // Le budget de l'isolat (porte/pieces.ts, PIECES_EN_VOL) : la taille annoncée, ou la plus grande permise sans annonce.
  const max = BORNES_PIECES.total + MARGE_MULTIPART;
  const annonce = Number(r.headers.get("content-length") ?? NaN);
  const rendre = reserverEnVol(Number.isFinite(annonce) && annonce >= 0 ? Math.min(annonce, max) : max);
  if (!rendre) return erreur("trop de messages : réessayez dans une minute", 429);
  envoisEnCours.set(titulaire, enCours + 1);
  try {
    // Le corps dans une boîte que lireMultipart vide dès qu'il est découpé.
    const corps = { octets: await lireOctets(r, max) };
    if (!corps.octets) return refusDePiece(refusPiece("pieces_trop_lourdes"));
    const lu = await lireMultipart(corps, r.headers.get("content-type") ?? "");
    if ("erreur" in lu) return refusDePiece(lu);
    const photos = photosDe(lu.photos, true);
    if (photos && "erreur" in photos) return refusDePiece(photos);
    if (!lu.pieces.length) {
      rendre();
      return await demande({ texte: lu.texte, transmis: transmisDe(lu.transmis, true), photos }, moi, agent);
    }
    const brut = typeof lu.texte === "string" ? lu.texte : "";
    if (brut.length > 4000) throw new Refus("texte trop long");
    const transmis = transmisDe(lu.transmis, true);
    // Les pièces partent avec l'appel (sérialisées à l'envoi) : la porte n'en garde plus rien pendant la tâche.
    const appel = moi.messagePieces(agent, brut.trim(), lu.pieces, transmis, photos);
    lu.pieces = [];
    rendre();
    const x = await appel;
    if ("statut" in x) return "champ" in x ? refusDePiece(x) : erreur(x.erreur, x.statut);
    return reponse(x);
  } finally {
    rendre();
    const reste = (envoisEnCours.get(titulaire) ?? 1) - 1;
    if (reste > 0) envoisEnCours.set(titulaire, reste);
    else envoisEnCours.delete(titulaire);
  }
}

/**
 * Les photos d'un message, ou celles qu'une proposition garde (commun/photos.ts) : leurs identifiants, 1 à 20 ; aucune, undefined.
 * En formulaire, la liste arrive en JSON dans un champ. L'instance dit si elles sont à cet agent.
 */
function photosDe(v: unknown, enJson = false): string[] | undefined | RefusPiece {
  if (v === undefined) return undefined;
  let l: unknown = v;
  if (enJson)
    try {
      l = JSON.parse(String(v));
    } catch {
      throw new Refus("photos invalides");
    }
  if (Array.isArray(l) && l.length > BORNES_PHOTOS.nombre) return refusPiece("trop_de_pieces");
  if (!Array.isArray(l) || !l.length || !l.every((x): x is string => typeof x === "string" && IDENTIFIANT_PHOTO.test(x)) || new Set(l).size !== l.length) throw new Refus("photos invalides");
  return l;
}

/** Les photos vues, portées par un « oui » : mal formée, la liste n'est celle d'aucune carte. */
const listeVue = (v: unknown): string[] | undefined => (Array.isArray(v) && v.length <= BORNES_PHOTOS.nombre && v.every((x): x is string => typeof x === "string") ? v : undefined);

/** Une demande en JSON, au clone (l'agent 1) ou à l'un de ses agents, avec ou sans photos ; avec, son texte peut être vide. */
async function demande(c: Record<string, unknown>, moi: DurableObjectStub<Titulaire>, agent: number): Promise<Response> {
  const photos = photosDe(c.photos);
  if (photos && "erreur" in photos) return refusDePiece(photos);
  const t = photos && (c.texte === undefined || (typeof c.texte === "string" && !c.texte.trim())) ? "" : texte(c.texte, "texte");
  const x = await moi.messageAgent(agent, t, transmisDe(c.transmis), photos);
  return "statut" in x ? erreur(x.erreur, x.statut) : reponse(x);
}

/** Les octets d'une photo, pour l'app seule : jamais gardés par un cache, jamais lus comme une page. */
const octetsDePhoto = (x: { type: string; octets: Uint8Array } | null) =>
  x
    ? new Response(x.octets as Uint8Array<ArrayBuffer>, {
        headers: { "content-type": x.type, "cache-control": "private, no-store", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox" },
      })
    : erreur("introuvable", 404);

/** Un nom de fichier pour filename* (RFC 8187) : encodeURIComponent laisse ' ( ) *, qui n'y sont pas permis. */
const nomRfc8187 = (nom: string) => encodeURIComponent(nom).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/**
 * La naissance d'un titulaire : son clone, sa zone, sa place dans l'annuaire. Appelée par la console (/interne/titulaires),
 * une fois le compte créé et protégé chez elle ; et, en essai seulement, directement (/inscription, avec une session).
 */
async function naissance(env: Env, c: Record<string, unknown>, avecSession: boolean): Promise<Response> {
  const courriel = texte(c.courriel, "courriel", 254).toLowerCase();
  if (!COURRIEL.test(courriel)) throw new Refus("courriel invalide");
  const prenom = texte(c.prenom, "prénom", 40);
  if (!PRENOM.test(prenom)) throw new Refus("prénom invalide");
  const pays = texte(c.pays, "pays", 2);
  const consentements = (c.consentements ?? {}) as Record<string, unknown>;
  if (consentements.traitement !== true || consentements.comptes !== true)
    throw new Refus("Deux accords sont nécessaires : le traitement de vos données pour créer votre clone, et la lecture des comptes que vous connecterez.");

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
    if (deja) {
      const p = await parrainage.rattacher(env, deja.id, c.parrain, true);
      return reponse({ titulaire: deja.id, zone: deja.zone, deja: true, ...(p ? { parrainage: p } : {}) });
    }
  }
  const choix = zoneDe(pays, env.ZONES_OUVERTES.split(","), c.accord_ue === true);
  // Pas de liste d'attente (Julien, 01.12.2026) : un pays hors des zones ouvertes est refusé.
  if ("refus" in choix) throw new Refus(choix.refus, 403);

  // La valve du gratuit : les places gratuites du mois sont comptées (docs/clone-agent/13, « La trésorerie »), dans la
  // même requête que l'écriture, pour que des naissances simultanées ne dépassent jamais le nombre de places. Paiement ouvert
  // (lot 3 de l'audit, décision D) : plus d'offre gratuite ; chacun naît sans abonnement et passe par « Votre essai » (les
  // places bornent alors les essais du mois, src/porte/paiement.ts). En « test », seuls les titulaires désignés paient : la
  // naissance reste celle d'avant.
  const debutMois = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1);
  const titulaire = `t_${[...crypto.getRandomValues(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, "0")).join("")}`;
  const payant = modeVoulu(env) === "reel";
  const offreDeNaissance: Offre = payant ? "aucune" : "free";
  let ecrit: D1Result;
  try {
    // Paiement réel : la naissance n'est bornée que par le débit (les places bornent les essais) ; PLACES_GRATUITES à 0 ferme
    // les inscriptions.
    ecrit = await (payant
      ? env.ANNUAIRE.prepare("INSERT INTO titulaires (id, empreinte_courriel, pays, zone, offre, statut, cree_le) SELECT ?, ?, ?, ?, 'aucune', 'sans', ? WHERE ? > 0").bind(
          titulaire, empreinte, pays.toUpperCase(), choix.zone.nom, Date.now(), Number(env.PLACES_GRATUITES),
        )
      : env.ANNUAIRE.prepare(
          "INSERT INTO titulaires (id, empreinte_courriel, pays, zone, offre, cree_le) SELECT ?, ?, ?, ?, 'free', ? WHERE (SELECT COUNT(*) FROM titulaires WHERE offre = 'free' AND cree_le >= ?) < ?",
        ).bind(titulaire, empreinte, pays.toUpperCase(), choix.zone.nom, Date.now(), debutMois, Number(env.PLACES_GRATUITES))
    ).run();
  } catch {
    throw new Refus("Un compte existe déjà pour ce courriel.", 409);
  }
  if (!ecrit.meta.changes) throw new Refus("places gratuites prises", 403);
  try {
    const stub = await instance(env, titulaire, choix.zone.nom);
    await stub.initialiser({ titulaire, zone: choix.zone.nom, prenom, courriel, offre: offreDeNaissance, fuseau });
  } catch (e) {
    await env.ANNUAIRE.prepare("DELETE FROM titulaires WHERE id = ?").bind(titulaire).run();
    throw e;
  }
  // Le parrainage (docs/parrainage.md) : un code mauvais ou une panne n'empêchent jamais la naissance.
  const p = await parrainage.rattacher(env, titulaire, c.parrain);
  // L'inscription d'essai vaut une authentification forte : le titulaire vient de prouver qui il est.
  return reponse({ titulaire, zone: choix.zone.nom, ...(p ? { parrainage: p } : {}), ...(avecSession ? { jeton: await signer(env.CLE_SESSION, titulaire, choix.zone.nom, Date.now(), { f: Date.now() }) } : {}) }, 201);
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

/**
 * La visite du jour (les actifs de la console de MEGGA) : écrite une fois par jour au plus. Elle lève aussi la veille
 * (src/porte/veille.ts) et l'avis des onze mois (src/porte/effacement.ts) : l'effacement recule de douze mois, un nouvel avis
 * dira la nouvelle date. Une panne ne fait jamais échouer la requête du titulaire.
 */
async function marquerVisite(env: Env, ligne: Ligne, jour = admin.debutDuJour()): Promise<void> {
  if ((ligne.vu_le ?? 0) < jour)
    await env.ANNUAIRE.prepare("UPDATE titulaires SET vu_le = ?, veille_le = NULL, avis_effacement_le = NULL WHERE id = ? AND etat = 'actif'").bind(jour, ligne.id).run().catch(() => undefined);
}
const ligneActive = (env: Env, titulaire: string) =>
  env.ANNUAIRE.prepare("SELECT id, zone, generation, vu_le FROM titulaires WHERE id = ? AND etat = 'actif'").bind(titulaire).first<Ligne>();

/**
 * La nouvelle adresse d'un titulaire (docs/clone-agent/24, « Changer d'e-mail ») : la console l'a vérifiée (un code à l'adresse
 * actuelle, un code à la nouvelle). L'annuaire d'abord : son empreinte reste unique, et une adresse déjà prise est refusée
 * (409) sans que rien change. Puis l'instance, qui reconnaît son titulaire dans les mails ; si elle échoue, l'annuaire reprend
 * l'ancienne empreinte. Rejoué avec la même adresse, rien ne change. La console révoque ensuite les sessions.
 */
async function changerCourriel(env: Env, r: Request): Promise<Response> {
  const corps = await lireCorps(r);
  const titulaire = texte(corps.titulaire, "titulaire", 64);
  const courriel = texte(corps.courriel, "courriel", 254).toLowerCase();
  if (!COURRIEL.test(courriel)) throw new Refus("courriel invalide");
  const ligne = await env.ANNUAIRE.prepare("SELECT id, zone, empreinte_courriel FROM titulaires WHERE id = ? AND etat = 'actif'")
    .bind(titulaire)
    .first<{ id: string; zone: string; empreinte_courriel: string }>();
  if (!ligne) return erreur("titulaire introuvable", 404);
  const empreinte = await hmac(env.CLE_ANNUAIRE, `courriel:${courriel}`);
  try {
    await env.ANNUAIRE.prepare("UPDATE titulaires SET empreinte_courriel = ? WHERE id = ?").bind(empreinte, ligne.id).run();
  } catch {
    throw new Refus("adresse indisponible", 409);
  }
  try {
    await (await instance(env, ligne.id, ligne.zone)).changerCourriel(courriel);
  } catch (e) {
    await env.ANNUAIRE.prepare("UPDATE titulaires SET empreinte_courriel = ? WHERE id = ?").bind(ligne.empreinte_courriel, ligne.id).run();
    throw e;
  }
  // Les reçus et les factures de Stripe suivent la nouvelle adresse (lot 3 de l'audit) ; une panne ne défait rien.
  await paiement.changerAdresse(env, ligne.id, courriel);
  // Le pont avec une entreprise se fait par l'adresse : il s'éteint avec l'ancienne (src/porte/pont.ts).
  await pont.eteindreApresChangement(env, ligne.id, ligne.zone).catch(() => console.log(JSON.stringify({ porte: "pont-a-eteindre" })));
  return reponse({ change: true });
}

/** Un prénom : des lettres, l'apostrophe, l'espace et le trait d'union, 40 au plus. */
const PRENOM = /^[\p{L}][\p{L}' -]{0,39}$/u;

/**
 * Le nouveau prénom d'un titulaire (docs/clone-agent/24, étape 1), dit par la console après la preuve d'identité : celui de
 * l'instance, que le clone emploie. L'annuaire ne le garde pas.
 */
async function changerPrenom(env: Env, r: Request): Promise<Response> {
  const corps = await lireCorps(r);
  const titulaire = texte(corps.titulaire, "titulaire", 64);
  const prenom = texte(corps.prenom, "prénom", 40).trim();
  if (!PRENOM.test(prenom)) throw new Refus("prénom invalide");
  const ligne = await env.ANNUAIRE.prepare("SELECT id, zone FROM titulaires WHERE id = ? AND etat = 'actif'").bind(titulaire).first<{ id: string; zone: string }>();
  if (!ligne) return erreur("titulaire introuvable", 404);
  await (await instance(env, ligne.id, ligne.zone)).changerPrenom(prenom);
  return reponse({ change: true });
}

/**
 * Le thème des e-mails d'un titulaire, lu par la console quand elle lui écrit (un code, une alerte de sécurité) : clair,
 * sombre ou systeme (titulaire/theme.ts, themeCourriel). Une lecture seule : le titulaire le change dans l'app, par sa
 * session (PUT /reglages/theme).
 */
async function themeDesCourriels(env: Env, r: Request): Promise<Response> {
  const titulaire = texte((await lireCorps(r)).titulaire, "titulaire", 64);
  const ligne = await ligneActive(env, titulaire);
  if (!ligne) return erreur("titulaire introuvable", 404);
  const t = await (await instance(env, ligne.id, ligne.zone)).theme();
  return reponse({ theme: estTheme(t) ? t : "clair" });
}

/** Les genres d'événement que la console dit (docs/clone-agent/24) : des mots courts, jamais un texte libre. */
const GENRE_ACTIVITE = /^[a-z][a-z_]{1,39}$/;
/** Un événement rejoué par la console arrive au plus 7 jours après : au-delà, il est refusé. */
const ACTIVITE_RETARD_MS = 7 * 24 * 3600_000;

/**
 * Un événement de sécurité du compte (docs/clone-agent/24, étape 3), dit par la console : une connexion de la personne, une
 * modification du compte. L'appareil et la ville sont des textes courts, jamais une adresse IP. L'heure est celle de
 * l'événement (la console rejoue ce que l'instance n'a pas reçu), jamais dans le futur ni plus vieille que 7 jours.
 */
async function noterActivite(env: Env, r: Request): Promise<Response> {
  const corps = await lireCorps(r);
  const titulaire = texte(corps.titulaire, "titulaire", 64);
  const genre = texte(corps.genre, "genre", 40);
  if (!GENRE_ACTIVITE.test(genre)) throw new Refus("genre invalide");
  const facultatif = (v: unknown, nom: string) => (v === undefined || v === null || v === "" ? undefined : texte(v, nom, 80));
  const appareil = facultatif(corps.appareil, "appareil");
  const ville = facultatif(corps.ville, "ville");
  const maintenant = Date.now();
  const le = corps.le === undefined ? maintenant : Number(corps.le);
  if (!Number.isInteger(le) || le > maintenant + 60_000 || maintenant - le > ACTIVITE_RETARD_MS) throw new Refus("heure invalide");
  const ligne = await ligneActive(env, titulaire);
  if (!ligne) return erreur("titulaire introuvable", 404);
  // Un événement de sécurité du compte (une connexion à la console) est un retour : la visite se marque comme ailleurs, sinon
  // l'instance refuserait l'effacement (« retour ») sans que l'annuaire relance jamais la veille ni l'avis.
  await marquerVisite(env, ligne);
  await (await instance(env, ligne.id, ligne.zone)).noterActivite({ le, genre, appareil, ville });
  return reponse({ note: true });
}

/**
 * Les gestes de la console sur un titulaire qu'elle a fait naître : lui ouvrir une session (courte), révoquer toutes ses
 * sessions (déconnexion, mot de passe ou double authentification changés), ou l'effacer avec son compte.
 */
async function gesteDeLaConsole(env: Env, r: Request, geste: "session" | "revoquer" | "effacer"): Promise<Response> {
  const corps = await lireCorps(r);
  const titulaire = texte(corps.titulaire, "titulaire", 64);
  const ligne = await ligneActive(env, titulaire);
  if (!ligne) return erreur("titulaire introuvable", 404);
  // L'effacement arrête l'abonnement chez Stripe d'abord (lot 3 de l'audit) : jamais un abonnement sans titulaire.
  if (geste === "effacer") await paiement.arreterPourEffacement(env, ligne.id);
  if (geste === "session") {
    // Une session ouverte ou renouvelée par la console est un retour (src/porte/effacement-douze.ts), même sans requête au clone.
    await marquerVisite(env, ligne);
    if ((ligne.vu_le ?? 0) < admin.debutDuJour()) await (await instance(env, ligne.id, ligne.zone)).noterVisite(admin.debutDuJour());
    // Un renouvellement présente la session encore valide du même titulaire ; toute autre ouverture est une connexion,
    // notée dans l'instance et visible du titulaire : personne ne peut ouvrir sa session sans qu'il le voie.
    const actuelle = await verifier(env.CLE_SESSION, typeof corps.session === "string" ? corps.session : null);
    if (!actuelle || actuelle.t !== ligne.id || (actuelle.g ?? 0) !== ligne.generation) await (await instance(env, ligne.id, ligne.zone)).noterConnexion();
    // La preuve que la console vient de recevoir (clé d'accès, code de l'application ; le code reçu par courriel pour un compte
    // qui n'a ni l'une ni l'autre), en millisecondes ; sinon, celle de la session renouvelée. Jamais dans le futur : quelques
    // secondes d'avance de l'horloge de la console sont ramenées à maintenant, au-delà elle est ignorée. Jamais plus vieille
    // que 12 heures.
    const dite = Number(corps.forte_le);
    const maintenant = Date.now();
    const f = Number.isFinite(dite) && dite <= maintenant + 5_000 && maintenant - dite < 12 * 3600_000 ? Math.min(dite, maintenant) : actuelle && actuelle.t === ligne.id ? actuelle.f : undefined;
    return reponse({ jeton: await signer(env.CLE_SESSION, ligne.id, ligne.zone, Date.now(), { g: ligne.generation, dureeMs: SESSION_CONSOLE_MS, ...(f ? { f } : {}) }) });
  }
  if (geste === "revoquer") {
    await env.ANNUAIRE.prepare("UPDATE titulaires SET generation = generation + 1 WHERE id = ?").bind(ligne.id).run();
    return reponse({ revoque: true });
  }
  const recu = await (await instance(env, ligne.id, ligne.zone)).effacer();
  await env.ANNUAIRE.batch([env.ANNUAIRE.prepare("DELETE FROM titulaires WHERE id = ?").bind(ligne.id), ...parrainage.aEffacer(env, ligne.id), ...dictee.aEffacer(env, ligne.id), ...quotaPortrait.aEffacer(env, ligne.id), ...pont.aEffacer(env, ligne.id)]);
  return reponse(recu);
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
  const parties = (r.headers.get("stripe-signature") ?? "").split(",").map((p) => p.split("=") as [string, string]);
  const t = Number(parties.find(([k]) => k === "t")?.[1]);
  // Pendant le changement d'un secret, Stripe signe avec chacun (un « v1 » par secret actif) : une seule qui va suffit.
  const v1 = parties.filter(([k, v]) => k === "v1" && v).map(([, v]) => v).slice(0, 5);
  const attendue = await hmac(env.STRIPE_SIGNATURE, `${t}.${brut}`);
  if (!t || Math.abs(Date.now() / 1000 - t) > 300 || !v1.length || !v1.some((v) => egal(v, attendue))) return erreur("signature invalide", 401);
  const evt = JSON.parse(brut) as {
    id?: string;
    type: string;
    livemode?: boolean;
    data: { object: { metadata?: Record<string, string>; customer?: string; payment_status?: string; amount_paid?: number; amount_total?: number } };
  };
  if (typeof evt.id !== "string" || !evt.id) return erreur("événement sans identifiant", 400);
  // Paiement ouvert (lot 3 de l'audit) : l'abonnement est relu chez Stripe et appliqué (src/porte/paiement.ts). Paiement coupé :
  // la lecture d'avant, par les seules métadonnées de l'événement.
  if (modeVoulu(env) !== "coupe") {
    try {
      return reponse(await paiement.evenement(env, evt as Parameters<typeof paiement.evenement>[1]));
    } catch (e) {
      console.log(JSON.stringify({ porte: "stripe-evenement-a-reprendre", genre: e instanceof Error ? e.name : "inconnue" }));
      return erreur("à reprendre", 503);
    }
  }
  // La lecture d'avant ne vaut que pour un événement réel : un événement de test, signé par le secret d'un point d'arrivée
  // de test, ne donne ni offre ni crédits en production (audit du 21.12.2026).
  if (evt.livemode !== true) return reponse({ ignore: true });
  const meta = evt.data.object.metadata ?? {};
  const ligne = meta.titulaire
    ? await env.ANNUAIRE.prepare("SELECT id, zone FROM titulaires WHERE id = ? AND etat = 'actif'").bind(meta.titulaire).first<{ id: string; zone: string }>()
    : null;
  if (!ligne) return reponse({ ignore: true });
  const stub = await instance(env, ligne.id, ligne.zone);
  // L'instance applique l'événement une seule fois et rend son offre ; l'annuaire la recopie ensuite. Un événement relivré
  // (Stripe le signe à nouveau) ne change donc rien, et une écriture de l'annuaire manquée se rattrape à la relivraison.
  // Un paiement encaissé seulement : un prélèvement SEPA ou un virement rend la session « completed » mais « unpaid » ; il ne
  // compte qu'à « async_payment_succeeded » (relecture de l'audit, 25.11.2026).
  const paye =
    (evt.type === "checkout.session.completed" && (evt.data.object.payment_status ?? "paid") !== "unpaid") ||
    evt.type === "checkout.session.async_payment_succeeded" ||
    evt.type === "invoice.paid";
  const f = paye && meta.recharge === "1" ? { recharge: true } : paye && estOffre(meta.offre) ? { offre: meta.offre as Offre } : evt.type === "customer.subscription.deleted" ? { offre: "free" as Offre } : null;
  if (f) {
    const offre = await stub.appliquerFacturation(evt.id, f);
    await env.ANNUAIRE.prepare("UPDATE titulaires SET offre = ?, stripe_client = COALESCE(?, stripe_client) WHERE id = ?")
      .bind(offre, paye ? (evt.data.object.customer ?? null) : null, ligne.id)
      .run();
    // Le parrainage (docs/parrainage.md) : au paiement réel d'une offre, jamais d'une recharge ni d'un essai gratuit. Un
    // don en échec rend 503 : Stripe relivre, et seul ce qui manque est repris.
    if (paye && "offre" in f && f.offre !== "free" && parrainage.paiementReel(evt.data.object))
      try {
        await parrainage.recompenser(env, ligne.id);
      } catch {
        console.log(JSON.stringify({ porte: "parrainage-recompense-en-panne" }));
        return erreur("parrainage à reprendre", 503);
      }
  }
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
  // La veille (src/porte/veille.ts) : ce que le passage ferait maintenant, toujours à vide (rien n'est écrit, aucun avis).
  // Des identifiants opaques, pas seulement des nombres : la liste des comptes qu'il toucherait, à lire avant de l'ouvrir.
  // Jusqu'à 200 lectures chez Stripe par appel : à ne pas appeler en boucle.
  if (r.method === "GET" && chemin === "/interne/admin/veille") return reponse(await veille.passage(env, Date.now(), "a-vide"));
  // L'avis des onze mois (src/porte/effacement.ts) : ce que le passage ferait maintenant, toujours à vide (rien n'est écrit,
  // aucun avis), avec la date qu'il annoncerait. Jusqu'à 200 lectures chez Stripe par appel : à ne pas appeler en boucle.
  if (r.method === "GET" && chemin === "/interne/admin/effacement") return reponse(await effacement.passage(env, Date.now(), "a-vide"));
  // L'effacement à douze mois (src/porte/effacement-douze.ts) : la liste des comptes que le passage effacerait maintenant,
  // TOUJOURS à vide (rien n'est écrit ni effacé), avec les refus de l'instance et leur raison. À lire avant toute ouverture.
  if (r.method === "GET" && chemin === "/interne/admin/effacement-douze-mois")
    return reponse(await effacementDouze.passage(env, Date.now(), "a-vide"));
  // Les effacements à douze mois finis (src/porte/effacement-douze.ts, effacesFinis), décidés depuis `depuis` (ms), par
  // pages : la console y retrouve les comptes à fermer chez elle. Lecture seule, des identifiants opaques et des instants.
  if (r.method === "GET" && chemin === "/interne/admin/effaces") {
    const q = new URL(r.url).searchParams;
    const depuis = Number(q.get("depuis") ?? 0);
    return reponse(await effacementDouze.effacesFinis(env, (q.get("apres") ?? "").slice(0, 64), Number.isSafeInteger(depuis) && depuis > 0 ? depuis : 0));
  }
  if (r.method === "GET" && chemin === "/interne/admin/titulaire") {
    const f = await admin.fiche(env, (new URL(r.url).searchParams.get("id") ?? "").slice(0, 64));
    return f ? reponse(f) : erreur("titulaire introuvable", 404);
  }
  // La grille de la console (décision de Julien du 06.12.2026) : en POST, pour que les identifiants trouvés par une
  // recherche d'e-mail ne passent jamais dans une adresse.
  if (r.method === "POST" && chemin === "/interne/admin/titulaires") {
    try {
      return reponse(await admin.pageTitulaires(env, await lireCorps(r)));
    } catch (e) {
      if (e instanceof admin.RefusPage) return erreur(e.message, 400);
      throw e;
    }
  }
  if (r.method === "POST" && (chemin === "/interne/admin/couper" || chemin === "/interne/admin/relancer")) {
    const titulaire = texte((await lireCorps(r)).titulaire, "titulaire", 64);
    return (await admin.couper(env, titulaire, chemin.endsWith("couper"))) ? reponse({ coupe: chemin.endsWith("couper") }) : erreur("titulaire introuvable", 404);
  }
  // L'accès offert à un membre de l'équipe (lot 3 de l'audit, décision D) : une offre sans paiement, ou null pour le retirer.
  if (r.method === "POST" && chemin === "/interne/admin/offert") {
    const c = await lireCorps(r);
    const titulaire = texte(c.titulaire, "titulaire", 64);
    if (c.offre !== null && !estPayante(c.offre)) throw new Refus("offre : plus, pro, ultra ou null");
    const ligne = await ligneActive(env, titulaire);
    if (!ligne) return erreur("titulaire introuvable", 404);
    if (modePaiement(env, ligne.id) === "coupe") return erreur("paiement fermé", 409);
    const etat = await (await instance(env, ligne.id, ligne.zone)).offrirAcces(c.offre);
    const offre = (await (await instance(env, ligne.id, ligne.zone)).abonnement()).offre;
    // `sans_le` suit `statut` dans la même écriture, pour que les deux ne puissent pas diverger : l'instant où un
    // abonnement prend fin, rien quand il reprend, et inchangé tant que le compte reste sans abonnement (un compte né
    // `sans` n'a jamais été abonné, donc pas de date : conditions, section 11, et `clone/migrations/0008_veille.sql`).
    await env.ANNUAIRE.prepare(`UPDATE titulaires SET statut = ?, offre = ?, ${paiement.MAJ_SANS_LE} WHERE id = ?`)
      .bind(etat, offre ?? "aucune", ...paiement.valeursSansLe(etat, modePaiement(env, ligne.id), Date.now()), ligne.id)
      .run();
    return reponse({ etat });
  }
  // L'argent des clones pour l'équipe (lot 3 de l'audit, 3.6, src/porte/argent.ts) : la grille, l'argent d'un titulaire
  // (abonnement, crédits, factures), rembourser une facture par un avoir, offrir des crédits, le lien de son portail de Stripe.
  if (r.method === "GET" && chemin === "/interne/admin/grille") return reponse(argent.grille());
  if (r.method === "GET" && chemin === "/interne/admin/argent") {
    const a = await argent.lire(env, (new URL(r.url).searchParams.get("id") ?? "").slice(0, 64));
    return a ? reponse(a) : erreur("titulaire introuvable", 404);
  }
  if (r.method === "POST" && chemin === "/interne/admin/rembourser") return reponse(await argent.rembourser(env, await lireCorps(r)));
  if (r.method === "POST" && chemin === "/interne/admin/credits") return reponse(await argent.offrir(env, await lireCorps(r)));
  if (r.method === "POST" && chemin === "/interne/admin/portail") return reponse(await argent.portail(env, texte((await lireCorps(r)).titulaire, "titulaire", 64)));
  // Le retour d'une instance à un instant donné (plan F2) : fermé par défaut, sur un clone déjà coupé.
  if (r.method === "POST" && chemin === "/interne/admin/restaurer") {
    const x = await restauration.restaurer(env, await lireCorps(r));
    return reponse(x.corps, x.statut);
  }
  if (r.method === "POST" && chemin === "/interne/admin/reenvelopper") {
    const apres = (await lireCorps(r)).apres;
    return reponse(await admin.reenvelopper(env, typeof apres === "string" ? apres.slice(0, 64) : ""));
  }
  // Le parrainage (docs/parrainage.md) : les totaux et la liste, suspendre un code, refuser un parrainage encore inscrit.
  if (r.method === "GET" && chemin === "/interne/admin/parrainages") return reponse(await parrainage.releveAdmin(env));
  if (r.method === "POST" && chemin === "/interne/admin/parrainages/code") {
    const c = await lireCorps(r);
    if (typeof c.suspendu !== "boolean") throw new Refus("suspendu : vrai ou faux");
    return (await parrainage.suspendre(env, texte(c.titulaire, "titulaire", 64), c.suspendu)) ? reponse({ suspendu: c.suspendu }) : erreur("titulaire introuvable", 404);
  }
  if (r.method === "POST" && chemin === "/interne/admin/parrainages/refuser") {
    const fait = await parrainage.refuser(env, texte((await lireCorps(r)).filleul, "filleul", 64));
    if (fait === "introuvable") return erreur("parrainage introuvable", 404);
    return fait === "refuse" ? reponse({ refuse: true }) : erreur("Ce parrainage n'est plus inscrit : il ne peut plus être refusé.", 409);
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

/** Le fichier security.txt (RFC 9116), valable six mois à partir de chaque lecture ; absent sans contact posé. */
function securiteTxt(env: Env): Response {
  const contact = env.SECURITE_CONTACT ?? "";
  if (!/^(mailto:[^\s@]+@[^\s@]+\.[a-z]{2,}|https:\/\/\S+)$/i.test(contact)) return new Response("introuvable", { status: 404 });
  const expire = new Date(Date.now() + 180 * 86_400_000).toISOString().replace(/\.\d{3}Z$/, "Z");
  const lignes = [
    `Contact: ${contact}`,
    `Expires: ${expire}`,
    "Preferred-Languages: fr, en",
    ...(env.SECURITE_POLITIQUE && /^https:\/\/\S+$/.test(env.SECURITE_POLITIQUE) ? [`Policy: ${env.SECURITE_POLITIQUE}`] : []),
  ];
  return new Response(`${lignes.join("\n")}\n`, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "max-age=86400" } });
}

/** Une écriture de groupes (groupes.ts) : la liste, ou le refus et ce qu'il nomme. */
function rendreGroupes(x: EcritureGroupes, statut = 200): Response {
  if ("groupes" in x) return reponse(x, statut);
  const { statut: refuse, ...corps } = x;
  return reponse(corps, refuse);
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
  // Le programme de signalement des failles (docs/clone-agent/22, RFC 9116) : où écrire, tant que MEGGA a posé un contact.
  if (r.method === "GET" && (chemin === "/.well-known/security.txt" || chemin === "/security.txt")) return securiteTxt(env);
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
  if (r.method === "POST" && ["/interne/titulaires", "/interne/session", "/interne/revoquer", "/interne/effacer", "/interne/courriel", "/interne/prenom", "/interne/activite", "/interne/theme"].includes(chemin)) {
    if (!(await consoleAutorisee(env, r))) return erreur("non autorisé", 401);
    if (chemin === "/interne/courriel") return changerCourriel(env, r);
    if (chemin === "/interne/prenom") return changerPrenom(env, r);
    if (chemin === "/interne/activite") return noterActivite(env, r);
    if (chemin === "/interne/theme") return themeDesCourriels(env, r);
    if (chemin !== "/interne/titulaires") return gesteDeLaConsole(env, r, chemin.slice("/interne/".length) as "session" | "revoquer" | "effacer");
    // Les naissances ont leur propre débit, par adresse puis toutes ensemble (porte/naissances.ts). En essai, les parcours font
    // naître bien plus de titulaires par minute : la limite n'y joue pas.
    const debit = env.MODE === "essai" ? "passe" : await debitNaissances(env, r);
    if (debit !== "passe") {
      console.log(JSON.stringify({ porte: "naissances-trop-vite", borne: debit }));
      return tropVite();
    }
    return naissance(env, await lireCorps(r), false);
  }
  // Le pont avec l'agent d'une entreprise (docs/pont-agent-clone.md, src/porte/pont.ts) : sa propre clé, ses seules routes.
  // Sans clé posée, ou avec une autre : la réponse de toute route sans session, rien ne dit qu'un pont est là.
  if (chemin.startsWith("/pont/")) {
    if (!(await pont.pontAutorise(env, r))) return erreur("session absente ou expirée", 401);
    const rendre = (i: pont.Issue) => (i.corps === undefined ? new Response(null, { status: i.statut, headers: { "cache-control": "no-store" } }) : reponse(i.corps, i.statut));
    if (r.method === "POST" && chemin === "/pont/questions") return rendre(await pont.deposer(env, await lireCorps(r)));
    if (r.method === "POST" && chemin === "/pont/questions/fermer") return rendre(await pont.fermer(env, await lireCorps(r)));
    if (r.method === "POST" && chemin === "/pont/questions/effacer") return rendre(await pont.effacer(env, await lireCorps(r)));
    if (r.method === "GET" && chemin === "/pont/liens") return rendre(await pont.entreprises(env));
    if (r.method === "POST" && chemin === "/pont/liens") return rendre(await pont.lies(env, await lireCorps(r)));
    if (r.method === "GET" && chemin === "/pont/reponses") return rendre(await pont.relever(env, url.searchParams.get("client") ?? ""));
    if (r.method === "POST" && chemin === "/pont/reponses/acquitter") return rendre(await pont.acquitter(env, await lireCorps(r)));
    return erreur("introuvable", 404);
  }
  // Le lien du pont, allumé ou éteint par le titulaire depuis la console ; et son état, pour l'interrupteur.
  if (r.method === "POST" && (chemin === "/interne/pont" || chemin === "/interne/pont/etat")) {
    if (!(await consoleAutorisee(env, r))) return erreur("non autorisé", 401);
    const i = chemin === "/interne/pont" ? await pont.lier(env, await lireCorps(r)) : await pont.etatDuLien(env, await lireCorps(r));
    return reponse(i.corps, i.statut);
  }
  if (r.method === "POST" && chemin === "/connexion")
    return erreur("introuvable", 404);
  if (r.method === "POST" && chemin === "/stripe") return stripe(env, r);
  if (r.method === "GET" && chemin === "/interne/releves") return releves(env, r);
  if (chemin.startsWith("/interne/admin/")) return routeAdmin(env, r, chemin);

  const session = await verifier(env.CLE_SESSION, (r.headers.get("authorization") ?? "").replace(/^Bearer /, "") || null);
  if (!session) return erreur("session absente ou expirée", 401);
  // Un numéro au bout du chemin, ou avant un dernier mot (« /journal/12/annuler »).
  // Une photo a des lettres pour identifiant (commun/photos.ts).
  const photo = chemin.match(/^\/photos\/([a-z]{26})(?=\/|$)/)?.[1] ?? "";
  const cle = `${r.method} ${IDENTIFIANT_PHOTO.test(photo) ? chemin.replace(photo, ":photo") : chemin.replace(/\/\d+(?=\/[a-z]+$|$)/, "/:id")}`;
  if (!(await (LECTURES_PHOTOS.has(cle) ? parPhotos : parTitulaire)(env, session.t))) return tropVite();
  const ligne = await ligneActive(env, session.t);
  // Une session d'une génération passée (révoquée par la console) ne vaut plus rien.
  if (!ligne || ligne.zone !== session.z || (session.g ?? 0) !== ligne.generation) return erreur("compte introuvable", 401);
  // Le jour de la dernière visite (marquerVisite) : la veille, posée seulement après plus de 30 jours sans visite, tombe donc
  // toujours à la première ; l'avis des onze mois de même.
  await marquerVisite(env, ligne);
  const moi = await instance(env, ligne.id, ligne.zone);
  // La même visite gardée par l'instance (src/porte/effacement-douze.ts) : une preuve de retour qui ne dépend pas de l'annuaire.
  if ((ligne.vu_le ?? 0) < admin.debutDuJour()) await moi.noterVisite(admin.debutDuJour());
  const id = Number(chemin.match(/\/(\d+)(?:\/[a-z]+)?$/)?.[1]);

  switch (cle) {
    case "GET /moi":
      return reponse(await moi.etat());
    case "POST /accueil":
      return reponse(await moi.accueil(texte((await lireCorps(r)).message, "message")));
    case "GET /accueil":
      return reponse(await moi.etatAccueil());
    // L'onboarding de la console (lot 6 de l'audit, contrat du 30.11.2026).
    case "POST /accueil/reponses":
    case "POST /accueil/reprendre": {
      const x = cle === "POST /accueil/reponses" ? await moi.repondreAccueil(await lireCorps(r)) : await moi.reprendreConstruction();
      if (x.statut === 202) return reponse({ construction: x.construction }, 202);
      return reponse({ erreur: x.erreur, ...("champ" in x ? { champ: x.champ } : {}), ...("code" in x && x.code ? { code: x.code } : {}) }, x.statut);
    }
    // Le Portrait de l'onboarding K (écran 7, lot O5b, src/porte/portrait.ts) : ouvert sans abonnement, borné par compte.
    case "POST /accueil/portrait":
    case "POST /accueil/portrait/corriger": {
      const corps = await lireCorps(r);
      const d = cle === "POST /accueil/portrait" ? portraitPorte.lireCalcul(corps) : portraitPorte.lireCorrection(corps);
      if ("champ" in d) return reponse(d, 400);
      const annuaire = await env.ANNUAIRE.prepare("SELECT coupe, empreinte_courriel FROM titulaires WHERE id = ?").bind(ligne.id).first<{ coupe: number; empreinte_courriel: string }>();
      if (!annuaire) return erreur("compte introuvable", 401);
      const x = await portraitPorte.demander(env, r, { id: ligne.id, ...annuaire }, moi, d);
      return reponse(x.corps, x.statut);
    }
    case "GET /accueil/portrait": {
      const x = portraitPorte.sortie(await moi.vuePortraitAccueil());
      return reponse(x.corps, x.statut);
    }
    case "POST /accueil/terminer": {
      const x = await moi.terminerAccueil();
      return x.ok ? reponse({ ok: true }) : erreur(x.erreur, 409);
    }
    case "GET /profil":
      return reponse(await moi.profil());
    case "PUT /profil/avatar": {
      // Une image de 400 Ko au plus, en base64 (un tiers de plus), dans un petit JSON.
      const c = await lireCorps(r, 600 * 1024);
      const x = await moi.poserAvatar(texte(c.image, "image", 560_000), texte(c.type, "type", 20));
      return x.ok ? reponse({ ok: true }) : erreur(x.erreur, 409);
    }
    case "GET /profil/avatar": {
      const a = await moi.avatar();
      if (!a) return erreur("introuvable", 404);
      const octets = Uint8Array.from(atob(a.image), (x) => x.charCodeAt(0));
      return new Response(octets, {
        headers: { "content-type": a.type, "cache-control": "private, no-store", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox" },
      });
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
    case "POST /jeu/remarque": {
      const c = await lireCorps(r);
      if (!Number.isInteger(c.tour)) throw new Refus("tour invalide");
      return reponse(await moi.remarquerJeu(c.tour as number, texte(c.remarque, "remarque", 300)));
    }
    case "POST /essais/ecart": {
      // Les essais seulement (docs/clone-agent/17-essais-c3.md) : en ligne, la route n'existe pas (plus haut).
      const n = Number((await lireCorps(r)).n);
      return reponse(await moi.ecart(Number.isInteger(n) && n > 0 && n <= 20 ? n : 10));
    }
    case "GET /apprentissage":
      return reponse(await moi.apprentissage());
    case "PUT /apprentissage": {
      const c = await lireCorps(r);
      if (c.actif !== undefined && typeof c.actif !== "boolean") throw new Refus("actif : vrai ou faux");
      if (c.canaux !== undefined && (typeof c.canaux !== "object" || c.canaux === null || Array.isArray(c.canaux))) throw new Refus("canaux : un objet attendu");
      return reponse(
        await moi.reglerApprentissage({
          actif: c.actif as boolean | undefined,
          canaux: c.canaux as Record<string, boolean> | undefined,
          accordEcran: c.accordEcran === true,
        }),
      );
    }
    case "GET /apprentissage/questions":
      return reponse(await moi.seance());
    case "POST /apprentissage/questions": {
      const c = await lireCorps(r);
      const id = texte(c.id, "id", 40);
      if (c.passer === true) return reponse(await moi.repondreSeance(id, null));
      if (c.garder === true) return reponse(await moi.repondreSeance(id, null, true));
      return reponse(await moi.repondreSeance(id, texte(c.reponse, "reponse", 1000)));
    }
    case "POST /apprentissage/observations":
      return reponse(await moi.observer((await lireCorps(r)).observations));
    case "POST /apprentissage/ecran/oublier":
      return reponse(await moi.oublierEcran());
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
    case "POST /applications/cle": {
      // La clé d'une application (sous-lot 26.4) : collée dans la fenêtre de l'app, jamais dans la conversation. Elle passe
      // à l'instance telle quelle, qui la vérifie, la chiffre et ne la rend jamais.
      const c = await lireCorps(r);
      return reponse(await moi.brancherCle(texte(c.application, "application", 60), c.cle), 201);
    }
    case "POST /applications/accord": {
      // La page d'accord de l'éditeur (26.8, WordPress et WooCommerce) : le titulaire ne donne que l'adresse de son site.
      const c = await lireCorps(r);
      return reponse(await moi.accordApplication(texte(c.application, "application", 60), texte(c.adresse, "adresse", 300)), 201);
    }
    case "POST /applications/accord/retour": {
      // Ce que l'éditeur a rendu (le mot de passe de WordPress, la clé de WooCommerce), relayé par la console : passé tel quel
      // à l'instance, qui le vérifie et le chiffre ; jamais écrit ni rendu. Une valeur trop longue n'est pas lue. WooCommerce
      // en deux temps : le rappel de la boutique (201 { attente: true }), puis la confirmation du titulaire (confirme).
      const c = await lireCorps(r);
      const lu = (v: unknown, max: number) => (typeof v === "string" && v.length <= max ? v : undefined);
      const x = await moi.retourAccord({
        etat: texte(c.etat, "etat", 200),
        ...(c.refus === true ? { refus: true } : {}),
        ...(c.confirme === true ? { confirme: true } : {}),
        site_url: lu(c.site_url, 300),
        user_login: lu(c.user_login, 254),
        password: lu(c.password, 200),
        consumer_key: lu(c.consumer_key, 200),
        consumer_secret: lu(c.consumer_secret, 200),
      });
      return reponse(x, "refus" in x ? 200 : 201);
    }
    case "POST /applications/retour": {
      const c = await lireCorps(r);
      // Un échec chez Composio peut revenir sans compte : l'essai est quand même clos (et son compte retiré).
      return reponse(await moi.retourApplication(texte(c.etat, "etat", 200), typeof c.compte === "string" ? c.compte.slice(0, 120) : "", texte(c.statut, "statut", 20)), 201);
    }
    // L'application par défaut de chaque famille (plan 29, lot S1) : celle qui sert quand deux applications d'une famille sont
    // branchées. Le réglage est un choix du titulaire, sans preuve récente ; un nom tapé dans une demande passe toujours devant.
    case "GET /applications/defaut":
      return reponse(await moi.applicationsParDefaut());
    case "PUT /applications/defaut": {
      const c = await lireCorps(r);
      return reponse(await moi.choisirApplicationParDefaut(texte(c.famille, "famille", 60), texte(c.application, "application", 60)));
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
    case "POST /regles/:id": {
      // La traduction d'une règle dite en mots (lot C4.3) : « accepter » (telle quelle, ou avec un motif écrit par le
      // titulaire), ou « consigne » (elle ne bloque rien).
      const c = await lireCorps(r);
      if (c.decision !== "accepter" && c.decision !== "consigne") throw new Refus("decision : accepter ou consigne");
      return reponse(
        await moi.trancherRegle(id, {
          decision: c.decision,
          ...(typeof c.motif === "string" ? { motif: c.motif.slice(0, 200) } : {}),
          ...(c.domaine === null || typeof c.domaine === "string" ? { domaine: c.domaine as string | null } : {}),
        }),
      );
    }
    case "POST /messages": {
      // Avec des pièces jointes (lot H) : un corps multipart ; sinon le JSON { texte } d'avant, et « transmis » quand le
      // message porte la réponse d'un agent (commun/transmis.ts).
      if (estMultipart(r)) return demandeAvecPieces(r, moi, ligne.id, 1);
      return demande(await lireCorps(r), moi, 1);
    }
    // Arrêter une demande, choisir une option d'une question (lot G du multi-agents) : hors du débit des messages, et hors de
    // la file de l'instance (elles n'attendent pas la tâche qui tourne). L'identifiant d'une tâche va dans le corps.
    case "GET /taches/en-cours": {
      const t = await moi.tacheEnCours();
      return t ? reponse(t) : new Response(null, { status: 204 });
    }
    case "POST /taches/arreter": {
      const x = await moi.arreterTache(idTache((await lireCorps(r)).tache));
      return x ? reponse(x) : erreur("introuvable", 404);
    }
    case "POST /taches/choisir": {
      const c = await lireCorps(r);
      if (!Number.isInteger(c.option)) throw new Refus("option invalide");
      // La question visée par son rang dans la demande (la carte le porte) : une ancienne carte ne répond jamais à la suivante.
      if (!Number.isInteger(c.rang) || (c.rang as number) < 0) throw new Refus("rang invalide");
      const x = await moi.choisirOption(idTache(c.tache), c.rang as number, c.option as number);
      return "ok" in x ? reponse({ ok: true }) : erreur(x.erreur, x.statut);
    }
    // La trace d'une tâche (lot C) : ses étapes, la structure seule, pour le titulaire.
    case "GET /trace": {
      const tache = url.searchParams.get("tache") ?? "";
      if (!/^[\w-]{1,100}$/.test(tache)) throw new Refus("tache invalide");
      const t = await moi.etapes(tache);
      return t ? reponse(t) : erreur("introuvable", 404);
    }
    // Les agents du titulaire (lot A du multi-agents) : le clone d'abord, puis ceux qu'il crée.
    case "GET /agents":
      return reponse(await moi.agents());
    case "POST /agents":
    case "PUT /agents/:id": {
      // Une image importée de 400 Ko au plus, en base64 (un tiers de plus), dans un petit JSON.
      const c = await lireCorps(r, 600 * 1024);
      const x = cle === "POST /agents" ? await moi.creerAgent(c) : await moi.modifierAgent(id, c);
      return "agent" in x ? reponse(x.agent, cle === "POST /agents" ? 201 : 200) : reponse({ erreur: x.erreur, champ: x.champ }, x.statut);
    }
    // Les voix qu'un agent peut prendre. VOIX_AGENTS fermé : une route introuvable.
    case "GET /voix":
      if (!voixOuverte(env)) break;
      return reponse({ voix: VOIX_MONTREES, langues: LANGUES_VOIX, vitesse: VITESSE });
    // L'état d'un agent (lot M1 de la barre) : { pause?, archive? }, des booléens, au moins un, rien d'autre (agents.ts,
    // lireEtat). Rend l'agent, comme PUT /agents/:id. La pause du clone (l'agent 1) passe aussi par ici.
    case "PUT /agents/:id/etat": {
      const x = await moi.etatAgent(id, await lireCorps(r));
      return "agent" in x ? reponse(x.agent) : reponse({ erreur: x.erreur, champ: x.champ }, x.statut);
    }
    case "DELETE /agents/:id": {
      const x = await moi.supprimerAgent(id);
      return "supprime" in x ? reponse({ ok: true }) : reponse({ erreur: x.erreur, champ: x.champ }, x.statut);
    }
    // Ce que cet agent sait faire (les workflows que son lanceur offre), avec le prix de chacun en crédits.
    case "GET /agents/:id/workflows": {
      const l = await moi.savoirFaire(id);
      return l ? reponse(l) : erreur("introuvable", 404);
    }
    case "GET /agents/:id/image": {
      const a = await moi.imageAgent(id);
      if (!a) return erreur("introuvable", 404);
      const octets = Uint8Array.from(atob(a.image), (x) => x.charCodeAt(0));
      return new Response(octets, {
        headers: { "content-type": a.type, "cache-control": "private, no-store", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox" },
      });
    }
    // Les groupes d'agents (lot M2 de la barre, groupes.ts) : chaque écriture rend la liste entière, dans l'ordre ; un nom pris
    // rend le groupe qui le porte. « /groupes/membres » n'a pas de numéro : jamais pris pour un groupe.
    case "GET /groupes":
      return reponse({ groupes: await moi.groupes() });
    case "POST /groupes":
      return rendreGroupes(await moi.creerGroupe(await lireCorps(r)), 201);
    case "PUT /groupes/membres":
      return rendreGroupes(await moi.rangerMembres(await lireCorps(r)));
    case "PUT /groupes/:id":
      return rendreGroupes(await moi.modifierGroupe(id, await lireCorps(r)));
    case "DELETE /groupes/:id":
      return rendreGroupes(await moi.dissocierGroupe(id));
    case "POST /groupes/:id/retablir":
      return rendreGroupes(await moi.retablirGroupe(id, await lireCorps(r)));
    // Les documents d'un agent (lot D du multi-agents) : le fichier brut dans le corps, son type en content-type, son nom
    // encodé en URI dans x-nom ; 10 Mio au plus, refusé avant d'être lu en entier.
    case "POST /agents/:id/documents": {
      const nom = nomEnTete(r, BORNES_DOCUMENTS.nom);
      if (nom === null) return reponse({ erreur: "nom invalide", champ: "nom" }, 400);
      const enCours = envoisEnCours.get(ligne.id) ?? 0;
      if (enCours >= ENVOIS_SIMULTANES) return erreur("trop de messages : réessayez dans une minute", 429);
      envoisEnCours.set(ligne.id, enCours + 1);
      try {
        const octets = await lireOctets(r, BORNES_DOCUMENTS.fichier);
        if (!octets) return reponse({ erreur: "fichier trop grand", champ: "fichier" }, 413);
        const x = await moi.deposerDocument(id, { nom, type: r.headers.get("content-type") ?? "", octets });
        return "document" in x ? reponse(x.document, 201) : reponse({ erreur: x.erreur, champ: x.champ }, x.statut);
      } finally {
        const reste = (envoisEnCours.get(ligne.id) ?? 1) - 1;
        if (reste > 0) envoisEnCours.set(ligne.id, reste);
        else envoisEnCours.delete(ligne.id);
      }
    }
    case "GET /agents/:id/documents": {
      const l = await moi.documentsAgent(id);
      return l ? reponse(l) : erreur("agent introuvable", 404);
    }
    case "GET /documents/:id": {
      const f = await moi.document(id);
      if (!f) return erreur("introuvable", 404);
      // Le fichier en flux, un morceau déchiffré à la fois (1 Mio), jamais en entier dans la porte.
      let rang = 0;
      const corps = new ReadableStream<Uint8Array>(
        {
          async pull(c) {
            if (rang >= f.parts) return c.close();
            const o = await moi.morceauDocument(id, rang++);
            // Un morceau illisible, ou le document supprimé entre-temps : le téléchargement s'arrête là, en erreur.
            if (!o) return c.error(new Error("document illisible"));
            c.enqueue(o);
            if (rang >= f.parts) c.close();
          },
        },
        { highWaterMark: 0 },
      );
      return new Response(corps, {
        headers: {
          "content-type": f.type,
          "content-disposition": `attachment; filename*=UTF-8''${nomRfc8187(f.nom)}`,
          "cache-control": "private, no-store",
          "x-content-type-options": "nosniff",
          "content-security-policy": "default-src 'none'; sandbox",
        },
      });
    }
    case "DELETE /documents/:id":
      return (await moi.supprimerDocument(id)) ? reponse({ ok: true }) : erreur("introuvable", 404);
    // Les photos d'une annonce (commun/photos.ts) : déposées une à une chez un agent, avant le message qui les portera.
    case "POST /agents/:id/photos": {
      const enCours = envoisEnCours.get(ligne.id) ?? 0;
      const rendre = enCours < ENVOIS_SIMULTANES ? reserverEnVol(CORPS_PHOTO) : null;
      if (!rendre) return erreur("trop de messages : réessayez dans une minute", 429);
      envoisEnCours.set(ligne.id, enCours + 1);
      try {
        const corps = { octets: await lireOctets(r, CORPS_PHOTO) };
        if (!corps.octets) return refusDePiece(refusPiece("piece_trop_grande"));
        const lu = await lirePhoto(corps, r.headers.get("content-type") ?? "");
        if ("erreur" in lu) return refusDePiece(lu);
        const x = await moi.deposerPhoto(id, lu);
        return "photo" in x ? reponse(x, 201) : "champ" in x ? refusDePiece(x) : erreur(x.erreur, x.statut);
      } finally {
        rendre();
        const reste = (envoisEnCours.get(ligne.id) ?? 1) - 1;
        if (reste > 0) envoisEnCours.set(ligne.id, reste);
        else envoisEnCours.delete(ligne.id);
      }
    }
    case "GET /photos/:photo":
      return octetsDePhoto(await moi.photo(photo));
    case "GET /photos/:photo/vignette":
      return octetsDePhoto(await moi.photo(photo, true));
    // Retirée seulement tant qu'aucun message ne la porte.
    case "DELETE /photos/:photo": {
      const x = await moi.retirerPhoto(photo);
      return x === "retiree" ? reponse({ ok: true }) : x ? erreur("photo déjà envoyée", 409) : erreur("introuvable", 404);
    }
    // La conversation d'un agent (lot F) : la sienne seulement ; celle du premier est celle du clone.
    case "GET /agents/:id/conversation": {
      const avant = Number(url.searchParams.get("avant"));
      const l = await moi.conversationAgent(id, Number.isInteger(avant) && avant > 0 ? avant : undefined);
      return l ? reponse(l) : erreur("agent introuvable", 404);
    }
    case "POST /agents/:id/messages": {
      if (estMultipart(r)) return demandeAvecPieces(r, moi, ligne.id, id);
      return demande(await lireCorps(r), moi, id);
    }
    // Les routines (lot E du multi-agents) : une consigne qu'un agent mène seul, à heure dite.
    case "GET /routines": {
      const agent = url.searchParams.get("agent");
      if (agent !== null && !/^\d{1,9}$/.test(agent)) throw new Refus("agent invalide");
      return reponse(await moi.routines(agent === null ? undefined : Number(agent)));
    }
    case "POST /routines":
    case "PUT /routines/:id": {
      const c = await lireCorps(r);
      const x = cle === "POST /routines" ? await moi.creerRoutine(c) : await moi.modifierRoutine(id, c);
      return "routine" in x ? reponse(x.routine, cle === "POST /routines" ? 201 : 200) : reponse({ erreur: x.erreur, champ: x.champ }, x.statut);
    }
    // La routine dite : accepter (telle quelle, ou avec un autre agent ou une autre fréquence) ou refuser la carte. Sans
    // preuve récente, comme POST /routines ; seuls ces trois champs passent.
    case "POST /routines/proposees/:id": {
      const c = await lireCorps(r);
      const x = await moi.trancherRoutine(id, { decision: c.decision, agent: c.agent, frequence: c.frequence });
      return "carte" in x ? reponse({ etat: x.etat, carte: x.carte }, x.statut) : reponse({ erreur: x.erreur, champ: x.champ }, x.statut);
    }
    // « Lancer maintenant » (le Journal, « Prévu ») : une occurrence de plus, tout de suite, sans corps ; sans preuve récente,
    // comme POST /routines (tout ce qui n'est pas une lecture attend l'accord du titulaire).
    case "POST /routines/:id/lancer": {
      const x = await moi.lancerRoutine(id);
      return "lancee" in x ? reponse({ lancee: true }, 202) : reponse({ erreur: x.erreur, champ: x.champ }, x.statut);
    }
    case "DELETE /routines/:id": {
      const x = await moi.supprimerRoutine(id);
      return "supprime" in x ? reponse({ ok: true }) : reponse({ erreur: x.erreur, champ: x.champ }, x.statut);
    }
    case "GET /a-valider":
      return reponse(await moi.aValider());
    case "POST /a-valider/lot": {
      const c = await lireCorps(r);
      if (typeof c.domaine !== "string" || typeof c.genre !== "string") throw new Refus("domaine et genre attendus");
      if (!Array.isArray(c.ids) || !c.ids.length || c.ids.length > 200 || !c.ids.every((x) => Number.isInteger(x) && (x as number) > 0))
        throw new Refus("ids : la liste des propositions vues");
      return reponse(await moi.validerLot(c.domaine, c.genre, c.ids as number[]));
    }
    // « Tout valider pour ce workflow » (plan 26, sous-lot W4) : les propositions vues (ids) d'une même exécution de workflow,
    // chacune gardée comme un « oui » seul ; rien ne s'apprend. L'identifiant du workflow va dans le corps.
    case "POST /a-valider/workflow": {
      const c = await lireCorps(r);
      if (!Array.isArray(c.ids) || !c.ids.length || c.ids.length > 200 || !c.ids.every((x) => Number.isInteger(x) && (x as number) > 0))
        throw new Refus("ids : la liste des propositions vues");
      const x = await moi.validerWorkflow(idTache(c.workflow), c.ids as number[], preuveRecente(session));
      return x ? reponse(x) : erreur("introuvable", 404);
    }
    case "POST /a-valider/:id": {
      const c = await lireCorps(r);
      if (!["oui", "non", "modifier", "retirer"].includes(String(c.decision))) throw new Refus("décision : oui, non, modifier ou retirer");
      // Des photos (commun/photos.ts) : « oui » avec celles que la carte montrait, l'instance les compare ; « modifier » avec celles
      // qu'il garde, dans l'ordre ; « retirer » avec la photo refusée.
      const photos = c.decision === "oui" ? listeVue(c.photos) : photosDe(c.photos);
      if (photos && "erreur" in photos) return refusDePiece(photos);
      const recues = { ...(photos ? { photos } : {}), ...(typeof c.photo === "string" ? { photo: c.photo } : {}) };
      return reponse(await moi.trancher(id, c.decision as "oui", typeof c.corps === "string" ? c.corps.slice(0, 20000) : undefined, preuveRecente(session), recues));
    }
    // Où en est l'envoi des photos d'une proposition : l'état seul, suivi pendant qu'il avance.
    case "GET /a-valider/:id/photos": {
      const x = await moi.suiviPhotos(id);
      return x ? reponse(x) : erreur("introuvable", 404);
    }
    case "GET /conversation": {
      const avant = Number(url.searchParams.get("avant"));
      return reponse(await moi.conversation(Number.isInteger(avant) && avant > 0 ? avant : undefined));
    }
    case "GET /activite":
      return reponse(await moi.activite());
    case "GET /utilisation":
      return reponse(await moi.utilisation());
    case "GET /journal":
      return reponse(await moi.journal());
    // Le Journal par jour et sa recherche (lot J2) : `avant` (exclusif, en ms) et `agent`, des entiers positifs, sinon ignorés.
    case "GET /journal/taches":
    case "GET /journal/recherche": {
      const entier = (nom: string) => {
        const v = Number(url.searchParams.get(nom));
        return Number.isInteger(v) && v > 0 ? v : undefined;
      };
      if (cle === "GET /journal/taches") return reponse(await moi.journalTaches(entier("avant"), entier("agent")));
      const q = (url.searchParams.get("q") ?? "").slice(0, 200);
      if (!q.trim()) throw new Refus("q attendu");
      return reponse(await moi.journalRecherche(q, entier("avant"), entier("agent")));
    }
    case "POST /journal/:id/annuler":
      return reponse(await moi.annulerEnvoi(id));
    // L'envoi tenu le temps de la confirmation, puis lâché (lot J2) : `:id` est l'épisode, comme pour annuler.
    case "POST /journal/:id/tenir":
      return reponse(await moi.tenirEnvoi(id));
    case "POST /journal/:id/lacher":
      return reponse(await moi.lacherEnvoi(id));
    case "GET /notifications":
      return reponse(await moi.notifications());
    // Le paiement (lot 3 de l'audit) : l'essai et l'abonnement, le portail de Stripe, la facture d'un impayé.
    case "GET /paiement":
      return reponse(await paiement.etat(env, ligne.id, moi));
    case "POST /paiement/commencer":
      return reponse(await paiement.commencer(env, ligne.id, moi, await lireCorps(r)));
    case "POST /paiement/retour":
      return reponse(await paiement.retour(env, ligne.id, await lireCorps(r)));
    case "POST /paiement/maintenant":
      return reponse(await paiement.maintenant(env, ligne.id, session));
    case "POST /paiement/portail":
      return reponse(await paiement.portail(env, ligne.id, session, await lireCorps(r)));
    case "POST /paiement/facture":
      return reponse(await paiement.facture(env, ligne.id));
    case "POST /paiement/credits":
      return reponse(await paiement.acheter(env, ligne.id, moi, session, await lireCorps(r)));
    case "PUT /paiement/usage":
      return reponse(await paiement.usage(env, ligne.id, moi, session, await lireCorps(r)));
    // Le parrainage (docs/parrainage.md) : il vit dans l'annuaire, la porte répond sans réveiller l'instance.
    case "GET /parrainage":
      return reponse(await parrainage.etat(env, ligne.id));
    case "POST /parrainage/code": {
      const code = await parrainage.changerCode(env, ligne.id);
      if (!code) return erreur("Votre code de parrainage est suspendu par MEGGA : vous ne pouvez pas en créer un autre.", 409);
      return reponse(await parrainage.etat(env, ligne.id));
    }
    // La dictée de l'onboarding (src/porte/dictee.ts) : ouverte sans abonnement ; un jeton à usage unique, jamais gardé.
    case "POST /dictee/jeton": {
      // La clé avant le corps : sans elle, 503, même pour un corps faux.
      if (!env.DICTEE_CLE) return reponse({ erreur: "dictée indisponible", code: "sans_cle" }, 503);
      const secondes = dictee.secondesDemandees((await lireCorps(r)).secondes);
      if (secondes === null) throw new Refus(`secondes : un nombre, ramené entre ${dictee.MINIMUM_S} et ${dictee.MAXIMUM_S}`);
      const coupe = (await env.ANNUAIRE.prepare("SELECT coupe FROM titulaires WHERE id = ?").bind(ligne.id).first<number>("coupe")) === 1;
      const x = await dictee.jeton(env, r, ligne.id, coupe, secondes, () => moi.etatDictee(), (s) => moi.noterDictee(s, dictee.coutMicro(s)));
      return reponse(x.corps, x.statut);
    }
    case "POST /pause":
      await moi.regler({ pause: (await lireCorps(r)).pause === true });
      return reponse(await moi.etat());
    // Le thème choisi dans l'app (Réglages, Général), que les e-mails suivent : clair, sombre ou systeme.
    case "GET /reglages/theme":
      return reponse({ theme: await moi.theme() });
    case "PUT /reglages/theme": {
      const t = (await lireCorps(r)).theme;
      if (!estTheme(t)) throw new Refus("thème : clair, sombre ou systeme");
      return reponse({ theme: await moi.poserTheme(t) });
    }
    // Combien de temps les conversations sont gardées (Réglages, Confidentialité) : 30 jours, un an ou toujours ; la nuit suivante l'applique.
    case "GET /reglages/conversations":
      return reponse({ garde: await moi.gardeConversations() });
    case "PUT /reglages/conversations": {
      const g = (await lireCorps(r)).garde;
      if (!estGarde(g)) throw new Refus("garde : 30_jours, 1_an ou toujours");
      return reponse({ garde: await moi.poserGardeConversations(g) });
    }
    case "GET /confidentialite":
      return reponse(await moi.confidentialite());
    case "POST /confidentialite": {
      const niveau = (await lireCorps(r)).niveau;
      if (niveau !== "standard" && niveau !== "strict") throw new Refus("niveau : standard ou strict");
      await moi.regler({ niveau });
      return reponse(await moi.etat());
    }
    case "GET /export":
      return reponse(await moi.exporter());
    case "DELETE /compte": {
      await paiement.arreterPourEffacement(env, ligne.id);
      const recu = await moi.effacer();
      await env.ANNUAIRE.batch([env.ANNUAIRE.prepare("DELETE FROM titulaires WHERE id = ?").bind(ligne.id), ...parrainage.aEffacer(env, ligne.id), ...dictee.aEffacer(env, ligne.id), ...quotaPortrait.aEffacer(env, ligne.id), ...pont.aEffacer(env, ligne.id)]);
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
      if (e instanceof paiement.RefusPaiement) return reponse({ erreur: e.message, ...e.extra }, e.statut);
      // Stripe en panne ou qui refuse : la faute n'est pas au titulaire (502), et rien de Stripe n'est montré.
      if (e instanceof PanneStripe) return erreur("paiement indisponible", 502);
      // Jamais le nom du fournisseur de connexions ni celui des intégrations dans une réponse (sous-lot 26.1).
      const m = sansFournisseur(e instanceof Error ? e.message : String(e));
      // Les erreurs venues de l'instance (réglage inconnu, proposition déjà traitée…) sont des refus lisibles ; le
      // reste ne montre aucun détail.
      // Trop de messages en une minute (instance.ts, debit) : 429, comme le débit de la porte.
      if (m.startsWith("trop de messages")) return erreur(m, 429);
      if (m.startsWith("plafond d'outils tiers")) return erreur(m, 429);
      // Trop de clés refusées en 24 h (sous-lot 26.4, tiers.ts, brancherCle) : 429.
      if (m.startsWith("trop d'essais")) return erreur(m, 429);
      // Le site n'offre pas la page d'accord de l'éditeur (26.8) : la console passe aux champs de la clé.
      if (m === "accord indisponible") return erreur(m, 409);
      // Une proposition d'un agent en pause ou archivé (lot M1 de la barre) : elle reste en attente.
      if (/^agent (en pause|archivé) : rien ne part$/.test(m)) return erreur(m, 409);
      // Les photos d'une proposition sont en route (photos-envoi.ts) : rien ne change tant que l'envoi avance.
      if (m === "envoi en route : rien ne change") return erreur(m, 409);
      // Un « oui » dont la liste n'est pas celle que la proposition garde.
      if (m === "photos changées : rien ne part") return erreur(m, 409);
      // Composio en panne, la clé de MEGGA refusée, ou une application à clé injoignable : la faute n'est pas au titulaire (502).
      if (/^application : (service indisponible|service injoignable$|clé de MEGGA refusée|injoignable$)/.test(m)) return erreur(m, 502);
      if (/attendu|inconnu|introuvable|déjà|trop|invalide|non disponible|seul le texte|coupé par MEGGA|pas encore sûr|interdit par une règle|non autorisées|à rebrancher|déjà parti|non branché|refusé|en attente|n'a pas confirmé|en pause|débranché|incertain|délai|événement introuvable|niveau strict|a changé|injoignable|indisponible|pas de réponse|illisible|redirection|connexion refusée|plafond|accès interdit|^application :|application inconnue/.test(m)) return erreur(m);
      console.log(JSON.stringify({ porte: "erreur", genre: e instanceof Error ? e.name : "inconnue" }));
      return erreur("erreur interne", 500);
    }
  },
  /**
   * Les crons de wrangler.jsonc, une fois par jour chacun : l'effacement à douze mois (fermé par défaut, EFFACEMENT), l'avis
   * des onze mois (fermé par défaut, AVIS_EFFACEMENT), la veille (fermée par défaut, VEILLE). Trois passages à part : chacun
   * garde ses lectures chez Stripe. Et, toutes les cinq minutes, l'alerte de service à MEGGA (src/porte/alerte-service.ts).
   */
  async scheduled(c: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    if (c.cron === effacementDouze.CRON_EFFACEMENT) {
      ctx.waitUntil(
        effacementDouze
          .passageDuJour(env)
          .catch((e) => console.log(JSON.stringify({ porte: "effacement-douze-en-panne", genre: e instanceof Error ? e.name : "inconnue" }))),
      );
      return;
    }
    if (c.cron === effacement.CRON_AVIS) {
      ctx.waitUntil(
        effacement
          .passageDuJour(env)
          .catch((e) => console.log(JSON.stringify({ porte: "avis-effacement-en-panne", genre: e instanceof Error ? e.name : "inconnue" }))),
      );
      return;
    }
    if (c.cron === alerteService.CRON_ALERTES) {
      ctx.waitUntil(
        alerteService.passage(env).then(
          () => undefined,
          (e) => console.log(JSON.stringify({ porte: "alerte-service-en-panne", genre: e instanceof Error ? e.name : "inconnue" })),
        ),
      );
      return;
    }
    if (c.cron !== veille.CRON_VEILLE) {
      // Un cron de wrangler.jsonc que ce code ne connaît pas : rien ne tourne, et le journal le dit.
      console.log(JSON.stringify({ porte: "cron-inconnu" }));
      return;
    }
    // Les dictées sorties des 24 heures (src/porte/dictee.ts) : à part de la veille, qui ne fait rien tant qu'elle est fermée.
    ctx.waitUntil(
      dictee.purger(env).then(
        () => undefined,
        (e) => console.log(JSON.stringify({ porte: "purge-dictees-en-panne", genre: e instanceof Error ? e.name : "inconnue" })),
      ),
    );
    // Les adresses des livrables du Portrait sorties des 48 heures (src/porte/quota-portrait.ts) ; la part du compte reste.
    ctx.waitUntil(quotaPortrait.purgerPortraits(env).catch((e) => console.log(JSON.stringify({ porte: "purge-portraits-en-panne", genre: e instanceof Error ? e.name : "inconnue" }))));
    ctx.waitUntil(
      veille.passageDuJour(env).catch((e) => console.log(JSON.stringify({ porte: "veille-en-panne", genre: e instanceof Error ? e.name : "inconnue" }))),
    );
  },
} satisfies ExportedHandler<Env>;
