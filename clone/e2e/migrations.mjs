#!/usr/bin/env node
// Les migrations 18 à 23 prouvées sur un clone d'essai (plan F1) : les routes qui lisent les tables et les colonnes de ces
// migrations (agents, routines, documents, trace des tâches, agent des échanges, reprises) répondent-elles avec le schéma
// attendu ? Une ligne par route, puis « tout répond » (code 0), la liste de ce qui ne répond pas avec le schéma attendu
// (code 1), un réglage invalide (code 2, rien n'est appelé), ou une panne qui ne dit rien du schéma (code 3 : porte
// injoignable, délai dépassé, session refusée, débit, porte indisponible, tâche donnée introuvable).
//
// La preuve ne vaut que pour un titulaire né avant le schéma 18 : une instance pose à chaque réveil le schéma complet, puis
// passe les migrations qui lui manquent ; un titulaire né après n'en a passé aucune, et ses routes répondent de toute façon.
// Aucune route ne dit la version d'une instance : il faut savoir d'ailleurs quand le titulaire d'essai est né. Les migrations
// 19 et 20 n'ajoutent que des tables (du schéma complet) : leurs routes se vérifient, elles ne prouvent pas une migration.
// taches.agent (18) est lue par GET /utilisation, ajoutée pour cela. Ni taches.parent (21) ni taches.arret_le (23) ne sont
// lues par ces routes : arrêter une vraie demande touche la seconde,
// mais écrit. Elles restent prouvées par test/reprise-c.test.ts et test/migration-23.test.ts.
//
// Le script ne demande aucune écriture : la conversation est lue avec « avant » (l'accueil ne s'ouvre pas), le choix d'une
// option vise une tâche qui n'existe pas (la réponse attendue est « question introuvable », après lecture des tâches), et
// aucune de ces routes n'appelle un modèle. Il a les effets d'une visite de la console : le jour de la visite noté dans
// l'annuaire, le débit compté et, si son premier appel réveille une instance restée au schéma 17, les migrations passées à ce
// moment. Aucun titulaire n'est créé ni effacé : le script prend la session qu'on lui donne.
//
//   PORTE_URL   la porte du clone (http://127.0.0.1:8787 par défaut, celle de e2e/demarrer.sh) ; https hors de la machine
//   SESSION     le jeton de session du titulaire d'essai (obligatoire), encore valide ; jamais écrit dans la sortie
//   TACHE       une tâche du titulaire, facultative : sa trace est lue ; sans elle, la trace d'une tâche absente (404)

const PORTE = (process.env.PORTE_URL || "http://127.0.0.1:8787").replace(/\/+$/, "");
const SESSION = process.env.SESSION ?? "";
const TACHE = process.env.TACHE ?? "";
// Une tâche qui ne peut pas exister : les identifiants du clone ne portent pas ce préfixe.
const ABSENTE = "f1-sonde-absente";

if (!SESSION) {
  console.error("SESSION manque : le jeton de session du titulaire d'essai.");
  process.exit(2);
}
// La forme d'un jeton de la porte (src/porte/session.ts) : un corps en base64, un point, une signature. Vérifiée avant tout
// appel : un jeton mal collé (un retour à la ligne) ferait écrire l'en-tête entier par l'erreur de fetch.
const FORME_JETON = /^[A-Za-z0-9+/_-]+={0,2}\.[A-Za-z0-9+/_-]+={0,2}$/;
if (SESSION.length > 4096 || !FORME_JETON.test(SESSION)) {
  console.error("SESSION n'a pas la forme d'un jeton de session (corps.signature).");
  process.exit(2);
}
let expire = Number.NaN;
try {
  expire = JSON.parse(Buffer.from(SESSION.split(".")[0], "base64").toString("utf8")).exp;
} catch {
  // Illisible : la porte le refusera, et le rapport le dira.
}
if (Number.isFinite(expire) && expire <= Date.now()) {
  console.error("SESSION expirée : en demander une nouvelle.");
  process.exit(2);
}

// Le jeton ne part jamais en clair hors de la machine.
let adresse;
try {
  adresse = new URL(PORTE);
} catch {
  console.error("PORTE_URL invalide.");
  process.exit(2);
}
if (adresse.protocol !== "https:" && !(adresse.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(adresse.hostname))) {
  console.error("PORTE_URL : https obligatoire hors de la machine.");
  process.exit(2);
}
if (TACHE && !/^[\w-]{1,100}$/.test(TACHE)) {
  console.error("TACHE invalide : lettres, chiffres, « _ » et « - », 100 au plus.");
  process.exit(2);
}

