#!/usr/bin/env node
// Une restauration réelle, chronométrée (plan F2, docs/clone-agent/28-restauration.md) : sur le titulaire d'essai d'un clone
// où RESTAURATION vaut « essai » et le liste, le script pose un repère, note l'instant, en pose un second, coupe le clone,
// le ramène à l'instant, vérifie que le premier repère est là et le second absent (lus à travers sa clé : la clé s'ouvre),
// annule le retour par le signet rendu (le second revient), puis relance le clone et retire ses deux repères.
//
// Il écrit : deux agents « Avant » et « Apres » (retirés à la fin), une coupure et une relance (deux notifications au
// titulaire), deux retours de son instance. Ne jamais le lancer sur un vrai titulaire.
//
// SESSION et CLE_ADMIN se lisent d'un fichier hors du dépôt (umask 077, par exemple ~/.config/megga/restauration.env) : `set -a; . ~/.config/megga/restauration.env; set +a`, jamais
// sur la ligne de commande, qui finit dans l'historique.
//
//   PORTE_URL   la porte du clone (http://127.0.0.1:8787 par défaut, celle de e2e/demarrer.sh) ; https hors de la machine
//   SESSION     le jeton de session du titulaire d'essai ; jamais écrit dans la sortie
//   TITULAIRE   son identifiant opaque (t_…), celui de RESTAURATION_TITULAIRES
//   CLE_ADMIN   la clé d'administration de ce clone ; jamais écrite dans la sortie
//
// Codes de sortie : 0 tout est tenu ; 1 un constat faux (repère, annulation) ; 2 réglage invalide, rien n'est appelé ;
// 3 une panne ou un refus de la porte (le moteur local répond 501 : il n'a pas de retour à un instant donné).

const PORTE = (process.env.PORTE_URL || "http://127.0.0.1:8787").replace(/\/+$/, "");
const SESSION = process.env.SESSION ?? "";
const TITULAIRE = process.env.TITULAIRE ?? "";
const CLE_ADMIN = process.env.CLE_ADMIN ?? "";
const ATTENTE_MS = 62_000; // la route refuse un instant de moins d'une minute

const sortir = (code, ...l) => {
  for (const x of l) console.error(x);
  process.exit(code);
};
if (!SESSION || !TITULAIRE || !CLE_ADMIN) sortir(2, "SESSION, TITULAIRE et CLE_ADMIN sont obligatoires.");
if (!/^[A-Za-z0-9+/_-]+={0,2}\.[A-Za-z0-9+/_-]+={0,2}$/.test(SESSION) || SESSION.length > 4096) sortir(2, "SESSION n'a pas la forme d'un jeton (corps.signature).");
if (!/^t_[0-9a-f]{8,60}$/.test(TITULAIRE)) sortir(2, "TITULAIRE n'a pas la forme t_….");
if (/[\r\n\s]/.test(CLE_ADMIN)) sortir(2, "CLE_ADMIN contient un blanc ou un retour à la ligne.");
let adresse;
try {
  adresse = new URL(PORTE);
} catch {
  sortir(2, "PORTE_URL invalide.");
}
const local = ["127.0.0.1", "localhost", "[::1]"].includes(adresse.hostname);
if (adresse.protocol !== "https:" && !(local && adresse.protocol === "http:")) sortir(2, "PORTE_URL : https hors de la machine.");

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
class Panne extends Error {
  constructor(message, statut = 0, json = null) {
    super(message);
    this.statut = statut;
    this.json = json;
  }
}
async function appel(chemin, { corps, admin = false, methode } = {}) {
  let r;
  try {
    r = await fetch(PORTE + chemin, {
      method: methode ?? (corps === undefined ? "GET" : "POST"),
      headers: { "content-type": "application/json", authorization: `Bearer ${admin ? CLE_ADMIN : SESSION}` },
      body: corps === undefined ? undefined : JSON.stringify(corps),
      signal: AbortSignal.timeout(60_000),
    });
  } catch (e) {
    throw new Panne(`${chemin} : porte injoignable (${e?.name ?? "erreur"})`);
  }
  let json = null;
  try {
    json = await r.json();
  } catch {
    // Une réponse sans JSON : le statut suffit.
  }
  return { statut: r.status, json };
}
async function exiger(chemin, o, attendu = 200) {
  const r = await appel(chemin, o);
  if (r.statut !== attendu) throw new Panne(`${chemin} : ${r.statut} ${r.json?.erreur ?? ""}`.trim(), r.statut, r.json);
  return r.json;
}
async function heureDeLaPorte() {
  let r;
  try {
    r = await fetch(PORTE + "/moi", { headers: { authorization: `Bearer ${SESSION}` }, signal: AbortSignal.timeout(60_000) });
  } catch (e) {
    throw new Panne(`/moi : porte injoignable (${e?.name ?? "erreur"})`);
  }
  const t = Date.parse(r.headers.get("date") ?? "");
  // wrangler dev n'envoie pas d'en-tête Date ; sur la machine même, l'horloge de la porte est celle-ci.
  if (!Number.isFinite(t)) {
    if (local) return Date.now();
    throw new Panne("/moi : pas d'en-tête Date");
  }
  return t;
}
const prenoms = async () => (await exiger("/agents")).map((a) => a.prenom);
const repere = async (prenom) => (await exiger("/agents", { corps: { prenom, specialite: { libre: "repère de restauration" } } }, 201)).id;
const mesures = {};
const chrono = async (nom, f) => {
  const t = Date.now();
  const x = await f();
  mesures[nom] = Date.now() - t;
  return x;
};

