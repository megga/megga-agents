// La seconde voie du relevé des structures (S7, plan 29) : une application à clé (commun/applications.ts, la section « cle » de
// _applications/<application>.json). Les Workers d'applications n'ont pas d'adresse et ne gardent aucune clé : le relevé fait
// donc tourner leur code sur le Mac de l'opérateur, construit pour Node depuis les familles (applications/familles/*.ts), et
// l'éditeur est joint depuis le Mac. Ce sont les mêmes actions offertes, les mêmes champs exclus, le même sas des valeurs, le
// même masque de la clé que dans le Worker : chaque appel passe par la classe du Worker (creerApplications), méthode `executer`.
//
// Ce code tourne dans un processus enfant (outils/releve-cle-enfant.mjs), sous le modèle de permissions de Node : il ne lit
// que son propre fichier construit, n'écrit aucun fichier, ne lance ni processus ni fil d'exécution, ne charge aucun module
// natif et n'a pas process.binding. Le réseau lui est permis en entier par Node ; sa garde (outils/releve-cle-garde.mjs) ne
// laisse s'ouvrir qu'une connexion TCP vers un hôte de la clé, sur le port 443, résolu par elle vers une adresse publique ;
// elle ferme la résolution libre des noms et l'UDP, et coupe à 5 Mo une réponse lue par node:http ou node:https. Il part
// avec un environnement vide ; la clé lui arrive par stdin ; il ne rend que des lignes JSON sur stdout, et son stderr n'est
// pas lu.
//
// Lancé par releve-structures.mjs (« --voie cle », ou d'office pour une application déclarée à clé seulement), jamais seul.
// La clé d'essai : ~/.config/megga/releve-cles.json, {"<application>": {<les champs de la clé de l'application>}}, droits 600.
// Elle n'est lue ni à blanc, ni avant l'essai d'anonymisation ; elle n'est ni écrite, ni affichée, ni mise dans un message.
//
// Le classement d'un outil vient du moteur : le classement que l'intégration déclare (lecture, recherche, destruction), les
// actions mises au plancher par le fichier de l'application, le plancher du clone (auPlancher, sur le nom et la description) et
// le genre que le clone lui donne (genreTiers). Le plancher du script et son classement par le nom (genreDe) restent par-dessus.

import { spawn } from "node:child_process";
import { closeSync, constants, fstatSync, lstatSync, mkdtempSync, openSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Illisible, SLUG } from "./garde-gestes.mjs";
import { applicationsDeFamille } from "./gestes-cle.mjs";
import { Arret, clesDesCoupes, finirReleve, genreDe, montrerPlan, relever, verifierValeurs } from "./releve-structures.mjs";

const ICI = join(dirname(fileURLToPath(import.meta.url)), "..");
export const FICHIER_CLES = join(homedir(), ".config", "megga", "releve-cles.json");
const objet = (v) => !!v && typeof v === "object" && !Array.isArray(v);

// ---- le moteur, construit pour Node -------------------------------------------------------------------------------------

/** `cloudflare:workers` hors de workerd : la seule classe dont les familles héritent. */
const CLOUDFLARE = {
  name: "cloudflare-workers",
  setup(b) {
    b.onResolve({ filter: /^cloudflare:workers$/ }, () => ({ path: "cloudflare-workers", namespace: "releve" }));
    b.onLoad({ filter: /.*/, namespace: "releve" }, () => ({
      contents: "export class WorkerEntrypoint { constructor(ctx, env) { this.ctx = ctx; this.env = env; } } export class DurableObject {}",
      loader: "js",
    }));
  },
};

/**
 * Le processus enfant et le code des familles, construits pour Node dans un seul fichier, dans un dossier jetable (son
 * chemin réel : le modèle de permissions ne lit que lui). Les alias sont ceux de applications/a.jsonc ; la famille « b »
 * n'en a pas besoin et n'importe ni l'un ni l'autre.
 */
export async function construire() {
  const { build } = await import("esbuild");
  const dossier = realpathSync(mkdtempSync(join(tmpdir(), "releve-cle-")));
  const fichier = join(dossier, "moteur.mjs");
  try {
    await build({
      entryPoints: [join(ICI, "outils", "releve-cle-enfant.mjs")],
      bundle: true,
      platform: "node",
      format: "esm",
      outfile: fichier,
      absWorkingDir: ICI,
      logLevel: "silent",
      plugins: [CLOUDFLARE],
      alias: { "node-fetch": "./applications/src/fetch-natif.ts", "@activepieces/pieces-framework": "./applications/src/cadre.ts" },
      banner: { js: 'import { createRequire as __releveRequire } from "node:module"; const require = __releveRequire(import.meta.url);' },
    });
  } catch (e) {
    rmSync(dossier, { recursive: true, force: true });
    throw e;
  }
  return { fichier, effacer: () => rmSync(dossier, { recursive: true, force: true }) };
}

