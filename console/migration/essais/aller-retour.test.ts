// L'aller et le retour de la base de la console (phase 6, lot 6 ; docs/base-cloudflare/phase-6.md, section 7, essai 5), contre
// un Postgres local qui joue Neon. La console y vit d'abord par ses vraies fonctions : Better Auth avec ses options (un compte,
// la double authentification, une clé d'accès, quatre appareils, une session révoquée), le journal, et des lignes dans chaque
// table, dont des cas limites (des clés en Unicode, une table sans clé avec deux lignes identiques, des microsecondes, une
// grande photo, un numéro du journal effacé). Puis : le droit d'écriture retiré, la copie, la vérification ; la console sur
// SQLite répond comme sur Postgres ; elle y écrit ; le retour ; et la console sur Postgres retrouve tout.

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { noter } from "@/lib/admin/journal";
import type { Base } from "@/lib/donnees/base";
import { basePostgres } from "@/lib/donnees/postgres";
import { baseSqlite } from "@/lib/donnees/sqlite";
import { copier, revenir, verifier } from "../migration";
import {
  type Api,
  Appareil,
  COURRIEL,
  MOT_DE_PASSE,
  SANS_POSTGRES,
  URL_CONSOLE,
  apiSur,
  codeDe,
  creerParLeCodeSur,
  dossierTemporaire,
  nouvelleBaseNeon,
  sansReseau,
} from "./aides";
import { type Cle, nouvelleCle } from "./cle";

async function appeler(api: Api, nom: string, a: Appareil, body?: unknown): Promise<Record<string, unknown> | null> {
  const r = await api[nom]({ body, headers: a.entetes(), asResponse: true });
  const corps = await a.prendre(r);
  assert.ok(r.ok, `${nom} : ${r.status} ${JSON.stringify(corps)}`);
  return corps;
}

/** La double authentification posée depuis une session ouverte : rend l'adresse otpauth:// (le secret de l'application). */
async function poserDouble(api: Api, a: Appareil): Promise<string> {
  const { totpURI } = (await appeler(api, "enableTwoFactor", a, { password: MOT_DE_PASSE })) as { totpURI: string };
  await appeler(api, "verifyTOTP", a, { code: await codeDe(totpURI) });
  return totpURI;
}

async function poserCle(api: Api, a: Appareil, cle: Cle): Promise<void> {
  const { challenge } = (await appeler(api, "generatePasskeyRegistrationOptions", a)) as { challenge: string };
  await appeler(api, "verifyPasskeyRegistration", a, { response: cle.inscription(challenge), name: "Essai" });
}

/** Un nouvel appareil, entré par le mot de passe puis le code de l'application (la double authentification est demandée). */
async function parMotDePasse(api: Api, uri: string): Promise<Appareil> {
  const a = new Appareil();
  const r = await appeler(api, "signInEmail", a, { email: COURRIEL, password: MOT_DE_PASSE });
  assert.equal(r?.twoFactorRedirect, true, "la double authentification est demandée");
  await appeler(api, "verifyTOTP", a, { code: await codeDe(uri) });
  return a;
}

/** Un nouvel appareil, entré par la clé d'accès seule. */
async function parCle(api: Api, cle: Cle): Promise<Appareil> {
  const a = new Appareil();
  const { challenge } = (await appeler(api, "generatePasskeyAuthenticationOptions", a)) as { challenge: string };
  await appeler(api, "verifyPasskeyAuthentication", a, { response: cle.assertion(challenge) });
  return a;
}

async function session(api: Api, a: Appareil): Promise<{ token: string } | null> {
  const r = await api.getSession({ headers: a.entetes(), asResponse: true });
  return ((await r.json()) as { session?: { token: string } } | null)?.session ?? null;
}

async function revoquer(api: Api, depuis: Appareil, cible: Appareil): Promise<void> {
  const s = await session(api, cible);
  assert.ok(s);
  await appeler(api, "revokeSession", depuis, { token: s.token });
}

async function vivantes(api: Api, appareils: Record<string, Appareil>): Promise<Record<string, boolean>> {
  const sortie: Record<string, boolean> = {};
  for (const [nom, a] of Object.entries(appareils)) sortie[nom] = !!(await session(api, a));
  return sortie;
}

async function journal(b: Base, action: string): Promise<number> {
  await noter(b, { qui: null, courriel: null, action, cible: null, resultat: "ok", detail: { texte: "« accentué » ✓ 😀   \"guillemets\" \\" } });
  return Number((await b.un<{ id: number | string }>("SELECT max(id) AS id FROM admin_journal"))!.id);
}

