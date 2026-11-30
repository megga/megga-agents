// Les défauts trouvés à la relecture de la phase 6 (docs/base-cloudflare/relecture-phase-6.md), chacun fermé par un
// essai : un gros registre d'effacements, un export qui échoue, une écriture incomplète, une lecture lente ou figée.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { closeSync, existsSync, openSync, readFileSync, readdirSync, readlinkSync, writeSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { test } from "node:test";
import { ErreurSauvegarde, exporterBase, lireEntete, restaurer, restaurerExport } from "../index.mjs";
import { REGISTRE_MAX, ecrireEntier } from "../contenu.mjs";
import { dossier, enMorceaux, fabriquerBase, image, ouvrirEnveloppe, paire, restes } from "./outils.mjs";

const refuse = (promesse, motif) => assert.rejects(promesse, (e) => e instanceof ErreurSauvegarde && motif.test(e.message));
const cleDonnees = async (chiffre, privee) => ouvrirEnveloppe(await lireEntete(enMorceaux(chiffre)), privee).toString("hex");
const CLE = "quotidien/20261130T020000Z-0123456789abcdef.export";

/** Les fichiers effacés mais encore ouverts par ce processus dans `d` (Linux : /proc ; macOS : lsof), ou null. */
function ouvertsEffaces(d) {
  try {
    if (existsSync("/proc/self/fd"))
      return readdirSync("/proc/self/fd").map((fd) => { try { return readlinkSync(`/proc/self/fd/${fd}`); } catch { return ""; } })
        .filter((l) => l.includes(".sauvegarde-") && l.endsWith("(deleted)"));
    const sortie = execFileSync("lsof", ["-n", "-P", "-p", String(process.pid)], { encoding: "utf8" });
    // lsof ne montre pas toujours un fichier effacé par son nom : tout fichier ouvert sous `d` compte.
    return sortie.split("\n").filter((l) => l.includes(d) && l.includes(".sauvegarde-"));
  } catch {
    return null;
  }
}

