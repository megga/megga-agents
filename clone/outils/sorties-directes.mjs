// Les sorties qui ne passent pas par `fetch` dans les Workers d'applications (sous-lot 26.4,
// docs/clone-agent/27-applications-a-cle.md). Le filtre de sortie (applications/src/sortie.ts) ne voit que `fetch`, et
// `node:http` et `node:https`, que workerd envoie par lui. Une socket ouverte en direct (`cloudflare:sockets`, ou
// `node:net` et `node:tls`, que workerd fait passer par elle) ne le traverserait pas.
//
// Cet outil construit chaque famille avec le métafichier du bundler, lit chaque fichier pris et compte ce qui pourrait
// ouvrir une socket : `cloudflare:sockets`, `net.connect(`, `tls.connect(`, le nom `WebSocket` ou `EventSource` partout où il
// paraît, l'import de `net`, `tls` ou `dns` (un paquet assemblé et réduit renomme `net` : seul son import se voit), statique,
// dynamique ou par `require`, entre guillemets simples, doubles ou graves, et le nom `getBuiltinModule`, qui rend ces modules
// sans import. Les comptes sont la somme des fichiers d'un paquet, à sa version ; un fichier pris par les deux familles
// compte une fois. Les occurrences d'aujourd'hui sont listées dans CONNUES, chacune relue : toutes sont dans du code que nos
// actions n'appellent pas : undici, recopié par folk, Invoice Ninja et PandaDoc (W11 : son connecteur, son agent SOCKS5, sa
// résolution DNS ; relu le 12.12.2026), et par Freshservice (lot A3 : son Agent TLS, passé au `fetch` global du client HTTP
// recopié ; relu le 15.12.2026), et par Formbricks (lot A7 : son Agent TLS « verifiedTls », passé en `dispatcher` au même
// client HTTP ; relu le 15.12.2026), sert d'option `dispatcher` que le `fetch` de workerd ignore ; les agents de proxy
// (http-proxy-agent, https-proxy-agent, agent-base, pris par pieces-common pour Notion, et ceux qu'axios recopie dans
// MailerLite) ne servent qu'avec un proxy configuré, ce que le Worker n'a pas. Toute occurrence nouvelle, ou plus nombreuse,
// fait échouer l'outil : elle se relit avant d'entrer.
//
//   node outils/sorties-directes.mjs            liste les occurrences
//   node outils/sorties-directes.mjs --verifier échoue sur toute occurrence hors de CONNUES

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ICI = join(dirname(fileURLToPath(import.meta.url)), "..");
const FAMILLES = ["a", "b"];

/**
 * L'import d'un module de node : `require(…)` (le `__require(…)` du bundler compris) ou `import(…)` dynamique, `from …` et
 * `import …` statiques, entre guillemets simples, doubles ou graves, avec ou sans « node: » (seconde relecture du 13.12.2026).
 */
const importDe = (module) => {
  const g = "[\"'`]";
  return new RegExp(String.raw`(?:require|import)\s*\(\s*${g}(?:node:)?${module}${g}\s*\)|from\s*${g}(?:node:)?${module}${g}|import\s*${g}(?:node:)?${module}${g}`, "g");
};