/** Des lignes dans les tables de la console, dont des cas limites ; rend le numéro du journal effacé. */
async function semer(b: Base, utilisateur: string): Promise<number> {
  const quand = "2026-11-30T10:00:00.000Z";
  // Des clés en Unicode : l'ordre par point de code (U+FFFF avant U+1F600) n'est pas celui de JavaScript (UTF-16).
  for (const [i, id] of ["a", "Z", "é", "￿", "😀", "agent ordinaire"].entries()) {
    await b.ecrire("INSERT INTO agent (id, utilisateur, prenom, metier, couleur, yeux, epingle, cree_le) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", id, utilisateur, `Prénom ${i}`, "assistant", i, 2, i % 2, quand);
  }
  // Plus de 100 lignes : les lignes au hasard en tirent 100.
  for (let i = 0; i < 150; i++) await b.ecrire("INSERT INTO usage_agent (agent, jour, messages) VALUES (?, ?, ?)", "a", `2026-${String(1 + (i % 12)).padStart(2, "0")}-${String(1 + Math.floor(i / 12)).padStart(2, "0")}`, i);
  // Une table sans clé primaire, deux lignes identiques.
  for (const [adresse, le] of [["x@exemple.fr", quand], ["x@exemple.fr", quand], ["y@exemple.fr", "2026-11-30T10:00:01.000Z"]]) {
    await b.ecrire("INSERT INTO clone_demande (adresse, le) VALUES (?, ?)", adresse, le);
  }
  await b.ecrire("INSERT INTO compte_photo (utilisateur, type, donnees, version, modifiee_le) VALUES (?, ?, ?, ?, ?)", utilisateur, "image/webp", randomBytes(150_000).toString("base64"), "v1", quand);
  await b.ecrire(
    "INSERT INTO admin_invitation (id, empreinte, courriel, role, externe, valable_jusqua, creee_le) VALUES (?, ?, ?, ?, ?, ?, ?)",
    "invitation-1", "empreinte-1", "léa@exemple.fr", "administration", 1, "2026-12-07T10:00:00.000Z", quand,
  );
  await b.ecrire("INSERT INTO admin_membre (utilisateur, role, externe, ajoute_le) VALUES (?, ?, ?, ?)", "membre-1", "exploitation", 0, quand);
  await b.ecrire("INSERT INTO clone_appareil (utilisateur, empreinte, vu_le) VALUES (?, ?, ?), (?, ?, ?)", utilisateur, "e1", quand, utilisateur, "e2", quand);
  await b.ecrire("INSERT INTO compte_fournisseur (utilisateur, fournisseur, adresse, garantie, lie_le) VALUES (?, ?, NULL, 1, ?)", utilisateur, "google", quand);
  // Les accords (lot 1 de l'audit) : un accord qui tient (retire_le NULL), un accord retiré.
  await b.ecrire(
    "INSERT INTO compte_accord (utilisateur, accord, version, donne_le, retire_le) VALUES (?, ?, ?, ?, NULL), (?, ?, ?, ?, ?)",
    utilisateur, "conditions", "2026-11-29", quand, utilisateur, "boite", "2026-12-01", quand, "2026-12-01T12:00:00.000Z",
  );
  // Des horodatages au microseconde : les défauts CURRENT_TIMESTAMP de Better Auth (createdAt, updatedAt), et now().
  await b.executer("INSERT INTO verification (id, identifier, value, \"expiresAt\") VALUES ('v-essai', 'essai', 'valeur', now() + interval '1 day')");
  // Des booléens à false (pas seulement NULL ou true).
  await b.ecrire('UPDATE "user" SET banned = ?, "emailVerified" = ? WHERE id = ?', false, false, utilisateur);
  // Le journal : trois lignes, la dernière effacée ; son numéro ne doit jamais être redonné.
  await journal(b, "essai.un");
  await journal(b, "essai.deux");
  const efface = await journal(b, "essai.trois");
  await b.ecrire("DELETE FROM admin_journal WHERE id = ?", efface);
  return efface;
}