async function appel(chemin, corps) {
  const r = await fetch(`${PORTE}${chemin}`, {
    method: corps === undefined ? "GET" : "POST",
    headers: { authorization: `Bearer ${SESSION}`, ...(corps === undefined ? {} : { "content-type": "application/json" }) },
    body: corps === undefined ? undefined : JSON.stringify(corps),
    // Une redirection (vers https, vers une page de connexion) ferait un faux « NON » ou emmènerait le jeton ailleurs.
    redirect: "error",
    signal: AbortSignal.timeout(30_000),
  });
  const brut = await r.text();
  let json;
  try {
    json = JSON.parse(brut);
  } catch {
    json = undefined;
  }
  return { statut: r.status, json };
}

// ---------- Les formes attendues ----------

const estEntier = (v) => Number.isInteger(v);
const estTexte = (v) => typeof v === "string";
const texteOuNull = (v) => v === null || typeof v === "string";
const entierOuNull = (v) => v === null || Number.isInteger(v);
const estDate = (v) => typeof v === "string" && !Number.isNaN(Date.parse(v));
const estObjet = (v) => typeof v === "object" && v !== null && !Array.isArray(v);

/** Les champs qui manquent ou n'ont pas le bon type, pour un objet ; vide : la forme tient. */
function ecarts(o, forme, ou) {
  if (!estObjet(o)) return [`${ou} n'est pas un objet`];
  return Object.entries(forme)
    .filter(([cle, test]) => !(cle in o) || !test(o[cle]))
    .map(([cle]) => `${ou}.${cle} ${cle in o ? "n'a pas le type attendu" : "manque"}`);
}

/** Une liste dont chaque élément a la forme ; `min` : le nombre d'éléments au moins. */
function liste(json, forme, ou, min = 0) {
  if (!Array.isArray(json)) return [`${ou} n'est pas une liste`];
  if (json.length < min) return [`${ou} a ${json.length} élément(s), ${min} au moins attendu(s)`];
  return json.flatMap((x, i) => ecarts(x, forme, `${ou}[${i}]`));
}

const AGENT = {
  id: estEntier,
  premier: (v) => typeof v === "boolean",
  prenom: estTexte,
  specialite: (v) => v === null || estObjet(v),
  consigne: texteOuNull,
  outils: (v) => Array.isArray(v) && v.every(estTexte),
  couleur: texteOuNull,
  image: (v) => v === null || estObjet(v),
};
const ROUTINE = {
  id: estEntier,
  agent: estEntier,
  consigne: estTexte,
  frequence: estObjet,
  active: (v) => typeof v === "boolean",
  prochaine: entierOuNull,
  derniere: entierOuNull,
  dernier_etat: texteOuNull,
  derniere_tache: texteOuNull,
  titre: texteOuNull,
  derniere_reponse: texteOuNull,
};
const DOCUMENT = { id: estEntier, agent: estEntier, nom: estTexte, type: estTexte, taille: estEntier, origine: estTexte, texte: (v) => typeof v === "boolean", le: estDate };
const ETAPE = { tache: estTexte, agent: entierOuNull, genre: estTexte, nom: texteOuNull, decision: texteOuNull, le: estDate, duree: entierOuNull };
const ECHANGE = { id: estEntier, auteur: (v) => v === "titulaire" || v === "clone", canal: estTexte, texte: estTexte, le: estDate };

/** Une réponse qui ne dit rien du schéma : la route n'a pas été jouée jusqu'au bout. */
class Indecis extends Error {}
const STATUTS_INDECIS = new Set([401, 403, 429, 502, 503, 504]);

/** Le statut attendu, puis la forme : la liste des écarts, vide si la route répond comme il faut. */
function attendre(rep, statut, verifier) {
  if (rep.statut !== statut && STATUTS_INDECIS.has(rep.statut)) {
    const detail = rep.json && typeof rep.json.erreur === "string" ? ` (${rep.json.erreur.slice(0, 120)})` : "";
    throw new Indecis(`statut ${rep.statut}${detail}`);
  }
  if (rep.statut !== statut) {
    const detail = rep.json && typeof rep.json.erreur === "string" ? ` (${rep.json.erreur.slice(0, 120)})` : "";
    return [`statut ${rep.statut}${detail}, ${statut} attendu`];
  }
  return verifier(rep.json);
}

// ---------- Les routes ----------

const resultats = [];
/** `lit` : ce que la route lit des migrations 18 à 23. Une panne (Indecis, appel impossible) ne compte pas comme un écart. */
async function route(nom, lit, f) {
  let ecarts = [];
  let panne = null;
  try {
    ecarts = await f();
  } catch (x) {
    if (x instanceof Indecis) panne = x.message;
    else {
      const cause = x instanceof Error && x.cause ? ` (${x.cause.code ?? x.cause.message ?? x.cause})` : "";
      panne = `appel impossible : ${x instanceof Error ? x.message : String(x)}${cause}`;
    }
  }
  resultats.push({ nom, lit, ecarts, panne });
}

