// Le service « migration » de la console (phase 6, lot 3 ; le plan d'ensemble, 6.2, ADR-017 et ADR-018) : le point
// d'accroche de l'amorce (amorce.mjs, ACCROCHES), lancé à la place de la console, sous le gel, pour une étape. Sa présence
// fait annoncer la version 3 de l'échange (amorce.mjs, protocoles).
//
//   node amorce/migration.mjs <base>      l'état de la réserve en JSON sur l'entrée standard ; DATABASE_URL_NEON posée
//
// Les étapes, comme noyau/amorce.py (service_migration), par l'outil du lot 6 (console/migration, construit en un fichier
// pour l'image : outils/migration.mjs, migration/construire.mjs) :
// - copie : la base Neon en lecture seule copiée dans une base SQLite vide (le registre d'effacements rejoué), recopiée
//   dans la lignée neuve ; le compte rendu porte les empreintes de Neon et celles attendues de la recopie ;
// - vérification : une vraie restauration depuis R2, vérifiée contre le témoin, puis comparée à Neon et aux empreintes ;
// - retour : la lignée courante restaurée, le registre rejoué, puis la base ramenée dans Neon (rendue à l'écriture) ; les
//   empreintes de Neon que l'objet rend passent à l'outil, celles que l'outil relève après son écriture reviennent à
//   l'objet (relecture de la phase 6, point 8 ; empreintesPourLObjet).
// L'adresse Neon ne passe qu'à l'outil, par son environnement ; jamais à Litestream, jamais dans un journal. La raison
// d'un refus de l'outil remonte seule (la dernière ligne de sa sortie d'erreur), jamais sa sortie entière.

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Arret, Refus, effacerLocal, journal, lireEffacements, rejouerEffacements, restaurer, sansRecopie } from "./amorce.mjs";
import { arretSurSignal, lanceDirectement, lireEtat, mener, recopierEtFinir, sortir } from "./service.mjs";

const ICI = dirname(fileURLToPath(import.meta.url));
// L'outil de la migration : construit en un fichier dans l'image ; MEGGA_OUTIL_MIGRATION pour les essais.
export const OUTIL = process.env.MEGGA_OUTIL_MIGRATION ?? join(ICI, "outils", "migration.mjs");
// Une étape de l'outil : au plus une heure (comme le noyau, DELAI_MIGRATION_S).
const DELAI_MIGRATION_MS = (() => {
  const v = Number(process.env.MEGGA_DELAI_MIGRATION_S ?? 3600);
  return (Number.isFinite(v) && v > 0 ? v : 3600) * 1000;
})();
// Ce que le journal garde d'une étape : des comptes, des durées, des noms de tables ; jamais une empreinte.
const AU_JOURNAL = ["lignes", "tables", "effacees", "touchees", "ecarts", "ecarts_neon", "ecarts_recopie", "ecarts_hasard", "ecarts_empreintes", "comparees", "durees", "assainies", "tronquees"];
const arrondi = (x) => Math.round(x * 100) / 100;
const choisir = (resume) => Object.fromEntries(AU_JOURNAL.filter((k) => k in resume).map((k) => [k, resume[k]]));
const derniereLigne = (texte) => texte.trim().split("\n").at(-1) ?? "";

/**
 * Une étape de l'outil, dans son processus : l'entrée en JSON sur l'entrée standard, l'adresse Neon par l'environnement
 * (sans MEGGA_RECOPIE : Litestream ne tourne pas), le résumé en dernière ligne de sa sortie. Lève Refus avec la raison de
 * l'outil, jamais sa sortie d'erreur entière (une trace pourrait citer l'hôte).
 */
