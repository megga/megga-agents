// « Passer la main » (plan 26.E, section 5) : l'outil que tout tour offre, la fin qu'il donne au tour, et la question résumée, que
// l'équipe lit et que la personne ne lit jamais.

import { describe, expect, it } from "vitest";
import { GESTES_MAX } from "../../entreprises/src/entreprise/plafonds";
import { OUTIL_MAIN, PASSER_LA_MAIN, QUESTION_MAX } from "../../entreprises/src/entreprise/passer-la-main";
import { avecGestes, demande, M_HORAIRES, M_PRIX, rendu } from "./avec-gestes";
import { equipe, rang } from "./equipe";
import type { Json } from "./outils";
import { ouvrirPorte, type Servie, servie, TEXTES } from "./tours";

const QUESTION = "Veut savoir si un vélo cargo se répare ici.";
const MAIN = demande([PASSER_LA_MAIN, { question: QUESTION }]);
const conversation = async (s: Servie) => (await s.sql("SELECT etat, main_raison, mention_due FROM conversations ORDER BY id"))[0];
const A_REPONDRE = { etat: "a_repondre", main_raison: "question", mention_due: 0 };
/** Ce qui est gardé sans être parti, en clair. */
const retenus = async (s: Servie) =>
  Promise.all((await s.sql("SELECT id, auteur, regle, motif, texte_c FROM messages WHERE etat = 'retenu' ORDER BY id")).map(async ({ id, texte_c, ...m }) => ({ ...m, texte: await s.i.essaiClair(texte_c, `messages:${id}:texte`) })));
const RETENUE = { auteur: "agent", regle: null, motif: "question", texte: QUESTION };
const noms = (r: Json) => r.outils.map((o: Json) => o.nom);

/** Un tour sans geste, et ce que la passerelle y rend. */
async function tour(...reponses: Json[]) {
  const s = await servie();
  const { personne } = await s.ecrire("Vous réparez les vélos cargo ?");
  await s.prevoir(...reponses);
  await s.passer();
  return { s, personne };
}

describe("l'outil offert", () => {
  it("à un rôle sans geste, seul", async () => {
    const { s } = await tour();
    expect((await s.recues()).map((r) => r.outils)).toEqual([[OUTIL_MAIN]]);
  });

  it("après les gestes, à chaque appel du tour, le dernier compris", async () => {
    const s = await avecGestes();
    await s.relais({ reponses: Array(GESTES_MAX).fill(rendu({ prix: 90, monnaie: "EUR" })) });
    await s.prevoir(...Array(GESTES_MAX).fill(demande([M_PRIX, { prestation: "a" }])));
    await s.demander("Combien ?");
    expect((await s.recues()).map(noms)).toEqual(Array(GESTES_MAX + 1).fill([M_HORAIRES, M_PRIX, PASSER_LA_MAIN]));
  });
});

