#!/usr/bin/env node
// Les empreintes des gabarits du catalogue (commun/specialistes.json), pour la passerelle : le gabarit d'un spécialiste est
// un texte fixe de MEGGA, sans rien du titulaire, que le sas laisse passer quand il le reconnaît à l'identique
// (passerelle/src/catalogue.ts). Les garde-fous d'un métier aussi, seuls : la rédaction d'un workflow les reçoit sans le gabarit
// d'un spécialiste (src/titulaire/workflows.ts, consigneRedaction). À relancer après chaque export du catalogue :
//   python -m noyau.specialistes > clone/commun/specialistes.json && node clone/outils/empreintes-catalogue.mjs
// Un essai compare ce fichier au catalogue (test/sas-agents.test.ts).

import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const ici = new URL("..", import.meta.url);
const d = JSON.parse(readFileSync(new URL("commun/specialistes.json", ici), "utf8"));
// Le même gabarit que commun/specialistes.ts (gabarit) : les garde-fous dans l'ordre de l'en-tête, puis le rôle.
const gardes = [...new Set(Object.values(d.metiers).flatMap((m) => m.garde_fous))].map((g) => d.garde_fous[g]);
const empreintes = [...gardes, ...d.specialistes.map((s) => [...s.garde_fous.map((g) => d.garde_fous[g]), s.role].join("\n\n"))]
  .map((t) => createHash("sha256").update(t).digest("hex"))
  .sort();
writeFileSync(new URL("passerelle/src/catalogue.json", ici), `${JSON.stringify(empreintes, null, 0).replace(/","/g, '",\n"')}\n`);
// Le nom de chaque spécialiste suivi de son gabarit : la passerelle laisse ce nom hors de la classe (passerelle/src/catalogue.ts).
const roles = d.specialistes
  .map((s) => createHash("sha256").update(`${s.nom}\n${[...s.garde_fous.map((g) => d.garde_fous[g]), s.role].join("\n\n")}`).digest("hex"))
  .sort();
writeFileSync(new URL("passerelle/src/catalogue-roles.json", ici), `${JSON.stringify(roles, null, 0).replace(/","/g, '",\n"')}\n`);
// Le nom de chaque spécialiste seul : la passerelle le laisse hors de la classe dans la liste des agents du clone, quand
// l'instance le nomme comme un rôle du catalogue (commun/modele.ts, Exemptes ; passerelle/src/catalogue.ts).
const noms = [...new Set(d.specialistes.map((s) => createHash("sha256").update(s.nom).digest("hex")))].sort();
writeFileSync(new URL("passerelle/src/catalogue-noms.json", ici), `${JSON.stringify(noms, null, 0).replace(/","/g, '",\n"')}\n`);
console.log(`${empreintes.length} empreintes, ${roles.length} rôles, ${noms.length} noms`);
