// La console sous Litestream (option B) : ce que lance « litestream replicate -exec », à la place de server.js.
//
//   node amorce/console.mjs <server.js>
//
// Next 16, sous SIGTERM, finit ses requêtes en cours puis sort avec le code 143 (130 sous SIGINT : 128 plus le numéro du
// signal ; next/dist/server/lib/start-server.js). Litestream 0.5.18 prend tout code de sortie de son enfant autre qu'une
// mort par signal pour une erreur : il sort aussitôt, sans fermer ses bases, donc sans sa dernière recopie. Mesuré le
// 30.11.2026 sur ce poste, avec le vrai binaire : « Error: cannot wait for exec process: exit status 143 », code 1, et
// une écriture acquittée juste avant l'arrêt absente de la recopie (amorce/test/litestream.test.mjs).
// Ici, dans le même processus que la console, ces deux codes deviennent 0 : l'arrêt demandé est fini proprement, et
// Litestream fait sa dernière recopie. Les autres codes restent tels quels. Par l'écouteur « exit », qui voit le code final
// quelle que soit sa source : process.exit(143), process.exitCode = 143 puis process.exit(), ou une fin naturelle avec
// process.exitCode à 143 (relecture de la phase 6, point 2 ; essayé dans amorce/test/services.test.mjs).
//
// Ici aussi, avant Next, les routes internes que l'objet de la console demande (interne.mjs, phase 6, lot 3) : l'arrêt doux
// (/interne/vider, et les flux longs fermés à SIGTERM) et l'export chiffré de la base (/interne/exporter).

import { pathToFileURL } from "node:url";
import { installer } from "./interne.mjs";
import { TABLES_DE_GARDE } from "./tables.mjs";

const SIGNAUX = new Set([143, 130]);
const sortir = process.exit.bind(process);
process.on("exit", (code) => {
  if (SIGNAUX.has(code)) process.exitCode = 0;
});

const serveur = process.argv[2];
if (!serveur) {
  console.error("usage : node amorce/console.mjs <server.js>");
  sortir(2);
}

/** L'export chiffré de la base de la console (console/sauvegarde, lot 5), chargé à la première demande. */
async function exporter({ genre, publique, effacements }) {
  const { sauvegarder } = await import("../sauvegarde/index.mjs");
  return sauvegarder({ base: process.env.CONSOLE_BASE, genre, publique, effacements, tablesExigees: TABLES_DE_GARDE });
}

installer({ jeton: process.env.INTERNE_TOKEN, exporter });
await import(pathToFileURL(serveur).href);