let charge = null;
/**
 * Pour les essais seulement : le fichier construit, importé dans le processus d'essai sans être lancé (servir et
 * creerApplications, avec une fausse intégration). Le code des familles y fait taire la console.
 */
export async function chargerMoteur() {
  if (charge) return charge;
  const c = await construire();
  try {
    charge = await import(pathToFileURL(c.fichier).href);
    return charge;
  } finally {
    c.effacer();
  }
}

/** Le moteur dans le processus même (les essais) : servir() du fichier construit, avec des familles remplacées. */
export function moteurLocal(m, classes = {}) {
  const s = m.servir(classes);
  return { debut: (x) => s.debut(x), appel: (x) => s.appel(x), sonde: (x) => s.sonde(x), fermer: async () => {} };
}

/** Le délai au-delà duquel le parent arrête l'enfant : plus long que celui d'une action du Worker (DELAI_ACTION). */
const DELAI_ENFANT = 150_000;

/**
 * Les drapeaux de l'enfant : le modèle de permissions, la lecture de son seul fichier, le réseau. Node 24 (la CI) n'a pas
 * `--allow-net` : son modèle de permissions ne ferme pas le réseau, et le drapeau n'y est pas passé. Sans modèle de
 * permissions, l'enfant ne part pas.
 */
export function drapeauxEnfant(fichier, drapeaux = process.allowedNodeEnvironmentFlags) {
  if (!drapeaux.has("--permission")) throw new Illisible("ce Node n'a pas le modèle de permissions (--permission) : Node 24 au moins");
  return ["--permission", `--allow-fs-read=${fichier}`, ...(drapeaux.has("--allow-net") ? ["--allow-net"] : []), fichier];
}

/**
 * L'enfant lancé, et son canal : une demande, une réponse, dans l'ordre. Un délai dépassé ou une réponse illisible arrête
 * l'enfant ; toute demande en attente lève alors Illisible.
 */
export function lancerEnfant(fichier, { delai = DELAI_ENFANT } = {}) {
  const enfant = spawn(process.execPath, drapeauxEnfant(fichier), { env: {}, stdio: ["pipe", "pipe", "ignore"] });
  const attente = [];
  let arrete = false;
  const arreter = () => {
    arrete = true;
    while (attente.length) {
      const x = attente.shift();
      clearTimeout(x.t);
      x.non(new Illisible("le moteur du relevé s'est arrêté"));
    }
  };
  enfant.on("exit", arreter);
  enfant.on("error", arreter);
  enfant.stdin.on("error", () => {});
  createInterface({ input: enfant.stdout }).on("line", (l) => {
    const x = attente.shift();
    if (!x) return;
    clearTimeout(x.t);
    try {
      x.ok(JSON.parse(l));
    } catch {
      enfant.kill("SIGKILL");
      x.non(new Illisible("réponse du moteur illisible"));
    }
  });
  const demander = (m) =>
    arrete
      ? Promise.reject(new Illisible("le moteur du relevé s'est arrêté"))
      : new Promise((ok, non) => {
          const t = setTimeout(() => enfant.kill("SIGKILL"), delai);
          attente.push({ ok, non, t });
          enfant.stdin.write(`${JSON.stringify(m)}\n`);
        });
  return {
    debut: (x) => demander({ type: "debut", ...x }),
    appel: (x) => demander({ type: "appel", ...x }),
    sonde: (x) => demander({ type: "sonde", ...x }),
    fermer: () =>
      new Promise((ok) => {
        if (arrete) return ok();
        const t = setTimeout(() => enfant.kill("SIGKILL"), 5000);
        enfant.once("exit", () => {
          clearTimeout(t);
          ok();
        });
        enfant.stdin.end();
      }),
  };
}

/** Le moteur du relevé : le fichier construit, lancé dans l'enfant ; effacé à la fermeture. */
export async function moteurEnfant() {
  const c = await construire();
  let e;
  try {
    e = lancerEnfant(c.fichier);
  } catch (err) {
    c.effacer();
    throw err;
  }
  return {
    ...e,
    fermer: async () => {
      try {
        await e.fermer();
      } finally {
        c.effacer();
      }
    },
  };
}

