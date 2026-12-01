// Les premiers superadmins : npm run admin:inviter -- <courriel>.
// Imprime un lien d'invitation superadmin (valable 7 jours, une fois), à envoyer soi-même, et note le geste au journal.
// Pas de liste de courriels dans l'environnement : en ligne, un compte ne se crée qu'avec ce lien.
//  - En ligne (CONSOLE_ADMIN_URL, https://console.megga.ai) : la base est dans le conteneur de la console (phase 6, lot 3) ;
//    la commande demande l'invitation au Worker (POST /admin/console/inviter), avec son jeton d'administration
//    (CONSOLE_ADMIN_JETON, tapé en masqué), et la console la crée elle-même.
//  - Sur un poste ou dans les essais : la base nommée exprès (CONSOLE_BASE, un fichier SQLite ; CONSOLE_BASE_URL, Postgres).
//    Sans l'une ni l'autre, rien : une invitation écrite dans un fichier local par erreur ne vaudrait rien en ligne (R61).
import { inviterParLaCommande } from "@/lib/admin/commande";
import { TA } from "@/lib/admin/textes";
import { Refus } from "@/lib/agents";
import { pret } from "@/lib/base";

const courriel = process.argv[2];
if (!courriel) {
  console.error(TA.usageCommande);
  process.exit(1);
}

const enLigne = process.env.CONSOLE_ADMIN_URL;
if (enLigne) {
  const jeton = process.env.CONSOLE_ADMIN_JETON;
  if (!jeton) {
    console.error("CONSOLE_ADMIN_JETON manquant : le jeton d'administration de la console, tapé en masqué.");
    process.exit(1);
  }
  // Le jeton ne part qu'en https ; en clair, seulement vers ce poste (127.0.0.1, localhost), sans identifiants dans l'adresse.
  let cible: URL | null = null;
  try {
    cible = new URL("/admin/console/inviter", enLigne);
  } catch {
    cible = null;
  }
  const local = cible?.protocol === "http:" && ["127.0.0.1", "localhost"].includes(cible.hostname);
  if (!cible || !(cible.protocol === "https:" || local) || cible.username || cible.password) {
    console.error("CONSOLE_ADMIN_URL : une adresse https est attendue (en clair, seulement 127.0.0.1 ou localhost).");
    process.exit(1);
  }
  // Plus long que ce que l'objet attend au plus (une minute que la console soit prête, puis 30 s pour l'invitation) :
  // jamais une invitation créée après une réponse « injoignable » (relecture de la PR 301, point 13).
  const r = await fetch(cible, {
    method: "POST",
    headers: { authorization: `Bearer ${jeton}`, "content-type": "application/json" },
    body: JSON.stringify({ courriel }),
    redirect: "error",
    signal: AbortSignal.timeout(150_000),
  }).catch(() => null);
  const d = ((await r?.json().catch(() => null)) ?? {}) as { lien?: unknown; erreur?: unknown };
  if (r?.ok && typeof d.lien === "string") console.log(d.lien);
  else {
    console.error(typeof d.erreur === "string" ? d.erreur : r ? `invitation refusée (${r.status})` : "console injoignable");
    process.exitCode = 1;
  }
} else if (!process.env.CONSOLE_BASE && !process.env.CONSOLE_BASE_URL) {
  console.error("Aucune base nommée : CONSOLE_ADMIN_URL en ligne, CONSOLE_BASE ou CONSOLE_BASE_URL sur un poste.");
  process.exitCode = 1;
} else {
  // La base de la console nommée : Postgres si CONSOLE_BASE_URL est posée, sinon le fichier SQLite (pret, src/lib/base.ts).
  const b = await pret();
  try {
    console.log(await inviterParLaCommande(b, courriel, process.env.BETTER_AUTH_URL || "http://localhost:3000"));
  } catch (e) {
    if (!(e instanceof Refus)) throw e;
    console.error(e.message);
    process.exitCode = 1;
  } finally {
    await b.fermer(); // les connexions de Postgres ne retiennent pas la commande
  }
}
