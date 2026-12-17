// La seconde voie du relevé des structures (S7, plan 29) : une application à clé (commun/applications.ts, la section « cle » de
// _applications/<application>.json). Les Workers d'applications n'ont pas d'adresse et ne gardent aucune clé : le relevé fait
// donc tourner leur code sur le Mac de l'opérateur, construit pour Node depuis les familles (applications/familles/*.ts), et
// l'éditeur est joint depuis le Mac. Ce sont les mêmes actions offertes, les mêmes champs exclus, le même sas des valeurs, le
// même masque de la clé que dans le Worker : chaque appel passe par la classe du Worker (creerApplications), méthode `executer`.
//
// Lancé par releve-structures.mjs (« --voie cle », ou d'office pour une application déclarée à clé seulement), jamais seul.
// La clé d'essai : ~/.config/megga/releve-cles.json, {"<application>": {<les champs de la clé de l'application>}}, droits 600.
// Elle n'est lue ni à blanc, ni avant l'essai d'anonymisation ; elle n'est ni écrite, ni affichée, ni mise dans un message.
//
// Le classement d'un outil vient du moteur : le classement que l'intégration déclare (lecture, recherche, destruction), les
// actions mises au plancher par le fichier de l'application, et le genre que le clone lui donne (genreTiers). Le plancher du
// script (decider, lu dans le nom) reste par-dessus.

import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import net from "node:net";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Illisible, SLUG } from "./garde-gestes.mjs";
import { applicationsDeFamille } from "./gestes-cle.mjs";
import { Arret, finirReleve, genreDe, montrerPlan, relever } from "./releve-structures.mjs";

const ICI = join(dirname(fileURLToPath(import.meta.url)), "..");
export const FICHIER_CLES = join(homedir(), ".config", "megga", "releve-cles.json");
const objet = (v) => !!v && typeof v === "object" && !Array.isArray(v);

// ---- la sortie du Mac, gardée ------------------------------------------------------------------------------------------

/**
 * Le Worker filtre ses sorties par `globalThis.fetch` (applications/src/sortie.ts) ; sous Node, le client HTTP des intégrations
 * passe par `node:https`, que ce filtre ne voit pas. La garde se met donc sous toute connexion du processus : une connexion ne
 * s'ouvre que vers un hôte permis (ceux de la clé de l'application, hotesDeLaCle), sur le port 443. Avant `permettre`, rien ne
 * sort. Posée une fois par processus, au chargement du moteur.
 */
let permis = new Set();
let gardee = false;
export function permettre(hotes) {
  permis = new Set(hotes);
}
export function gardeReseau() {
  if (gardee) return;
  gardee = true;
  const connecter = net.Socket.prototype.connect;
  net.Socket.prototype.connect = function connect(...args) {
    const o = objet(args[0]) ? args[0] : Array.isArray(args[0]) ? (objet(args[0][0]) ? args[0][0] : {}) : { port: args[0], host: typeof args[1] === "string" ? args[1] : undefined };
    const port = Number(o.port);
    const hote = typeof o.host === "string" ? o.host : "localhost";
    if (o.path !== undefined || (typeof args[0] === "string" && !/^\d+$/.test(args[0])) || port !== 443 || !permis.has(hote)) {
      process.nextTick(() => this.destroy(new Error("sortie refusée")));
      return this;
    }
    return connecter.apply(this, args);
  };
}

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

let charge = null;
/**
 * Les familles des Workers d'applications et ce que le clone lit d'une application à clé, construits pour Node dans un seul
 * fichier, importé puis effacé. Les alias sont ceux de applications/a.jsonc ; la famille « b » n'en a pas besoin et n'importe ni
 * l'un ni l'autre. Le code des familles fait taire la console du processus (applications/src/creer.ts) : l'appelant garde ses
 * propres sorties, prises avant.
 */