// ---- les outils et leur classement --------------------------------------------------------------------------------------

/**
 * Les outils d'une application à clé dans la forme du relevé, et leur genre, de ce que l'enfant rend (servir, debut). Plancher :
 * une destruction pour l'intégration, une action au plancher du fichier de l'application, toute écriture d'Odoo (le clone juge
 * les siennes à leurs arguments, auPlancherOdoo, que le relevé ne connaît qu'à l'appel), le plancher du script lu dans le nom
 * (planche), et une action que le plancher du clone retient par son nom ou sa description (auPlancher), lecture comprise, sauf
 * une lecture que le clone dit « lire » : il l'a jugée avec son plancher des lectures (src/titulaire/tiers.ts,
 * genreTiers) et ne lui applique plus auPlancher (auPlancherModele ne juge que « engager »).
 * Lecture : lue pour l'intégration (lecture, recherche) et « lire » pour le clone (genreTiers). Ambigu : lue pour l'intégration,
 * mais gardée à valider par le clone. Écriture : tout le reste. decider prend ensuite le plus strict avec genreDe.
 */
export function outilsCle(application, outils, planche) {
  const genres = new Map();
  const liste = [];
  for (const o of outils) {
    const lue = o.lue === true;
    const detruit = o.detruit === true || o.auPlancherDeclare === true || (application === "odoo" && !lue) || (o.auPlancherClone === true && !(lue && o.genreClone === "lire"));
    const x = { slug: o.nom, tags: [...(lue ? ["readOnlyHint"] : []), ...(detruit ? ["destructiveHint"] : [])], input_parameters: o.schema ?? null, output_parameters: null };
    let genre;
    if (detruit || planche(x, application)) genre = "plancher";
    else if (lue) genre = o.genreClone === "lire" ? "lecture" : "ambigu";
    else genre = "ecriture";
    genres.set(o.nom, genre);
    liste.push(x);
  }
  return { liste, genre: (x) => genres.get(x.slug) ?? "plancher" };
}

/** La version du paquet de l'intégration, déclarée dans package.json ; null pour une intégration de nos sources. */
export function versionCle(application) {
  const declarees = JSON.parse(readFileSync(join(ICI, "package.json"), "utf8")).dependencies ?? {};
  for (const f of ["a", "b"]) {
    const l = applicationsDeFamille(readFileSync(join(ICI, "applications/familles", `${f}.ts`), "utf8"));
    const x = l.find((y) => y.application === application);
    if (x) return typeof declarees[x.paquet] === "string" ? declarees[x.paquet] : null;
  }
  return null;
}

// ---- la clé d'essai -----------------------------------------------------------------------------------------------------

/**
 * La clé d'essai d'une application, lue dans le fichier de l'opérateur. Le dossier : un vrai dossier (pas un lien), à
 * l'opérateur, fermé en écriture au groupe et aux autres. Le fichier : ouvert une fois sans suivre de lien, puis jugé et lu
 * sur ce même descripteur (fichier ordinaire, à l'opérateur, droits 600 au plus). Seuls des textes. Aucun message ne porte
 * une valeur : au plus le nom du fichier et de l'application.
 */