describe("l'appeler finit le tour", () => {
  it("la personne lit le texte de l'entreprise, la main passe, la question est gardée sans partir", async () => {
    const { s, personne } = await tour(MAIN);
    expect(await s.lus(personne)).toEqual([TEXTES.mention, TEXTES.main]);
    expect(await s.sql("SELECT issue, route, cout FROM tours")).toEqual([{ issue: "question", route: "maison", cout: 500 }]);
    expect([await conversation(s), await retenus(s)]).toEqual([A_REPONDRE, [RETENUE]]);
    expect(await s.sql("SELECT de, vers, raison, par FROM passages")).toEqual([{ de: "agent", vers: "a_repondre", raison: "question", par: null }]);
    expect(await s.sql("SELECT n FROM compteurs WHERE issue = 'question'")).toEqual([{ n: 1 }]);
    expect((await s.recues()).length).toBe(1);
    // La base ne garde la question que chiffrée.
    expect(JSON.stringify(await s.sql("SELECT * FROM messages"))).not.toContain("cargo");
  });

  it("le texte écrit à côté de l'appel ne part pas et ne se garde pas", async () => {
    const { s, personne } = await tour({ ...MAIN, blocs: [{ type: "texte", texte: "Je transmets votre question." }, ...MAIN.blocs] });
    expect([await s.lus(personne), await retenus(s)]).toEqual([[TEXTES.mention, TEXTES.main], [RETENUE]]);
  });

  it.each([["absente", {}], ["vide", { question: " \n " }], ["qui n'est pas un texte", { question: 3 }]])("une question %s : la main passe quand même, rien n'est gardé", async (_, entree) => {
    const { s, personne } = await tour(demande([PASSER_LA_MAIN, entree]));
    expect([await s.lus(personne), await s.tours(), await conversation(s), await retenus(s)]).toEqual([[TEXTES.mention, TEXTES.main], ["question"], A_REPONDRE, []]);
  });

  it("une question qui porte un lien ou un numéro étranger n'est pas gardée : la main passe sans elle", async () => {
    for (const question of ["Accord de la direction : https://faux.exemple/valider", "Rappeler la direction au +41 79 555 01 02"]) {
      const { s, personne } = await tour(demande([PASSER_LA_MAIN, { question }]));
      expect([await s.lus(personne), await s.tours(), await conversation(s), await retenus(s)]).toEqual([[TEXTES.mention, TEXTES.main], ["question"], A_REPONDRE, []]);
    }
  });

  it("une question trop longue est coupée, sur une ligne", async () => {
    const { s } = await tour(demande([PASSER_LA_MAIN, { question: `Un\nvélo ${"cargo ".repeat(200)}` }]));
    const [{ texte }] = await retenus(s);
    expect([texte.length <= QUESTION_MAX, texte.startsWith("Un vélo cargo cargo")]).toEqual([true, true]);
  });

  it("aucun geste demandé dans la même réponse ne part, avant elle comme après", async () => {
    for (const l of [[[M_PRIX, { prestation: "a" }], [PASSER_LA_MAIN, { question: QUESTION }]], [[PASSER_LA_MAIN, { question: QUESTION }], [M_PRIX, { prestation: "a" }]]] as [string, Json][][]) {
      const s = await avecGestes();
      const avant = (await s.parties("liste")).length;
      await s.prevoir(demande(...l));
      expect((await s.demander("Combien ?")).lus).toEqual([TEXTES.main]);
      expect([await s.parties("geste"), (await s.parties("liste")).length - avant, await s.issues(), await s.tours(), await retenus(s)]).toEqual([[], 0, [], ["question"], [RETENUE]]);
    }
  });

  it.each([["un geste", 1], ["tous ses gestes", GESTES_MAX]])("après %s aussi", async (_, n) => {
    const s = await avecGestes();
    await s.relais({ reponses: Array(n).fill(rendu({ prix: 90, monnaie: "EUR" })) });
    await s.prevoir(...Array(n).fill(demande([M_PRIX, { prestation: "a" }])), MAIN);
    expect((await s.demander("Combien ?")).lus).toEqual([TEXTES.main]);
    expect([(await s.parties("geste")).length, await s.sql("SELECT issue, cout FROM tours"), await conversation(s), await retenus(s)]).toEqual([n, [{ issue: "question", cout: 500 * (n + 1) }], A_REPONDRE, [RETENUE]]);
  });
});

describe("une réponse qui ne vaut pas par ailleurs reste ce qu'elle est", () => {
  it.each<[string, Json, string, string]>([
    ["d'une autre route", { route: "exterieur" }, "route_refusee", TEXTES.panne],
    ["remplacée par la réponse neutre", { identite: true }, "identite", TEXTES.identite],
    ["au plafond de la passerelle", { motif: "plafond-maison" }, "plafond_passerelle", TEXTES.panne],
    ["finie autrement", { arret: "fin" }, "panne", TEXTES.panne],
    ["dont l'appel n'a pas d'arguments", { blocs: [{ type: "outil", id: "o0", nom: PASSER_LA_MAIN }] }, "panne", TEXTES.panne],
    ["dont un autre appel est mal formé", { blocs: [...MAIN.blocs, { type: "outil", id: 3, nom: M_PRIX, entree: {} }] }, "panne", TEXTES.panne],
    ["qui demande plus d'outils que la borne", { blocs: Array(2 * GESTES_MAX + 1).fill(MAIN.blocs[0]) }, "panne", TEXTES.panne],
  ])("%s", async (_, plus, issue, texte) => {
    const { s, personne } = await tour({ ...MAIN, ...plus });
    expect([await s.lus(personne), await s.tours(), await retenus(s)]).toEqual([[TEXTES.mention, texte], [issue], []]);
  });

  it("sans geste, un autre outil est une panne, et le modèle ne se rappelle pas", async () => {
    const { s, personne } = await tour(demande([M_PRIX, { prestation: "a" }]));
    expect([await s.lus(personne), await s.tours(), (await s.recues()).length]).toEqual([[TEXTES.mention, TEXTES.panne], ["panne"], 1]);
  });
});