let constats = 0;
const constat = (ok, texte) => {
  console.log(`${ok ? "oui" : "NON"}  ${texte}`);
  if (!ok) constats++;
};

let coupe = false;
const ids = [];
try {
  const deja = await prenoms();
  if (deja.includes("Avant") || deja.includes("Apres")) sortir(2, "Des agents « Avant » ou « Apres » existent déjà : les retirer d'abord.");
  ids.push(await repere("Avant"));
  console.log("repère « Avant » posé ; une minute d'attente");
  await dormir(ATTENTE_MS);
  // L'instant pris sur l'horloge de la porte (en-tête Date, à la seconde), jamais sur celle de cette machine : un décalage
  // ferait tomber un repère du mauvais côté. Dix secondes d'écart avec chaque repère.
  const instant = await heureDeLaPorte();
  await dormir(10_000);
  ids.push(await repere("Apres"));
  console.log("instant noté, repère « Apres » posé ; une minute d'attente");
  await dormir(ATTENTE_MS);

  await chrono("couper_ms", () => exiger("/interne/admin/couper", { admin: true, corps: { titulaire: TITULAIRE } }));
  coupe = true;
  const retour = await chrono("restaurer_ms", () => exiger("/interne/admin/restaurer", { admin: true, corps: { titulaire: TITULAIRE, quand: instant } }));
  Object.assign(mesures, { retour_arme_ms: retour.arme_ms, retour_redemarre_ms: retour.redemarre_ms });
  const apresRetour = await chrono("premiere_lecture_ms", prenoms);
  constat(apresRetour.includes("Avant"), "après le retour, « Avant » est là (lu en clair : la clé de l'instance s'ouvre)");
  constat(!apresRetour.includes("Apres"), "après le retour, « Apres » est parti");
  const moi = await exiger("/moi");
  constat(moi.coupe === true, "après le retour, le clone est toujours coupé");

  const annulation = await chrono("annuler_ms", () => exiger("/interne/admin/restaurer", { admin: true, corps: { titulaire: TITULAIRE, signet: retour.annuler } }));
  constat(typeof annulation.annuler === "string", "l'annulation rend à son tour un signet");
  const apresAnnulation = await prenoms();
  constat(apresAnnulation.includes("Avant") && apresAnnulation.includes("Apres"), "après l'annulation, les deux repères sont là");
} catch (e) {
  if (!(e instanceof Panne)) throw e;
  console.error(e.message);
  constats = -1;
  // Un 500, un 502, un délai dépassé ou une connexion tombée pendant le retour : un retour peut rester armé. Rien n'est relancé
  // ni retiré : la procédure (section 3) décide.
  if (e.message.startsWith("/interne/admin/restaurer") && [0, 500, 502].includes(e.statut)) {
    console.error("Retour peut-être armé : clone laissé coupé, repères laissés ; suivre docs/clone-agent/28-restauration.md.");
    if (e.json?.annuler) console.error(`signet : ${e.json.signet}\nannuler : ${e.json.annuler}`);
    coupe = false;
    ids.length = 0;
  }
} finally {
  // Rendre le titulaire d'essai comme il était : relancé, sans repère.
  if (coupe) await chrono("relancer_ms", () => appel("/interne/admin/relancer", { admin: true, corps: { titulaire: TITULAIRE } })).catch(() => undefined);
  for (const id of ids) await appel(`/agents/${id}`, { methode: "DELETE" }).catch(() => undefined);
}
console.log(JSON.stringify({ mesures }));
console.log("À faire ensuite : retirer le secret RESTAURATION_TITULAIRES (npx wrangler secret delete) ; tant que le titulaire y est, son clone reste coupé.");
if (constats < 0) process.exit(3);
console.log(constats ? `${constats} constat(s) faux` : "tout est tenu");
process.exit(constats ? 1 : 0);
