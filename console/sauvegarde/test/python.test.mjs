// La compatibilité croisée avec le vrai outil Python (noyau/sauvegarde.py), dans les deux sens :
// - un export chiffré par Node, ouvert par `python -m noyau.sauvegarde` (cle-donnees, dechiffrer, registre) ;
// - un export chiffré par Python (sauvegarde.Chiffrement), ouvert par Node.
// Les clés sont tirées dans l'essai par `python -m noyau.sauvegarde cles` : jamais une vraie clé.
//
// Le Python du dépôt : MEGGA_PYTHON, sinon .venv/bin/python à la racine (uv venv --python 3.12 && uv pip install -e ".[test]").
// Sans lui, les essais sont passés, sauf si MEGGA_PYTHON_EXIGE=1 (l'intégration continue) : là, son absence est un échec.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createReadStream, existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { sceller } from "../../../porte/src/effacements.js";
import { MORCEAU, dechiffrer, exporterBase, identifiant, lireEntete, reconstruire, restaurerExport } from "../index.mjs";
import { TABLES_CONSOLE, TEMOIN, dossier, fabriquerBase, image, restes, tout } from "./outils.mjs";

const ICI = dirname(fileURLToPath(import.meta.url));
const RACINE = resolve(ICI, "../../..");
const PYTHON = process.env.MEGGA_PYTHON || join(RACINE, ".venv/bin/python");
const present = existsSync(PYTHON);
if (!present && process.env.MEGGA_PYTHON_EXIGE === "1") throw new Error("le Python du dépôt est exigé (MEGGA_PYTHON_EXIGE=1) et absent");
const options = { skip: present ? false : "le Python du dépôt est absent (.venv ou MEGGA_PYTHON)" };

const python = (args, extra = {}) => execFileSync(PYTHON, args, { cwd: RACINE, encoding: "utf8", timeout: 120_000, stdio: ["pipe", "pipe", "pipe"], ...extra });
const outil = (...args) => python(["-m", "noyau.sauvegarde", ...args]);

function cles(d) {
  const c = JSON.parse(outil("cles", d));
  assert.equal(statSync(c.privee).mode & 0o777, 0o600);
  return c;
}

// Ce que fait le noyau pour chiffrer (sauvegarde.Chiffrement, des écritures de toutes tailles), sur des fichiers.
const CHIFFRER = `
import gzip, sys
from noyau import sauvegarde
publique = sauvegarde.lire_publique(sys.argv[1])
gz = sys.argv[2] == "gzip"
for clair, chiffre in zip(sys.argv[3::2], sys.argv[4::2]):
    donnees = open(clair, "rb").read()
    with open(chiffre, "wb") as sortie:
        c = sauvegarde.Chiffrement(sortie, publique, {"cree": "2026-11-30T00:00:00+00:00"})
        if gz:
            with gzip.GzipFile(fileobj=c, mode="wb", mtime=0) as g:
                g.write(donnees)
        else:
            for i in range(0, len(donnees), 300_000):
                c.write(donnees[i:i + 300_000])
        c.close()
`;

