// Le chiffrement par enveloppe en Node : l'aller et retour à toutes les tailles, et chaque retouche refusée, comme
// tests/test_sauvegarde.py pour le noyau.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { ALG, Chiffrement, ErreurSauvegarde, FORMAT, MORCEAU, chiffrer, dechiffrer, identifiant, lireCleDonnees, lireEntete, lirePublique } from "../index.mjs";
import { enMorceaux, ouvrirEnveloppe, paire, tout } from "./outils.mjs";

const MAGIE = Buffer.from("MEGGA-SAUVEGARDE\n");
const CREE = "2026-11-30T00:00:00+00:00";

const chiffrerTout = (clair, publique, meta = { cree: CREE }) => tout(chiffrer(enMorceaux(clair), publique, meta));

async function dechiffrerTout(chiffre, privee, pas = 70_001) {
  const entete = await lireEntete(enMorceaux(chiffre, pas));
  return tout(dechiffrer(enMorceaux(chiffre, pas), ouvrirEnveloppe(entete, privee)));
}

const refuse = (promesse, motif, message) => assert.rejects(promesse, (e) => e instanceof ErreurSauvegarde && (!motif || motif.test(e.message)), message);

for (const taille of [0, 1, MORCEAU - 1, MORCEAU, MORCEAU + 1, 2 * MORCEAU, 2 * MORCEAU + 12345]) {
  test(`aller et retour du chiffrement, ${taille} octets`, async () => {
    const { privee, publique } = paire();
    const clair = randomBytes(taille);
    const chiffre = await chiffrerTout(clair, publique);
    assert.ok((await dechiffrerTout(chiffre, privee)).equals(clair));
    // La taille : l'en-tête, le clair, et 16 octets de sceau par morceau (le dernier compris, même vide).
    const morceaux = Math.max(1, Math.ceil(taille / MORCEAU));
    const entete = await lireEntete(enMorceaux(chiffre));
    assert.equal(chiffre.length, chiffre.indexOf(10, MAGIE.length) + 1 + taille + 16 * morceaux);
    // Rien du contenu ni de la clé de données dans l'en-tête, qui ne dit que l'algorithme et la clé publique visée.
    assert.deepEqual(Object.keys(entete).sort(), ["alg", "cle", "cree", "enveloppe", "ephemere", "format", "morceau"]);
    assert.deepEqual([entete.format, entete.alg, entete.morceau, entete.cle], [FORMAT, ALG, MORCEAU, identifiant(publique)]);
  });
}

test("le flux lu octet par octet ou d'un seul bloc se déchiffre pareil", async () => {
  const { privee, publique } = paire();
  const clair = randomBytes(MORCEAU + 300);
  const chiffre = await chiffrerTout(clair, publique);
  for (const pas of [1 << 30, MORCEAU + 16, 4096, 997]) assert.ok((await dechiffrerTout(chiffre, privee, pas)).equals(clair), `pas de ${pas}`);
  const petit = await chiffrerTout(Buffer.from("bonjour"), publique);
  assert.equal((await dechiffrerTout(petit, privee, 1)).toString(), "bonjour");
});

test("un export abîmé, tronqué, rallongé ou retouché est refusé", async () => {
  const { privee, publique } = paire();
  const clair = randomBytes(2 * MORCEAU + 100);
  const chiffre = await chiffrerTout(clair, publique);
  const fin = chiffre.indexOf(10, MAGIE.length) + 1;
  const m = MORCEAU + 16;
  const change = Buffer.from(chiffre);
  change[fin + 10] ^= 1;
  const sceauChange = Buffer.from(chiffre);
  sceauChange[chiffre.length - 1] ^= 1;
  const texte = chiffre.toString("latin1");
  const abimes = {
    "un octet changé": change,
    "le sceau du dernier morceau changé": sceauChange,
    "le dernier morceau enlevé": chiffre.subarray(0, fin + 2 * m),
    "tronqué au milieu": chiffre.subarray(0, fin + m + 500),
    "tronqué au premier morceau": chiffre.subarray(0, fin + m),
    "rallongé": Buffer.concat([chiffre, Buffer.alloc(40, "x")]),
    "un morceau ajouté": Buffer.concat([chiffre, chiffre.subarray(fin + 2 * m)]),
    "un morceau redoublé": Buffer.concat([chiffre.subarray(0, fin + m), chiffre.subarray(fin, fin + m), chiffre.subarray(fin + m)]),
    "deux morceaux échangés": Buffer.concat([chiffre.subarray(0, fin), chiffre.subarray(fin + m, fin + 2 * m), chiffre.subarray(fin, fin + m), chiffre.subarray(fin + 2 * m)]),
    "sans aucun morceau": chiffre.subarray(0, fin),
    "l'en-tête retouché": Buffer.from(texte.replace('"cree":"2026-11-30', '"cree":"2026-12-01'), "latin1"),
  };
  const donnees = ouvrirEnveloppe(await lireEntete(enMorceaux(chiffre)), privee);
  for (const [nom, abime] of Object.entries(abimes)) {
    assert.ok(!abime.equals(chiffre), nom);
    await refuse(tout(dechiffrer(enMorceaux(abime), donnees)), /morceau refusé/, nom);
  }
  // Une autre clé privée n'ouvre pas l'enveloppe ; une mauvaise clé de données n'ouvre aucun morceau.
  assert.throws(() => ouvrirEnveloppe(JSON.parse(chiffre.subarray(MAGIE.length, fin).toString()), paire().privee), /autre clé/);
  await refuse(tout(dechiffrer(enMorceaux(chiffre), randomBytes(32))), /mauvaise clé/);
  await refuse(tout(dechiffrer(enMorceaux(chiffre), Buffer.alloc(31))), /clé de données invalide/);
});

