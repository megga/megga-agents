// La rédaction d'un workflow écrit comme le titulaire (docs/clone-agent/31-clone-et-workflows.md, lot 1) : un mail à quelqu'un
// d'autre reçoit ses traits de style et ses préférences, sans aucun nom ; le reste ne reçoit rien du portrait.

import { beforeEach, describe, expect, it } from "vitest";
import { ecritAQuelquUn, toutesLesEtapes, verifier, WORKFLOWS } from "../commun/workflows";
import { lireConfig } from "../commun/config";
import { PRENOMS, PRENOMS_ET_MOTS } from "../commun/prenoms";
import { nouvelleTable, pseudonymiser, VALEURS_FIXES } from "../passerelle/src/pseudonymes";
import { ADJECTIFS, BONJOURS, CLOTURES, DESTINATAIRES } from "../src/titulaire/formules";
import { styleSeul } from "../src/titulaire/lectures";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import * as workflows from "../src/titulaire/workflows";
import { dans, inscrire, journal, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;
const vrai = (m: unknown) => m as VraiMagasin;
const MODELE = "finance-bookkeeper-controller.relance-facture";
const ESSAI = "finance-bookkeeper-controller.style-essai";
const ENTREE = { facture: "F-2026-12", client: "Julie", courriel: "julie@exemple.fr", sujet: "Facture F-2026-12", titre_rappel: "Relancer Julie", rappel_debut: "2026-12-14T09:00:00Z", rappel_fin: "2026-12-14T09:15:00Z" };
const REDACTION = { type: "agent", id: "brouillon", agentId: "redaction" };
/** La même rédaction, dans une branche. */
const EN_BRANCHE = { type: "conditional", id: "si", steps: [REDACTION], predicates: [{ op: "exists", value: { path: "inputData.prompt" } }] };
/** Une rédaction, puis le mail qui la porte : au client, ou au titulaire lui-même. */
const graphe = (a: Json, redaction: Json) => [
  { type: "mapping", id: "consigne", mapConfig: JSON.stringify({ prompt: { template: "Write to the client.\n<client>${initData.client}</client>" } }) },
  redaction,
  { type: "mapping", id: "mail", mapConfig: JSON.stringify({ a, objet: { initData: true, path: "sujet" }, corps: { step: "brouillon", path: "text" } }) },
  { type: "tool", id: "envoi", toolId: "clone_envoyer_mail" },
];
/** La même rédaction et son mail, pour chaque élément d'une liste : l'adresse vient de l'élément. */
const EN_BOUCLE = {
  inputSchema: {
    type: "object",
    properties: { clients: { type: "array", maxItems: 2, items: { type: "object", properties: { nom: { type: "string", maxLength: 40 }, courriel: { type: "string", format: "email" } }, required: ["nom", "courriel"] } } },
    required: ["clients"],
  },
  graph: [{
    type: "foreach", id: "chaque", max: 2, items: { initData: true, path: "clients" },
    steps: [
      { type: "mapping", id: "consigne", mapConfig: JSON.stringify({ prompt: { template: "Write to the client.\n<client>${element.nom}</client>" } }) },
      REDACTION,
      { type: "mapping", id: "mail", mapConfig: JSON.stringify({ a: { element: true, path: "courriel" }, objet: { const: "Rappel" }, corps: { step: "brouillon", path: "text" } }) },
      { type: "tool", id: "envoi", toolId: "clone_envoyer_mail" },
    ],
  }],
};
const AU_CLIENT = { initData: true, path: "courriel" };
const A_SOI = { titulaire: "courriel" };

async function rediger(titulaire: string, a: Json = AU_CLIENT, redaction: Json = REDACTION, autre: Json = {}, entree: Json = ENTREE): Promise<Json> {
  const g = structuredClone(WORKFLOWS.get(MODELE)!) as unknown as Json;
  Object.assign(g, { id: ESSAI, graph: graphe(a, redaction), ...autre });
  WORKFLOWS.set(ESSAI, verifier(g) as never);
  try {
    return await dans(titulaire, async (m) =>
      JSON.parse((await workflows.lanceur(vrai(m))!.executer({ type: "outil", id: "x", nom: "lancer_workflow", entree: { workflow: ESSAI, entree } }, { origine: "titulaire", gamme: "standard", cout: 0, systeme: "", outils: [], nouveaux: [], id: crypto.randomUUID() }, { aLu: false, aLuTiers: false })).contenu) as Json,
    );
  } finally {
    WORKFLOWS.delete(ESSAI);
  }
}

/** Le portrait d'essai : deux registres, une préférence, une règle dure, une préférence éteinte, et un fait confirmé. */
const apprendre = (titulaire: string) =>
  dans(titulaire, async (brut) => {
    const m = vrai(brut);
    const style = async (contexte: string, d: string) =>
      m.sql("INSERT INTO styles (contexte, description_c, maj_le, source) VALUES (?, ?, 1, 'gmail_envoyes')", contexte, await m.c(d, "styles:description"));
    await style("mail:fr:pro", "ouverture: Bonjour Madame, cloture: Cordialement, Camille, 079 123 45 67, longueur: courte");
    await style("mail:fr:proche", "ouverture: Salut Marc, ton: direct");
    await style("mail:de:pro", "ouverture: Guten Tag, cloture: Freundliche Grüsse");
    await style("mail:fr:ami", "ouverture: Coucou Léa");
    const regle = async (texte: string, active: number, dure: number, registre: string | null) =>
      m.sql("INSERT INTO regles (texte_c, active, dure, registre, cree_le) VALUES (?, ?, ?, ?, 1)", await m.c(texte, "regles:texte"), active, dure, registre);
    await regle("Jamais de point d'exclamation", 1, 0, "pro");
    await regle("Ne jamais payer sans moi", 1, 1, null);
    await regle("Préférence retirée", 0, 0, null);
    await regle("Avec Julie Martin, reste froid", 1, 0, null);
    await regle("Ma femme est enceinte de trois mois", 1, 0, null); // classe A : jamais dans une rédaction
    m.sql(
      "INSERT INTO faits (attribut_c, valeur_c, source, certitude, confirme, sensible, vu, cree_le) VALUES (?, ?, 'accueil', 1, 1, 0, 1, 1)",
      await m.c("adresse", "faits:attribut"), await m.c("12 rue des Essais", "faits:valeur"),
    );
  });

/** Le système de la rédaction partie chez le modèle : sa consigne fixe, puis sa partie variable. */
async function systeme(): Promise<string[]> {
  for (const x of await journal()) {
    if (x.chemin !== "/v1/messages" && !x.chemin.endsWith("/chat/completions")) continue;
    const c = JSON.parse(x.corps) as Json;
    const s: string[] = x.chemin === "/v1/messages" ? ((c.system ?? []) as Json[]).map((y) => y.text) : [(c.messages as Json[]).find((y) => y.role === "system")?.content ?? ""];
    if (s[0]?.startsWith("You write short, clear messages")) return s;
  }
  throw new Error("aucune rédaction partie");
}

beforeEach(viderJournaux);

describe("la voix du clone dans un workflow", () => {
  it("la rédaction reçoit le style et les préférences ; ni règle dure, ni préférence éteinte, ni fait, ni ligne sensible", async () => {
    const { titulaire } = await inscrire("style-workflow@exemple.fr");
    await apprendre(titulaire);
    expect((await rediger(titulaire)).status).not.toBe("failed");
    const lu = (await systeme()).join("\n");
    for (const t of [
      "How the user writes",
      "The request comes first",
      "- mail:fr:pro: ouverture: Bonjour Madame, cloture: Cordialement, longueur: courte\n",
      "- mail:fr:proche: ouverture: Salut, ton: direct\n",
      "- mail:fr:ami: ouverture: Coucou\n",
      "- mail:de:pro: ouverture: Guten Tag, cloture: Freundliche Grüsse\n",
      "said by them (mail:pro): Jamais de point d'exclamation",
    ]) expect(lu, t).toContain(t);
    for (const t of ["Ne jamais payer", "Préférence retirée", "enceinte", "rue des Essais"]) expect(lu, t).not.toContain(t);
    // Aucun nom, aucun téléphone, même sous un jeton que le retour rendrait en clair.
    const styles = lu.slice(lu.indexOf("How the user writes"));
    for (const t of ["Marc", "Camille", "Léa", "Julie", "079", "[P", "[T"]) expect(styles, t).not.toContain(t);
  });

  it("dans une branche aussi, la rédaction d'un mail à quelqu'un d'autre reçoit le style", async () => {
    const { titulaire } = await inscrire("branche-workflow@exemple.fr");
    await apprendre(titulaire);
    expect((await rediger(titulaire, AU_CLIENT, EN_BRANCHE)).status).not.toBe("failed");
    expect((await systeme()).join("\n")).toContain("- mail:fr:pro: ouverture: Bonjour Madame, cloture: Cordialement, longueur: courte\n");
    await viderJournaux();
    expect((await rediger(titulaire, A_SOI, EN_BRANCHE)).status).not.toBe("failed");
    expect((await systeme()).join("\n")).not.toContain("How the user writes");
  });

  it("dans une boucle aussi, quand l'adresse vient de l'élément", async () => {
    const { titulaire } = await inscrire("boucle-workflow@exemple.fr");
    await apprendre(titulaire);
    expect((await rediger(titulaire, AU_CLIENT, REDACTION, EN_BOUCLE, { clients: [{ nom: "Julie", courriel: "julie@exemple.fr" }] })).status).not.toBe("failed");
    expect((await systeme()).join("\n")).toContain("- mail:fr:pro: ouverture: Bonjour Madame, cloture: Cordialement, longueur: courte\n");
  });

  it("un texte que le titulaire reçoit lui-même s'écrit sans son style", async () => {
    const { titulaire } = await inscrire("rapport-workflow@exemple.fr");
    await apprendre(titulaire);
    expect((await rediger(titulaire, A_SOI)).status).not.toBe("failed");
    expect((await systeme()).join("\n")).not.toContain("How the user writes");
  });

  it("un style illisible ne perd pas le message : il s'écrit sans lui, et c'est compté", async () => {
    const { titulaire } = await inscrire("style-illisible@exemple.fr");
    await apprendre(titulaire);
    await dans(titulaire, async (m) => vrai(m).sql("UPDATE styles SET description_c = 'illisible'"));
    expect((await rediger(titulaire)).status).not.toBe("failed");
    expect((await systeme()).join("\n")).not.toContain("How the user writes");
    expect(await dans(titulaire, async (m) => vrai(m).sql<{ valeur: number }>("SELECT valeur FROM compteurs WHERE nom = 'workflows_style_illisible'")[0]?.valeur)).toBe(1);
  });

  it("chez un titulaire en niveau strict, le style reste sur les modèles maison avec le reste", async () => {
    const { titulaire } = await inscrire("strict-workflow@exemple.fr");
    await apprendre(titulaire);
    await dans(titulaire, async (m) => {
      const c = vrai(m).config();
      vrai(m).poserConfig(lireConfig({ ...c, clone: { ...c.clone, niveau: "strict" } }));
    });
    await viderJournaux();
    await rediger(titulaire);
    expect((await systeme()).join("\n")).toContain("How the user writes");
    expect((await journal()).filter((x) => x.chemin === "/v1/messages")).toEqual([]);
  });

  it("dans le catalogue, seuls les mails à quelqu'un d'autre prennent le style", () => {
    const ecrivent = [...WORKFLOWS].flatMap(([id, g]) =>
      toutesLesEtapes(g).some((e) => e.type === "agent" && e.agentId === "redaction" && ecritAQuelquUn(g, e.id)) ? [id.split(".").at(-1)] : [],
    );
    expect([...new Set(ecrivent)].sort()).toEqual([
      "accueil-salarie", "compte-rendu", "fixer-rendez-vous", "pieces-manquantes", "rappel-rendez-vous", "relance-facture", "relancer-candidat",
      "relancer-impaye", "relancer-prospect", "repondre-prospect", "retour-commande", "suivi-apres-rendez-vous",
    ]);
    const accueil = [...WORKFLOWS.values()].find((g) => g.id.endsWith(".accueil-salarie"))!;
    expect([ecritAQuelquUn(accueil, "bienvenue"), ecritAQuelquUn(accueil, "taches")]).toEqual([true, false]);
  });

  it("la consigne fixe reste la même avec ou sans style ; sans style appris, rien ne s'ajoute", async () => {
    const { titulaire } = await inscrire("sans-style-workflow@exemple.fr");
    await rediger(titulaire);
    const sans = await systeme();
    expect(sans.join("\n")).not.toContain("How the user writes");
    await apprendre(titulaire);
    await viderJournaux();
    await rediger(titulaire);
    const avec = await systeme();
    expect(avec.join("\n").startsWith(sans[0])).toBe(true);
    expect(avec.join("\n").length).toBeGreaterThan(sans.join("\n").length);
  });
});

describe("le style qui part chez quelqu'un d'autre", () => {
  /** Ce que styleSeul rend de chaque description, dans l'ordre, puis de chaque préférence ; « » pour ce qui est retiré. */
  async function rendu(adresse: string, descriptions: string[], preferences: string[] = []): Promise<string[]> {
    const { titulaire } = await inscrire(adresse);
    return dans(titulaire, async (brut) => {
      const m = vrai(brut);
      const lire = async (): Promise<string> => (await styleSeul(m)).join("\n");
      const lus: string[] = [];
      for (const d of descriptions) {
        m.sql("INSERT INTO styles (contexte, description_c, maj_le, source) VALUES ('x', ?, 1, 'gmail_envoyes')", await m.c(d, "styles:description"));
        lus.push((await lire()).replace(/^x: /, ""));
        m.sql("DELETE FROM styles");
      }
      for (const t of preferences) {
        m.sql("INSERT INTO regles (texte_c, active, dure, cree_le) VALUES (?, 1, 0, 1)", await m.c(t, "regles:texte"));
        lus.push((await lire()).replace(/^said by them: /, ""));
        m.sql("DELETE FROM regles");
      }
      return lus;
    });
  }

  it("une clôture s'arrête à la signature : prénom à accent, prénom qui est aussi un mot, nom de famille, minuscules, société, numéro", async () => {
    const signatures = ["Zoé", "Jérôme", "Jürg", "ZOÉ", "Claire", "Pierre", "Ladina", "Rochat", "DUPONT", "Loulou", "marc", "zoé", "mimi", "C. Favre", "Garage du Lac", "int. 4521", "079,123,45,67", "Best"];
    const cas = [...signatures.map((x) => `cloture: Bises, ${x}`), "cloture: Bises Zoé", "cloture: Bises Rochat", "cloture: Bises Best", "cloture: Bises / Zoé", "cloture: Bises - Rochat", "cloture: Bises, Bien à vous"];
    expect(await rendu("signatures@exemple.fr", cas)).toEqual(cas.map(() => "cloture: Bises"));
    expect(await rendu("signature-seule@exemple.fr", ["cloture: Zoé", "cloture: Rochat", "cloture: mimi, bises"])).toEqual(["", "", ""]);
  });

  it("une ouverture s'arrête devant le nom, quelle que soit sa casse", async () => {
    expect(await rendu("ouvertures@exemple.fr", [
      "ouverture: Salut Zoé", "ouverture: salut zoé", "ouverture: Salut, Zoé", "ouverture: Bonjour DUPONT", "ouverture: Bonjour Rochat", "ouverture: Coucou ma chère Zoé",
      "ouverture: Bonjour Madame Rochat", "ouverture: Bonjour Madame Signore", "ouverture: Signora ROSSI", "ouverture: Hallo Beat", "ouverture: Lieber Jürg", "ouverture: Bonjour Sali", "ouverture: Salut Caro", "ouverture: salut caro", "ouverture: Caro", "ouverture: Zoé",
    ])).toEqual([
      "ouverture: Salut", "ouverture: salut", "ouverture: Salut", "ouverture: Bonjour", "ouverture: Bonjour", "ouverture: Coucou ma chère",
      "ouverture: Bonjour Madame", "ouverture: Bonjour Madame", "ouverture: Signora", "ouverture: Hallo", "ouverture: Lieber", "ouverture: Bonjour", "ouverture: Salut", "ouverture: salut", "", "",
    ]);
  });

  it("un ton ou une préférence qui nomme quelqu'un part", async () => {
    expect(await rendu(
      "tons@exemple.fr",
      ["ton: tutoie toujours Zoé", "ton: direct, tutoie zoé", "ton: tutoie Rochat, longueur: courte", "ton: direct, tutoie Rochat: oui", "ton: claire et directe", "longueur: kurze Sätze, per Du"],
      ["Tutoie toujours Zoé", "Vouvoie Pierre", "tutoie zoé", "Des phrases claires et courtes"],
    )).toEqual(["", "ton: direct", "longueur: courte", "ton: direct", "ton: claire et directe", "longueur: kurze Sätze, per Du", "", "", "", "Des phrases claires et courtes"]);
  });

  it("dans un ton, un mot à majuscule inconnu part aussi en tête d'un morceau ; une autre écriture aussi", async () => {
    const retires = ["ton: Rochat tutoyé", "ton: ROCHAT tutoyé", "ton: direct/Rochat", "ton: direct:Rochat", "ton: tutoie 田中", "ton: Иван на ты", "ton: مع أحمد", "ton: tutoie d'Rochat", "ton: tutoie Lang", "ton: tutoie Simple", "longueur: comme Lang", "ton: Kurz tutoyé", "ton: tutoie Court", "ton: Ⓡⓞⓒⓗⓐⓣ tutoyé", "ton: direct 079 123 45 67", "longueur: code 4521", "longueur: garage-rochat.ch"];
    expect(await rendu("tetes@exemple.fr", retires)).toEqual(retires.map(() => ""));
    expect(await rendu("tetes-suite@exemple.fr", ["ton: direct, Rochat", "ton: direct, 田中", "cloture: Bises, ton: Rochat"])).toEqual(["ton: direct", "ton: direct", "cloture: Bises"]);
    const gardes = ["ton: Direct, Poli", "ton: Tutoiement", "ton: très direct", "ton: Herzlich, per Sie", "longueur: Courte", "longueur: 3 phrases", "emoji: false", "ton: Concis, direct, vouvoiement", "ton: Sobre", "ton: Semi-formel", "ton: Courtois et précis", "longueur: Kurz", "longueur: Quelques lignes", "longueur: Phrases courtes", "longueur: 100 à 150 mots"];
    expect(await rendu("tetes-gardees@exemple.fr", gardes)).toEqual(gardes);
  });

  it("une préférence qui porte une adresse, un lien, un numéro ou une autre écriture part, même avec des signes invisibles ; une longueur reste", async () => {
    const retirees = [
      "Écris depuis camille@exemple.fr", "Écris depuis camille\u200b@exemple\u200b.fr", "Donne le 079 123 45 67", "Donne le 0\u200b79 1\u200b23 45 67", "Renvoie vers exemple.fr/offre",
      "Le code est 4521", "Mon tarif est de 180 francs", "Signe Ca\u200bmille", "tutoie zo\u200bé", "Tutoie 田中", "Renvoie vers garage-rochat.ch",
      "Code ４５２１", "Le code est 4521 mots", "Code 45_21", "Code 45 / 21", "Code ٤٥٢١", "Code 45\u034f21",
    ];
    const gardees = ["120 mots au plus", "Pas plus de 1 000 signes", "Deux phrases, jamais plus de 20 mots", "Pas de formule toute faite", "Höchstens 100 Wörter", "Entre 100 et 150 mots", "Messages de 5-10 lignes", "Unter 100 Wörtern", "Toujours dire aujourdʼhui", "Sois bref. Jamais de P.S."];
    expect(await rendu("donnees@exemple.fr", [], [...retirees, ...gardees])).toEqual([...retirees.map(() => ""), ...gardees]);
  });

  it("une personne que le clone connaît part, même si son nom n'est pas un prénom connu", async () => {
    const { titulaire } = await inscrire("connus@exemple.fr");
    const lus = await dans(titulaire, async (brut) => {
      const m = vrai(brut);
      m.sql("INSERT INTO regles (texte_c, active, dure, cree_le) VALUES (?, 1, 0, 1)", await m.c("Avec loulou, reste court", "regles:texte"));
      const avant = await styleSeul(m);
      m.sql("INSERT INTO personnes (nom_c, source, confirme, cree_le) VALUES (?, 'essai', 1, 1)", await m.c("loulou", "personnes:nom"));
      return [avant, await styleSeul(m)];
    });
    expect(lus).toEqual([["said by them: Avec loulou, reste court"], []]);
  });

  it("les formules courantes restent, en quatre langues, et la passerelle n'y masque rien", async () => {
    const gardees = [
      "ouverture: Bonjour Madame, Monsieur", "ouverture: Madame, Monsieur", "ouverture: Sehr geehrte Damen und Herren", "ouverture: Dear Sir or Madam", "ouverture: Buongiorno a tutti",
      "cloture: Merci d'avance, cordialement", "cloture: Bien à vous", "cloture: Mit freundlichen Grüssen", "cloture: Freundliche Grüße", "cloture: Kind Regards", "cloture: Un cordiale saluto",
    ];
    // Celles que la passerelle prendrait pour un nom s'écrivent en minuscules, pour ne pas partir sous un jeton.
    const baissees = ["ouverture: Dear Team", "ouverture: Hallo Zusammen", "ouverture: Bonjour Docteur", "cloture: Vielen Dank und freundliche Grüsse", "cloture: Meilleures Salutations", "cloture: Many Thanks", "cloture: Buona Giornata"];
    const lus = await rendu("formules@exemple.fr", [...gardees, ...baissees]);
    expect(lus.slice(0, gardees.length)).toEqual(gardees);
    expect(lus.slice(gardees.length)).toEqual(["ouverture: Dear team", "ouverture: Hallo zusammen", "ouverture: Bonjour docteur", "cloture: Vielen dank und freundliche grüsse", "cloture: Meilleures salutations", "cloture: Many thanks", "cloture: Buona giornata"]);
    for (const l of lus) expect(pseudonymiser(l, nouvelleTable(), [], false, VALEURS_FIXES).masques, l).toBe(0);
  });

  it("aucun mot des formules n'est un prénom connu", () => {
    const mots = [...BONJOURS, ...ADJECTIFS, ...DESTINATAIRES, ...CLOTURES].flatMap((x) => x.split(" "));
    expect(mots.filter((x) => PRENOMS.has(x) || PRENOMS_ET_MOTS.has(x))).toEqual([]);
  });
});