test("l'aller, la vérification et le retour, sessions, double authentification et clé d'accès comprises", { skip: SANS_POSTGRES }, async () => {
  const neon = await nouvelleBaseNeon();
  const d = dossierTemporaire();
  const reseau = sansReseau();
  try {
    // 1. La console sur « Neon ».
    let b: Base = basePostgres(neon.url);
    await creerParLeCodeSur(b);
    let api = apiSur(b);
    const cle = nouvelleCle("localhost", URL_CONSOLE);
    const premier = new Appareil();
    const inscrit = await appeler(api, "signUpEmail", premier, { name: "Ondine", email: COURRIEL, password: MOT_DE_PASSE });
    const utilisateur = (inscrit as { user: { id: string } }).user.id;
    const uri = await poserDouble(api, premier);
    await poserCle(api, premier, cle);
    const second = await parMotDePasse(api, uri);
    const troisieme = await parCle(api, cle);
    const revoquee = await parMotDePasse(api, uri);
    await revoquer(api, second, revoquee);
    const appareils = { premier, second, troisieme, revoquee };
    const avant = await vivantes(api, appareils);
    assert.deepEqual(avant, { premier: true, second: true, troisieme: true, revoquee: false });
    const efface = await semer(b, utilisateur);
    await b.fermer();

    // 2. Le droit d'écriture retiré, puis la copie.
    await neon.retirer();
    const chemin = d.chemin("base.db");
    const r = await copier({ neon: neon.url, chemin });
    assert.deepEqual(r.ecarts, []);
    assert.deepEqual(r.attendu, r.neon, "les empreintes de la copie sont celles de Neon");
    assert.deepEqual(r.touchees, []);
    // Plus compte_accord (lot 1 de l'audit), clone_inscription_defaite (relecture de la PR 329) et admin_clone_remboursement (lot 3, 3.6).
    assert.equal(r.tables, 25 + 3);
    assert.equal(r.lignes, Object.values(r.neon).reduce((s, x) => s + x.lignes, 0));
    assert.equal(r.neon.usage_agent.lignes, 150);
    assert.equal(r.neon.clone_demande.lignes, 3);
    assert.ok(r.comparees >= 100 + 6, "100 lignes de usage_agent, et toutes celles des petites tables");
    assert.ok((r.tronquees.verification ?? 0) >= 1, "des microsecondes, comptées");
    await assert.rejects(copier({ neon: neon.url, chemin }), /existe déjà/);

    // Les formes exactes de Better Auth sous SQLite : une date en texte de toISOString(), un booléen en 0 ou 1.
    const db = new DatabaseSync(chemin, { readOnly: true });
    const u = db.prepare('SELECT typeof("createdAt") AS t, "createdAt" AS v, typeof("twoFactorEnabled") AS tb, "twoFactorEnabled" AS b, banned FROM "user"').get() as Record<string, unknown>;
    assert.equal(u.t, "text");
    assert.match(String(u.v), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    assert.equal(u.tb, "integer");
    assert.equal(u.b, 1);
    assert.equal(u.banned, 0);
    assert.equal((db.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'admin_journal'").get() as { seq: number }).seq, efface);
    db.close();

    // 3. La vérification (la base copiée tient lieu de la base restaurée depuis R2 : la restauration est celle de l'amorce).
    const v = await verifier({ neon: neon.url, chemin, neonAttendu: r.neon, attendu: r.attendu, touchees: r.touchees });
    assert.deepEqual(v.ecarts, [], JSON.stringify(v));
    assert.ok(v.comparees >= 106);

    // 4. La console sur SQLite répond comme sur Postgres : la session ouverte vit, la session révoquée reste refusée ; la double
    // authentification est demandée et son code accepté ; la clé d'accès sert. Puis elle y écrit.
    b = baseSqlite(chemin);
    api = apiSur(b);
    assert.deepEqual(await vivantes(api, appareils), avant);
    const quatrieme = await parMotDePasse(api, uri);
    const cinquieme = await parCle(api, cle);
    await revoquer(api, quatrieme, second);
    assert.equal(await journal(b, "essai.sur-sqlite"), efface + 1, "un numéro effacé sous Postgres n'est jamais redonné sous SQLite");
    const effaceSqlite = await journal(b, "essai.efface-sur-sqlite");
    await b.ecrire("DELETE FROM admin_journal WHERE id = ?", effaceSqlite);
    const apres = await vivantes(api, { ...appareils, quatrieme, cinquieme });
    assert.deepEqual(apres, { premier: true, second: false, troisieme: true, revoquee: false, quatrieme: true, cinquieme: true });
    await b.fermer();

    // 5. Le retour : refusé tant que la base est en lecture seule, puis fait.
    await assert.rejects(revenir({ neon: neon.url, chemin }), /encore en lecture seule/);
    await neon.rendre();
    const rr = await revenir({ neon: neon.url, chemin });
    assert.deepEqual(rr.ecarts, [], JSON.stringify(rr));
    assert.ok(rr.comparees >= 106);
    assert.deepEqual(rr.assainies, {});

    // 6. La console de nouveau sur Postgres retrouve tout ; une insertion au journal prend le bon numéro.
    b = basePostgres(neon.url);
    api = apiSur(b);
    assert.deepEqual(await vivantes(api, { ...appareils, quatrieme, cinquieme }), apres);
    await parCle(api, cle);
    await parMotDePasse(api, uri);
    assert.equal(await journal(b, "essai.apres-le-retour"), effaceSqlite + 1, "l'identité reprend au-dessus du dernier numéro donné sous SQLite");
    await b.fermer();
  } finally {
    reseau.rendre();
    d.effacer();
    await neon.fermer();
  }
});