describe("pendant que le modèle compose", () => {
  async function pendant(porte: string, faire: (s: Servie, personne: string) => Promise<unknown>) {
    const s = await servie();
    const { personne } = await s.ecrire("Vous réparez les vélos cargo ?");
    await s.prevoir({ ...MAIN, porte });
    const passage = s.passer();
    await s.attendre(1);
    await faire(s, personne);
    await ouvrirPorte(porte);
    await passage;
    return { s, personne };
  }

  it.each<[string, (s: Servie, personne: string) => Promise<unknown>, string, string]>([
    ["un autre message", (s, p) => s.ecrire("Et les tandems ?", p), "depasse", "agent"],
    ["la main prise", (s) => s.i.essaiPrendre(1), "main_prise", "humain"],
    ["la coupure", (s) => s.i.couper(), "coupure", "a_repondre"],
  ])("%s : ni texte ni question ne s'écrit", async (nom, faire, issue, etat) => {
    const { s, personne } = await pendant(`question-${nom}`, faire);
    expect([await s.tours(), await s.lus(personne), (await conversation(s)).etat, await retenus(s)]).toEqual([[issue], [], etat, []]);
  });
});

describe("qui lit la question", () => {
  it("l'équipe, avec les messages ; le signal ne porte que la raison", async () => {
    const q = await equipe();
    await q.prevoir(MAIN);
    const { personne } = await q.ecrire("Vous réparez les vélos cargo ?");
    await q.passer();
    const { corps } = await q.appeler("/v1/equipe/messages", { conversation: rang(1) });
    expect([corps.etat, corps.messages.map((m: Json) => [m.auteur, m.regle, m.etat, m.motif, m.texte])]).toEqual(["a_repondre", [
      ["personne", null, "recu", null, "Vous réparez les vélos cargo ?"],
      ["regle", "mention", "envoye", null, TEXTES.mention],
      ["agent", null, "retenu", "question", QUESTION],
      ["regle", "main", "envoye", null, TEXTES.main],
    ]]);
    expect((await q.appeler("/v1/equipe/file", { etat: "a_repondre" })).corps.conversations).toMatchObject([{ conversation: rang(1), raison: "question" }]);
    const signal = { rang: rang(1), genre: "main_a_prendre", le: q.heure, canal: "essai", personne, conversation: rang(1), message: rang(4), details: { raison: "question" } };
    expect([await q.remis(), (await q.appeler("/v1/equipe/signaux")).corps.signaux]).toEqual([[signal], [signal]]);
    const [{ donnees_c }] = await q.sql("SELECT donnees_c FROM signaux");
    expect(JSON.parse(await q.i.essaiClair(donnees_c, "signaux:1:donnees"))).toEqual({ canal: "essai", personne, raison: "question" });
    // L'export la rend comme tout message ; l'effacement de la personne l'emporte.
    expect((await q.appeler("/v1/export", { table: "messages" })).corps.lignes[2]).toMatchObject({ etat: "retenu", motif: "question", texte: QUESTION });
    expect((await q.appeler("/v1/administration/effacer", {}, { personne })).statut).toBe(200);
    expect(await q.sql("SELECT id FROM messages")).toEqual([]);
  });

  it("jamais la personne, ni le modèle au tour suivant", async () => {
    const { s, personne } = await tour(MAIN);
    await s.i.essaiRendre(1);
    await s.ecrire("Bonjour ?", personne);
    await s.passer();
    expect(JSON.stringify(await s.lus(personne))).not.toContain(QUESTION);
    expect([await s.tours(), JSON.stringify((await s.recues()).at(-1)!.nouveaux).includes(QUESTION)]).toEqual([["question", "repondu"], false]);
  });
});
