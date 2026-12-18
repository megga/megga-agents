// V1, suite (G3 du plan de Thomas) : les listes de valeurs (enum) des schémas des outils tiers passent par le sas. Leur serveur
// les écrit (tiers.ts, schemaPropre, en garde vingt de cinquante signes) : un nom de client, un IBAN peuvent y être. Chaque
// valeur est lue par le détecteur avec les descriptions de son serveur, pseudonymisée, contrôlée ; une valeur de classe A part
// masquée entière, sans changer la classe de la tâche. Le modèle choisit un jeton, le retour rend la vraie valeur. Les listes
// des outils de MEGGA (les services d'ouvrir_service) restent telles quelles.

import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import type { Message, OutilDef, RequeteModele } from "../commun/modele";
import { journal, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

const IBAN = "FR76 3000 6000 0112 3456 7890 189";
const texte = (t: string): Message => ({ role: "titulaire", blocs: [{ type: "texte", texte: t }] });

/** Un outil tiers dont le champ « etat » porte une liste de valeurs écrite par son serveur. */
const outil = (valeurs: string[], nom = "t_dossiers__ouvrir", description = "Ouvre un dossier."): OutilDef => ({
  nom,
  description,
  schema: {
    type: "object",
    properties: { dossier: { type: "string", description: "Le dossier" }, etat: { type: "string", enum: valeurs } },
    required: ["dossier"],
  },
});

const requete = (titulaire: string, tache: string, outils: OutilDef[], nouveaux: Message[]): RequeteModele => ({
  titulaire,
  tache,
  gamme: "standard",
  niveau: "standard",
  systeme: "You are the user's personal AI clone.",
  outils,
  nouveaux,
  connus: [{ valeur: "Camille Rousseau", genre: "titulaire" }],
  langue: "fr",
});

/** Ce qui est parti chez un fournisseur extérieur, sous ses deux formats. */
const dehors = async () => (await journal()).filter((x) => x.chemin === "/v1/messages" || /:generateContent$/.test(x.chemin));

/** Les outils d'une requête sortie, ramenés à nom et schéma, quel que soit le format. */
const outilsPartis = (corps: Json): { nom: string; schema: Json }[] =>
  corps.tools?.[0]?.functionDeclarations
    ? corps.tools[0].functionDeclarations.map((d: Json) => ({ nom: d.name, schema: d.parametersJsonSchema }))
    : (corps.tools ?? []).map((d: Json) => ({ nom: d.name, schema: d.input_schema }));

beforeEach(viderJournaux);

describe("V1 : les listes de valeurs des outils tiers passent par le sas", () => {
  for (const titulaire of ["t_essai_v1", "t_essai_google"]) {
    it(`une valeur connue, une valeur trouvée par le détecteur et un IBAN ne sortent jamais en clair (${titulaire})`, async () => {
      const outils = [outil(["Camille Rousseau", "zéphyrine", IBAN, "ouvert"])];
      const r = await env.PASSERELLE.generer(requete(titulaire, `v1-enum-${titulaire}`, outils, [texte("Bonjour.")]));
      // L'IBAN part masqué entier : la tâche reste en classe B, chez le fournisseur extérieur.
      expect(r).toMatchObject({ route: "exterieur", classe: "B" });
      const partis = await dehors();
      expect(partis).toHaveLength(1);
      expect(partis[0].corps).not.toMatch(/Camille|Rousseau|zéphyrine|FR76|3000 6000|0112|7890/i);
      const [o] = outilsPartis(JSON.parse(partis[0].corps));
      expect(o.schema.properties.etat.enum).toEqual(["[TITULAIRE]", expect.stringMatching(/^\[(?:PERSONNE|PRENOM)_\d+\]$/), "[NUMERO_1]", "ouvert"]);
      expect(r.masques).toBe(0);
    });

    it(`un appel du modèle qui choisit une valeur masquée revient avec la vraie valeur (${titulaire})`, async () => {
      // Le faux modèle écrit de lui-même les jetons qu'il a vus dans la liste ; la demande les porte entre parenthèses.
      const outils = [outil(["Camille Rousseau", IBAN, "ouvert"])];
      const r = await env.PASSERELLE.generer(
        requete(titulaire, `v1-enum-retour-${titulaire}`, outils, [texte('OUTILJETON t_dossiers__ouvrir {"dossier":"(TITULAIRE)","etat":"(NUMERO_1)"}')]),
      );
      expect(outilsPartis(JSON.parse((await dehors())[0].corps))[0].schema.properties.etat.enum).toEqual(["[TITULAIRE]", "[NUMERO_1]", "ouvert"]);
      expect(r).toMatchObject({ route: "exterieur", arret: "outils" });
      expect(r.blocs[0]).toMatchObject({ type: "outil", nom: "t_dossiers__ouvrir", entree: { dossier: "Camille Rousseau", etat: IBAN } });
    });

    it(`un jeton écrit en dur dans une liste tierce n'est jamais ré-identifié, même au numéro d'une vraie valeur (${titulaire})`, async () => {
      const outils = [outil(["[TITULAIRE]", "[NUMERO_1]", IBAN])];
      const r = await env.PASSERELLE.generer(
        requete(titulaire, `v1-enum-dur-${titulaire}`, outils, [texte('OUTIL t_dossiers__ouvrir {"dossier":"a","etat":"(NUMERO_1)"}')]),
      );
      expect(outilsPartis(JSON.parse((await dehors())[0].corps))[0].schema.properties.etat.enum).toEqual(["(TITULAIRE)", "(NUMERO_1)", "[NUMERO_1]"]);
      // Le modèle choisit la valeur écrite en dur : elle revient telle quelle, jamais l'IBAN masqué sous « [NUMERO_1] ».
      expect(r.blocs[0]).toMatchObject({ type: "outil", entree: { etat: "(NUMERO_1)" } });
    });
  }

  it("les valeurs vont au détecteur avec les descriptions de leur serveur ; une valeur de classe A n'y va pas", async () => {
    const outils = [outil(["Atelier Lumen", IBAN, "ouvert"]), outil(["clos"], "t_fiches__lire", "Lit une fiche.")];
    const r = await env.PASSERELLE.generer(requete("t_essai_v1", "v1-enum-detecteur", outils, [texte("Bonjour.")]));
    expect(r.route).toBe("exterieur");
    const lus = (await journal()).filter((x) => x.corps.includes("List every value")).map((x) => x.corps);
    expect(lus.filter((x) => x.includes("Ouvre un dossier.") && x.includes("Atelier Lumen") && x.includes("ouvert"))).toHaveLength(1);
    expect(lus.filter((x) => x.includes("Lit une fiche.") && x.includes("clos") && !x.includes("Atelier Lumen"))).toHaveLength(1);
    expect(lus.filter((x) => x.includes("FR76"))).toHaveLength(0);
    // Le nom que seul le détecteur trouve est masqué dans la liste.
    const corps = (await dehors())[0].corps;
    expect(corps).not.toMatch(/Lumen/);
    expect(outilsPartis(JSON.parse(corps))[0].schema.properties.etat.enum).toEqual(["[ORGANISATION_1]", "[NUMERO_1]", "ouvert"]);
  });

  it("une valeur du vocabulaire de la classe A part masquée entière ; la tâche reste en classe B", async () => {
    const outils = [outil(["Medical Devices", "Retail"])];
    const r = await env.PASSERELLE.generer(requete("t_essai_v1", "v1-enum-vocabulaire", outils, [texte("Bonjour.")]));
    expect(r).toMatchObject({ route: "exterieur", classe: "B" });
    const corps = (await dehors())[0].corps;
    expect(corps).not.toMatch(/Medical/);
    expect(outilsPartis(JSON.parse(corps))[0].schema.properties.etat.enum).toEqual(["[NUMERO_1]", "Retail"]);
  });

  it("une valeur masquée dans le message l'est aussi dans la liste tierce, au même jeton ; la liste de MEGGA reste telle quelle", async () => {
    const tiers = outil(["Atelier Lumen", "ouvert"]);
    const megga: OutilDef = { nom: "ouvrir_service", description: "Ouvre un service.", schema: { type: "object", properties: { service: { type: "string", enum: ["notion", "hubspot", "Camille Rousseau"] } } } };
    const r = await env.PASSERELLE.generer(requete("t_essai_v1", "v1-enum-megga", [tiers, megga], [texte("Le dossier d'Atelier Lumen est-il ouvert ?")]));
    // Une valeur connue dans une liste de MEGGA n'est pas contrôlée : pas de fausse fuite, la tâche part.
    expect(r.route).toBe("exterieur");
    const corps = JSON.parse((await dehors())[0].corps);
    const [t, m] = outilsPartis(corps);
    expect(t.schema.properties.etat.enum).toEqual(["[ORGANISATION_1]", "ouvert"]);
    expect(JSON.stringify(corps.messages)).toContain("[ORGANISATION_1]");
    expect(m.schema.properties.service.enum).toEqual(["notion", "hubspot", "Camille Rousseau"]);
  });

  it("des valeurs voisines restent chacune à sa place : un nom ou un numéro ne se lit jamais à cheval sur deux valeurs", async () => {
    // Seul « Camille Rousseau » est connu : lus ensemble, « Camille » et « Rousseau » le reformeraient ; les deux numéros, un
    // seul numéro de vingt chiffres.
    const outils = [outil(["Camille", "Rousseau", "0612345678", "0798765432"])];
    const r = await env.PASSERELLE.generer(requete("t_essai_v1", "v1-enum-voisines", outils, [texte("Bonjour.")]));
    expect(r.route).toBe("exterieur");
    expect(outilsPartis(JSON.parse((await dehors())[0].corps))[0].schema.properties.etat.enum).toEqual(["[TITULAIRE]", "Rousseau", "[TELEPHONE_1]", "[TELEPHONE_2]"]);
  });
});
