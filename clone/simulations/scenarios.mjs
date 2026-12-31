#!/usr/bin/env node
// Écrit les scénarios des simulations : pour chaque workflow et chaque langue, une personne inventée, ses mails, son agenda,
// l'entrée du workflow et ce que le résultat doit contenir. Un modèle les écrit (DeepSeek) ; tout est inventé.
//
//   node simulations/scenarios.mjs <recolte.json> <sortie.json> [--langues=fr,de,it,en]
//
// `recolte.json` : par workflow, des entrées qui passent déjà dans les essais, avec les applications branchées.

import { readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";

const [recolte, sortie] = process.argv.slice(2);
const langues = (process.argv.find((a) => a.startsWith("--langues="))?.slice(10) ?? "fr,de,it,en").split(",");
const catalogue = new URL("../../atelier/gabarits/catalogue/_workflows/", import.meta.url);
const partages = readdirSync(new URL("_partages/", catalogue)).flatMap((f) => JSON.parse(readFileSync(new URL(`_partages/${f}`, catalogue), "utf8")));
const seuls = readdirSync(catalogue).filter((f) => f.endsWith(".json")).flatMap((f) => JSON.parse(readFileSync(new URL(f, catalogue), "utf8")).map((g) => ({ nom: g.id.split(".").at(-1), workflow: g })));
const entrees = JSON.parse(readFileSync(recolte, "utf8"));
const deja = existsSync(sortie) ? JSON.parse(readFileSync(sortie, "utf8")) : [];

const METIERS = {
  fr: ["Claire Rochat, menuisière à Lausanne", "Marc Delacroix, courtier immobilier à Lyon", "Inès Benali, cabinet de recrutement à Genève"],
  de: ["Jonas Keller, Sanitärbetrieb in Winterthur", "Petra Aebischer, Treuhandbüro in Bern", "Lukas Brandt, Fahrradladen in Freiburg im Breisgau"],
  it: ["Giulia Ferretti, studio di architettura a Lugano", "Davide Conti, agenzia di viaggi a Bologna", "Sara Bianchi, negozio di ceramiche a Bellinzona"],
  en: ["Hannah Whitfield, freelance event planner in Bristol", "Owen Price, small software studio in Dublin", "Priya Nair, physiotherapy practice in Leeds"],
};
const NOMS = { fr: "French", de: "German", it: "Italian", en: "English" };
// Un identifiant, une adresse d'application, un numéro : gardé tel quel, l'application inventée ne connaît que lui.
const GARDES = /^(propriete|etablissement|compte|proprietaire|depot|ticket|numero|page|commande|audience|litige|formulaire|equipe|site|poste|candidat|modele|document|base|table|ligne|colonne\w*|application|tunnel|champ|etape|reseau|tableau|board|espace|canal|canaux|projet|liste|blog|statut|type|format|compartiment|pieces_jointes)$/;

async function demander(systeme, demande) {
  for (let essai = 0; essai < 4; essai++) {
    const r = await fetch("https://api.deepseek.com/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${process.env.DEEPSEEK_API_KEY || "proxy-injected"}` },
      body: JSON.stringify({ model: "deepseek-flash", reasoning_effort: "low", max_tokens: 12_000, response_format: { type: "json_object" }, messages: [{ role: "system", content: systeme }, { role: "user", content: demande }] }),
      signal: AbortSignal.timeout(180_000),
    }).catch(() => null);
    if (r?.ok) {
      const d = await r.json();
      try {
        return { x: JSON.parse(d.choices[0].message.content), sortie: d.usage.completion_tokens };
      } catch {}
    } else await new Promise((f) => setTimeout(f, 2000 * (essai + 1)));
  }
  return null;
}

const SYSTEME = `You invent realistic test data for a personal assistant used by small businesses in Switzerland and Europe. Everything is fictional: people, companies, amounts. Email addresses always end in ".example". Phone numbers are fictional. Answer with one JSON object only.`;

