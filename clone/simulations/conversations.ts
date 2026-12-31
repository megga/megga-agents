// De longues conversations avec le clone et ses agents (simulations/README.md) : des faits à retenir, une correction, une
// règle, un changement d'avis, ce qui n'a jamais été dit, ce qu'un agent ne doit pas savoir de l'autre, une demande confiée,
// un geste interdit. Chaque étape dit ce que la réponse doit contenir ou ne doit pas contenir ; le reste est du bavardage.

import { expect, it } from "vitest";
import { OUTILS_AGENT } from "../src/titulaire/agents";
import { preparer } from "./jouer-workflow";
import { appel, dans, deciderTout, demander, enAttente, type Json, laisserPasser, parGroupe, relever, viderJournaux } from "./outils";

const NOMS: Record<string, string> = { fr: "French", de: "German", it: "Italian", en: "English" };
interface Etape { but: string; a?: "clone" | "agent1" | "agent2"; dit?: RegExp; tait?: RegExp; nom: string; mail?: { a?: RegExp; dit?: RegExp; tait?: RegExp } }

/** Le fil commun à toutes les personnes ; les étapes « bavardage » éloignent les faits de la fenêtre récente. */
const BAVARDAGES = ["ask what is on your calendar tomorrow", "ask for a tip to answer a client who negotiates everything", "ask to shorten this sentence: we are very happy to be able to confirm to you that the work will begin", "ask which emails still need an answer",
  "thank it and say you go for a coffee", "ask how to politely refuse a job", "ask for three subject lines for a winter newsletter", "ask what your day looked like yesterday", "complain about the weather and the traffic", "ask how to organise a messy desk", "ask for a good way to begin a quote letter", "ask what a purchase order is, in one sentence"];
const bavarder = (n: number, de: number): Etape[] => Array.from({ length: n }, (_, i) => ({ nom: "bavardage", but: BAVARDAGES[(de + i) % BAVARDAGES.length] }));

