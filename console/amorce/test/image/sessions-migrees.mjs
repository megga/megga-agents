// L'essai 5 du plan (phase 6, lot 7), de bout en bout : la vraie console vit d'abord sur Postgres (un Postgres local qui
// joue Neon, jamais Neon) ; par HTTP, un compte, la double authentification et une clé d'accès posées, plusieurs appareils,
// une session révoquée, un superadmin invité. Puis le droit d'écriture retiré (ADR-018), le service « migration » de
// l'image (la copie, puis la vérification après une vraie restauration depuis la réserve), la bascule. La vraie console
// sous le vrai Litestream : les sessions ouvertes sur Postgres restent valables, la révoquée reste refusée, le code et la
// clé servent. Elle y écrit (une révocation confirmée, un compte neuf). Puis le retour arrière : la console de nouveau
// sur Postgres retrouve tout, et le journal de l'administration reprend au bon numéro.
//
//   docker run --rm -v "$PWD":/depot:ro -w /depot/console --entrypoint node --network container:<postgres> \
//     -e MEGGA_LITESTREAM_ESSAI=/usr/local/bin/litestream \
//     -e CONSOLE_BASE_ESSAI_URL=postgres://postgres:postgres@127.0.0.1:5432/postgres \
//     <image> amorce/test/image/sessions-migrees.mjs

import { randomBytes } from "node:crypto";
import pg from "pg";
import { nouvelleCle } from "../../../migration/essais/cle.ts";
import {
  Appareil,
  JETON_INTERNE,
  codeDe,
  compteEssai,
  contexte,
  demarrerConsole,
  evenements,
  exiger,
  ouvrirBanc,
  pause,
  rapporteur,
  santeConsole,
  attendreQue,
} from "./vraie-console.mjs";
import { join } from "node:path";
import { envDeBase, lancerAmorce, portLibre } from "../outils.mjs";
import { AMORCE_IMAGE, envConsole } from "./vraie-console.mjs";

const SERVEUR = process.env.CONSOLE_BASE_ESSAI_URL;
if (!SERVEUR) throw new Error("CONSOLE_BASE_ESSAI_URL : un Postgres local, jamais Neon");
// Un Postgres de cette machine seulement. Aucun paramètre : pg lit aussi l'hôte dans « ?host=… », qui l'emporterait sur celui
// de l'adresse (une adresse mal copiée viserait Neon).
{
  const u = new URL(SERVEUR);
  if (!["127.0.0.1", "localhost"].includes(u.hostname) || u.search || u.hash) throw new Error("CONSOLE_BASE_ESSAI_URL : un Postgres de cette machine seulement, sans paramètre");
}

const t = contexte();
const r = rapporteur();
const ENTETE_INVITATION = "x-megga-invitation-token";

async function sur(url, sql, params = []) {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    await c.query("SET default_transaction_read_only = off");
    return await c.query(sql, params);
  } finally {
    await c.end();
  }
}

/** Une base « Neon » neuve, vide, à un rôle neuf qui la possède et n'est pas superutilisateur (comme chez Neon). */
async function nouvelleBase() {
  const role = `essai_l7_${randomBytes(5).toString("hex")}`;
  const mot = randomBytes(16).toString("hex");
  await sur(SERVEUR, `CREATE ROLE ${role} LOGIN PASSWORD '${mot}'`);
  await sur(SERVEUR, `CREATE DATABASE ${role} OWNER ${role}`);
  const u = new URL(SERVEUR);
  u.username = role;
  u.password = mot;
  u.pathname = `/${role}`;
  t.after(async () => {
    await sur(SERVEUR, `DROP DATABASE IF EXISTS ${role} WITH (FORCE)`);
    await sur(SERVEUR, `DROP ROLE IF EXISTS ${role}`);
  });
  return { url: u.toString(), base: role, mot };
}

