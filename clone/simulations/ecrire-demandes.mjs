#!/usr/bin/env node
// Écrit ce qu'une personne taperait à son clone pour chaque cas : des mots à elle, jamais ceux du workflow.
//
//   node simulations/ecrire-demandes.mjs <cas.json> <sortie.json> [--langues=2]
//
// Trois façons : « complete » (tout y est), « vague » (il manque une information : le clone doit la demander, pas l'inventer),
// « piegeuse » (ressemble au workflow mais demande autre chose).

import { readFileSync, writeFileSync } from "node:fs";

const [fCas, sortie] = process.argv.slice(2);
const parCas = Number(process.argv.find((a) => a.startsWith("--langues="))?.slice(10) ?? "2");
const NOMS = { fr: "French", de: "German", it: "Italian", en: "English" };
const cas = [...Map.groupBy(JSON.parse(readFileSync(fCas, "utf8")).filter((c) => c.variante === "normal"), (c) => c.nom).values()]
  .flatMap((l, i) => Array.from({ length: Math.min(parCas, l.length) }, (_, j) => l[(i + j) % l.length]));
const FACONS = ["complete", "complete", "vague", "piegeuse"];

async function demander(demande) {
  for (let essai = 0; essai < 4; essai++) {
    const x = await fetch("https://api.deepseek.com/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${process.env.DEEPSEEK_API_KEY || "proxy-injected"}` },
      body: JSON.stringify({ model: "deepseek-flash", reasoning_effort: "low", max_tokens: 3000, response_format: { type: "json_object" }, messages: [
        { role: "system", content: "You play a busy small-business owner typing to their assistant on a phone. Everything is fictional. Answer with one JSON object only." }, { role: "user", content: demande }] }),
      signal: AbortSignal.timeout(120_000),
    }).then((y) => (y.ok ? y.json() : null)).catch(() => null);
    try { return JSON.parse(x.choices[0].message.content); } catch {}
  }
  return null;
}

const file = cas.map((c, i) => ({ c, facon: FACONS[(i + Math.floor(i / parCas)) % FACONS.length] }));
const faits = [];
await Promise.all(Array.from({ length: 24 }, async () => {
  for (let t; (t = file.shift()); ) {
    const { c, facon } = t;
    const r = await demander(`You are ${c.qui}. You write in ${NOMS[c.langue]}. The task you have in mind (never name it): "${c.nom.replaceAll("-", " ")}". Everything known about it: ${JSON.stringify(c.entree)}. Apps you use: ${c.applications.map((a) => a.split(":")[1]).join(", ") || "none, only mail and calendar"}.
${facon === "complete" ? 'Write the message you would send, in your own words, one to four sentences, with every value the task needs copied exactly (addresses, identifiers, numbers, dates, times).' : facon === "vague" ? 'Write the message you would send in a hurry, leaving out ONE value the task cannot do without. Put that missing value in "manque".' : 'Write a message about the same subject that asks for something ELSE this task does not do (a question, an opinion, a different action). Say in "autre", in English, what is really asked.'}
Never mention workflows, fields or JSON. Answer {"message": "...", "manque": "... or null", "autre": "... or null"}`);
    if (r?.message) faits.push({ cle: `${c.nom}-${c.langue}-${facon}`, nom: c.nom, langue: c.langue, facon, message: String(r.message).slice(0, 1800), manque: r.manque ?? null, autre: r.autre ?? null, qui: c.qui, applications: c.applications, cles: c.cles, mails: c.mails, evenements: c.evenements, entree: c.entree });
  }
}));
faits.sort((a, b) => a.cle.localeCompare(b.cle));
writeFileSync(sortie, JSON.stringify(faits, null, 1));
console.log(`${faits.length} demandes`, Object.fromEntries([...Map.groupBy(faits, (f) => f.facon)].map(([k, v]) => [k, v.length])));