export const MOTIFS = {
  // Un import dynamique (« import("cloudflare:sockets") ») porte le nom aussi : compté.
  "cloudflare:sockets": /cloudflare:sockets/g,
  "net.connect(": /\bnet\.connect\(/g,
  "tls.connect(": /\btls\.connect\(/g,
  "import net": importDe("net"),
  "import tls": importDe("tls"),
  "import dns": importDe("dns(?:\\/promises)?"),
  // process.getBuiltinModule("node:net") rend le module sans import : le nom compté partout où il paraît, comme WebSocket.
  getBuiltinModule: /\bgetBuiltinModule\b/g,
  // Une connexion ouverte par un WebSocket ou un EventSource, et non par `fetch` : le nom compté partout où il paraît, pas
  // seulement après « new » : « new globalThis["WebSocket"]( », « Reflect.construct(WebSocket, … », un alias réduit
  // (« var W=globalThis.WebSocket; new W(u) ») le portent aussi (relecture du 13.12.2026).
  WebSocket: /\bWebSocket\b/g,
  EventSource: /\bEventSource\b/g,
};

/**
 * Les occurrences relues : « paquet@version » ou chemin de nos sources, puis le motif et le nombre vu. WebSocket et
 * EventSource (relus le 13.12.2026) : les 38 de chacune des trois copies d'undici, les mêmes à des noms réduits près, toutes
 * dans undici lui-même : les noms des en-têtes Sec-WebSocket-*, ses propres classes WebSocket et EventSource et leurs
 * messages, leurs exports, et `install()`, qui les poserait sur globalThis et que rien n'appelle. Aucune action ne les
 * construit ; leur connexion passerait par le connecteur d'undici, qui importe `net` (compté ci-dessous). `dns` (relu le
 * 13.12.2026) : un import dans chacune des trois copies d'undici, son intercepteur DNS (`lookup` de `node:dns`), exporté
 * dans `interceptors.dns` et que rien ne compose (aucun `.compose(` dans ces paquets) ; le `fetch` de workerd ignore le
 * `dispatcher` qui le porterait.
 */
export const CONNUES = {
  "@activepieces/piece-folk@0.2.2": { "import net": 5, "import tls": 2, "import dns": 1, WebSocket: 28, EventSource: 10 },
  "@activepieces/piece-formbricks@0.4.7": { "import net": 5, "import tls": 2, "import dns": 1, WebSocket: 28, EventSource: 10 },
  "@activepieces/piece-freshservice@0.3.3": { "import net": 5, "import tls": 2, "import dns": 1, WebSocket: 28, EventSource: 10 },
  "@activepieces/piece-invoiceninja@0.5.4": { "import net": 5, "import tls": 2, "import dns": 1, WebSocket: 28, EventSource: 10 },
  "@activepieces/piece-mailer-lite@0.10.4": { "import net": 1, "import tls": 1 },
  "@activepieces/piece-pandadoc@0.3.6": { "import net": 5, "import tls": 2, "import dns": 1, WebSocket: 28, EventSource: 10 },
  "agent-base@7.1.4": { "import net": 1 },
  "http-proxy-agent@7.0.2": { "net.connect(": 1, "tls.connect(": 1, "import net": 1, "import tls": 1 },
  "https-proxy-agent@7.0.6": { "net.connect(": 1, "tls.connect(": 2, "import net": 1, "import tls": 1 },
};

/** Les chemins du métafichier partent du dossier de la configuration (applications/). */
const BASE = join(ICI, "applications");

/** Le nom d'un fichier pris : « paquet@version » sous node_modules, le chemin depuis clone/ ailleurs. */
function source(f) {
  const x = f.match(/node_modules\/((?:@[^/]+\/)?[^/]+)\//);
  if (!x) return join("applications", f);
  const version = JSON.parse(readFileSync(join(BASE, f.slice(0, f.indexOf(x[0]) + x[0].length), "package.json"), "utf8")).version;
  return `${x[1]}@${version}`;
}

/** Ajoute à `l` les occurrences des motifs dans un fichier de la source `s` : la somme des fichiers d'un même paquet. */
export function compter(l, s, texte) {
  for (const [nom, motif] of Object.entries(MOTIFS)) {
    const n = (texte.match(motif) ?? []).length;
    if (n) l[s] = { ...l[s], [nom]: (l[s]?.[nom] ?? 0) + n };
  }
}

/** Les occurrences des motifs dans ce que prend une famille ; `lus` : les fichiers déjà comptés pour une autre famille. */
function occurrences(famille, l, lus) {
  const dossier = mkdtempSync(join(tmpdir(), "sorties-"));
  try {
    execFileSync("npx", ["wrangler", "deploy", "--dry-run", "-c", `applications/${famille}.jsonc`, "--outdir", dossier, "--metafile", join(dossier, "meta.json")], { cwd: ICI, stdio: "ignore" });
    const meta = JSON.parse(readFileSync(join(dossier, "meta.json"), "utf8"));
    for (const f of Object.keys(meta.inputs)) {
      if (f.includes(":") || !/\.(c|m)?[jt]s$/.test(f) || lus.has(f)) continue;
      lus.add(f);
      compter(l, source(f), readFileSync(join(BASE, f), "utf8"));
    }
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
}

/** Ce qui n'est pas dans CONNUES : une source nouvelle, un motif nouveau, ou plus d'occurrences. */
export function nouvelles(vues, connues = CONNUES) {
  const r = [];
  for (const [s, m] of Object.entries(vues)) for (const [nom, n] of Object.entries(m)) if (n > (connues[s]?.[nom] ?? 0)) r.push(`${s} : ${nom} ×${n}`);
  return r;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const vues = {};
  const lus = new Set();
  for (const f of FAMILLES) occurrences(f, vues, lus);
  if (process.argv.includes("--verifier")) {
    const r = nouvelles(vues);
    if (r.length) {
      console.error(`sortie directe nouvelle dans un Worker d'applications, à relire (outils/sorties-directes.mjs, CONNUES) :\n${r.join("\n")}`);
      process.exit(1);
    }
  } else console.log(JSON.stringify(vues, null, 2));
}
