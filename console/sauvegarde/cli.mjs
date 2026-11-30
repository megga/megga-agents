#!/usr/bin/env node
// Sur le poste qui garde la clé privée, après `python -m noyau.sauvegarde dechiffrer <export> <clé privée> <clair>` :
//   node console/sauvegarde/cli.mjs reconstruire <clair> <base.sqlite>     la base SQLite de la console, vérifiée
// La clé privée ne passe jamais par ce programme.

import { ErreurSauvegarde, reconstruire } from "./index.mjs";

const [action, ...args] = process.argv.slice(2);
try {
  if (action === "reconstruire" && args.length === 2) {
    const r = await reconstruire(args[0], args[1]);
    console.log(JSON.stringify({ evt: "sauvegarde_reconstruite", octets: r.octets, lignes: r.lignes, tables: Object.keys(r.tables).length }));
  } else {
    console.error("usage : node console/sauvegarde/cli.mjs reconstruire <clair> <base.sqlite>");
    process.exitCode = 2;
  }
} catch (e) {
  if (!(e instanceof ErreurSauvegarde)) throw e;
  console.error(JSON.stringify({ evt: "sauvegarde_refus", raison: e.message.slice(0, 200) }));
  process.exitCode = 1;
}