let agents = [];
await route("GET /agents", "la table agents et le premier agent, 18", async () => {
  const r = await appel("/agents");
  const e = attendre(r, 200, (j) => liste(j, AGENT, "agents", 1));
  if (!e.length) {
    agents = r.json;
    // Le premier agent est le clone, posé par la migration 18 (PREMIER_AGENT) ou à la naissance.
    if (r.json[0].id !== 1 || r.json[0].premier !== true) e.push("le premier agent n'est pas le clone (id 1, premier)");
  }
  return e;
});

await route("GET /routines", "la table routines, 19 (et routines.titre_c, 27)", async () => attendre(await appel("/routines"), 200, (j) => liste(j, ROUTINE, "routines")));

await route("GET /agents/1/documents", "la table documents, 20", async () => attendre(await appel("/agents/1/documents"), 200, (j) => liste(j, DOCUMENT, "documents")));

await route(TACHE ? "GET /trace (tâche donnée)" : "GET /trace (tâche absente)", TACHE ? "taches.trace, 21, et la table etapes" : "taches.trace, 21", async () => {
  if (TACHE) {
    const r = await appel(`/trace?tache=${encodeURIComponent(TACHE)}`);
    // Une tâche donnée qui n'est pas à ce titulaire ne dit rien du schéma.
    if (r.statut === 404 && r.json?.erreur === "introuvable") throw new Indecis("tâche donnée introuvable chez ce titulaire");
    return attendre(r, 200, (j) => liste(j, ETAPE, "étapes"));
  }
  // Une route inconnue répond aussi 404 « introuvable » : la route est d'abord prouvée par son refus d'un identifiant mal
  // formé (400 « tache invalide »), qui ne lit rien.
  const existe = attendre(await appel("/trace?tache=%20"), 400, (j) => (j?.erreur === "tache invalide" ? [] : ["erreur autre que « tache invalide »"]));
  if (existe.length) return existe.map((e) => `route absente ? ${e}`);
  // Absente, la tâche est cherchée dans taches (colonne trace) : un 404 « introuvable » prouve la lecture, une colonne qui
  // manque ferait une erreur 500.
  return attendre(await appel(`/trace?tache=${ABSENTE}`), 404, (j) => (j?.erreur === "introuvable" ? [] : ["erreur autre que « introuvable »"]));
});

// La conversation de chaque agent (migration 22 : chaque échange a son agent), lue avant un identifiant très grand : la
// même lecture que la console, sans ouvrir l'accueil.
// Dix agents au plus : le débit d'un titulaire (60 requêtes par minute) ne doit pas faire de faux « NON ».
const ids = agents.length ? agents.slice(0, 10).map((a) => a.id) : [1];
for (const id of ids)
  await route(`GET /agents/${id}/conversation`, "echanges.agent, 22", async () =>
    attendre(await appel(`/agents/${id}/conversation?avant=999999999`), 200, (j) => liste(j, ECHANGE, "échanges")),
  );

// Les crédits par agent de la période (taches.agent, 18) : une lecture, celle de la page Utilisation.
await route("GET /utilisation", "taches.agent, 18", async () => attendre(await appel("/utilisation"), 200, (j) => (estObjet(j) ? [] : ["utilisation n'est pas un objet"])));

await route("POST /taches/choisir (tâche absente)", "taches.trace, 21", async () =>
  // La racine de la tâche est lue dans taches (trace) ; absente, « question introuvable », sans rien écrire.
  attendre(await appel("/taches/choisir", { tache: ABSENTE, rang: 0, option: 1 }), 404, (j) =>
    j?.erreur === "question introuvable" ? [] : ["erreur autre que « question introuvable »"],
  ),
);

// ---------- Le rapport ----------

for (const r of resultats) {
  console.log(`${r.panne ? "???" : r.ecarts.length ? "NON" : "oui"}  ${r.nom}  (lit : ${r.lit})`);
  if (r.panne) console.log(`       panne, rien à conclure : ${r.panne}`);
  for (const e of r.ecarts.slice(0, 5)) console.log(`       ${e}`);
  if (r.ecarts.length > 5) console.log(`       … ${r.ecarts.length - 5} écart(s) de plus`);
}
const manquent = resultats.filter((r) => !r.panne && r.ecarts.length);
const pannes = resultats.filter((r) => r.panne);
console.log("");
if (manquent.length) console.log(`${manquent.length} route(s) sur ${resultats.length} ne répondent pas avec le schéma attendu.`);
if (pannes.length) console.log(`${pannes.length} route(s) sur ${resultats.length} en panne : rien à en conclure sur le schéma, à rejouer.`);
if (!manquent.length && !pannes.length) console.log(`Tout répond : ${resultats.length} routes sur ${resultats.length}.`);
console.log("La preuve des migrations ne vaut que pour un titulaire né avant le schéma 18.");
process.exitCode = manquent.length ? 1 : pannes.length ? 3 : 0;