test("ce qui n'est pas une sauvegarde, ou d'un format inconnu, est refusé à l'en-tête", async () => {
  const { privee, publique } = paire();
  const chiffre = await chiffrerTout(Buffer.from("contenu"), publique);
  const entete = await lireEntete(enMorceaux(chiffre));
  const donnees = ouvrirEnveloppe(entete, privee);
  const avec = (e) => Buffer.concat([MAGIE, Buffer.from(`${JSON.stringify(e)}\n`), chiffre.subarray(chiffre.indexOf(10, MAGIE.length) + 1)]);
  await refuse(lireEntete(enMorceaux(Buffer.from("bonjour\n"))), /pas une sauvegarde/);
  await refuse(lireEntete(enMorceaux(Buffer.alloc(0))), /pas une sauvegarde/);
  await refuse(lireEntete(enMorceaux(Buffer.concat([MAGIE, Buffer.from('{"format":1')]))), /tronqué/);
  await refuse(lireEntete(enMorceaux(Buffer.concat([MAGIE, Buffer.alloc(20_000, "a"), Buffer.from("\n")]))), /tronqué/);
  await refuse(lireEntete(enMorceaux(Buffer.concat([MAGIE, Buffer.from("pas du json\n")]))), /illisible/);
  await refuse(lireEntete(enMorceaux(Buffer.concat([MAGIE, Buffer.from("null\n")]))), /inconnu/);
  for (const e of [{ ...entete, format: 2 }, { ...entete, alg: "AES" }, { ...entete, morceau: 4096 }]) {
    await refuse(lireEntete(enMorceaux(avec(e))), /inconnu/);
    await refuse(tout(dechiffrer(enMorceaux(avec(e)), donnees)), /inconnu/);
  }
  // Un en-tête réécrit à l'identique sauf l'ordre de ses champs : l'empreinte change, les morceaux sont refusés.
  const inverse = Object.fromEntries(Object.entries(entete).reverse());
  await refuse(tout(dechiffrer(enMorceaux(avec(inverse)), donnees)), /morceau refusé/);
});

test("sans une vraie clé publique, aucun chiffrement ; une clé de données se lit en hexadécimal", () => {
  for (const mauvaise of ["", "pas du base64 !", Buffer.from("court").toString("base64"), undefined, null, 12]) assert.throws(() => lirePublique(mauvaise), ErreurSauvegarde);
  const { publiqueB64, publique } = paire();
  assert.ok(lirePublique(` ${publiqueB64}\n`).equals(publique));
  assert.throws(() => new Chiffrement(Buffer.alloc(31)), ErreurSauvegarde);
  // Un point d'ordre faible (tout à zéro) donnerait un secret partagé connu de tous : refusé.
  assert.throws(() => new Chiffrement(Buffer.alloc(32)), /refusée/);
  assert.throws(() => new Chiffrement(publique, { cree: "x".repeat(20_000) }), /trop long/);
  assert.throws(() => new Chiffrement(publique, { cree: "été" }), /ASCII/);
  for (const mauvaise of ["", "ab", "zz".repeat(32), "AB".repeat(32), undefined]) assert.throws(() => lireCleDonnees(mauvaise), ErreurSauvegarde);
  assert.equal(lireCleDonnees(`${"ab".repeat(32)}\n`).length, 32);
});

test("deux exports du même contenu ne se ressemblent pas, et l'en-tête ne peut pas écraser le format", async () => {
  const { privee, publique } = paire();
  const clair = Buffer.from("le même contenu");
  const a = await chiffrerTout(clair, publique);
  const b = await chiffrerTout(clair, publique);
  const [ea, eb] = [await lireEntete(enMorceaux(a)), await lireEntete(enMorceaux(b))];
  assert.notEqual(ea.ephemere, eb.ephemere);
  assert.notEqual(ea.enveloppe, eb.enveloppe);
  assert.ok(!ouvrirEnveloppe(ea, privee).equals(ouvrirEnveloppe(eb, privee)), "une clé de données par export");
  assert.ok(!a.includes(clair));
  const c = await chiffrerTout(clair, publique, { format: 9, alg: "rien", morceau: 1, cree: CREE });
  assert.deepEqual((({ format, alg, morceau }) => [format, alg, morceau])(await lireEntete(enMorceaux(c))), [FORMAT, ALG, MORCEAU]);
});
