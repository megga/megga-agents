// Les formes d'une valeur sur chaque moteur et la forme commune des empreintes (formes.ts), et la raison sûre d'une erreur
// (refus.ts). Sans base : ces essais tournent partout.

import assert from "node:assert/strict";
import { test } from "node:test";
import { assainir, canonique, comparerCles, dateDePostgres, isoCanonique, ligneCanonique, lignesEgales, versPostgres, versSqlite } from "../formes";
import { TABLES } from "../liste";
import { Refus, raison } from "../refus";

const table = (nom: string) => TABLES.find((t) => t.nom === nom)!;

test("un horodatage de Postgres devient le texte de toISOString(), ses microsecondes comptées", () => {
  assert.deepEqual(dateDePostgres("2026-11-30 10:00:00.123+00"), { iso: "2026-11-30T10:00:00.123Z", tronquee: false });
  assert.deepEqual(dateDePostgres("2026-11-30 10:00:00.123456+00"), { iso: "2026-11-30T10:00:00.123Z", tronquee: true });
  assert.deepEqual(dateDePostgres("2026-11-30 10:00:00.1230+00"), { iso: "2026-11-30T10:00:00.123Z", tronquee: false });
  assert.deepEqual(dateDePostgres("2026-11-30 10:00:00+00"), { iso: "2026-11-30T10:00:00.000Z", tronquee: false });
  assert.deepEqual(dateDePostgres("12026-01-01 00:00:00+00"), { iso: "+012026-01-01T00:00:00.000Z", tronquee: false });
  // Une autre zone, l'infini, une date avant notre ère : illisibles (la session est en UTC, Better Auth n'écrit rien de tel).
  for (const x of ["2026-11-30 10:00:00+01", "infinity", "-infinity", "0001-01-01 00:00:00+00 BC", "2026-02-30 10:00:00+00"]) assert.equal(dateDePostgres(x), null, x);
  assert.throws(() => versSqlite("date", "infinity", "session.expiresAt"), /illisible sous Postgres : session\.expiresAt/);
});

test("seul le texte exact de toISOString() est une date conforme sous SQLite", () => {
  assert.ok(isoCanonique("2026-11-30T10:00:00.123Z"));
  assert.ok(isoCanonique("+012026-01-01T00:00:00.000Z"));
  for (const x of ["2026-11-30 10:00:00", "2026-11-30T10:00:00Z", "2026-11-30T10:00:00.123+00:00", "2026-11-30T10:00:00.1234Z", "2026-02-30T10:00:00.000Z", 1764496800000]) {
    assert.equal(isoCanonique(x), false, String(x));
  }
});

test("les conversions : un booléen en 0 ou 1, l'identité gardée, rien de deviné au retour", () => {
  assert.equal(versSqlite("booleen", true, "x"), 1);
  assert.equal(versSqlite("booleen", false, "x"), 0);
  assert.equal(versSqlite("identite", "9007199254740991", "x"), 9007199254740991);
  assert.throws(() => versSqlite("identite", "9007199254740993", "admin_journal.id"), Refus);
  assert.throws(() => versSqlite("booleen", "t", "user.banned"), /user\.banned/);
  assert.equal(versPostgres("booleen", 1, "x"), true);
  assert.equal(versPostgres("booleen", 0, "x"), false);
  assert.throws(() => versPostgres("booleen", 2, "user.banned"), /non conforme sous SQLite : user\.banned/);
  assert.throws(() => versPostgres("date", "2026-11-30 10:00:00", "session.expiresAt"), /session\.expiresAt/);
  assert.throws(() => versPostgres("entier", 2 ** 31, "passkey.counter"), /passkey\.counter/);
  const a = { n: 0 };
  assert.equal(versPostgres("texte", "Al\u0000ix", "agent.prenom", a), "Alix");
  assert.equal(a.n, 1);
  assert.equal(assainir("sans nul"), "sans nul");
});