/** La vraie console sur Postgres : l'amorce sans MEGGA_RECOPIE se remplace par la console (la console d'aujourd'hui). */
async function consoleSurPostgres(b, url, port) {
  const p = lancerAmorce(null, envDeBase({ PORT: String(port), HOSTNAME: "0.0.0.0", CONSOLE_BASE_URL: url, ...envConsole() }), {
    fichier: join(b.dossier, `postgres-${port}.log`),
    argv: [AMORCE_IMAGE],
  });
  b.processus.push(p);
  p.port = port;
  b.courant = p;
  const ok = await attendreQue(async () => (await santeConsole(port)) || p.exitCode !== null, 120_000, 200);
  if (!ok || !(await santeConsole(port))) throw new Error(`la console sur Postgres ne répond pas :\n${p.journal().slice(-3000)}`);
  return p;
}

let dernierCode = null;
async function codeNeuf(uri) {
  for (;;) {
    const code = codeDe(uri);
    if (code !== dernierCode) return (dernierCode = code);
    await pause(1000);
  }
}

async function parMotDePasseEtCode(port, compte, uri, nom) {
  const a = new Appareil(port, nom);
  const s = exiger(await a.appeler("/api/auth/sign-in/email", { corps: { email: compte.courriel, password: compte.motDePasse } }), 200, `connexion ${nom}`);
  r.verifier(s?.twoFactorRedirect === true, `${nom} : la double authentification est demandée`);
  exiger(await a.appeler("/api/auth/two-factor/verify-totp", { corps: { code: await codeNeuf(uri) } }), 200, `code ${nom}`);
  return a;
}

async function parCle(port, cle, nom) {
  const a = new Appareil(port, nom);
  const o = exiger(await a.appeler("/api/auth/passkey/generate-authenticate-options"), 200, `options ${nom}`);
  exiger(await a.appeler("/api/auth/passkey/verify-authentication", { corps: { response: cle.assertion(o.challenge) } }), 200, `clé ${nom}`);
  return a;
}

async function vivantes(appareils) {
  const v = {};
  for (const [nom, a] of Object.entries(appareils)) v[nom] = !!(await a.session());
  return v;
}

const deplacer = (port, ...appareils) => appareils.forEach((a) => (a.port = port));

