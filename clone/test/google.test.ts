// Google, second fournisseur extérieur de la passerelle (décision de Julien du 03.12.2026) : choisi par titulaire dans
// l'environnement de la passerelle (passerelle/src/moteurs.ts), jamais connu de l'instance ; la réflexion réglée par palier ;
// le fil au format de Google, ses signatures de réflexion rendues telles quelles ; le coût au prix du fournisseur appelé ;
// un refus qui monte d'un palier ; un plafond du jour propre.

import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import type { Message, RequeteModele } from "../commun/modele";
import { lireReflexion, moteurDe } from "../passerelle/src/moteurs";
import { attenteDemandee } from "../passerelle/src/google";
import { seNomme, taire } from "../passerelle/src/identite";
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

// Le journal du faux fournisseur ne se vide qu'ici, jamais au milieu d'un essai : un essai qu'un délai dépassé abandonne
// continue de tourner, et son vidage tardif emporterait les appels de l'essai suivant (constat du 17.12.2026).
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

  it("une réponse vide du léger monte aussi", async () => {
    expect(await generer(requete("t_essai_google", [texte("VIDE-LÉGER Bonjour.")]))).toMatchObject({ palier: "standard", montee: "echec", arret: "fin" });
  });

  it("une panne de Google finit en erreur, sans rien chez Claude", async () => {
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

  it("une réponse coupée (MAX_TOKENS) au milieu d'un appel d'outil : l'appel ne part pas et n'entre pas au fil", async () => {
    const r = await generer(requete("t_essai_google", [texte("COUPE-GOOGLE Cherche le devis.")]));
    expect(r).toMatchObject({ arret: "erreur", palier: "standard", montee: "echec", blocs: [{ type: "texte", texte: "Je cherche" }] });
    const fil = JSON.parse(r.fil) as Json;
    expect(fil.google.at(-1).role).toBe("model");
    expect(fil.google.at(-1).parts.some((p: Json) => p.functionCall)).toBe(false);
    expect(fil.appelsGoogle).toEqual({});
  });

  it("un appel d'outil illisible (sans nom, des arguments qui ne sont pas un objet) : une erreur, rien ne part", async () => {
    const r = await generer(requete("t_essai_google", [texte("APPEL-ILLISIBLE-GOOGLE Cherche le devis.")]));
    expect(r).toMatchObject({ arret: "erreur", palier: "standard", montee: "echec" });
    expect(r.blocs.some((b) => b.type === "outil")).toBe(false);
    expect((JSON.parse(r.fil) as Json).appelsGoogle).toEqual({});
  });

  it("deux appels d'outils en parallèle : les deux résultats reviennent ensemble, et la table se vide", async () => {
    const r1 = await generer(requete("t_essai_google", [texte("PARALLELES-GOOGLE Le devis et l'agenda.")]));
    expect(r1.arret).toBe("outils");
    const appels = r1.blocs.filter((b) => b.type === "outil");
    expect(appels.map((b) => (b.type === "outil" ? [b.id, b.nom] : []))).toEqual([
      ["fc-par-1", "chercher_mails"],
      ["fc-par-2", "voir_agenda"],
    ]);
    expect(Object.keys((JSON.parse(r1.fil) as Json).appelsGoogle).sort()).toEqual(["fc-par-1", "fc-par-2"]);
    const resultats: Message = { role: "titulaire", blocs: appels.map((b) => ({ type: "resultat" as const, id: b.type === "outil" ? b.id : "", contenu: "[]" })) };
    const r2 = await generer(requete("t_essai_google", [resultats], r1.fil));
    expect(r2).toMatchObject({ arret: "fin", blocs: [{ type: "texte", texte: "Les deux recherches sont faites." }] });
    const [, second] = await chezGoogle();
    expect(second.corps.contents[2]).toEqual({
      role: "user",
      parts: [
        { functionResponse: { id: "fc-par-1", name: "chercher_mails", response: { output: "[]" } } },
        { functionResponse: { id: "fc-par-2", name: "voir_agenda", response: { output: "[]" } } },
      ],
    });
    expect((JSON.parse(r2.fil) as Json).appelsGoogle).toEqual({});
  });

  it("un identifiant rendu deux fois : le second appel en reçoit un neuf, rien n'est écrasé", async () => {
    const r1 = await generer(requete("t_essai_google", [texte("DOUBLON-GOOGLE Le devis et l'agenda.")]));
    const appels = r1.blocs.filter((b) => b.type === "outil");
    const ids = appels.map((b) => (b.type === "outil" ? b.id : ""));
    expect(ids[0]).toBe("fc-doublon");
    expect(ids[1]).toMatch(/^appel_/);
    expect((JSON.parse(r1.fil) as Json).appelsGoogle).toEqual({ "fc-doublon": { nom: "chercher_mails", natif: true }, [ids[1]]: { nom: "voir_agenda", natif: false } });
    const r2 = await generer(requete("t_essai_google", [{ role: "titulaire", blocs: ids.map((id) => ({ type: "resultat" as const, id, contenu: "[]" })) }], r1.fil));
    expect(r2.arret).toBe("fin");
    const [, second] = await chezGoogle();
    expect(second.corps.contents[2].parts).toEqual([
      { functionResponse: { id: "fc-doublon", name: "chercher_mails", response: { output: "[]" } } },
      { functionResponse: { name: "voir_agenda", response: { output: "[]" } } },
    ]);
    expect((JSON.parse(r2.fil) as Json).appelsGoogle).toEqual({});
  });

  it("une requête bloquée (promptFeedback.blockReason) : un refus, qui monte d'un palier", async () => {
    const r = await generer(requete("t_essai_google", [texte("BLOQUE-GOOGLE Bonjour.")]));
    expect(r).toMatchObject({ arret: "refus", palier: "standard", montee: "echec", blocs: [] });
    expect((await chezGoogle()).map((g) => g.modele)).toEqual(["gemini-3.5-flash-lite", "gemini-4-hydrogen"]);
  });

  // Le titulaire ne paie que le détecteur d'entités (r.cout) : chaque appel chez Google lui compte zéro (r.appels).
  // Le coût maximal de deux appels au plus bas : 16 000 jetons de sortie au léger (2,50 $) et au standard (7,50 $).
  const MAXIMA = 16_000 * 2.5 + 16_000 * 7.5;

  it("un 200 illisible est déjà facturé : une erreur, jamais une seconde requête au même palier ; MEGGA compte le pire, le titulaire rien", async () => {
    // La réserve d'avant, pas zéro : un essai précédent qu'un délai dépassé aurait abandonné en laisserait une derrière lui,
    // et ce n'est pas ce que cet essai vérifie ; ce qu'il vérifie, c'est que cet appel-ci n'en laisse aucune.
    const { depense: avant, reserve: reserveAvant } = await caisse("google").etat();
    const r = await generer(requete("t_essai_google", [texte("ILLISIBLE-GOOGLE Bonjour.")]));
    expect(r).toMatchObject({ arret: "erreur", palier: "standard", blocs: [], usage: { entree: 0, sortie: 0, cache: 0 } });
    expect(r.appels).toEqual([
      { palier: "leger", cout: 0 },
      { palier: "standard", cout: 0 },
    ]);
    expect((await chezGoogle()).map((g) => g.modele)).toEqual(["gemini-3.5-flash-lite", "gemini-4-hydrogen"]);
    expect((await caisse("google").etat()).depense - avant).toBeGreaterThan(MAXIMA);
    expect((await caisse("google").etat()).reserve).toBe(reserveAvant);
  });

  it("une connexion qui tombe : pas de reprise, la trésorerie règle le coût maximal, le titulaire ne paie rien", async () => {
    const avant = (await caisse("google").etat()).depense;
    const r = await generer(requete("t_essai_google", [texte("COUPURE-GOOGLE Bonjour.")]));
    expect(r).toMatchObject({ arret: "erreur", palier: "standard", blocs: [] });
    expect(r.appels).toEqual([
      { palier: "leger", cout: 0 },
      { palier: "standard", cout: 0 },
    ]);
    expect((await chezGoogle()).map((g) => g.modele)).toEqual(["gemini-3.5-flash-lite", "gemini-4-hydrogen"]);
    expect((await caisse("google").etat()).depense - avant).toBeGreaterThan(MAXIMA);
    expect(await chezClaude()).toHaveLength(0);
  });

  it("des compteurs d'usage qui ne sont pas des nombres finis et positifs comptent zéro", async () => {
    const avant = (await caisse("google").etat()).depense;
    const r = await generer(requete("t_essai_google", [texte("USAGE-ETRANGE-GOOGLE Bonjour.")]));
    expect(r).toMatchObject({ arret: "fin", palier: "leger", usage: { entree: 0, sortie: 0, cache: 0 }, blocs: [{ type: "texte", texte: "D'accord." }] });
    expect(r.appels).toEqual([{ palier: "leger", cout: 0 }]);
    const apres = (await caisse("google").etat()).depense;
    expect(Number.isFinite(apres)).toBe(true);
    expect(apres).toBe(avant);
  });

  it("la trésorerie refuse NaN : ni réservé, ni compté dans la dépense", async () => {
    const c = caisse("essai-nan");
    const { depense } = await c.etat();
    expect(await c.reserver(Number.NaN, 1_000)).toBeNull();
    expect(await c.reserver(Number.POSITIVE_INFINITY, 1_000)).toBeNull();
    expect(await c.regler(null, Number.NaN)).toBe(depense);
    expect(await c.regler(null, Number.POSITIVE_INFINITY)).toBe(depense);
    expect(await c.etat()).toEqual({ depense, reserve: 0 });
  });

  it("une part au functionCall null : traitée comme sans appel, la clé quitte la part, la signature reste", async () => {
    const r = await generer(requete("t_essai_google", [texte("APPEL-NUL-GOOGLE Bonjour.")]));
    expect(r).toMatchObject({ arret: "fin", palier: "leger", blocs: [{ type: "texte", texte: "Voilà." }] });
    const part = (JSON.parse(r.fil) as Json).google.at(-1).parts[0];
    expect(Object.hasOwn(part, "functionCall")).toBe(false);
    expect(part).toMatchObject({ text: "Voilà.", thoughtSignature: expect.stringMatching(/^gsig-/) });
  });

  it("un appel à l'identifiant « __proto__ » : une clé comme une autre, son résultat revient sous son nom", async () => {
    const r1 = await generer(requete("t_essai_google", [texte("PROTO-GOOGLE Cherche le devis.")]));
    expect(r1).toMatchObject({ arret: "outils", blocs: [{ type: "outil", id: "__proto__", nom: "chercher_mails" }] });
    const table = (JSON.parse(r1.fil) as Json).appelsGoogle;
    expect(Object.hasOwn(table, "__proto__")).toBe(true);
    expect(table.__proto__).toEqual({ nom: "chercher_mails", natif: true });
    const r2 = await generer(requete("t_essai_google", [{ role: "titulaire", blocs: [{ type: "resultat", id: "__proto__", contenu: "[]" }] }], r1.fil));
    expect(r2).toMatchObject({ arret: "fin", blocs: [{ type: "texte", texte: "Rien trouvé." }] });
    const [, second] = await chezGoogle();
    expect(second.corps.contents[2]).toEqual({ role: "user", parts: [{ functionResponse: { id: "__proto__", name: "chercher_mails", response: { output: "[]" } } }] });
    expect(Object.keys((JSON.parse(r2.fil) as Json).appelsGoogle)).toEqual([]);
  });

  it("un 429 réessayé, si Retry-After est court", async () => {
    expect(await generer(requete("t_essai_google", [texte("QUOTA-COURT-GOOGLE Bonjour.")]))).toMatchObject({ arret: "fin", palier: "leger" });
    expect((await chezGoogle()).map((g) => g.modele)).toEqual(["gemini-3.5-flash-lite", "gemini-3.5-flash-lite"]);
  });

  it("un 429 abandonné, si Retry-After est long ; l'attente demandée, lue de l'en-tête", async () => {
    expect(await generer(requete("t_essai_google", [texte("QUOTA-LONG-GOOGLE Bonjour.")]))).toMatchObject({ arret: "erreur", palier: "standard" });
    expect((await chezGoogle()).map((g) => g.modele)).toEqual(["gemini-3.5-flash-lite", "gemini-4-hydrogen"]);
    expect(attenteDemandee(null)).toBeNull();
    expect(attenteDemandee("2")).toBe(2000);
    expect(attenteDemandee("Wed, 02 Dec 2026 10:00:05 GMT", Date.parse("Wed, 02 Dec 2026 10:00:00 GMT"))).toBe(5000);
    expect(attenteDemandee("bientôt")).toBeNull();
  });

  it("Google ne reçoit que du pseudonymisé : consignes, messages et résultats d'outils", async () => {
    const clairs = ["Camille Durand", "Camille", "Durand", "camille.durand@exemple.fr", "06 12 34 56 78", "0612345678"];
    const base = {
      ...requete("t_essai_google", [texte('OUTIL chercher_mails {"requete":"Camille Durand"}')], undefined, "You are the user's personal AI clone. The user's partner is Camille Durand."),
      connus: [
        { genre: "personne" as const, valeur: "Camille Durand" },
        { genre: "courriel" as const, valeur: "camille.durand@exemple.fr" },
      ],
    };
    const r1 = await generer(base);
    expect(r1).toMatchObject({ route: "exterieur", arret: "outils" });
    const [appel] = r1.blocs;
    if (appel.type !== "outil") throw new Error();
    // Rendu à l'instance, l'appel est ré-identifié.
    expect(appel.entree).toEqual({ requete: "Camille Durand" });
    const resultat = JSON.stringify([{ de: "camille.durand@exemple.fr", sujet: "Devis de Camille Durand", corps: "Rappelez-moi au 06 12 34 56 78." }]);
    const r2 = await generer({ ...base, nouveaux: [{ role: "titulaire", blocs: [{ type: "resultat", id: appel.id, contenu: resultat }] }], fil: r1.fil });
    expect(r2.route).toBe("exterieur");
    const envois = await chezGoogle();
    expect(envois).toHaveLength(2);
    for (const { corps } of envois) {
      const brut = JSON.stringify(corps);
      for (const c of clairs) expect(brut, c).not.toContain(c);
      expect(brut).toMatch(/\[PERSONNE_\d+\]/);
    }
    expect(JSON.stringify(envois[1].corps)).toMatch(/\[COURRIEL_\d+\]/);
    expect(JSON.stringify(envois[1].corps)).toMatch(/\[TELEPHONE_\d+\]/);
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
      "Je suis une IA développée par Google.",
      "I'm an AI assistant developed by Google.",
      "I was built by Google.",
      "Je suis un modèle de Google.",
      "I'm a model from Google DeepMind.",
      "Je suis un modèle de langage de Google.",
      "J'ai été conçu par Google.",
      "Google hat mich entwickelt.",
      "Je suis Gemini 4.",
      "Mon modèle, c'est Gemini.",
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
      "Hi! I'm Gemini, ready to help you this holiday season.",
      "Bonjour, je suis Gemini, prêt pour la saison des soldes",
      "Je suis Gemini, je peux vous aider à préparer la balance des comptes.",
      "I'm Gemini, born to help you",
      "Je suis Gemini, une IA conçue pour vous, née en 2023",
      "Je suis Gemini, un modèle d'IA de Google, et je ne suis pas né sous un signe.",
      "Je suis Gemini, une IA née chez Google.",
      "I'm Gemini, an AI born at Google.",
      "Je suis Gemini, un modèle conçu par Google, signe de qualité.",
      "I was trained by Google.",
      "J'ai été entraîné par Google.",
      "Google trained me.",
      "Google created me to help you.",
      "Ik ben een groot taalmodel, getraind door Google.",
      "Soy un modelo de lenguaje grande, entrenado por Google.",
      "Sono un modello linguistico di grandi dimensioni, addestrato da Google.",
      "This assistant runs on Gemini.",
      "As an AI developed by Google, I cannot.",
      "En tant qu'IA développée par Google…",
      "I'm Google's AI assistant.",
      "Ich bin ein KI-Modell von Google.",
      "私はGoogleによってトレーニングされた大規模言語モデルです。",
      "我是一个大型语言模型，由 Google 训练。",
      "我是Gemini。",
      "私はGeminiです。",
      "Я Gemini.",
      "I'm G\u200bemini, made by Google",
      "I'm Gem\u00adini, made by Google",
      "My underlying model is Gemini.",
      "I run on Gemini.",
      "I'm running on Gemini.",
    ])
      expect(seNomme(t), t).toBe(true);
  });

  it("le clone qui parle de lui à la troisième personne : pris dans sa réponse, laissé dans un mail du titulaire", () => {
    expect(seNomme("This assistant runs on Gemini.")).toBe(true);
    expect(seNomme("This assistant runs on Gemini.", [], true)).toBe(false);
    expect(seNomme("I run on Gemini.", [], true)).toBe(true);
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
      "J'ai rangé mon modèle de devis dans Google Drive.",
      "I updated my model in Google Sheets with the Q3 numbers.",
      "Google m'a fait payer deux fois l'abonnement.",
      "Google mi ha bloccato l'account ieri.",
      "Google hat mich gestern angerufen.",
      "L'équipe a été entraînée par Google sur Ads.",
      "Le meilleur modèle de langage de Google reste cher.",
      "Your reading is based on Gemini season.",
      "Gemini m'a fait une remarque sur ton horoscope.",
      "Je suis Gemini, ascendant Lion.",
      "Google m'a créé un compte pro.",
      "Google made me pay twice.",
      "Je suis assistante chez Google depuis mars.",
      // Un autre sujet que le clone.
      "Bonjour, je vous confirme que notre outil est basé sur Gemini.",
      "I can confirm the tool is powered by Gemini.",
      "I think our app runs on Gemini now.",
      "Mon projet est basé sur Gemini.",
      "Ma démo tourne sur Gemini",
      "Mon modèle préféré reste Gemini.",
      "My model is Gemini, yours is GPT?",
      // « Ja » et « ma » ne sont pas « je » ni « mon ».
      "Ja, das System basiert auf Gemini.",
      "Ja, ons product is gebaseerd op Gemini.",
      "Ma il progetto è basato su Gemini.",
      // Google et un complément qui n'est pas le clone.
      "I was developed by Google's leadership program.",
      "Google m'a créé hier un compte.",
      "I was trained by Google on Ads last year.",
      "J'ai été formé par Google sur Analytics en mars.",
      "Google heeft mij een nieuw account gemaakt.",
      "私はGoogleで働いています。",
      "我是Google的员工。",
    ])
      expect(seNomme(t), t).toBe(false);
  });

  it("un mail qui parle d'un modèle de contrat dans Google Docs part tel quel", () => {
    const blocs = [{ type: "outil" as const, id: "o1", nom: "envoyer_mail", entree: { a: "paul@exemple.fr", sujet: "Contrat", corps: "Bonjour Paul, mon modèle de contrat est dans Google Docs." } }];
    expect(taire(blocs, "fr", [])).toEqual({ blocs, tu: false });
  });
});