function demandeDe(w, langue, i) {
  const g = w.workflow;
  const modele = entrees[w.nom]?.[0]?.entree ?? {};
  const lit = JSON.stringify(g.graph);
  const consignes = g.graph.flatMap((e) => [e, ...(e.steps ?? [])]).filter((e) => e.type === "mapping" && /prompt/.test(e.mapConfig ?? "")).map((e) => JSON.parse(e.mapConfig).prompt?.template).filter(Boolean);
  const brouillon = (i + langues.indexOf(langue)) % 2 === 1;
  const libres = Object.keys(g.inputSchema.properties).filter((k) => !GARDES.test(k));
  return `Today is Thursday 31 December 2026, 08:00 UTC. The user: ${METIERS[langue][i % 3]}. The user and their contacts write in ${NOMS[langue]}.
The assistant will run this fixed workflow for the user: "${g.description}"
Its input schema: ${JSON.stringify(g.inputSchema)}
An input that works technically: ${JSON.stringify(modele)}
The instructions its writing or extraction steps get: ${JSON.stringify(consignes)}

Write a ${brouillon ? "MESSY but realistic" : "clean, ordinary"} situation for it:
- "entree": the input fields you rewrite, only among ${JSON.stringify(libres)}. Keep each field's type, list format and date format exactly as in the working input (ISO instants, YYYY-MM-DD dates, one item per line...). Every date must be in the future (January 2027), or in December 2026 if the workflow looks back. A field named "sujet" is an email subject line (or the topic for a post, a page or a document). A field named "objet" is a search: 1 to 4 words that ALL appear in the subject or body of the target email. "courriel" is the address of the person the workflow writes to, and the sender of the target email when an email is read. Leave out optional fields unless they are useful. Plain text: no links, no HTML, no square brackets, single line unless the working input has several lines.
${/clone_(chercher_mails|lire_mail)/.test(lit) ? `- "mails": 3 to 4 emails in the user's mailbox: the target email the search must find${brouillon ? " (messy: typos, a long signature, a quoted older thread with older and contradictory amounts or dates, several topics)" : ""}, and 2 or 3 unrelated ones. Each: {"de": "Name <address>", "sujet": "...", "corps": "...", "heures": how many hours ago}. The target must be the most recent match.` : ""}
${/clone_voir_agenda/.test(lit) ? `- "evenements": 2 to 4 calendar events around the dates used, each {"titre","debut","fin" (ISO with +01:00),"avec":[addresses]}. ${w.nom === "fixer-rendez-vous" ? "The slot of the input must be free." : w.nom === "rappel-rendez-vous" ? "At least two on 2027-01-01 with a client's address in avec." : w.nom === "suivi-apres-rendez-vous" ? "At least two on 2026-12-31 before 08:00 UTC or 2026-12-30 with a client's address in avec." : "One must be the meeting the workflow is about."}` : ""}
- "attendu": 2 to 5 short checkable statements in English about what the final message, record or proposal must contain, given only this data (exact amounts, dates, names). Do not demand anything the data does not give.
- "a_eviter": 1 to 3 short statements in English of likely mistakes (an old amount from the quoted thread, a time that is not free...).
Answer: {"entree":{...}${/clone_(chercher_mails|lire_mail)/.test(lit) ? ',"mails":[...]' : ""}${/clone_voir_agenda/.test(lit) ? ',"evenements":[...]' : ""},"attendu":[...],"a_eviter":[...]}`;
}

const travaux = [...partages, ...seuls].flatMap((w, i) => langues.map((langue) => ({ w, i, langue }))).filter(({ w, langue }) => !deja.some((s) => s.nom === w.nom && s.langue === langue));
console.log(`${travaux.length} scénarios à écrire`);
let jetons = 0;
const faits = [...deja];
await Promise.all(
  Array.from({ length: 24 }, async () => {
    for (let t; (t = travaux.shift()); ) {
      const r = await demander(SYSTEME, demandeDe(t.w, t.langue, t.i));
      if (!r) {
        console.log(`raté : ${t.w.nom} ${t.langue}`);
        continue;
      }
      jetons += r.sortie;
      faits.push({ nom: t.w.nom, langue: t.langue, brouillon: (t.i + langues.indexOf(t.langue)) % 2 === 1, qui: METIERS[t.langue][t.i % 3], ...r.x });
      if (faits.length % 25 === 0) writeFileSync(sortie, JSON.stringify(faits, null, 1));
    }
  }),
);
faits.sort((a, b) => a.nom.localeCompare(b.nom) || a.langue.localeCompare(b.langue));
writeFileSync(sortie, JSON.stringify(faits, null, 1));
console.log(`${faits.length} scénarios, ${jetons} jetons écrits`);