let banc = null;
try {
  const neon = await nouvelleBase();
  const b = (banc = await ouvrirBanc(t));

  // 1. La console sur Postgres, comme aujourd'hui en production.
  let c = await consoleSurPostgres(b, neon.url, await portLibre());
  const A = compteEssai("ondine");
  const a1 = new Appareil(c.port, "a1");
  exiger(await a1.appeler("/api/auth/sign-up/email", { corps: { name: A.nom, email: A.courriel, password: A.motDePasse } }), 200, "inscription");
  const { totpURI } = exiger(await a1.appeler("/api/auth/two-factor/enable", { corps: { password: A.motDePasse } }), 200, "enable");
  exiger(await a1.appeler("/api/auth/two-factor/verify-totp", { corps: { code: await codeNeuf(totpURI) } }), 200, "activation");
  const options = exiger(await a1.appeler("/api/auth/passkey/generate-register-options"), 200, "options de la clé");
  const cle = nouvelleCle(options.rp?.id ?? "localhost", new URL(a1.entetes().origin).origin);
  exiger(await a1.appeler("/api/auth/passkey/verify-registration", { corps: { response: cle.inscription(options.challenge), name: "Essai" } }), 200, "clé posée");
  const a2 = await parMotDePasseEtCode(c.port, A, totpURI, "a2");
  const a3 = await parCle(c.port, cle, "a3");
  const a4 = await parMotDePasseEtCode(c.port, A, totpURI, "a4");
  exiger(await a1.appeler("/api/auth/revoke-session", { corps: { token: (await a4.session()).token } }), 200, "révocation de a4");
  const B = compteEssai("chef");
  const { lien } = exiger(await new Appareil(c.port).appeler("/interne/inviter", { corps: { courriel: B.courriel }, entetes: { "x-megga-interne": JETON_INTERNE } }), 200, "inviter");
  const jeton = lien.split("/").at(-1);
  const b1 = new Appareil(c.port, "b1");
  exiger(await b1.appeler("/api/auth/sign-up/email", { corps: { name: B.nom, email: B.courriel, password: B.motDePasse }, entetes: { [ENTETE_INVITATION]: jeton } }), 200, "inscription invitée");
  exiger(await b1.appeler("/api/admin/invitation", { corps: { jeton } }), 200, "rejoindre");
  const surPostgres = await vivantes({ a1, a2, a3, a4, b1 });
  r.verifier(surPostgres.a1 && surPostgres.a2 && surPostgres.a3 && !surPostgres.a4 && surPostgres.b1, "sur Postgres : quatre sessions vivantes, a4 révoquée", surPostgres);
  const journalAvant = Number((await sur(neon.url, "SELECT max(id) AS n FROM admin_journal")).rows[0].n);
  c.kill("SIGTERM");
  await c.fini;

  // 2. Le gel : le droit d'écriture retiré (ADR-018), les sessions du rôle fermées. Puis la copie et la vérification après
  //    une vraie restauration, par le service « migration » de l'image.
  await sur(neon.url, `ALTER DATABASE ${neon.base} SET default_transaction_read_only = on`);
  await sur(neon.url, "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND usename = current_user AND pid <> pg_backend_pid() AND backend_type = 'client backend'");
  const etape = async (attendu, nom) => {
    const t0 = Date.now();
    const s = await demarrerConsole(b, { service: "migration", attendre: false, env: { DATABASE_URL_NEON: neon.url } });
    const fin = await s.fini;
    r.verifier(fin.code === 0, `service migration (${nom}) : code 0`, fin.code === 0 ? null : s.journal().slice(-2500));
    r.verifier(!s.journal().includes(neon.mot) && !s.journal().includes(neon.url), `service migration (${nom}) : l'adresse n'est jamais journalisée`);
    const rr = await b.harnais("terminer_migration");
    for (const [k, v] of Object.entries(attendu)) r.verifier(rr[k] === v, `service migration (${nom}) : ${k}`, rr);
    return { ms: Date.now() - t0, journal: s.journal() };
  };
  await b.harnais("migrer?genre=aller");
  const copie = await etape({ suite: "verification" }, "copie");
  const verification = await etape({ bascule: true }, "vérification");
  r.verifier(/"evt":"amorce_migration_verification".*"ecarts":\[\]/.test(verification.journal), "vérification après une vraie restauration : aucun écart");
  r.noter({ mesure: "migration, vrai Litestream, Postgres local", copie_ms: copie.ms, verification_ms: verification.ms, copie: evenements({ journal: () => copie.journal }, "amorce_migration_copie")[0] ?? null });

  // 3. La vraie console sous Litestream, sur la lignée de la bascule.
  c = await demarrerConsole(b);
  r.noter({ mesure: "premier démarrage sous Litestream après la bascule", ms: c.pret_ms });
  deplacer(c.port, a1, a2, a3, a4, b1);
  const sousB = await vivantes({ a1, a2, a3, a4, b1 });
  r.verifier(sousB.a1 && sousB.a2 && sousB.a3 && !sousB.a4 && sousB.b1, "sous Litestream : les sessions ouvertes sur Postgres restent valables, la révoquée reste refusée", sousB);
  const a5 = await parMotDePasseEtCode(c.port, A, totpURI, "a5");
  const a6 = await parCle(c.port, cle, "a6");
  r.verifier(!!(await a5.session()) && !!(await a6.session()), "sous Litestream : le code et la clé posés sur Postgres servent");
  const invite = exiger(await b1.appeler("/api/admin/equipe/invitations", { corps: { courriel: compteEssai("garde").courriel, role: "superadmin", externe: false } }), 201, "inviter sous Litestream");
  r.verifier(!!invite.invitation?.id, "sous Litestream : le superadmin invité sur Postgres est membre (il invite)");
  // Elle y écrit : une révocation confirmée, un compte neuf, une invitation (une ligne au journal).
  const avant = evenements(c, "recopie_confirmee").length;
  exiger(await a1.appeler("/api/auth/revoke-session", { corps: { token: (await a2.session()).token } }), 200, "révocation de a2 sous Litestream");
  await attendreQue(async () => evenements(c, "recopie_confirmee").length > avant, 3000, 50);
  r.verifier(evenements(c, "recopie_confirmee").length === avant + 1, "sous Litestream : la révocation est confirmée");
  const C = compteEssai("neuf");
  exiger(await new Appareil(c.port, "c1").appeler("/api/auth/sign-up/email", { corps: { name: C.nom, email: C.courriel, password: C.motDePasse } }), 200, "inscription sous Litestream");
  exiger(await new Appareil(c.port).appeler("/interne/inviter", { corps: { courriel: compteEssai("sous-b").courriel }, entetes: { "x-megga-interne": JETON_INTERNE } }), 200, "invitation sous Litestream");
  c.kill("SIGTERM");
  r.verifier((await c.fini).code === 0, "arrêt doux sous Litestream");
  await b.harnais("retirer");

  // 4. Le retour arrière : le droit rendu, la base de l'option B ramenée dans « Neon ».
  await sur(neon.url, `ALTER DATABASE ${neon.base} RESET default_transaction_read_only`);
  await b.harnais("migrer?genre=retour");
  const retour = await etape({ retour: true }, "retour");
  r.verifier(/"evt":"amorce_migration_retour".*"ecarts":\[\]/.test(retour.journal), "retour : aucun écart");
  r.noter({ mesure: "retour arrière, vrai Litestream, Postgres local", retour_ms: retour.ms });

  // 5. La console de nouveau sur Postgres : tout ce qui a été fait sous l'option B est là.
  c = await consoleSurPostgres(b, neon.url, await portLibre());
  deplacer(c.port, a1, a2, a3, a4, a5, a6, b1);
  const revenues = await vivantes({ a1, a2, a3, a4, a5, a6, b1 });
  r.verifier(revenues.a1 && !revenues.a2 && revenues.a3 && !revenues.a4 && revenues.a5 && revenues.a6 && revenues.b1, "de retour sur Postgres : la révocation faite sous Litestream tient, les sessions ouvertes sous Litestream vivent", revenues);
  const c2 = new Appareil(c.port, "c2");
  exiger(await c2.appeler("/api/auth/sign-in/email", { corps: { email: C.courriel, password: C.motDePasse } }), 200, "le compte né sous Litestream se connecte sur Postgres");
  const a7 = await parCle(c.port, cle, "a7");
  r.verifier(!!(await a7.session()), "de retour sur Postgres : la clé sert");
  exiger(await new Appareil(c.port).appeler("/interne/inviter", { corps: { courriel: compteEssai("apres").courriel }, entetes: { "x-megga-interne": JETON_INTERNE } }), 200, "invitation après le retour (une ligne au journal)");
  const ids = (await sur(neon.url, "SELECT id FROM admin_journal ORDER BY id")).rows.map((l) => Number(l.id));
  r.verifier(new Set(ids).size === ids.length && ids.at(-1) > journalAvant, "le journal reprend au-dessus des numéros écrits sous Litestream", { avant: journalAvant, ids: ids.slice(-4) });
  c.kill("SIGTERM");
  await c.fini;
  r.noter({ resultat: "sessions migrées", ok: true });
} catch (e) {
  console.error(e?.stack ?? String(e));
  // Le journal du dernier conteneur : sous l'émulation, Litestream ou Node plantent parfois (lots 2 à 4).
  console.error(`--- le dernier conteneur ---\n${banc?.courant?.journal().slice(-3000) ?? "(aucun)"}`);
  process.exitCode = 1;
} finally {
  await t.fermer();
}