test("la forme commune : une valeur d'une autre forme ne vaut jamais la forme attendue", () => {
  assert.deepEqual(canonique("date", "2026-11-30T10:00:00.123Z"), { $t: "2026-11-30T10:00:00.123Z" });
  assert.deepEqual(canonique("date", "2026-11-30 10:00:00"), { $n: "2026-11-30 10:00:00" });
  assert.deepEqual(canonique("date", 1764496800000), { $n: 1764496800000 });
  assert.equal(canonique("booleen", 1), 1);
  assert.deepEqual(canonique("booleen", "1"), { $n: "1" });
  assert.deepEqual(canonique("entier", 1.5), { $n: 1.5 });
  assert.deepEqual(canonique("texte", new Uint8Array([1, 2])), { $n: { $o: "0102" } });
  // Une colonne NULL vaut une colonne absente ; les colonnes triées par nom.
  const l = ligneCanonique(table("user"), { id: "u1", name: "Ondine", email: "o@exemple.fr", emailVerified: 1, image: null, createdAt: "2026-11-30T10:00:00.000Z" });
  assert.equal(l, '{"createdAt":{"$t":"2026-11-30T10:00:00.000Z"},"email":"o@exemple.fr","emailVerified":1,"id":"u1","name":"Ondine"}\n');
});

test("deux lignes égales en entier, à l'identique : une date ou un booléen d'une autre forme diffèrent", () => {
  const t = table("session");
  const ligne = { id: "s1", expiresAt: "2026-12-30T10:00:00.000Z", token: "j", createdAt: "2026-11-30T10:00:00.000Z", updatedAt: "2026-11-30T10:00:00.000Z", userId: "u1", codeAttendu: 1 };
  assert.ok(lignesEgales(t, ligne, { ...ligne }));
  assert.ok(!lignesEgales(t, ligne, { ...ligne, expiresAt: "2026-12-30 10:00:00" }));
  assert.ok(!lignesEgales(t, ligne, { ...ligne, codeAttendu: "1" }));
  assert.ok(!lignesEgales(t, ligne, { ...ligne, codeAttendu: null }));
  assert.ok(lignesEgales(t, { ...ligne, ville: "Gen\u0000ève" }, { ...ligne, ville: "Genève" }), "seul le NUL d'un texte est retiré, des deux côtés");
});

test("l'ordre des clés est celui des points de code (COLLATE \"C\", BINARY), pas celui de JavaScript", () => {
  // En UTF-16, « 😀 » (D83D DE00) passe avant U+FFFF ; par point de code, après.
  assert.ok("😀" < "￿");
  assert.equal(comparerCles(["￿"], ["😀"]), -1);
  assert.equal(comparerCles(["Z"], ["a"]), -1);
  assert.equal(comparerCles(["a", 2], ["a", 10]), -1);
  assert.equal(comparerCles(["a"], ["a"]), 0);
  assert.throws(() => comparerCles([null], ["a"]), Refus);
  assert.throws(() => comparerCles([1], ["1"]), Refus);
});

test("une raison ne cite jamais une adresse, une valeur ni un texte d'erreur", () => {
  assert.equal(raison(new Refus("la base locale existe déjà")), "la base locale existe déjà");
  const pg = Object.assign(new Error('invalid input syntax for type integer: "secret"'), { code: "22P02", severity: "ERROR", table: "agent" });
  assert.equal(raison(pg), "Postgres 22P02, agent");
  const reseau = Object.assign(new Error("getaddrinfo ENOTFOUND hote-secret.example"), { code: "ENOTFOUND" });
  assert.equal(raison(reseau), "connexion : ENOTFOUND");
  assert.equal(raison(new TypeError("Invalid URL postgresql://role:secret@hote")), "TypeError");
  const sqlite = Object.assign(new Error("UNIQUE constraint failed: agent.id"), { code: "ERR_SQLITE_ERROR", errstr: "constraint failed" });
  assert.equal(raison(sqlite), "SQLite : constraint failed");
});
