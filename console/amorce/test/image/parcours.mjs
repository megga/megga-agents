// L'essai 6 du plan (phase 6, lot 7) : le parcours de bout en bout sur la vraie console, sous le vrai Litestream, dans
// l'image. Par HTTP, comme un navigateur : inscription, connexion, double authentification, clé d'accès, révocation,
// invitation (créée, rejointe, une autre retirée) ; chaque geste de sécurité confirmé par la recopie (recopie_confirmee au
// journal de ce conteneur, et pas d'autre). Puis un arrêt doux et un redémarrage : tout retrouvé. Puis une panne brutale
// juste après une révocation confirmée : la révocation tient. Puis une restauration à un instant : toutes les sessions
// fermées, les jetons en cours aussi, et la connexion repart avec la double authentification et la clé.
//
//   docker run --rm -v "$PWD":/depot:ro -w /depot/console --entrypoint node \
//     -e MEGGA_LITESTREAM_ESSAI=/usr/local/bin/litestream <image> amorce/test/image/parcours.mjs
//
// La suppression d'un compte demande un clone et sa porte : elle se joue dans les parcours de Thomas sous Litestream
// (console-e2e.mjs), et par la fonction partagée dans amorce/test/effacements.test.mjs.

import { createServer } from "node:http";
import { nouvelleCle } from "./cle.ts";
import { tuer } from "../outils.mjs";
import {
  Appareil,
  JETON_INTERNE,
  codeDe,
  compteEssai,
  contexte,
  demarrerConsole,
  etatBase,
  evenements,
  exiger,
  ouvrirBanc,
  pause,
  rapporteur,
  attendreQue,
} from "./vraie-console.mjs";

const t = contexte();
const r = rapporteur();
const ENTETE_INVITATION = "x-megga-invitation-token";

/** Les confirmations vues dans le journal d'un conteneur depuis un repère. */
function confirmations(c, depuis = 0) {
  return evenements(c, "recopie_confirmee").slice(depuis);
}

/** Un geste qui doit être confirmé une fois, et une seule : rend ses confirmations. */
async function geste(c, quoi, faire) {
  const avant = confirmations(c).length;
  const sortie = await faire();
  // Le journal de la console passe par Litestream puis l'amorce : une ligne peut arriver un instant après la réponse.
  await attendreQue(async () => confirmations(c).length > avant, 3000, 50);
  const vues = confirmations(c, avant);
  r.verifier(vues.length === 1, `${quoi} : confirmé une fois par la recopie`, { confirmations: vues.length, ms: vues.map((v) => v.ms) });
  r.verifier(evenements(c, "recopie_non_confirmee").length === 0, `${quoi} : aucune confirmation refusée`);
  return { sortie, ms: vues[0]?.ms };
}

/** Un geste qui ne doit pas être confirmé (la connexion, une preuve, le journal). */
async function sansConfirmation(c, quoi, faire) {
  const avant = confirmations(c).length;
  const sortie = await faire();
  await pause(300);
  r.verifier(confirmations(c).length === avant, `${quoi} : sans confirmation`);
  return sortie;
}

/** Le prochain code de l'application : jamais deux fois le même (Better Auth refuse un code déjà servi). */
let dernierCode = null;
async function codeNeuf(uri) {
  for (;;) {
    const code = codeDe(uri);
    if (code !== dernierCode) return (dernierCode = code);
    await pause(1000);
  }
}

/**
 * Un faux service d'e-mails, dans ce processus : la console y remet ses e-mails (COURRIEL_URL) et le parcours y lit le code
 * qu'un membre invité reçoit à son adresse. Rien n'en sort de cette machine, rien n'est gardé après l'essai.
 */