export function lireCles(application, fichier = FICHIER_CLES) {
  const dossier = dirname(fichier);
  const uid = typeof process.getuid === "function" ? process.getuid() : null;
  let sd;
  try {
    sd = lstatSync(dossier);
  } catch {
    throw new Illisible(`clé d'essai : ${dossier} illisible`);
  }
  if (sd.isSymbolicLink()) throw new Illisible(`clé d'essai : ${dossier} est un lien symbolique, refusé`);
  if (!sd.isDirectory()) throw new Illisible(`clé d'essai : ${dossier} n'est pas un dossier`);
  if (uid !== null && sd.uid !== uid) throw new Illisible(`clé d'essai : ${dossier} n'appartient pas à l'opérateur`);
  if (sd.mode & 0o022) throw new Illisible(`droits trop larges sur ${dossier} (chmod 700)`);
  let fd;
  let texte;
  try {
    try {
      fd = openSync(fichier, constants.O_RDONLY | constants.O_NOFOLLOW);
    } catch (e) {
      if (e?.code === "ELOOP") throw new Illisible(`clé d'essai : ${fichier} est un lien symbolique, refusé`);
      throw new Illisible(`clé d'essai : ${fichier} illisible`);
    }
    const st = fstatSync(fd);
    if (!st.isFile()) throw new Illisible(`clé d'essai : ${fichier} n'est pas un fichier ordinaire`);
    if (uid !== null && st.uid !== uid) throw new Illisible(`clé d'essai : ${fichier} n'appartient pas à l'opérateur`);
    if (st.mode & 0o077) throw new Illisible(`droits trop larges sur ${fichier} (chmod 600)`);
    try {
      texte = readFileSync(fd, "utf8");
    } catch {
      throw new Illisible(`clé d'essai : ${fichier} illisible`);
    }
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
  let c;
  try {
    const tout = JSON.parse(texte);
    c = objet(tout) && Object.hasOwn(tout, application) ? tout[application] : null;
  } catch {
    c = null;
  }
  if (!objet(c) || !Object.values(c).every((v) => typeof v === "string")) throw new Illisible(`clé d'essai absente ou invalide pour ${application} dans ${fichier}`);
  return { ...c };
}

// ---- un appel -----------------------------------------------------------------------------------------------------------

/**
 * Les refus du sas du Worker avant tout appel, dans leurs formes exactes (applications/src/moteur.ts : arguments_,
 * ecritureSure, valeursSures ; applications/src/valeurs.ts). Jamais un message d'éditeur comme « Method not allowed ».
 */
const REFUS_ARGUMENTS = /^(?:champ [A-Za-z0-9_.-]+ : (?:non offert|identifiant invalide|JSON illisible|valeur invalide|texte refusé)|values not checked: model fields not readable|model not allowed|[a-z_]+ not allowed|[a-z_]+ not allowed: .*|field [A-Za-z0-9_.]+ not allowed(?:: .*)?)$/s;
/** Une réponse que l'éditeur n'a pas donnée : la garde l'a refusée, ou le réseau a manqué (node:https, sans statut). */
const RESEAU = /sortie refusée|\b(?:ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|EPIPE)\b|socket hang up/;
/** Le statut HTTP lu dans l'erreur que le Worker rend (le client HTTP des intégrations, ou axios). */
const statutDuTexte = (t) => {
  const m = /"status":\s*(\d{3})\b/.exec(t) ?? /status code (\d{3})\b/.exec(t);
  return m ? Number(m[1]) : undefined;
};

/**
 * Un appel d'une action par l'enfant, et ce qu'il dit au relevé : des données, une classe ou une raison, ou l'arrêt (clé
 * refusée : la connexion à refaire, ou la clé invalide). Un accès refusé (403, ou 401 après une écriture) ne vaut que pour
 * l'outil. Une limite de débit (429) et une erreur de serveur (5xx) rendent leur statut : relever retente comme sur la
 * première voie. Aucun texte de l'appel n'en sort : la clé y est masquée par le Worker, mais un message de l'éditeur peut
 * porter une valeur du compte.
 */
export async function appelerCle(moteur, outil, args, { plafond = 1 << 20 } = {}) {
  const r = await moteur.appel({ action: outil, arguments: args });
  if (!objet(r)) return { classe: "illisible" };
  if (typeof r.erreur === "string") {
    if (r.erreur === "application : connexion à refaire" || r.erreur === "clé invalide") return { arret: "cle_refusee" };
    if (r.erreur.startsWith("incertain")) return { classe: "reseau" };
    return { raison: "erreur_outil" };
  }
  const x = r.reponse;
  if (!objet(x) || typeof x.texte !== "string") return { classe: "illisible" };
  if (x.erreur === true) {
    if (x.texte.startsWith("response too large") || x.texte.includes("réponse trop grande")) return { classe: "trop_grande" };
    if (REFUS_ARGUMENTS.test(x.texte)) return { raison: "erreur_arguments" };
    if (RESEAU.test(x.texte)) return { classe: "reseau" };
    const statut = statutDuTexte(x.texte);
    if (statut === 429 || (statut !== undefined && statut >= 500)) return { statut, raison: "erreur_reseau" };
    return { raison: "erreur_outil" };
  }
  if (x.texte.startsWith("done (result too large")) return { classe: "trop_grande" };
  if (x.texte.length > plafond || new TextEncoder().encode(x.texte).byteLength > plafond) return { classe: "trop_grande" };
  try {
    return { donnees: JSON.parse(x.texte) };
  } catch {
    return { classe: "illisible" };
  }
}

/** Ce que dit un appel (appelerCle), dans la forme de relever : l'arrêt, une raison, ou des données. */
export function interpreterCle(res) {
  if (res.arret) throw new Arret(res.arret);
  if (res.classe === "reseau") return { raison: "erreur_reseau" };
  if (res.classe === "trop_grande") return { raison: "trop_grande" };
  if (res.classe === "illisible") return { raison: "illisible" };
  if (res.raison) return { raison: res.raison };
  return { donnees: res.donnees ?? null };
}

/** Le plancher du script, lu dans le nom (decider). */
const planche = (x, application) => genreDe(x, application) === "plancher";

// ---- le départ ----------------------------------------------------------------------------------------------------------

let gardesPosees = false;
/**
 * Toute erreur non rattrapée du parent rendue en un message fixe et la sortie 2 : Node imprimerait l'erreur entière, et une
 * erreur peut porter la clé lue. Posée dès que la voie à clé est prise.
 */
export function poserGardes() {
  if (gardesPosees) return;
  gardesPosees = true;
  const fin = () => {
    try {
      process.stderr.write("Relevé impossible : erreur inattendue.\n");
    } finally {
      process.exit(2);
    }
  };
  process.on("uncaughtException", fin);
  process.on("unhandledRejection", fin);
}

/** Un processus qu'on peut regarder de l'extérieur, ou dont Node écrit l'intérieur : la voie à clé ne part pas. */
export function processusOuvert(env = process.env, execArgv = process.execArgv) {
  return Boolean(env.NODE_DEBUG || env.NODE_OPTIONS) || execArgv.some((x) => /^--(?:inspect|debug)/.test(x));
}

/**
 * La seconde voie, appelée par principal() de releve-structures.mjs une fois l'essai d'anonymisation passé. `a` : les arguments
 * lus ; `d` : les dépendances de principal(), plus, pour les essais, `moteurCle` (le moteur), `cles` (la lecture de la clé),
 * `fichierCles`, `gardes`, `env` et `execArgv`. Lève comme principal() ; rend le code de sortie.
 */
export async function principalCle(a, d) {
  if (!SLUG.test(a.application)) throw new Illisible("--application manquant ou invalide");
  if (processusOuvert(d.env ?? process.env, d.execArgv ?? process.execArgv)) {
    d.erreur("Relevé impossible : NODE_DEBUG, NODE_OPTIONS ou une option --inspect est présent ; relancer sans.");
    return 2;
  }
  (d.gardes ?? poserGardes)();
  if (a.delaiDonne) d.log("--delai ne vaut pas pour une application à clé : le délai d'une action est celui du Worker (DELAI_ACTION, applications/src/moteur.ts).");
  const options = { autoriser: a.autoriser, seulement: a.seulement, valeurs: a.valeurs };
  // La clé d'abord en mode réel : rien ne se charge ni ne part sans elle. À blanc, elle n'est pas lue.
  const brute = a.aBlanc ? null : (d.cles ?? lireCles)(a.application, d.fichierCles ?? FICHIER_CLES);
  const moteur = d.moteurCle ? await d.moteurCle() : await moteurEnfant();
  try {
    const debut = await moteur.debut({ application: a.application, cle: brute });
    if (!objet(debut) || debut.inconnue || !Array.isArray(debut.outils)) throw new Illisible(`${a.application} : application à clé inconnue du moteur`);
    const { liste, genre } = outilsCle(a.application, debut.outils, planche);
    verifierValeurs(liste, options);
    if (a.aBlanc) {
      montrerPlan(liste, a.application, options, d.log, genre);
      return 0;
    }
    if (debut.cleValide !== true) throw new Illisible(`clé d'essai invalide pour ${a.application} : champs attendus ${(debut.champs ?? []).join(", ")}`);
    const coupes = clesDesCoupes(a.application);
    let rendus;
    let arret = null;
    try {
      rendus = await relever({
        application: a.application,
        outils: liste,
        options,
        pause: a.pause,
        maxOutils: a.maxOutils,
        journal: (l) => d.log(l),
        genre,
        lire: interpreterCle,
        coupes,
        appeler: (outil, args) => {
          // decider ne l'appelle jamais ; une seconde garde, ici, avant le Worker.
          if (genre({ slug: outil }) === "plancher" || planche({ slug: outil, tags: [] }, a.application)) throw new Illisible("plancher");
          return appelerCle(moteur, outil, args, { plafond: a.plafond });
        },
      });
    } catch (e) {
      if (!(e instanceof Arret)) throw e;
      arret = e;
      rendus = e.rendus ?? {};
    }
    return finirReleve({ application: a.application, version: versionCle(a.application), rendus, arret, noms: liste.map((x) => x.slug), dossier: a.sortie, coupes, d });
  } finally {
    await moteur.fermer();
  }
}