test("un registre d'effacements de plus de 1 Mio se restaure ; au-delà de la borne, aucun export n'est écrit", async (t) => {
  const d = dossier(t);
  const { privee, publiqueB64 } = paire();
  const base = join(d, "base.db");
  fabriquerBase(base).close();
  // 15 000 personnes : la première ligne passe 1 Mio, la borne des autres lignes (environ 11 000 la passaient déjà).
  const registre = { entrees: Array.from({ length: 15_000 }, (_, i) => ({ e: i.toString(16).padStart(64, "0"), quand: 1_796_000_000_000 + i })) };
  assert.ok(JSON.stringify(registre).length > 1 << 20);
  const { fichier } = await exporterBase({ base, publique: publiqueB64, effacements: registre });
  const chiffre = readFileSync(fichier);
  const cible = join(d, "cible.db");
  const r = await restaurerExport({ source: enMorceaux(chiffre, 64 * 1024), cleDonnees: await cleDonnees(chiffre, privee), destination: cible });
  assert.deepEqual(r.effacements, registre, "le registre entier revient avec la base");
  assert.deepEqual(image(cible), image(base));

  // Au-delà de la borne, l'export est refusé avant d'écrire quoi que ce soit : jamais un export qui ne se restaure pas.
  const trop = { entrees: [{ e: "x".repeat(REGISTRE_MAX), quand: 1 }] };
  await refuse(exporterBase({ base, publique: publiqueB64, effacements: trop }), /registre d'effacements trop grand/);
  assert.deepEqual(restes(d).filter((n) => !chiffre.equals(readFileSync(join(d, n)))), [], "rien de neuf à côté de la base");
});

test("un export qui échoue ne laisse aucune copie claire ouverte et n'arrête pas le processus", async (t) => {
  const d = dossier(t);
  const base = join(d, "base.db");
  fabriquerBase(base, { poids: 3 * 1024 * 1024 }).close();
  // Une clé publique d'ordre faible (32 octets nuls) : refusée au premier morceau, quand la copie claire est déjà prise
  // et que sa lecture a commencé. Avant la correction, le processus s'arrêtait une seconde plus tard (ENOENT sans écouteur).
  const faible = Buffer.alloc(32).toString("base64");
  for (let i = 0; i < 3; i++) await refuse(exporterBase({ base, publique: faible }), /clé publique refusée/);
  await new Promise((ok) => setTimeout(ok, 1500));
  assert.deepEqual(restes(d), [], "ni copie claire ni chiffrée");
  const ouverts = ouvertsEffaces(d);
  if (ouverts !== null) assert.deepEqual(ouverts, [], "aucun fichier effacé encore ouvert");
});

test("une écriture incomplète est reprise jusqu'au bout ; une écriture nulle est un refus", (t) => {
  const d = dossier(t);
  const chemin = join(d, "f");
  const bloc = Buffer.from(Array.from({ length: 100_003 }, (_, i) => i % 251));
  const fd = openSync(chemin, "w");
  try {
    // Le disque n'en prend que la moitié à chaque fois (au moins un octet).
    ecrireEntier(fd, bloc, (f, b, debut, n) => writeSync(f, b, debut, Math.max(1, Math.floor(n / 2))));
  } finally {
    closeSync(fd);
  }
  assert.ok(readFileSync(chemin).equals(bloc));
  const fd2 = openSync(join(d, "g"), "w");
  try {
    assert.throws(() => ecrireEntier(fd2, bloc, () => 0), (e) => e instanceof ErreurSauvegarde && /écriture refusée/.test(e.message));
  } finally {
    closeSync(fd2);
  }
});

/** Une entrée des exports qui rend `octets` lentement : un morceau tous les `pas` ms, puis plus rien après `arret` octets. */
async function entreeLente(t, octets, { morceau, pas, arret = Infinity }) {
  const serveur = createServer(async (req, res) => {
    res.writeHead(200, { "content-type": "application/octet-stream", "content-length": String(octets.length) });
    for (let i = 0; i < octets.length && i < arret; i += morceau) {
      if (res.destroyed) return;
      res.write(octets.subarray(i, Math.min(i + morceau, octets.length, arret)));
      await new Promise((ok) => setTimeout(ok, pas));
    }
    if (arret >= octets.length) res.end();
    // Sinon, la réponse reste figée : ni fin, ni morceau.
  });
  await new Promise((ok) => serveur.listen(0, "127.0.0.1", ok));
  t.after(() => new Promise((ok) => (serveur.closeAllConnections(), serveur.close(ok))));
  return `http://127.0.0.1:${serveur.address().port}`;
}

test("une restauration lente se fait tant que les morceaux arrivent ; une lecture figée est coupée, et dite telle", async (t) => {
  const d = dossier(t);
  const { privee, publiqueB64 } = paire();
  const base = join(d, "base.db");
  fabriquerBase(base, { poids: 2 * 1024 * 1024 }).close();
  const { fichier } = await exporterBase({ base, publique: publiqueB64 });
  const chiffre = readFileSync(fichier);
  const donnees = await cleDonnees(chiffre, privee);
  // Dix morceaux, un toutes les 150 ms : 1,5 s en tout, bien plus que le délai de 400 ms, jamais 400 ms sans rien.
  let url = await entreeLente(t, chiffre, { morceau: Math.ceil(chiffre.length / 10), pas: 150 });
  const lente = join(d, "lente.db");
  const debut = performance.now();
  await restaurer({ cle: CLE, cleDonnees: donnees, destination: lente, url, delaiMs: 400 });
  assert.ok(performance.now() - debut > 1000, "la restauration a bien duré plus que le délai");
  assert.deepEqual(image(lente), image(base));

  // La moitié, puis plus rien : coupée après 400 ms sans morceau, avec une raison qui dit le réseau, pas un export abîmé.
  url = await entreeLente(t, chiffre, { morceau: Math.ceil(chiffre.length / 10), pas: 20, arret: Math.floor(chiffre.length / 2) });
  const figee = join(d, "figee.db");
  await refuse(restaurer({ cle: CLE, cleDonnees: donnees, destination: figee, url, delaiMs: 400 }), /interrompu en route/);
  assert.ok(!existsSync(figee));
  assert.deepEqual(restes(d).filter((n) => n.endsWith(".restauration")), [], "aucune base à moitié écrite");
});