export function migrer(action, base, entree, { delai = DELAI_MIGRATION_MS, outil = OUTIL } = {}) {
  if (!existsSync(outil)) return Promise.reject(new Refus("l'outil de la migration manque dans cette image"));
  return new Promise((ok, echec) => {
    const p = spawn(process.execPath, [outil, action, base], { env: sansRecopie(process.env, { neon: true }), stdio: ["pipe", "pipe", "pipe"] });
    const sortie = [];
    const erreurs = [];
    p.stdout.on("data", (m) => sortie.push(m));
    p.stderr.on("data", (m) => erreurs.push(m));
    let trop = false;
    const minuterie = setTimeout(() => {
      trop = true;
      p.kill("SIGKILL");
    }, delai);
    p.on("error", () => {
      clearTimeout(minuterie);
      echec(new Refus(`migration (${action}) : l'outil n'a pas pu être lancé`));
    });
    p.on("close", (code) => {
      clearTimeout(minuterie);
      const texte = (morceaux) => new TextDecoder().decode(Buffer.concat(morceaux));
      if (trop) return echec(new Refus(`migration (${action}) trop longue`));
      if (code !== 0) {
        let raison = "?";
        for (const ligne of texte(erreurs).trim().split("\n").reverse()) {
          try {
            raison = String(JSON.parse(ligne).raison ?? "?").slice(0, 200);
            break;
          } catch {
            // une ligne qui n'est pas du JSON : la suivante
          }
        }
        return echec(new Refus(`migration (${action}) : ${raison}`));
      }
      try {
        ok(JSON.parse(derniereLigne(texte(sortie))));
      } catch {
        echec(new Refus(`migration (${action}) : résumé illisible`));
      }
    });
    p.stdin.on("error", () => {});
    p.stdin.end(JSON.stringify(entree));
  });
}

/**
 * Les empreintes qu'une étape rend à l'objet, jamais au journal : à la copie, celles de Neon et celles attendues de la
 * recopie ; au retour, celles de Neon après l'écriture, quand l'outil a écrit (l'objet les garde pour le retour suivant,
 * si celui-ci échoue) ; rien à la vérification.
 */
export function empreintesPourLObjet(etape, resume) {
  if (etape === "copie") return { neon: resume.neon, attendu: resume.attendu };
  if (etape === "retour" && resume.neon && typeof resume.neon === "object") return { neon: resume.neon };
  return {};
}

/** Une étape de bout en bout ; rend son compte rendu (mener l'envoie, à /_migration). */
export async function servirMigration(base, etat, arret) {
  const m = etat.migration;
  const etape = m.etape;
  const debut = performance.now();
  // Sous SIGTERM, l'outil n'est jamais lancé : surtout pas le retour, qui écrit chez Neon (relecture de la PR 301, point 11).
  const avantLOutil = () => {
    if (arret?.pose) throw new Arret();
  };
  avantLOutil();
  effacerLocal(base);
  let compteRendu;
  let resume;
  if (etape === "copie") {
    resume = await migrer("copier", base, { registre: await lireEffacements(etat.secret) });
    journal("migration_copie", choisir(resume));
    const txid = await recopierEtFinir(base, etat, arret);
    compteRendu = { txid, ...empreintesPourLObjet(etape, resume) };
  } else {
    const restaure = await restaurer(base, etat.lignee, etat.temoin, etat.secret, arret);
    journal("migration_restauration", { txid: restaure.txid, octets: restaure.octets, duree_s: restaure.duree_s });
    avantLOutil();
    if (etape === "verification") resume = await migrer("verifier", base, { neon: m.neon, attendu: m.attendu, touchees: m.touchees ?? [] });
    else {
      // Le retour : le registre rejoué sur la base restaurée (comme à tout démarrage), puis la base ramenée dans Neon, où
      // le même registre est rejoué de nouveau. Les empreintes de Neon relevées à la copie, que l'objet rend (neon) : pour
      // que l'outil vérifie que Neon n'a pas changé depuis la copie avant de l'écraser (relecture de la phase 6, point 8).
      const registre = await lireEffacements(etat.secret);
      await rejouerEffacements(base, registre);
      avantLOutil();
      resume = await migrer("revenir", base, { registre, ...(m.neon && typeof m.neon === "object" ? { neon: m.neon } : {}) });
    }
    journal(`migration_${etape}`, choisir(resume));
    compteRendu = empreintesPourLObjet(etape, resume);
  }
  return Object.assign(compteRendu, {
    ok: true, etape, duree_s: arrondi((performance.now() - debut) / 1000), lignes: resume.lignes ?? null, tables: resume.tables ?? null,
    effacees: resume.effacees ?? 0, touchees: resume.touchees ?? [], ecarts: resume.ecarts ?? [], comparees: resume.comparees ?? null,
  });
}

const base = process.argv[2];
if (lanceDirectement(import.meta.url)) {
  const arret = arretSurSignal();
  let etat;
  try {
    etat = await lireEtat();
  } catch {
    journal("refus", { raison: "service « migration » : état de la réserve illisible" });
    sortir(3);
  }
  if (etat) sortir(await mener("migration", etat, () => servirMigration(base, etat, arret), { chemin: "/_migration", etape: etat.migration?.etape }));
}