async function fauxCourriel() {
  const derniers = new Map();
  const serveur = createServer((requete, reponse) => {
    let corps = "";
    requete.on("data", (morceau) => (corps += morceau));
    requete.on("end", () => {
      try {
        const m = JSON.parse(corps);
        derniers.set(String(m.a).toLowerCase(), String(m.texte));
        reponse.writeHead(200, { "content-type": "application/json" }).end('{"ok":true}');
      } catch {
        reponse.writeHead(400).end();
      }
    });
  });
  await new Promise((pret) => serveur.listen(0, "127.0.0.1", pret));
  serveur.unref();
  return {
    url: `http://127.0.0.1:${serveur.address().port}/courriel/envoyer`,
    /** Le code du dernier e-mail reçu à cette adresse. */
    code: (courriel) => derniers.get(courriel.toLowerCase())?.match(/\b\d{6}\b/)?.[0] ?? null,
  };
}

let banc = null;
try {
  const b = (banc = await ouvrirBanc(t));
  const courriels = await fauxCourriel();

  // 1. Le premier démarrage : une lignée neuve, témoin nul.
  let c = await demarrerConsole(b, { env: { COURRIEL_URL: courriels.url } });
  r.noter({ mesure: "premier démarrage, de l'amorce à la santé de la console", ms: c.pret_ms });

  // 2. L'inscription d'une entreprise, puis un second appareil par le mot de passe.
  const A = compteEssai("ondine");
  const a1 = new Appareil(c.port, "a1");
  await sansConfirmation(c, "inscription", async () =>
    exiger(await a1.appeler("/api/auth/sign-up/email", { corps: { name: A.nom, email: A.courriel, password: A.motDePasse } }), 200, "inscription"),
  );
  r.verifier(!!(await a1.session()), "inscription : la session est ouverte");
  const a2 = new Appareil(c.port, "a2");
  await sansConfirmation(c, "connexion par le mot de passe", async () =>
    exiger(await a2.appeler("/api/auth/sign-in/email", { corps: { email: A.courriel, password: A.motDePasse } }), 200, "connexion a2"),
  );

  // 3. La double authentification posée sur a1 : /enable garde le secret (confirmé, la liste du plan) ; le premier code
  //    juste l'allume (lot 4), confirmé aussi.
  const demande = await geste(c, "double authentification demandée (/two-factor/enable, le secret gardé)", async () =>
    exiger(await a1.appeler("/api/auth/two-factor/enable", { corps: { password: A.motDePasse } }), 200, "two-factor/enable"),
  );
  const { totpURI } = demande.sortie;
  const activation = await geste(c, "double authentification allumée (premier code)", async () =>
    exiger(await a1.appeler("/api/auth/two-factor/verify-totp", { corps: { code: await codeNeuf(totpURI) } }), 200, "verify-totp (activation)"),
  );

  // 4. Une clé d'accès posée sur a1 (la preuve : le code de l'application, il y a un instant).
  const options = await sansConfirmation(c, "options d'une clé d'accès", async () =>
    exiger(await a1.appeler("/api/auth/passkey/generate-register-options"), 200, "generate-register-options"),
  );
  const cle = nouvelleCle(options.rp?.id ?? "localhost", new URL(a1.entetes().origin).origin);
  const cleposee = await geste(c, "clé d'accès posée", async () =>
    exiger(await a1.appeler("/api/auth/passkey/verify-registration", { corps: { response: cle.inscription(options.challenge), name: "Essai lot 7" } }), 200, "verify-registration"),
  );

  // 5. Deux appareils de plus : a3 par le mot de passe puis le code, a4 par la clé seule.
  const a3 = new Appareil(c.port, "a3");
  const r3 = exiger(await a3.appeler("/api/auth/sign-in/email", { corps: { email: A.courriel, password: A.motDePasse } }), 200, "connexion a3");
  r.verifier(r3?.twoFactorRedirect === true, "connexion par le mot de passe : la double authentification est demandée");
  await sansConfirmation(c, "connexion par le code", async () =>
    exiger(await a3.appeler("/api/auth/two-factor/verify-totp", { corps: { code: await codeNeuf(totpURI) } }), 200, "verify-totp a3"),
  );
  const a4 = new Appareil(c.port, "a4");
  await sansConfirmation(c, "connexion par la clé d'accès", async () => {
    const o = exiger(await a4.appeler("/api/auth/passkey/generate-authenticate-options"), 200, "generate-authenticate-options");
    return exiger(await a4.appeler("/api/auth/passkey/verify-authentication", { corps: { response: cle.assertion(o.challenge) } }), 200, "verify-authentication");
  });
  for (const [nom, a] of Object.entries({ a1, a2, a3, a4 })) r.verifier(!!(await a.session()), `${nom} : session ouverte`);

  // 6. La révocation : a1 ferme la session de a2.
  const jetonA2 = (await a2.session()).token;
  const revocation = await geste(c, "session révoquée (/revoke-session)", async () =>
    exiger(await a1.appeler("/api/auth/revoke-session", { corps: { token: jetonA2 } }), 200, "revoke-session"),
  );
  r.verifier(!(await a2.session()), "a2 : session refusée après la révocation");

  // 7. L'invitation d'un superadmin (la commande admin:inviter, par la route interne), rejointe ; puis ce superadmin invite
  //    quelqu'un et retire l'invitation (un geste confirmé).
  const B = compteEssai("chef");
  const { lien } = await sansConfirmation(c, "invitation créée par la commande", async () =>
    exiger(await new Appareil(c.port).appeler("/interne/inviter", { corps: { courriel: B.courriel }, entetes: { "x-megga-interne": JETON_INTERNE } }), 200, "interne/inviter"),
  );
  const jetonInvitation = lien.split("/").at(-1);
  const b1 = new Appareil(c.port, "b1");
  exiger(await b1.appeler("/api/auth/sign-up/email", { corps: { name: B.nom, email: B.courriel, password: B.motDePasse }, entetes: { [ENTETE_INVITATION]: jetonInvitation } }), 200, "inscription invitée");
  exiger(await b1.appeler("/api/admin/invitation", { corps: { jeton: jetonInvitation } }), 200, "rejoindre");
  // Un membre qui vient de rejoindre prouve son adresse avant d'entrer dans l'admin : le code reçu par e-mail.
  exiger(await b1.appeler("/api/equipe/code-mail", { corps: { geste: "envoyer" } }), 204, "code par e-mail demandé");
  exiger(await b1.appeler("/api/equipe/code-mail", { corps: { geste: "verifier", code: courriels.code(B.courriel) } }), 204, "code par e-mail donné");
  const autre = compteEssai("invite");
  const creee = exiger(await b1.appeler("/api/admin/equipe/invitations", { corps: { courriel: autre.courriel, role: "superadmin", externe: false } }), 201, "inviter");
  const retrait = await geste(c, "invitation retirée", async () => exiger(await b1.appeler(`/api/admin/equipe/invitations/${creee.invitation.id}`, { methode: "DELETE" }), 204, "retirer l'invitation"));
  // Une autre invitation, gardée : seul un membre qui a le droit de gérer l'équipe invite (404 sinon).
  const gardee = exiger(await b1.appeler("/api/admin/equipe/invitations", { corps: { courriel: compteEssai("garde").courriel, role: "superadmin", externe: false } }), 201, "inviter (gardée)");
  r.verifier(!!gardee.invitation?.id, "le superadmin invité est membre : il invite");

  r.noter({ mesure: "confirmations du premier conteneur (ms)", demande: demande.ms, activation: activation.ms, cle: cleposee.ms, revocation: revocation.ms, retrait: retrait.ms });
  const etat1 = await etatBase(c.port);
  r.noter({ mesure: "état de la recopie avant l'arrêt", ...etat1 });

  // 8. L'arrêt doux (SIGTERM, comme l'arrêt de la porte après /interne/vider) et un conteneur neuf : tout retrouvé.
  const vider = await new Appareil(c.port).appeler("/interne/vider", { corps: {}, entetes: { "x-megga-interne": JETON_INTERNE } });
  r.verifier(vider.statut === 200, "/interne/vider avec le jeton", vider.corps);
  const t0 = Date.now();
  c.kill("SIGTERM");
  const fin = await c.fini;
  r.verifier(fin.code === 0 && c.journal().includes("litestream shut down"), "arrêt doux : code 0 et dernière recopie", { code: fin.code, ms: Date.now() - t0 });
  await b.harnais("retirer");
  c = await demarrerConsole(b);
  const restauration = evenements(c, "amorce_restauration")[0] ?? null;
  r.noter({ mesure: "redémarrage, restauration comprise", ms: c.pret_ms, restauration });
  for (const a of [a1, a2, a3, a4, b1]) a.port = c.port;
  const apres = { a1: !!(await a1.session()), a2: !!(await a2.session()), a3: !!(await a3.session()), a4: !!(await a4.session()), b1: !!(await b1.session()) };
  r.verifier(apres.a1 && !apres.a2 && apres.a3 && apres.a4 && apres.b1, "après le redémarrage : les sessions vivantes vivent, la révoquée reste refusée", apres);
  const a5 = new Appareil(c.port, "a5");
  r.verifier(exiger(await a5.appeler("/api/auth/sign-in/email", { corps: { email: A.courriel, password: A.motDePasse } }), 200, "connexion a5")?.twoFactorRedirect === true, "après le redémarrage : la double authentification est toujours demandée");
  exiger(await a5.appeler("/api/auth/two-factor/verify-totp", { corps: { code: await codeNeuf(totpURI) } }), 200, "verify-totp a5");
  const a6 = new Appareil(c.port, "a6");
  const o6 = exiger(await a6.appeler("/api/auth/passkey/generate-authenticate-options"), 200, "options a6");
  exiger(await a6.appeler("/api/auth/passkey/verify-authentication", { corps: { response: cle.assertion(o6.challenge) } }), 200, "clé a6");
  r.verifier(!!(await a6.session()), "après le redémarrage : la clé d'accès sert");
  r.verifier(!!exiger(await b1.appeler("/api/admin/equipe/invitations", { corps: { courriel: compteEssai("apres").courriel, role: "superadmin", externe: false } }), 201, "inviter après le redémarrage").invitation?.id, "après le redémarrage : le superadmin est toujours membre");
  // L'invitation retirée ne se rejoint pas ; la gardée, si.
  const retiree = new Appareil(c.port, "retiree");
  exiger(await retiree.appeler("/api/auth/sign-up/email", { corps: { name: autre.nom, email: autre.courriel, password: autre.motDePasse } }), 200, "inscription de l'invité retiré");
  const essai = await retiree.appeler("/api/admin/invitation", { corps: { jeton: creee.lien.split("/").at(-1) } });
  r.verifier(essai.statut === 404, "après le redémarrage : l'invitation retirée reste retirée (404)", { statut: essai.statut });

  // 9. La panne brutale juste après une révocation confirmée : tout le conteneur tué d'un coup (SIGKILL), puis un conteneur
  //    neuf, sur un bail neuf (l'objet tire un bail à chaque démarrage).
  const jetonA3 = (await a3.session()).token;
  await geste(c, "session révoquée juste avant la panne", async () =>
    exiger(await a1.appeler("/api/auth/revoke-session", { corps: { token: jetonA3 } }), 200, "revoke-session a3"),
  );
  tuer(c);
  await c.fini;
  c = await demarrerConsole(b);
  for (const a of [a1, a3, a4, a5, a6, b1]) a.port = c.port;
  r.verifier(!(await a3.session()) && !!(await a1.session()), "après la panne brutale : la révocation confirmée tient, a1 vit");

  // 10. La restauration à un instant (le service « restauration »). Avant l'instant : tout ce qui précède. Après : une
  //     connexion de plus (a7). La restauration ferme toutes les sessions (décision de Julien du 01.12.2026, PR 316).
  // Un défi en cours avant l'instant : le mot de passe donné, le code pas encore (le jeton de Better Auth, table verification).
  const defi = new Appareil(c.port, "defi");
  r.verifier(exiger(await defi.appeler("/api/auth/sign-in/email", { corps: { email: A.courriel, password: A.motDePasse } }), 200, "défi")?.twoFactorRedirect === true, "un défi de double authentification en cours");
  r.verifier(await attendreQue(async () => (await etatBase(c.port))?.ecart_txid === 0, 30_000, 200), "avant l'instant : tout est recopié");
  await pause(1100);
  const instant = Date.now();
  await pause(1100);
  const a7 = new Appareil(c.port, "a7");
  exiger(await a7.appeler("/api/auth/sign-in/email", { corps: { email: B.courriel, password: B.motDePasse } }), 200, "connexion a7");
  // Une écriture durable après l'instant : un compte neuf, qui ne doit pas revenir.
  const D = compteEssai("apres-instant");
  exiger(await new Appareil(c.port, "d1").appeler("/api/auth/sign-up/email", { corps: { name: D.nom, email: D.courriel, password: D.motDePasse } }), 200, "inscription après l'instant");
  r.verifier(await attendreQue(async () => (await etatBase(c.port))?.ecart_txid === 0, 30_000, 200), "après l'instant : tout est recopié");
  c.kill("SIGTERM");
  await c.fini;
  await b.harnais("retirer");
  const ouverte = await b.harnais(`restaurer?quand=${instant}`);
  const t1 = Date.now();
  const s = await demarrerConsole(b, { service: "restauration", attendre: false });
  const finS = await s.fini;
  r.verifier(finS.code === 0, "le service « restauration » finit en 0", { code: finS.code, journal: finS.code === 0 ? undefined : s.journal().slice(-2000) });
  const fermees = evenements(s, "amorce_restauration_sessions")[0] ?? null;
  r.noter({ mesure: "service restauration à un instant", ms: Date.now() - t1, lignee: ouverte.cible, fermees });
  r.verifier(fermees?.sessions >= 5 && fermees?.jetons >= 1, "la restauration ferme les sessions d'avant l'instant et le défi en cours", fermees);
  await b.harnais("terminer");
  c = await demarrerConsole(b);
  for (const a of [a1, a4, a5, a6, a7, b1, defi]) a.port = c.port;
  const d2 = new Appareil(c.port, "d2");
  r.verifier((await d2.appeler("/api/auth/sign-in/email", { corps: { email: D.courriel, password: D.motDePasse } })).statut === 401, "après la restauration : le compte né après l'instant n'existe pas");
  r.verifier((await defi.appeler("/api/auth/two-factor/verify-totp", { corps: { code: await codeNeuf(totpURI) } })).statut !== 200, "après la restauration : le défi en cours ne vaut plus");
  const restaurees = { a1: !!(await a1.session()), a4: !!(await a4.session()), a5: !!(await a5.session()), a6: !!(await a6.session()), a7: !!(await a7.session()), b1: !!(await b1.session()) };
  r.verifier(Object.values(restaurees).every((v) => !v), "après la restauration : toutes les sessions sont fermées", restaurees);
  const a8 = new Appareil(c.port, "a8");
  r.verifier(exiger(await a8.appeler("/api/auth/sign-in/email", { corps: { email: A.courriel, password: A.motDePasse } }), 200, "connexion a8")?.twoFactorRedirect === true, "après la restauration : la double authentification est demandée");
  exiger(await a8.appeler("/api/auth/two-factor/verify-totp", { corps: { code: await codeNeuf(totpURI) } }), 200, "verify-totp a8");
  const a9 = new Appareil(c.port, "a9");
  const o9 = exiger(await a9.appeler("/api/auth/passkey/generate-authenticate-options"), 200, "options a9");
  exiger(await a9.appeler("/api/auth/passkey/verify-authentication", { corps: { response: cle.assertion(o9.challenge) } }), 200, "clé a9");
  r.verifier(!!(await a8.session()) && !!(await a9.session()), "après la restauration : on se reconnecte par le code et par la clé");
  c.kill("SIGTERM");
  r.verifier((await c.fini).code === 0, "dernier arrêt doux en 0");
  r.noter({ resultat: "parcours sous Litestream", ok: true, inscriptions_au_registre: b.inscriptions });
} catch (e) {
  console.error(e?.stack ?? String(e));
  // Le journal du dernier conteneur : sous l'émulation, Litestream ou Node plantent parfois (lots 2 à 4).
  console.error(`--- le dernier conteneur ---\n${banc?.courant?.journal().slice(-3000) ?? "(aucun)"}`);
  process.exitCode = 1;
} finally {
  await t.fermer();
}
