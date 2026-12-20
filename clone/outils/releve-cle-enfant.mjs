// Le processus enfant de la seconde voie du relevé (outils/releve-cle.mjs). Construit avec le code des Workers d'applications
// en un seul fichier (chargerMoteur), puis lancé seul sous le modèle de permissions de Node (lancerEnfant). Il fait tourner
// les classes des familles comme le relais les appelle, et rien d'autre.
//
// Le canal : des lignes JSON. Il lit sur stdin (la clé y passe, jamais par argv ni l'environnement) et n'écrit que ses réponses
// sur stdout ; la console est déjà muette (applications/src/creer.ts), stdout l'est aussi pour tout autre code, et son stderr
// n'est pas lu par le parent. Il ne rend jamais le texte d'une erreur levée : seulement l'un des messages connus du Worker.
//
// Importé par les essais (le fichier construit, sans le lancer), il n'installe rien : seul servir() sert.

import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { Applications as A } from "../applications/familles/a";
import { Applications as B } from "../applications/familles/b";
import { applicationCle, auPlancherDeclare, cleNormalisee, cleValide, hotesDeLaCle } from "../commun/applications";
import { auPlancher, genreTiers } from "../src/titulaire/tiers";
import { bornerReponses, fermerResolution, fermerUdp, gardeReseau, permettre } from "./releve-cle-garde.mjs";

export { creerApplications } from "../applications/src/creer";

/** Les messages d'erreur du Worker qu'un appel peut rendre au parent ; tout autre devient « autre ». */
const CONNUS = new Set(["incertain : l'application n'a pas répondu", "application : connexion à refaire", "application : accès refusé", "clé invalide", "outil tiers inconnu", "demande invalide", "application inconnue"]);

/**
 * Le service, sur les classes des familles (`classes` : une famille remplacée, pour les essais). `debut` : l'application, sa clé
 * (null à blanc), et ses outils avec ce qui les classe ; `appel` : une action, avec la clé reçue au début.
 */
export function servir(classes = {}) {
  const instances = {};
  const worker = (famille) => {
    if (!instances[famille]) {
      const C = classes[famille] ?? (famille === "a" ? A : famille === "b" ? B : null);
      if (!C) throw new Error("application inconnue");
      instances[famille] = new C({}, {});
    }
    return instances[famille];
  };
  let app = null;
  let cle = null;
  return {
    async debut({ application, cle: brute }) {
      app = applicationCle(application) ?? null;
      cle = null;
      permettre([]);
      if (!app) return { inconnue: true };
      const serveur = { id: `k-${app.id}`, nom: app.id, url: "", cle: true };
      const outils = (await worker(app.famille).outils({ application: app.id })).outils.map((o) => ({
        nom: o.nom,
        schema: o.schema ?? null,
        lue: o.annotations?.readOnlyHint === true,
        detruit: o.annotations?.destructiveHint === true,
        auPlancherDeclare: auPlancherDeclare(app.id, o.nom),
        auPlancherClone: auPlancher(o),
        genreClone: genreTiers(o, serveur),
      }));
      const champs = app.champs.map((c) => c.nom);
      if (brute === null || brute === undefined) return { outils, champs };
      const normale = cleNormalisee(app, brute);
      const hotes = cleValide(app, normale) ? hotesDeLaCle(app, normale) : null;
      if (!hotes) return { outils, champs, cleValide: false };
      cle = normale;
      permettre(hotes);
      return { outils, champs, cleValide: true };
    },
    async appel({ action, arguments: args }) {
      if (!app || !cle) return { erreur: "demande invalide" };
      try {
        const r = await worker(app.famille).executer({ application: app.id, action, cle, arguments: args });
        return { reponse: { texte: typeof r?.texte === "string" ? r.texte : null, erreur: r?.erreur === true } };
      } catch (e) {
        const m = String(e?.message ?? "");
        return { erreur: CONNUS.has(m) ? m : "autre" };
      }
    },
    /** Ce que le modèle de permissions ferme, essayé de l'intérieur : le code de chaque refus. */
    async sonde({ fichier }) {
      const code = async (f) => {
        try {
          await f();
          return "ouvert";
        } catch (e) {
          return e?.code ?? "refus";
        }
      };
      const { spawnSync } = await import("node:child_process");
      const { Worker } = await import("node:worker_threads");
      const dgram = await import("node:dgram");
      const dns = await import("node:dns/promises");
      return {
        binding: await code(() => process.binding("tcp_wrap")),
        spawn: await code(() => spawnSync("true")),
        worker: await code(() => new Worker("1", { eval: true })),
        lecture: await code(() => readFileSync(fichier)),
        udp: await code(() => dgram.createSocket("udp4")),
        resolution: await code(() => dns.resolve4("exemple.ch")),
        environnement: Object.keys(process.env).sort(),
      };
    },
  };
}

/** La boucle de l'enfant : une ligne lue, une ligne rendue, dans l'ordre. */
function boucle() {
  const ecrire = process.stdout.write.bind(process.stdout);
  process.stdout.write = () => true;
  const systeme = fermerResolution();
  fermerUdp();
  bornerReponses();
  gardeReseau(systeme);
  const s = servir();
  const lignes = createInterface({ input: process.stdin });
  let file = Promise.resolve();
  lignes.on("line", (l) => {
    file = file.then(async () => {
      let m;
      try {
        m = JSON.parse(l);
      } catch {
        m = null;
      }
      let r;
      try {
        r = m && typeof m.type === "string" && Object.hasOwn(s, m.type) ? await s[m.type](m) : { erreur: "demande invalide" };
      } catch {
        r = { erreur: "autre" };
      }
      ecrire(`${JSON.stringify(r)}\n`);
    });
  });
  lignes.on("close", () => file.then(() => process.exit(0)));
}

// Lancé par le parent sur le chemin réel du fichier construit ; importé par un essai, argv[1] est l'essai.
if (process.argv[1] === fileURLToPath(import.meta.url)) boucle();