test("Node vers Python : un export de la console s'ouvre avec le vrai outil du noyau, jusqu'à la base", options, async (t) => {
  const d = dossier(t);
  const c = cles(d);
  const base = join(d, "base.db");
  fabriquerBase(base, { poids: 3 * MORCEAU }).close();
  // Le registre joint comme l'objet le donne : ses entrées, et sa clé scellée par la porte pour la clé publique.
  const cleRegistre = "cd".repeat(32);
  const effacements = { entrees: [{ e: "ef".repeat(32), quand: 1_796_000_000_000 }], cle_scellee: await sceller(c.publique, cleRegistre) };
  const { fichier, octets } = await exporterBase({ base, publique: c.publique, effacements, tablesExigees: TABLES_CONSOLE });
  assert.ok(octets > 3 * MORCEAU, "plusieurs morceaux");
  const entete = await lireEntete(createReadStream(fichier));
  assert.equal(entete.cle, c.identifiant);
  assert.equal(entete.cle, identifiant(Buffer.from(c.publique, "base64")));

  // « dechiffrer » : l'export en clair, sans sa première ligne ; il annonce le registre joint.
  const clair = join(d, "clair.jsonl");
  assert.deepEqual(JSON.parse(outil("dechiffrer", fichier, c.privee, clair)), { effacements: 1 });
  const lignes = readFileSync(clair, "utf8").split("\n");
  assert.equal(JSON.parse(lignes[0]).console, 1);
  assert.ok(JSON.parse(lignes.at(-2)).fin, "la ligne de fin est la dernière");
  // Puis la base, par l'outil de la console : la même que la source.
  const depuisPython = join(d, "depuis-python.db");
  const sortie = JSON.parse(execFileSync(process.execPath, [join(ICI, "../cli.mjs"), "reconstruire", clair, depuisPython], { encoding: "utf8" }));
  assert.equal(sortie.evt, "sauvegarde_reconstruite");
  assert.deepEqual(image(depuisPython), image(base));

  // « registre » : après la perte de l'objet, le registre joint et sa clé, ouverte par la clé privée.
  assert.deepEqual(JSON.parse(outil("registre", fichier, c.privee)), { cle: cleRegistre, entrees: effacements.entrees });

  // « cle-donnees » : la clé d'un seul export, que la personne remet à la route de restauration ; Node restaure avec.
  const donnees = outil("cle-donnees", fichier, c.privee).trim();
  assert.match(donnees, /^[0-9a-f]{64}$/);
  const cible = join(d, "cible.db");
  const r = await restaurerExport({ source: createReadStream(fichier), cleDonnees: donnees, destination: cible, tablesAttendues: TABLES_CONSOLE });
  assert.deepEqual(r.effacements, effacements);
  assert.deepEqual(image(cible), image(base));

  // Une autre clé privée : l'outil refuse, sans rien écrire.
  const autre = cles(d);
  assert.throws(() => outil("cle-donnees", fichier, autre.privee), /sauvegarde_refus.*autre cl/);
  assert.deepEqual(restes(d).filter((n) => !fichier.endsWith(n)), []);
});

test("Python vers Node : ce que chiffre le noyau se déchiffre en Node, à toutes les tailles", options, async (t) => {
  const d = dossier(t);
  const c = cles(d);
  const tailles = [0, 1, MORCEAU - 1, MORCEAU, MORCEAU + 1, 2 * MORCEAU, 2 * MORCEAU + 12345];
  const args = [];
  const clairs = tailles.map((taille, i) => {
    const o = randomBytes(taille);
    writeFileSync(join(d, `clair-${i}`), o);
    args.push(join(d, `clair-${i}`), join(d, `chiffre-${i}`));
    return o;
  });
  python(["-c", CHIFFRER, c.publique, "brut", ...args]);
  for (const [i, clair] of clairs.entries()) {
    const fichier = join(d, `chiffre-${i}`);
    const donnees = Buffer.from(outil("cle-donnees", fichier, c.privee).trim(), "hex");
    assert.ok((await tout(dechiffrer(createReadStream(fichier), donnees))).equals(clair), `${tailles[i]} octets`);
    // Et une retouche d'un export du noyau est refusée par Node aussi.
    if (clair.length) {
      const abime = readFileSync(fichier);
      abime[abime.length - 1] ^= 1;
      await assert.rejects(tout(dechiffrer([abime], donnees)), /morceau refusé/);
    }
  }
});

test("Python vers Node : un contenu de la console compressé et chiffré par Python se restaure en Node", options, async (t) => {
  const d = dossier(t);
  const c = cles(d);
  const base = join(d, "base.db");
  fabriquerBase(base, { poids: MORCEAU }).close();
  // Le contenu clair d'un export (par l'outil Python), sa première ligne remise, puis gzip et chiffrement par Python.
  const { fichier } = await exporterBase({ base, publique: c.publique });
  const clair = join(d, "clair.jsonl");
  outil("dechiffrer", fichier, c.privee, clair);
  const contenu = join(d, "contenu.jsonl");
  writeFileSync(contenu, `${JSON.stringify({ sauvegarde: 1, effacements: {} })}\n${readFileSync(clair, "utf8")}`);
  const parPython = join(d, "par-python.chiffree");
  python(["-c", CHIFFRER, c.publique, "gzip", contenu, parPython]);
  assert.ok(!readFileSync(parPython).includes(TEMOIN));
  const cible = join(d, "cible.db");
  await restaurerExport({ source: createReadStream(parPython), cleDonnees: outil("cle-donnees", parPython, c.privee).trim(), destination: cible, tablesAttendues: TABLES_CONSOLE });
  assert.deepEqual(image(cible), image(base));
  // Dans l'autre sens du même contenu : la base reconstruite depuis le clair de Python est la même.
  const reconstruite = join(d, "reconstruite.db");
  await reconstruire(clair, reconstruite);
  assert.deepEqual(image(reconstruite), image(base));
});
