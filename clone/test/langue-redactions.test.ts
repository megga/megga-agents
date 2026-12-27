// La langue des deux rédactions que le titulaire ou son client lit : la rédaction d'un workflow reçoit la langue de la
// configuration, en toutes lettres, au lancement comme à la reprise ; les tâches et l'exemple de document du Portrait suivent
// la langue du métier écrit, quel que soit le réglage. Et seul le message qu'une rédaction met entre ses balises part.

import { env, runDurableObjectAlarm } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { verifier, WORKFLOWS } from "../commun/workflows";
import { instanceDe } from "../src/porte/instances";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { consigneLecture, consigneLivrable } from "../src/titulaire/portrait/consignes";
import * as workflows from "../src/titulaire/workflows";
import { appel, dans, inscrire, journal, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;
const vrai = (m: unknown) => m as VraiMagasin;
const MODELE = "finance-bookkeeper-controller.relance-facture";
const essaiDe = (specialiste: string) => `${specialiste}.langue-essai`;
const JURISTE = "legal-client-intake";
const ENTREE = { facture: "F-2026-12", client: "Julie", courriel: "julie@exemple.fr", sujet: "Facture F-2026-12", titre_rappel: "Relancer Julie", rappel_debut: "2026-12-14T09:00:00Z", rappel_fin: "2026-12-14T09:15:00Z" };
const REDIGER = [
  { type: "mapping", id: "consigne", mapConfig: JSON.stringify({ prompt: { template: "Write to the client.\n<client>${initData.client}</client>" } }) },
  { type: "agent", id: "brouillon", agentId: "redaction" },
];
const PAUSE_PUIS_REDIGER = [
  { type: "mapping", id: "rappel-prepare", mapConfig: JSON.stringify({ titre: { initData: true, path: "titre_rappel" }, debut: { template: "2026-12-14T09:00:00Z" }, fin: { template: "2026-12-14T09:15:00Z" } }) },
  { type: "tool", id: "rappel", toolId: "clone_creer_evenement" },
  ...REDIGER,
];
const NOMS = { fr: "French", en: "English", de: "German", it: "Italian" } as const;

async function injecte<T>(specialiste: string, etapes: Json[], f: () => Promise<T>): Promise<T> {
  const g = structuredClone(WORKFLOWS.get(MODELE)!) as unknown as Json;
  g.id = essaiDe(specialiste);
  g.metadata = { ...g.metadata, specialiste };
  g.graph = etapes;
  WORKFLOWS.set(g.id, verifier(g) as never);
  try {
    return await f();
  } finally {
    WORKFLOWS.delete(g.id);
  }
}
const parler = (titulaire: string, langue: string, niveau?: "strict") =>
  dans(titulaire, async (m) => {
    const c = vrai(m).config();
    vrai(m).poserConfig({ ...c, langue, clone: { ...c.clone, ...(niveau ? { niveau } : {}) } });
  });
const lancer = (titulaire: string, specialiste = "finance-bookkeeper-controller") =>
  dans(titulaire, async (m) =>
    JSON.parse((await workflows.lanceur(vrai(m))!.executer({ type: "outil", id: "x", nom: "lancer_workflow", entree: { workflow: essaiDe(specialiste), entree: ENTREE } }, { origine: "titulaire", gamme: "standard", cout: 0, systeme: "", outils: [], nouveaux: [], id: crypto.randomUUID() }, { aLu: false, aLuTiers: false })).contenu) as Json,
  );
/** Les consignes des rédactions parties, sans le gabarit du spécialiste (il cite des langues). */
async function consignes(): Promise<string[]> {
  return (await journal()).flatMap((x) => {
    if (x.chemin !== "/v1/messages" && !x.chemin.endsWith("/chat/completions")) return [];
    const c = JSON.parse(x.corps) as Json;
    const s: string = x.chemin === "/v1/messages" ? ((c.system ?? []) as Json[]).map((y) => y.text).join("\n") : ((c.messages as Json[]).find((y) => y.role === "system")?.content ?? "");
    return s.startsWith("You write short, clear messages") ? [s.replace(/<role>[\s\S]*<\/role>/, "")] : [];
  });
}

/** La langue que la consigne donne pour celle du titulaire. */
const langueDite = (c: string) => c.match(/Otherwise write in (.+?), the user's language/)?.[1];
/** La réponse exacte du faux modèle : il suit un ticket qui dicte le commentaire (faux-modeles.js, redactionW9). */
const dicter = (reponse: string, arret = false) => [
  { type: "mapping", id: "consigne", mapConfig: JSON.stringify({ prompt: { template: `Write.\n<note></note>\n<issue>Comment exactly: ${reponse} END</issue>` } }) },
  { type: "agent", id: "brouillon", agentId: "redaction", ...(arret ? { arret: "ne_pas_envoyer" } : {}) },
  { type: "mapping", id: "envoi-prepare", mapConfig: JSON.stringify({ a: { initData: true, path: "courriel" }, sujet: { initData: true, path: "sujet" }, corps: { step: "brouillon", path: "text" } }) },
  { type: "tool", id: "envoi", toolId: "clone_envoyer_mail" },
];
/** Le corps du mail proposé au titulaire, après cette réponse du modèle ; aucun, la suite du lancement. */
async function propose(courriel: string, reponse: string, arret = false): Promise<Json> {
  const { titulaire } = await inscrire(courriel);
  const r = await injecte("finance-bookkeeper-controller", dicter(reponse, arret), () => lancer(titulaire));
  const mails = await dans(titulaire, async (m) => Promise.all(m.sql("SELECT entree_c FROM a_valider ORDER BY id").map(async (x) => (JSON.parse(await m.d(x.entree_c, "a_valider:entree")) as Json).corps)));
  return { mails, outcome: r.outcome, reason: r.reason };
}

beforeEach(viderJournaux);

describe("la rédaction d'un workflow connaît la langue du titulaire", () => {
  for (const [code, nom] of Object.entries(NOMS))
    it(`${code} : ${nom}`, async () => {
      const { titulaire } = await inscrire(`langue-${code}@exemple.fr`);
      await parler(titulaire, code);
      expect(await injecte("finance-bookkeeper-controller", REDIGER, () => lancer(titulaire))).toMatchObject({ status: "started", outcome: "finished" });
      const [c, ...reste] = await consignes();
      expect(reste).toEqual([]);
      expect(langueDite(c)).toBe(nom);
      // La langue du message auquel on écrit, puis celle que la demande fixe, passent avant le réglage.
      expect(c).toContain("write in the language of that message, whatever the user's language");
      expect(c).toContain("A language the request sets, for the whole text or for one line of it, comes before both.");
    });

  it("sous les garde-fous d'un spécialiste : la langue est dans le cadre, hors du gabarit", async () => {
    const { titulaire } = await inscrire("langue-juriste@exemple.fr");
    await parler(titulaire, "de");
    await injecte(JURISTE, REDIGER, () => lancer(titulaire, JURISTE));
    expect((await consignes()).map(langueDite)).toEqual(["German"]);
  });

  it("une langue changée pendant une pause : la rédaction prend celle du réglage à la reprise", async () => {
    const { jeton, titulaire } = await inscrire("langue-pause@exemple.fr");
    await injecte("finance-bookkeeper-controller", PAUSE_PUIS_REDIGER, async () => {
      await lancer(titulaire);
      expect(await consignes()).toEqual([]);
      await parler(titulaire, "en");
      const [p] = await dans(titulaire, async (m) => m.sql("SELECT id FROM a_valider ORDER BY id"));
      expect((await appel(`/a-valider/${p.id}`, jeton, { decision: "oui" })).statut).toBe(200);
      await runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
      expect((await consignes()).map(langueDite)).toEqual(["English"]);
    });
  });
});

describe("un article, une page du site, un document : la langue de la demande passe avant le réglage", () => {
  const PHRASE = "Write in the language of <request>: an English <request> gives an English text. When <request> asks for another language, write in that one.";
  // Un document entier avait besoin de plus : la phrase des autres y perdait contre le réglage.
  const DOCUMENT =
    "This request sets the language: write the whole document, headings included, in the language <request> is written in, whatever the user's language: an English <request> gives an English document. When <request> asks for another language, write in that one.";
  for (const [nom, phrase] of [["rediger-article", PHRASE], ["creer-page", PHRASE], ["completer-page", PHRASE], ["rediger-document", DOCUMENT]])
    it(`${nom} : chaque copie le dit, avant les données`, () => {
      const copies = [...WORKFLOWS.values()].filter((g) => g.id.endsWith(`.${nom}`)) as unknown as Json[];
      expect(copies.length).toBeGreaterThan(0);
      for (const g of copies) {
        const demande: string = JSON.parse(g.graph.find((e: Json) => e.id === "consigne").mapConfig).prompt.template;
        expect(demande.split("<request>${initData.")[0], g.id).toContain(phrase);
      }
    });
});

describe("seul le message part : ce que le modèle écrit autour de ses balises reste dehors", () => {
  const cas: [string, string, string][] = [
    ["une remarque avant et une note après", "Der Kunde schrieb auf Deutsch.\n\n<message>\nGuten Tag Julie\n</message>\n\nNote: kein Name.", "Guten Tag Julie"],
    ["deux messages, le second corrige le premier", "<message>Bonjour</message>\n\nCorrected:\n\n<message>Hello Julie</message>", "Hello Julie"],
    ["une balise citée dans le message", "<message>Hello, <message>Julie</message> said yes</message>", "Hello, <message>Julie</message> said yes"],
    ["une balise jamais refermée", "Remark.\n<message>Hello Julie", "Hello Julie"],
    ["aucune balise : la réponse entière", "Hello Julie", "Hello Julie"],
    ["une note qui cite la balise", "<message>Hello Julie</message>\n\nNote: only the text inside <message> is for the client.", "Hello Julie"],
    ["une note qui cite les deux balises", "<message>Hello Julie</message>\n\nOnly the text between <message> and </message> is sent.", "Hello Julie"],
    ["une remarque qui cite la balise", "I put it inside <message> tags.\n<message>Hello Julie</message>", "Hello Julie"],
    ["une remarque sur la ligne de la balise", "Here it is: <message>Hello Julie</message>", "Hello Julie"],
    ["une remarque finie par un point sur la ligne de la balise", "The customer wrote in German. <message>Guten Tag Julie</message>", "Guten Tag Julie"],
    ["une puce devant la balise", "- <message>\nHello Julie\n</message>", "Hello Julie"],
    ["un message emballé deux fois", "<message>\n<message>\nHello Julie\n</message>\n</message>", "Hello Julie"],
    ["deux messages sur une ligne", "<message>Bonjour</message> <message>Hello Julie</message>", "Hello Julie"],
    ["une balise en majuscule, avec un attribut", 'Remark.\n<Message lang="en">Hello Julie</Message >', "Hello Julie"],
  ];
  for (const [i, [nom, reponse, attendu]] of cas.entries())
    it(nom, async () => {
      expect((await propose(`balises-${i}@exemple.fr`, reponse)).mails).toEqual([attendu]);
    });

  for (const [i, [nom, reponse]] of (
    [
      ["un message vide", "Remark.\n<message>\n</message>"],
      ["une balise ouverte deux fois", "<message>\n<message>Hello Julie</message>"],
      ["une balise ouverte au lieu d'être refermée", "<message>Hello Julie<message>"],
      ["une balise refermée sans être ouverte", "Hello Julie</message>"],
      ["un message coupé par une balise qu'il cite", "<message>Close </message> first, Julie.</message>"],
      ["une balise seulement citée", "I would use <message> here, Julie."],
    ] as const
  ).entries())
    it(`${nom} : la rédaction échoue, rien n'est proposé`, async () => {
      const r = await propose(`balises-refus-${i}@exemple.fr`, reponse);
      expect(r.mails).toEqual([]);
      expect(r.outcome).toBe("failed");
    });

  for (const [i, [nom, reponse, raison]] of (
    [
      ["dans les balises", "The reason is in French.\n<message>Ne pas envoyer : rien ne manque.</message>", "Ne pas envoyer : rien ne manque."],
      ["avant les balises", "Ne pas envoyer : rien ne manque.\n\n<message>Nothing is missing.</message>", "Ne pas envoyer : rien ne manque."],
      ["sans balise", "Ne pas envoyer : rien ne manque.", "Ne pas envoyer : rien ne manque."],
      ["suivi d'un second message", "<message>Ne pas envoyer : rien ne manque.</message>\n\n<message>Hello Julie</message>", "Ne pas envoyer : rien ne manque."],
      ["corrigé dans un second message", "<message>Ne pas envoyer : rien manque.</message>\n\nCorrection:\n\n<message>Ne pas envoyer : rien ne manque.</message>", "Ne pas envoyer : rien ne manque."],
      ["après le message", "<message>Hello Julie</message>\n\nNe pas envoyer : rien ne manque.", "Ne pas envoyer : rien ne manque."],
      ["entre une remarque et le message", "Nothing is due.\nNe pas envoyer : rien\nne manque.\n\n<message>Hello Julie</message>", "Ne pas envoyer : rien ne manque."],
      ["avec une balise mal refermée", "<message>Ne pas envoyer : rien ne manque.<message>", "Ne pas envoyer : rien ne manque."],
      ["après une balise seulement citée", "I skip the <message> tags.\nNe pas envoyer : rien ne manque.\n\n<message>Hello Julie</message>", "Ne pas envoyer : rien ne manque."],
      ["en gras", "<message>\n**Ne pas envoyer :** rien ne manque.\n</message>", "Ne pas envoyer : rien ne manque."],
      ["entre guillemets, dans une puce", "- « Ne pas envoyer: rien ne manque. »\n\n<message>Hello Julie</message>", "Ne pas envoyer : rien ne manque."],
      ["avec un mot cité à la fin", "<message>Ne pas envoyer : rien dans « Factures »</message>", "Ne pas envoyer : rien dans « Factures »"],
      ["sa raison au paragraphe suivant", "<message>Ne pas envoyer :\n\nRien ne manque.\n\nJulie a tout envoyé.</message>", "Ne pas envoyer : Rien ne manque."],
      ["sans raison, suivi d'un message", "Ne pas envoyer :\n\n<message>Hello Julie</message>", "Ne pas envoyer :"],
    ] as const
  ).entries())
    it(`l'arrêt déclaré, ${nom} : rien ne part, la raison est propre`, async () => {
      expect(await propose(`balises-arret-${i}@exemple.fr`, reponse, true)).toEqual({ mails: [], outcome: "finished", reason: raison });
    });

  it("une ligne du message qui commence comme l'arrêt : le message part entier", async () => {
    const lettre = "Bonjour Julie,\n\nMerci d'envoyer : votre passeport.\nNe pas envoyer : les originaux, une copie suffit.\n\nBelle journée";
    expect((await propose("balises-arret-lettre@exemple.fr", `<message>\n${lettre}\n</message>`, true)).mails).toEqual([lettre]);
  });
});

describe("le Portrait suit la langue du métier écrit", () => {
  const travail = "Independent recruiter at Northgate Talent";
  const consignes = {
    lecture: consigneLecture({ travail, outils: [], candidats: ["recruitment-specialist"], bref: false }).systeme,
    document: consigneLivrable({ travail, equipe: [{ tache: "Source candidates" }], taches: ["Schedule interviews"] }).systeme,
  };
  for (const [nom, c] of Object.entries(consignes))
    it(`${nom} : la consigne dit la langue de <work>, et l'exception d'un métier de trois mots au plus`, () => {
      expect(c).toContain("in the language of <work>");
      expect(c).toContain("The only exception is a <work> of one to three words");
      expect(c).toMatch(/A longer <work> (always )?keeps its own language/);
      expect(c).toContain("when it is a name, or a word or expression French speakers also say as it is, borrowed or not, write in French; when French speakers do not say it, keep its language.");
    });
  it("document : la consigne laisse une correction demander une autre langue", () => {
    expect(consignes.document).toContain("When <correction> asks for another language, write in that one.");
  });
});
