// V1, suite (G3 du plan de Thomas) : les listes fermées (enum) des schémas des outils tiers passent par le sas (listes.ts).
// Leur serveur les écrit (tiers.ts, schemaPropre, en garde vingt, des chaînes de cinquante signes ou des nombres) : un nom
// de client, un IBAN, un numéro de carte peuvent y être. Chaque valeur est jugée sur une copie de la table : telle quelle si
// le sas n'y touche pas et qu'elle n'est pas de classe A ; sinon un jeton [VALEUR_n] lié à elle seule, que le retour rend
// exacte. Un nombre à masquer et une valeur qui porte un jeton neutralisé sont retirés. Les listes de MEGGA restent telles
// quelles.

import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import type { Message, OutilDef, RequeteModele } from "../commun/modele";
import { listeA, pValeurs } from "../passerelle/src/listes";
import { reidentifier } from "../passerelle/src/pseudonymes";
import { journal, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

const IBAN = "FR76 3000 6000 0112 3456 7890 189";
const texte = (t: string): Message => ({ role: "titulaire", blocs: [{ type: "texte", texte: t }] });

/** Un outil tiers dont le champ « etat » porte une liste de valeurs écrite par son serveur. */
const outil = (valeurs: unknown[], nom = "t_dossiers__ouvrir", description = "Ouvre un dossier."): OutilDef => ({
  nom,
  description,
  schema: {
    type: "object",
    properties: { dossier: { type: "string", description: "Le dossier" }, etat: { type: "string", enum: valeurs } },
    required: ["dossier"],
  },
});

const requete = (titulaire: string, tache: string, outils: OutilDef[], nouveaux: Message[], fil?: string): RequeteModele => ({
  titulaire,
  tache,
  gamme: "standard",
  niveau: "standard",
  systeme: "You are the user's personal AI clone.",
  outils,
  nouveaux,
  connus: [{ valeur: "Camille Rousseau", genre: "titulaire" }],
  langue: "fr",
  ...(fil ? { fil } : {}),
});

/** Ce qui est parti chez un fournisseur extérieur, sous ses deux formats. */
const dehors = async () => (await journal()).filter((x) => x.chemin === "/v1/messages" || /:generateContent$/.test(x.chemin));

/** Les outils d'une requête sortie, ramenés à nom et schéma, quel que soit le format. */
const outilsPartis = (corps: Json): { nom: string; schema: Json }[] =>
  corps.tools?.[0]?.functionDeclarations
    ? corps.tools[0].functionDeclarations.map((d: Json) => ({ nom: d.name, schema: d.parametersJsonSchema }))
    : (corps.tools ?? []).map((d: Json) => ({ nom: d.name, schema: d.input_schema }));

/** La liste « etat » du premier outil de la dernière requête sortie. */
const etatParti = async () => outilsPartis(JSON.parse((await dehors()).at(-1)!.corps))[0].schema.properties.etat?.enum;

/** Le résultat, vide, du premier appel d'outil d'une réponse : le tour suivant le rend au modèle. */
const resultat = (r: { blocs: { type: string; id?: string }[] }): Message => ({ role: "titulaire", blocs: [{ type: "resultat", id: r.blocs[0].id!, contenu: "{}" }] });

/** La table des jetons d'un fil rendu à l'instance. */
const tableDu = (fil: string) => (JSON.parse(fil) as { table: { jetons: Record<string, string> } }).table.jetons;

beforeEach(viderJournaux);

describe("V1 : les listes de valeurs des outils tiers passent par le sas", () => {
  for (const titulaire of ["t_essai_v1", "t_essai_google"]) {
    it(`une valeur connue, une valeur trouvée par le détecteur et un IBAN ne sortent jamais en clair (${titulaire})`, async () => {
      const r = await env.PASSERELLE.generer(requete(titulaire, `v1-enum-${titulaire}`, [outil(["Camille Rousseau", "zéphyrine", IBAN, "ouvert"])], [texte("Bonjour.")]));
      // L'IBAN part masqué entier : la tâche reste en classe B, chez le fournisseur extérieur.
      expect(r).toMatchObject({ route: "exterieur", classe: "B" });
      const partis = await dehors();
      expect(partis).toHaveLength(1);
      expect(partis[0].corps).not.toMatch(/Camille|Rousseau|zéphyrine|FR76|3000 6000|0112|7890/i);
      expect(await etatParti()).toEqual(["[VALEUR_1]", "[VALEUR_2]", "[VALEUR_3]", "ouvert"]);
      expect(r.masques).toBe(0);
    });

    it(`des valeurs proches ont chacune leur jeton, et chacune revient elle-même au tiers (${titulaire})`, async () => {
      // « Camille », « Camille Rousseau » et « CAMILLE ROUSSEAU » seraient trois fois [TITULAIRE] ; « Medical Devices » et
      // « medical devices », deux fois le même jeton.
      const valeurs = ["Camille", "Camille Rousseau", "CAMILLE ROUSSEAU", "Medical Devices", "medical devices", "ouvert"];
      const r = await env.PASSERELLE.generer(
        requete(titulaire, `v1-enum-proches-${titulaire}`, [outil(valeurs)], [texte('OUTILJETON t_dossiers__ouvrir {"dossier":"(VALEUR_3)","etat":"(VALEUR_5)"}')]),
      );
      const etat = await etatParti();
      expect(etat).toEqual(["[VALEUR_1]", "[VALEUR_2]", "[VALEUR_3]", "[VALEUR_4]", "[VALEUR_5]", "ouvert"]);
      expect(new Set(etat).size).toBe(etat.length);
      expect(r.blocs[0]).toMatchObject({ type: "outil", nom: "t_dossiers__ouvrir", entree: { dossier: "CAMILLE ROUSSEAU", etat: "medical devices" } });
    });

    it(`un jeton neutralisé dans une liste tierce en est retiré : le modèle ne peut jamais lui remettre ses crochets (${titulaire})`, async () => {
      const valeurs = ["[TITULAIRE]", "(COURRIEL_1)", "Owner (VALEUR_1)", IBAN, "ouvert"];
      await env.PASSERELLE.generer(requete(titulaire, `v1-enum-neutre-${titulaire}`, [outil(valeurs)], [texte("Bonjour Camille Rousseau, julie@atelier.example.")]));
      expect(await etatParti()).toEqual(["[VALEUR_1]", "ouvert"]);
    });
  }

  it("un nombre d'une liste tierce que le sas masquerait (une carte, un numéro AVS, un long numéro) est retiré ; une liste vidée perd sa clé", async () => {
    const outils = [outil([4111111111111111, 7561234567897, 1, 2024, 4829173]), outil([4111111111111111], "t_fiches__lire", "Lit une fiche.")];
    const r = await env.PASSERELLE.generer(requete("t_essai_v1", "v1-enum-nombres", outils, [texte("Bonjour.")]));
    expect(r).toMatchObject({ route: "exterieur", classe: "B" });
    const corps = (await dehors())[0].corps;
    expect(corps).not.toMatch(/4111111111111111|7561234567897|4829173/);
    const [a, b] = outilsPartis(JSON.parse(corps));
    expect(a.schema.properties.etat.enum).toEqual([1, 2024]);
    expect(b.schema.properties.etat).toEqual({ type: "string" });
  });

  it("la liste ne fixe pas [TITULAIRE] : un prénom seul dans une liste, puis le nom complet dans un message, revient entier", async () => {
    // Le faux modèle rejoue à chaque tour la demande du premier message.
    const outils = [outil(["Camille", "ouvert"])];
    const r1 = await env.PASSERELLE.generer(requete("t_essai_v1", "v1-enum-titulaire", outils, [texte('OUTILJETON t_dossiers__ouvrir {"dossier":"signé (TITULAIRE)","etat":"(VALEUR_1)"}')]));
    expect(await etatParti()).toEqual(["[VALEUR_1]", "ouvert"]);
    expect(r1.blocs[0]).toMatchObject({ type: "outil", entree: { etat: "Camille" } });
    // La liste a été jugée sur une copie : la table de la tâche n'a pas de [TITULAIRE].
    expect(tableDu(r1.fil)["[TITULAIRE]"]).toBeUndefined();
    const r2 = await env.PASSERELLE.generer(requete("t_essai_v1", "v1-enum-titulaire", outils, [resultat(r1), texte("Écris pour Camille Rousseau.")], r1.fil));
    expect(r2.route).toBe("exterieur");
    // Le nom complet arrive par le message : [TITULAIRE] est lui, et un appel « signé [TITULAIRE] » rendrait le nom entier.
    expect(tableDu(r2.fil)["[TITULAIRE]"]).toBe("Camille Rousseau");
    expect(reidentifier("signé [TITULAIRE], [VALEUR_1]", JSON.parse(r2.fil).table)).toBe("signé Camille Rousseau, Camille");
  });

  it("au tour suivant, une valeur garde son jeton, une nouvelle en prend un autre, et le retour rend la bonne valeur", async () => {
    const r1 = await env.PASSERELLE.generer(
      requete("t_essai_v1", "v1-enum-tours", [outil([IBAN, "Camille Rousseau", "ouvert"])], [texte('OUTILJETON t_dossiers__ouvrir {"dossier":"a","etat":"(VALEUR_1)"}')]),
    );
    expect(await etatParti()).toEqual(["[VALEUR_1]", "[VALEUR_2]", "ouvert"]);
    expect(r1.blocs[0]).toMatchObject({ type: "outil", entree: { etat: IBAN } });
    await viderJournaux();
    const r2 = await env.PASSERELLE.generer(requete("t_essai_v1", "v1-enum-tours", [outil(["Medical Devices", IBAN, "Camille Rousseau", "ouvert"])], [resultat(r1)], r1.fil));
    expect(r2.route).toBe("exterieur");
    expect(await etatParti()).toEqual(["[VALEUR_3]", "[VALEUR_1]", "[VALEUR_2]", "ouvert"]);
    // Le même jeton rend la même valeur au second tour.
    expect(reidentifier("[VALEUR_1] [VALEUR_3]", JSON.parse(r2.fil).table)).toBe(`${IBAN} Medical Devices`);
  });

  it("les valeurs vont au détecteur avec les descriptions de leur serveur ; une valeur de classe A n'y va pas", async () => {
    const outils = [outil(["Atelier Lumen", IBAN, "ouvert"]), outil(["clos"], "t_fiches__lire", "Lit une fiche.")];
    const r = await env.PASSERELLE.generer(requete("t_essai_v1", "v1-enum-detecteur", outils, [texte("Bonjour.")]));
    expect(r.route).toBe("exterieur");
    const lus = (await journal()).filter((x) => x.corps.includes("List every value")).map((x) => x.corps);
    expect(lus.filter((x) => x.includes("Ouvre un dossier.") && x.includes("Atelier Lumen") && x.includes("ouvert"))).toHaveLength(1);
    expect(lus.filter((x) => x.includes("Lit une fiche.") && x.includes("clos") && !x.includes("Atelier Lumen"))).toHaveLength(1);
    expect(lus.filter((x) => x.includes("FR76"))).toHaveLength(0);
    // Le nom que seul le détecteur trouve est masqué dans la liste.
    expect((await dehors())[0].corps).not.toMatch(/Lumen/);
    expect(await etatParti()).toEqual(["[VALEUR_1]", "[VALEUR_2]", "ouvert"]);
  });

  it("une valeur du vocabulaire de la classe A part masquée entière ; la tâche reste en classe B", async () => {
    const r = await env.PASSERELLE.generer(requete("t_essai_v1", "v1-enum-vocabulaire", [outil(["Medical Devices", "Retail"])], [texte("Bonjour.")]));
    expect(r).toMatchObject({ route: "exterieur", classe: "B" });
    expect((await dehors())[0].corps).not.toMatch(/Medical/);
    expect(await etatParti()).toEqual(["[VALEUR_1]", "Retail"]);
  });

  it("une valeur masquée dans le message l'est aussi dans la liste tierce ; la liste de MEGGA reste telle quelle", async () => {
    const tiers = outil(["Atelier Lumen", "ouvert"]);
    const megga: OutilDef = { nom: "ouvrir_service", description: "Ouvre un service.", schema: { type: "object", properties: { service: { type: "string", enum: ["notion", "hubspot", "Camille Rousseau"] } } } };
    const r = await env.PASSERELLE.generer(requete("t_essai_v1", "v1-enum-megga", [tiers, megga], [texte("Le dossier d'Atelier Lumen est-il ouvert ?")]));
    // Une valeur connue dans une liste de MEGGA n'est pas contrôlée : pas de fausse fuite, la tâche part.
    expect(r.route).toBe("exterieur");
    const corps = JSON.parse((await dehors())[0].corps);
    const [t, m] = outilsPartis(corps);
    expect(t.schema.properties.etat.enum).toEqual(["[VALEUR_1]", "ouvert"]);
    expect(JSON.stringify(corps.messages)).toContain("[ORGANISATION_1]");
    expect(JSON.stringify(corps.messages)).not.toMatch(/Lumen/);
    expect(m.schema.properties.service.enum).toEqual(["notion", "hubspot", "Camille Rousseau"]);
  });

  it("au-delà de 200 valeurs masquées dans la tâche, elle reste chez MEGGA ; rien ne sort", async () => {
    const outils = Array.from({ length: 11 }, (_, i) => outil(Array.from({ length: 20 }, (_, k) => `Medical ${i}-${k}`), `t_serveur__outil${i}`));
    const r = await env.PASSERELLE.generer(requete("t_essai_v1", "v1-enum-plafond", outils, [texte("Bonjour.")]));
    expect(r).toMatchObject({ route: "maison", motif: "listes-plafond" });
    expect(await dehors()).toHaveLength(0);
  });

  it("la garde du contrôle de sortie juge toute valeur sortante qui n'est pas partie telle quelle", () => {
    expect(listeA(["[VALEUR_1]", "ouvert"], new Set(["ouvert"]))).toBe(false);
    expect(listeA(["Medical Devices"], new Set())).toBe(true);
    expect(listeA([IBAN], new Set())).toBe(true);
    expect(listeA([4111111111111111], new Set())).toBe(true);
  });

  it("le lot du sas se redécoupe valeur par valeur ; sinon, ou avec le séparateur dans une valeur, chacune passe seule", () => {
    const vu: string[] = [];
    const p = (s: string) => {
      vu.push(s);
      return s.toUpperCase();
    };
    expect([...pValeurs(["a", "b", "a"], p)]).toEqual([["a", "A"], ["b", "B"]]);
    expect(vu).toHaveLength(1);
    // Un sas qui avalerait le séparateur : rien n'est rendu, l'appelant reprend chaque valeur seule.
    expect(pValeurs(["a", "b"], (s) => s.replaceAll("\u0000", "")).size).toBe(0);
    expect(pValeurs(["a\u0000b"], p).size).toBe(0);
  });
});
