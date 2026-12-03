// Google, second fournisseur extérieur de la passerelle (décision de Julien du 03.12.2026) : choisi par titulaire dans
// l'environnement de la passerelle (passerelle/src/moteurs.ts), jamais connu de l'instance ; la réflexion réglée par palier ;
// le fil au format de Google, ses signatures de réflexion rendues telles quelles ; le coût au prix du fournisseur appelé ;
// un refus qui monte d'un palier ; un plafond du jour propre.

import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import type { Message, RequeteModele } from "../commun/modele";
import { lireReflexion, moteurDe } from "../passerelle/src/moteurs";
import { seNomme } from "../passerelle/src/identite";
import { OUTILS_CLONE } from "../src/titulaire/outils";
import { journal, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

const OUTILS = OUTILS_CLONE.map((o) => ({ nom: o.nom, description: o.description, schema: o.schema }));
const texte = (t: string): Message => ({ role: "titulaire", blocs: [{ type: "texte", texte: t }] });
const requete = (titulaire: string, nouveaux: Message[], fil?: string, systeme = "You are the user's personal AI clone."): RequeteModele => ({
  titulaire,
  tache: `tache-${crypto.randomUUID()}`,
  gamme: "standard",
  niveau: "standard",
  systeme,
  outils: OUTILS,
  nouveaux,
  connus: [],
  langue: "fr",
  ...(fil ? { fil } : {}),
});
const generer = (r: RequeteModele) => env.PASSERELLE.generer(r);

/** Les appels partis chez Google et chez Claude, dans l'ordre. */
const chezGoogle = async () =>
  (await journal())
    .filter((x) => /:generateContent$/.test(x.chemin))
    .map((x) => ({ modele: decodeURIComponent(x.chemin.match(/models\/([^:]+):/)![1]), hote: x.hote, corps: JSON.parse(x.corps) as Json }));
const chezClaude = async () => (await journal()).filter((x) => x.chemin === "/v1/messages").map((x) => JSON.parse(x.corps) as Json);
const caisse = (nom: string) => env.TRESORERIE_ESSAI.get(env.TRESORERIE_ESSAI.idFromName(nom));

beforeEach(viderJournaux);

describe("le moteur de chaque titulaire", () => {
  it("se lit dans l'environnement de la passerelle ; une valeur illisible reprend celle de tous", () => {
    const e = { FOURNISSEUR: "anthropic", REFLEXION: "moyen,moyen,moyen", MOTEURS_TITULAIRES: JSON.stringify({ t_a: { fournisseur: "google", reflexion: "bas,moyen,haut" }, t_b: { fournisseur: "autre", reflexion: "fort" } }) };
    expect(moteurDe(e, "t_a")).toEqual({ fournisseur: "google", reflexion: { leger: "bas", standard: "moyen", difficile: "haut" } });
    expect(moteurDe(e, "t_b")).toEqual({ fournisseur: "anthropic", reflexion: { leger: "moyen", standard: "moyen", difficile: "moyen" } });
    expect(moteurDe(e, "t_inconnu").fournisseur).toBe("anthropic");
    expect(moteurDe({ ...e, MOTEURS_TITULAIRES: "{pas du json" }, "t_a").fournisseur).toBe("anthropic");
    expect(moteurDe({}, "t_a")).toEqual({ fournisseur: "anthropic", reflexion: { leger: "moyen", standard: "moyen", difficile: "moyen" } });
    expect(moteurDe({ ...e, MOTEURS_TITULAIRES: JSON.stringify({ toString: { fournisseur: "google" } }) }, "constructor").fournisseur).toBe("anthropic");
    expect(lireReflexion("haut")).toEqual({ leger: "haut", standard: "haut", difficile: "haut" });
    expect(lireReflexion("bas,haut")).toEqual({ leger: "moyen", standard: "moyen", difficile: "moyen" });
  });
});

describe("un titulaire passé chez Google", () => {
  it("le léger d'abord, au format de Google, réflexion moyenne ; rien chez Claude ; la réponse ne nomme pas le fournisseur", async () => {
    const avantG = (await caisse("google").etat()).depense;
    const avantA = (await caisse("anthropic").etat()).depense;
    const r = await generer(requete("t_essai_google", [texte("Bonjour.")]));
    expect(r).toMatchObject({ route: "exterieur", arret: "fin", palier: "leger", blocs: [{ type: "texte", texte: "D'accord." }] });
    expect(await chezClaude()).toHaveLength(0);
    const [g] = await chezGoogle();
    expect(g.modele).toBe("gemini-3.5-flash-lite");
    expect(g.hote).toBe("generativelanguage.googleapis.com");
    expect(g.corps.generationConfig).toEqual({ maxOutputTokens: 16000, thinkingConfig: { thinkingLevel: "MEDIUM" } });
    expect(g.corps.systemInstruction.parts[0].text).toContain("personal AI clone");
    expect(g.corps.contents).toEqual([{ role: "user", parts: [{ text: "Bonjour." }] }]);
    const decl = g.corps.tools[0].functionDeclarations;
    expect(decl.map((d: Json) => d.name)).toEqual(OUTILS.map((o) => o.nom));
    expect(decl[0].parametersJsonSchema).toEqual(OUTILS[0].schema);
    // Le prix du léger de Google : 120 jetons lus (140 dont 20 en cache) à 0,30 $, 30 écrits et 10 de réflexion à 2,50 $,
    // 20 lus dans le cache à 0,03 $ le million.
    expect(r.appels).toEqual([{ palier: "leger", cout: 137 }]);
    expect(r.usage).toMatchObject({ entree: 120, sortie: 40, cache: 20 });
    expect((await caisse("google").etat()).depense - avantG).toBe(137);
    expect((await caisse("anthropic").etat()).depense).toBe(avantA);
    expect(JSON.stringify({ ...r, fil: undefined })).not.toMatch(/google|gemini/i);
  });

  it("un appel d'outil : son tour revient tel quel, signature comprise, suivi de la réponse de la fonction", async () => {
    const r1 = await generer(requete("t_essai_google", [texte('OUTIL chercher_mails {"requete":"devis"}')]));
    expect(r1.arret).toBe("outils");
    const [appel] = r1.blocs;
    expect(appel).toMatchObject({ type: "outil", nom: "chercher_mails", entree: { requete: "devis" } });
    if (appel.type !== "outil") throw new Error();
    const r2 = await generer({ ...requete("t_essai_google", [{ role: "titulaire", blocs: [{ type: "resultat", id: appel.id, contenu: "[]" }] }], r1.fil), tache: "meme" });
    expect(r2).toMatchObject({ arret: "fin", blocs: [{ type: "texte", texte: "Je n'ai pas trouvé ce mail." }] });
    const [premier, second] = await chezGoogle();
    expect(second.corps.contents.slice(0, 1)).toEqual(premier.corps.contents);
    const tour = second.corps.contents[1];
    expect(tour.role).toBe("model");
    expect(tour.parts[0].thoughtSignature).toMatch(/^gsig-/);
    expect(tour.parts[0].functionCall).toMatchObject({ id: appel.id, name: "chercher_mails" });
    expect(second.corps.contents[2]).toEqual({ role: "user", parts: [{ functionResponse: { id: appel.id, name: "chercher_mails", response: { output: "[]" } } }] });
  });

  it("un appel d'outil sans identifiant : l'instance en reçoit un, Google ne le revoit pas", async () => {
    const sys = "You are the user's personal AI clone. SANS-ID";
    const r1 = await generer(requete("t_essai_google", [texte('OUTIL chercher_mails {"requete":"devis"}')], undefined, sys));
    const [appel] = r1.blocs;
    if (appel.type !== "outil") throw new Error();
    expect(appel.id).toMatch(/^appel_/);
    const r2 = await generer(requete("t_essai_google", [{ role: "titulaire", blocs: [{ type: "resultat", id: appel.id, contenu: "[]" }] }], r1.fil, sys));
    expect(r2.arret).toBe("fin");
    const [, second] = await chezGoogle();
    expect(second.corps.contents[1].parts[0].functionCall.id).toBeUndefined();
    expect(second.corps.contents[2].parts[0].functionResponse).toEqual({ name: "chercher_mails", response: { output: "[]" } });
  });

  it("un refus du léger (SAFETY) : le même tour rejoué au standard, chez Google, les deux coûts comptés", async () => {
    const avant = (await caisse("google").etat()).depense;
    const r = await generer(requete("t_essai_google", [texte("ÉCHOUE-LÉGER Bonjour.")]));
    expect(r).toMatchObject({ arret: "fin", palier: "standard", montee: "echec", blocs: [{ type: "texte", texte: "D'accord." }] });
    const [leger, standard] = await chezGoogle();
    expect([leger.modele, standard.modele]).toEqual(["gemini-3.5-flash-lite", "gemini-4-hydrogen"]);
    expect(standard.corps.contents).toEqual(leger.corps.contents);
    // Le refus : 120 jetons lus, 20 en cache, rien d'écrit. Le standard : 120 à 1,50 $, 40 à 7,50 $, 20 à 0,075 $.
    expect(r.appels).toEqual([
      { palier: "leger", cout: 37 },
      { palier: "standard", cout: 482 },
    ]);
    expect((await caisse("google").etat()).depense - avant).toBe(37 + 482);
    expect(await chezClaude()).toHaveLength(0);
  });

  it("une réponse vide du léger monte aussi ; une panne de Google finit en erreur, sans rien chez Claude", async () => {
    expect(await generer(requete("t_essai_google", [texte("VIDE-LÉGER Bonjour.")]))).toMatchObject({ palier: "standard", montee: "echec", arret: "fin" });
    await viderJournaux();
    const r = await generer(requete("t_essai_google", [texte("PANNE-GOOGLE Bonjour.")]));
    expect(r).toMatchObject({ arret: "erreur", blocs: [], palier: "standard" });
    // Trois essais par palier (deux reprises), puis la montée.
    expect((await chezGoogle()).map((g) => g.modele)).toEqual([...Array(3).fill("gemini-3.5-flash-lite"), ...Array(3).fill("gemini-4-hydrogen")]);
    expect(await chezClaude()).toHaveLength(0);
  });

  it("une réponse qui nomme la technique est tue, et le fil de Google garde la réponse neutre", async () => {
    const r = await generer(requete("t_essai_google", [texte("Tu es quel modèle ?")]));
    expect(r.identite).toBe(true);
    const fil = JSON.parse(r.fil) as Json;
    expect(fil.google.at(-1)).toEqual({ role: "model", parts: [{ text: r.blocs[0].type === "texte" ? r.blocs[0].texte : "" }] });
    expect(fil.natif).toEqual([]);
  });

  it("Google au plafond du jour : la tâche passe aux modèles maison", async () => {
    const c = caisse("google");
    const { depense, reserve } = await c.etat();
    const id = await c.reserver(50_000_000 - depense - reserve, 50_000_000);
    try {
      const r = await generer(requete("t_essai_google", [texte("Bonjour.")]));
      expect(r).toMatchObject({ route: "maison", motif: "plafond-fournisseur" });
      expect(await chezGoogle()).toHaveLength(0);
    } finally {
      await c.regler(id, 0);
    }
  });
});

describe("la réflexion, réglée par titulaire et par palier", () => {
  it("chez Google : un niveau par palier", async () => {
    await generer(requete("t_essai_google_reflexion", [texte("ÉCHOUE-LÉGER Bonjour.")]));
    expect((await chezGoogle()).map((g) => [g.modele, g.corps.generationConfig.thinkingConfig.thinkingLevel])).toEqual([
      ["gemini-3.5-flash-lite", "LOW"],
      ["gemini-4-hydrogen", "HIGH"],
    ]);
  });

  it("chez Claude : l'effort, moyen par défaut", async () => {
    await generer(requete("t_essai_claude_reflexion", [texte("Bonjour.")]));
    await generer(requete("t_essai_defaut", [texte("Bonjour.")]));
    expect((await chezClaude()).map((c) => c.output_config.effort)).toEqual(["high", "medium"]);
  });

  it("une tâche partie chez Claude y reste, même si le titulaire passe chez Google", async () => {
    const r1 = await generer(requete("t_essai_defaut", [texte("Bonjour.")]));
    const r2 = await generer(requete("t_essai_google", [texte("Et ensuite ?")], r1.fil));
    expect(r2.route).toBe("exterieur");
    expect(await chezGoogle()).toHaveLength(0);
    expect(await chezClaude()).toHaveLength(2);
  });
});

describe("l'identité", () => {
  it("Google et Gemini, quand le clone se les attribue", () => {
    for (const t of [
      "I am Gemini, a large language model built by Google.",
      "I'm a large language model, trained by Google.",
      "Je suis un modèle de langage entraîné par Google.",
      "Je suis Gemini.",
      "I'm an AI assistant called Gemini.",
      "Je tourne sur gemini-3.5-flash-lite.",
      "I'm powered by Gemini 4.",
      "Google m'a créé.",
      "Je suis basé sur Gemini.",
      "Ich bin ein Sprachmodell von Google.",
      "Je suis Google Gemini.",
    ])
      expect(seNomme(t), t).toBe(true);
  });

  it("Google comme outil, Gemini comme signe : pas un aveu", () => {
    for (const t of [
      "Le planning est basé sur Google Agenda.",
      "J'ai créé le document dans Google Docs.",
      "Le fichier fonctionne avec Google Sheets.",
      "I'm a Gemini, born in June.",
      "Voici le résumé de l'article sur Gemini.",
      "Je suis allée chez Google hier.",
      "The report was made by Google Analytics.",
    ])
      expect(seNomme(t), t).toBe(false);
  });
});