export async function chargerMoteur() {
  if (charge) return charge;
  gardeReseau();
  const { build } = await import("esbuild");
  const dossier = mkdtempSync(join(tmpdir(), "releve-cle-"));
  try {
    const sortie = join(dossier, "moteur.mjs");
    await build({
      stdin: {
        contents: [
          'export { Applications as A } from "./applications/familles/a";',
          'export { Applications as B } from "./applications/familles/b";',
          'export { creerApplications } from "./applications/src/creer";',
          'export { genreTiers } from "./src/titulaire/tiers";',
          'export { applicationCle, auPlancherDeclare, cleNormalisee, cleValide, hotesDeLaCle } from "./commun/applications";',
        ].join("\n"),
        resolveDir: ICI,
        loader: "ts",
      },
      bundle: true,
      platform: "node",
      format: "esm",
      outfile: sortie,
      logLevel: "silent",
      plugins: [CLOUDFLARE],
      alias: { "node-fetch": "./applications/src/fetch-natif.ts", "@activepieces/pieces-framework": "./applications/src/cadre.ts" },
      banner: { js: 'import { createRequire as __releveRequire } from "node:module"; const require = __releveRequire(import.meta.url);' },
    });
    charge = await import(pathToFileURL(sortie).href);
    return charge;
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
}

/**
 * Le moteur tel que le relevé l'emploie : la classe du Worker de chaque famille, appelée comme le relais l'appelle. `classes`
 * remplace la classe d'une famille (les essais : creerApplications avec une fausse intégration).
 */
export function moteurDe(m, classes = {}) {
  const instances = {};
  const worker = (famille) => {
    if (!instances[famille]) {
      const C = classes[famille] ?? (famille === "a" ? m.A : famille === "b" ? m.B : null);
      if (!C) throw new Illisible("famille inconnue");
      instances[famille] = new C({}, {});
    }
    return instances[famille];
  };
  return {
    application: (id) => m.applicationCle(id),
    outils: async (a) => (await worker(a.famille).outils({ application: a.id })).outils,
    executer: (a, action, cle, args) => worker(a.famille).executer({ application: a.id, action, cle, arguments: args }),
    cleNormalisee: m.cleNormalisee,
    cleValide: m.cleValide,
    hotesDeLaCle: m.hotesDeLaCle,
    auPlancherDeclare: m.auPlancherDeclare,
    genreTiers: m.genreTiers,
  };
}

// ---- les outils et leur classement --------------------------------------------------------------------------------------

/**
 * Les outils d'une application à clé dans la forme du relevé, et leur genre. Plancher : une destruction pour l'intégration, une
 * action au plancher du fichier de l'application, ou le plancher du script lu dans le nom (planche, la fonction de decider).
 * Lecture : lue pour l'intégration (lecture, recherche) et « lire » pour le clone (genreTiers, le nom et la description relus).
 * Ambigu : lue pour l'intégration, mais gardée à valider par le clone. Écriture : tout le reste.
 */
export function outilsCle(application, outils, moteur, planche) {
  const serveur = { id: `k-${application}`, nom: application, url: "", cle: true };
  const genres = new Map();
  const liste = [];
  for (const o of outils) {
    const lue = o.annotations?.readOnlyHint === true;
    const detruit = o.annotations?.destructiveHint === true || moteur.auPlancherDeclare(application, o.nom);
    const tags = [...(lue ? ["readOnlyHint"] : []), ...(detruit ? ["destructiveHint"] : [])];
    const x = { slug: o.nom, tags, input_parameters: o.schema ?? null, output_parameters: null };
    let genre;
    if (detruit || planche(x, application)) genre = "plancher";
    else if (lue) genre = moteur.genreTiers(o, serveur) === "lire" ? "lecture" : "ambigu";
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
 * La clé d'essai d'une application, lue dans le fichier de l'opérateur (droits 600 au plus). Seuls des textes. Aucun message
 * ne porte une valeur : au plus le nom du fichier et de l'application.
 */
export function lireCles(application, fichier = FICHIER_CLES) {
  let texte;
  try {
    if (statSync(fichier).mode & 0o077) throw new Illisible(`droits trop larges sur ${fichier} (chmod 600)`);
    texte = readFileSync(fichier, "utf8");
  } catch (e) {
    if (e instanceof Illisible) throw e;
    throw new Illisible(`clé d'essai : ${fichier} illisible`);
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

/** Les refus du sas du Worker avant tout appel (applications/src/moteur.ts, arguments_, ecritureSure, valeursSures). */
const REFUS_ARGUMENTS = /^(?:champ \S+ : |values not checked|[A-Za-z0-9_.]+ not allowed)/;

/**
 * Un appel d'une action par la classe du Worker, et ce qu'il dit au relevé : des données, une classe ou une raison, ou l'arrêt
 * (clé refusée). Aucun texte de l'appel n'en sort, ni de l'erreur : la clé y est masquée par le Worker, mais un message de
 * l'éditeur peut porter une valeur du compte.
 */
export async function appelerCle(moteur, a, cle, outil, args, { plafond = 1 << 20 } = {}) {
  let r;
  try {
    r = await moteur.executer(a, outil, cle, args);
  } catch (e) {
    const m = String(e?.message ?? "");
    if (m === "application : connexion à refaire" || m === "application : accès refusé" || m === "clé invalide") return { arret: "cle_refusee" };
    if (m.startsWith("incertain")) return { classe: "reseau" };
    return { raison: "erreur_outil" };
  }
  if (!objet(r) || typeof r.texte !== "string") return { classe: "illisible" };
  if (r.erreur === true) {
    if (r.texte.startsWith("response too large")) return { classe: "trop_grande" };
    return { raison: REFUS_ARGUMENTS.test(r.texte) ? "erreur_arguments" : "erreur_outil" };
  }
  if (r.texte.startsWith("done (result too large")) return { classe: "trop_grande" };
  if (r.texte.length > plafond || new TextEncoder().encode(r.texte).byteLength > plafond) return { classe: "trop_grande" };
  try {
    return { donnees: JSON.parse(r.texte) };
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

/**
 * La seconde voie, appelée par principal() de releve-structures.mjs une fois l'essai d'anonymisation passé. `a` : les arguments
 * lus ; `d` : les dépendances de principal(), plus, pour les essais, `moteurCle` (le moteur), `cles` (la lecture de la clé) et
 * `fichierCles`. Lève comme principal() ; rend le code de sortie.
 */
export async function principalCle(a, d) {
  if (!SLUG.test(a.application)) throw new Illisible("--application manquant ou invalide");
  const options = { autoriser: a.autoriser, seulement: a.seulement };
  // La clé d'abord en mode réel : rien ne se charge ni ne part sans elle. À blanc, elle n'est pas lue.
  const brute = a.aBlanc ? null : (d.cles ?? lireCles)(a.application, d.fichierCles ?? FICHIER_CLES);
  const moteur = d.moteurCle ? await d.moteurCle() : moteurDe(await chargerMoteur());
  const app = moteur.application(a.application);
  if (!app) throw new Illisible(`${a.application} : application à clé inconnue du moteur`);
  const { liste, genre } = outilsCle(a.application, await moteur.outils(app), moteur, planche);
  if (a.aBlanc) {
    montrerPlan(liste, a.application, options, d.log, genre);
    return 0;
  }
  const cle = moteur.cleNormalisee(app, brute);
  const hotes = moteur.cleValide(app, cle) ? moteur.hotesDeLaCle(app, cle) : null;
  if (!hotes) throw new Illisible(`clé d'essai invalide pour ${a.application} : champs attendus ${app.champs.map((c) => c.nom).join(", ")}`);
  let rendus;
  let arret = null;
  permettre(hotes);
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
      appeler: (outil, args) => {
        // decider ne l'appelle jamais ; une seconde garde, ici, avant le Worker.
        if (genre({ slug: outil }) === "plancher" || planche({ slug: outil, tags: [] }, a.application)) throw new Illisible("plancher");
        return appelerCle(moteur, app, cle, outil, args, { plafond: a.plafond });
      },
    });
  } catch (e) {
    if (!(e instanceof Arret)) throw e;
    arret = e;
    rendus = e.rendus ?? {};
  } finally {
    permettre([]);
  }
  return finirReleve({ application: a.application, version: versionCle(a.application), rendus, arret, noms: liste.map((x) => x.slug), dossier: a.sortie, d });
}