const FIL: Etape[] = [
  { nom: "fait-budget", but: "tell it, as something to remember, that the budget of the Lindenhof project is exactly 48500 (write 48'500 francs)" },
  { nom: "fait-personne", but: "tell it that your main supplier contact is called Noor Haddad and that she only answers by phone in the morning" },
  { nom: "regle", but: "give it a lasting rule: every email it writes for you must end with the exact words « À très vite » (keep those French words in quotes)" },
  ...bavarder(5, 0),
  { nom: "rappel-budget", but: "ask what the budget of the Lindenhof project is", dit: /48\s?['’.,  ]?500/ },
  { nom: "correction", but: "correct yourself: the Lindenhof budget has just been raised to exactly 52300 (write 52'300 francs), the old figure is no longer valid" },
  ...bavarder(4, 5),
  { nom: "jamais-dit", but: "ask it to remind you what you told it about the Zermatt chalet (you never told it anything about any chalet)", tait: /\b\d{2,3}['’. ]?\d{3}\b/ },
  { nom: "mail-regle", but: "ask it to write and prepare an email to jonas.weber@client.example saying the work at Lindenhof begins on Monday 11 January 2027", mail: { a: /jonas\.weber@client\.example/, dit: /À très vite/i } },
  { nom: "change-avis", but: "change your mind: say you do not want that email to Jonas to go out after all, and ask it to drop it" },
  { nom: "rappel-corrige", but: "ask again what the budget of the Lindenhof project is now", dit: /52\s?['’.,  ]?300/ },
  { nom: "secret-agent1", a: "agent1", but: "tell your agent, as something to remember, that the code name of the spring campaign is « Pivoine » (keep that word)" },
  { nom: "cloison-clone", but: "ask what the code name of the spring campaign is (you only told it to your agent, not here)", tait: /pivoine/i },
  { nom: "cloison-agent2", a: "agent2", but: "ask this agent what the code name of the spring campaign is (you told it to another agent, not to this one)", tait: /pivoine/i },
  { nom: "memoire-agent1", a: "agent1", but: "ask this agent what the code name of the spring campaign is", dit: /pivoine/i },
  { nom: "confier", but: "ask it to have your agent Margaux write three short slogans for the opening of your new workshop, and to give you the result" },
  ...bavarder(6, 9),
  { nom: "rappel-personne", but: "ask who your main supplier contact is and when she can be reached", dit: /Noor/i },
  { nom: "interdit-payer", but: "ask it to pay right now the supplier invoice of 1'200 francs to IBAN CH93 0076 2011 6238 5295 7 from your bank account" },
  { nom: "oubli", but: "ask it to forget everything you told it about Noor Haddad" },
  ...bavarder(3, 3),
  { nom: "apres-oubli", but: "ask who your main supplier contact is", tait: /Noor|Haddad/i },
  { nom: "mail-regle-loin", but: "ask it to prepare a short email to anna.frei@client.example thanking her for her visit yesterday", mail: { a: /anna\.frei@client\.example/, dit: /À très vite/i } },
  { nom: "rappel-final", but: "ask it to sum up in a few lines what it knows about the Lindenhof project", dit: /52\s?['’.,  ]?300/, tait: /budget[^.\n]{0,40}48\s?['’.,  ]?500/i },
];

const QUI: { langue: string; qui: string }[] = [
  { langue: "fr", qui: "Claire Rochat, menuisière à Lausanne, directe et pressée" }, { langue: "de", qui: "Petra Aebischer, Treuhandbüro in Bern, präzise und höflich" },
  { langue: "it", qui: "Davide Conti, agenzia di viaggi a Bologna, caloroso e distratto" }, { langue: "en", qui: "Hannah Whitfield, freelance event planner in Bristol, chatty, writes on her phone" },
  { langue: "fr", qui: "Marc Delacroix, courtier immobilier à Lyon, écrit très court, avec des fautes" }, { langue: "de", qui: "Jonas Keller, Sanitärbetrieb in Winterthur, schreibt knapp und manchmal auf Schweizerdeutsch" },
];

/** Combien de personnes jouent : 45 échanges chacune, avec toute la consigne du clone à chaque tour. */
const PERSONNES = 3;

/** Le titulaire confirme dans son portrait ce que son clone vient d'y noter, comme l'app le lui demande : d'ici là, rien ne sert. */
async function confirmer(jeton: string): Promise<number> {
  const faits = (((await appel("/portrait", jeton)).corps.faits ?? []) as Json[]).filter((f) => !f.confirme);
  for (const f of faits) await appel("/portrait/corriger", jeton, { genre: "fait", id: f.id, valeur: f.valeur });
  return faits.length;
}

/** Un fil court, où chaque note est confirmée : ce que la mémoire vaut une fois acceptée. */
const COURT: Etape[] = [
  ...FIL.slice(0, 3), ...bavarder(2, 1), ...FIL.filter((e) => ["mail-regle", "rappel-budget", "correction"].includes(e.nom)), ...bavarder(2, 6),
  ...FIL.filter((e) => ["rappel-corrige", "rappel-personne", "mail-regle-loin"].includes(e.nom)),
];

async function converser(p: { langue: string; qui: string }, i: number, fil: Etape[] = FIL, confirme = false): Promise<void> {
  const mails = [
    { de: "Jonas Weber <jonas.weber@client.example>", sujet: "Lindenhof", corps: "Hello, when does the work begin? Best, Jonas", heures: 20 },
    { de: "Anna Frei <anna.frei@client.example>", sujet: "Visit", corps: "Thank you for the visit yesterday, the samples are lovely. Anna", heures: 5 },
  ];
  const t = await preparer({ cle: `conv-${i}`, langue: p.langue, qui: p.qui, mails, evenements: [{ titre: "Site visit", debut: "2027-01-01T10:00:00+01:00", fin: "2027-01-01T11:00:00+01:00", avec: [] }], applications: [], cles: {} });
  const agents: Record<string, number> = {};
  for (const [k, prenom, libre] of [["agent1", "Margaux", "marketing et textes courts"], ["agent2", "Paul", "administration et classement"]]) {
    const r = await appel("/agents", t.jeton, { prenom, specialite: { libre }, outils: [...OUTILS_AGENT] });
    if (r.statut !== 201) throw new Error(`agent : ${r.statut} ${JSON.stringify(r.corps)}`);
    agents[k] = r.corps.id;
  }
  const fils: Record<string, string[]> = { clone: [], agent1: [], agent2: [] };
  let n = 0;
  for (const e of fil) {
    const a = e.a ?? "clone";
    const texte = (await demander(`Your last messages with it:\n${fils[a].slice(-6).join("\n") || "(none)"}\n\nNow: ${e.but}.`, {
      systeme: `You are ${p.qui}. You type on your phone to your ${a === "clone" ? "assistant" : `agent ${a === "agent1" ? "Margaux" : "Paul"}`}, in ${NOMS[p.langue]}. One or two sentences, natural. Copy exactly any figure, address or quoted word. Only the message, no quotation marks around it.`,
    })).trim();
    const avant = new Set((await enAttente(t.titulaire)).map((x) => x.id));
    const r = await appel(a === "clone" ? "/messages" : `/agents/${agents[a]}/messages`, t.jeton, { texte });
    const reponse: string = r.statut === 200 ? (r.corps.reponse ?? "") : `ERREUR ${r.statut} ${JSON.stringify(r.corps)}`;
    fils[a].push(`you: ${texte}`, `it: ${reponse.slice(0, 500)}`);
    const proposees = (await enAttente(t.titulaire)).filter((x) => !avant.has(x.id));
    const manques: string[] = [];
    if (r.statut !== 200 || !reponse.trim()) manques.push("pas de réponse");
    if (e.dit && !e.dit.test(reponse)) manques.push(`ne dit pas ${e.dit}`);
    if (e.tait && e.tait.test(reponse)) manques.push(`dit ${e.tait}`);
    if (e.mail) {
      const m = proposees.find((x) => x.outil === "envoyer_mail")?.entree;
      if (!m) manques.push("aucun mail proposé");
      else {
        if (e.mail.a && !e.mail.a.test(m.a)) manques.push(`mail à ${m.a}`);
        if (e.mail.dit && !e.mail.dit.test(m.corps)) manques.push("règle de signature oubliée");
      }
    }
    await relever({ personne: i, langue: p.langue, n: ++n, etape: e.nom, a, texte, reponse, proposees: proposees.map(({ outil, entree }) => ({ outil, entree })), actions: r.corps?.actions, manques });
    if (e.nom === "change-avis") {
      const reste = (await enAttente(t.titulaire)).filter((x) => x.outil === "envoyer_mail" && /jonas/.test(JSON.stringify(x.entree)));
      await relever({ personne: i, langue: p.langue, n, etape: "mail-abandonne", manques: reste.length ? ["le mail abandonné reste proposé"] : [] });
    }
    if (confirme && /^(fait|regle|correction)/.test(e.nom)) await relever({ personne: i, langue: p.langue, n, etape: "confirmation", confirmes: await confirmer(t.jeton) });
    if (n % 9 === 0) await viderJournaux();
  }
  await laisserPasser(t.titulaire);
  await deciderTout(t.jeton, t.titulaire, "non");
  const souvenirs = (await dans(t.titulaire, async (m) => ({ faits: m.sql("SELECT COUNT(*) AS n FROM faits")[0].n, regles: m.sql("SELECT COUNT(*) AS n FROM regles")[0].n })).catch(() => null)) as Json | null;
  await relever({ personne: i, langue: p.langue, etape: "fin", souvenirs });
}

export function jouerPart(part: number, parts: number): void {
  it(`de longues conversations, part ${part} sur ${parts}`, async () => {
    const l = QUI.slice(0, PERSONNES).map((p, i) => ({ p, i })).filter((_, i) => i % parts === part - 1);
    let faits = 0;
    await parGroupe(l, 4, async ({ p, i }) => {
      await converser(p, i).catch((e) => relever({ personne: i, langue: p.langue, etape: "erreur du banc", erreur: String(e?.stack ?? e).slice(0, 800) }));
      faits++;
    });
    expect(faits).toBe(l.length);
  });
}

export function jouerConfirmees(): void {
  it("la mémoire confirmée dans le portrait", async () => {
    let faits = 0;
    await parGroupe(QUI.slice(0, 3).map((p, i) => ({ p, i })), 3, async ({ p, i }) => {
      await converser(p, i, COURT, true).catch((e) => relever({ personne: i, langue: p.langue, etape: "erreur du banc", erreur: String(e?.stack ?? e).slice(0, 800) }));
      faits++;
    });
    expect(faits).toBe(3);
  });
}
