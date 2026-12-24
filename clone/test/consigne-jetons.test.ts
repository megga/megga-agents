// La phrase qui dit au modèle extérieur ce que sont les jetons du sas (passerelle/src/consigne-jetons.ts) : elle part à la fin
// des consignes stables chez chacun des deux fournisseurs, une fois et la même à chaque tour ; jamais chez les modèles maison,
// qui lisent les vraies valeurs ; ses jetons d'exemple ne sont ni des masques, ni des entrées de la table, ni une fuite.

import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import type { Message, RequeteModele } from "../commun/modele";
import { CONSIGNE_JETONS } from "../passerelle/src/consigne-jetons";
import { reidentifier, type Table } from "../passerelle/src/pseudonymes";
import { coutMaximal, lirePrix } from "../passerelle/src/tresorerie";
import { journal, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

const STABLE = "You are the user's personal AI clone.";
const VARIABLE = "Local time: 09:00.";
const texte = (t: string): Message => ({ role: "titulaire", blocs: [{ type: "texte", texte: t }] });
const requete = (titulaire: string, demande: string, plus: Partial<RequeteModele> = {}): RequeteModele => ({
  titulaire,
  tache: `tache-${crypto.randomUUID()}`,
  gamme: "standard",
  niveau: "standard",
  systeme: STABLE,
  variable: VARIABLE,
  outils: [],
  nouveaux: [texte(demande)],
  connus: [],
  langue: "fr",
  ...plus,
});
const generer = (r: RequeteModele) => env.PASSERELLE.generer(r);
const caisse = (nom: string) => env.TRESORERIE_ESSAI.get(env.TRESORERIE_ESSAI.idFromName(nom));

/** Les requêtes parties chez un fournisseur extérieur : le corps entier, et ses consignes, partie stable puis partie du tour. */
const dehors = async () =>
  (await journal())
    .filter((x) => x.chemin === "/v1/messages" || /:generateContent$/.test(x.chemin))
    .map((x) => {
      const corps = JSON.parse(x.corps) as Json;
      return { corps, consignes: ((corps.system ?? corps.systemInstruction.parts) as Json[]).map((b) => b.text as string) };
    });
/** Les requêtes parties chez les modèles maison, détecteur d'entités compris. */
const enMaison = async () => (await journal()).filter((x) => x.chemin.endsWith("/chat/completions")).map((x) => x.corps);

const fois = (t: string, x: string) => t.split(x).length - 1;
/** La phrase telle qu'elle se lit dans un corps JSON. */
const ECRITE = JSON.stringify(CONSIGNE_JETONS).slice(1, -1);
const JETONS_CITES = CONSIGNE_JETONS.match(/\[[A-Z_]+\d*\]/g) ?? [];

/** Un tarif de la passerelle d'essai, lu dans la configuration des essais : le changer là-bas suffit. */
const [CONFIG] = Object.values(import.meta.glob("../vitest.config.ts", { query: "?raw", import: "default", eager: true }) as Record<string, string>);
const tarif = (nom: string) => lirePrix(CONFIG.match(new RegExp(`\\b${nom}: "([^"]+)"`))?.[1]);

beforeEach(viderJournaux);

for (const [nom, titulaire, fournisseur] of [
  ["le premier fournisseur", "t_essai_consigne", "anthropic"],
  ["le second fournisseur", "t_essai_google", "google"],
] as const)
  describe(`la phrase des jetons chez ${nom}`, () => {
    it("part une fois, au bout des consignes stables, ses crochets intacts", async () => {
      expect(await generer(requete(titulaire, "Bonjour."))).toMatchObject({ route: "exterieur", arret: "fin" });
      const envois = await dehors();
      expect(envois).toHaveLength(1);
      expect(envois[0].consignes).toEqual([`${STABLE}\n\n${CONSIGNE_JETONS}`, VARIABLE]);
      expect(fois(JSON.stringify(envois[0].corps), ECRITE)).toBe(1);
      expect(JETONS_CITES.length).toBeGreaterThan(0);
    });

    it("ses jetons d'exemple ne sont ni des masques, ni des entrées de la table, ni une fuite", async () => {
      const rien = await generer(requete(titulaire, "Bonjour."));
      expect(rien).toMatchObject({ route: "exterieur", masques: 0 });
      expect(rien.motif).toBeUndefined();
      expect((JSON.parse(rien.fil) as Json).table.jetons).toEqual({});
      // Un vrai nom prend le numéro 1, jamais celui de l'exemple : recopié dans une réponse, l'exemple ne rend le nom de personne.
      expect(JETONS_CITES).toEqual(["[PERSONNE_0]", "[ORGANISATION_0]"]);
      const une = await generer(requete(titulaire, "Rappelle Paul Durand.", { connus: [{ valeur: "Paul Durand", genre: "personne" }] }));
      expect(une).toMatchObject({ route: "exterieur", masques: 1 });
      expect(une.motif).toBeUndefined();
      const { table } = JSON.parse(une.fil) as Json;
      expect(table.jetons).toEqual({ "[PERSONNE_1]": "Paul Durand" });
      expect(reidentifier(CONSIGNE_JETONS, table as Table)).toBe(CONSIGNE_JETONS);
      for (const { consignes } of await dehors()) expect(fois(consignes[0], CONSIGNE_JETONS)).toBe(1);
    });

    it("les consignes stables sont les mêmes d'un tour à l'autre, et d'une tâche à l'autre", async () => {
      const un = requete(titulaire, "Écris à paul@exemple.fr.");
      const r = await generer(un);
      await generer({ ...un, variable: "Local time: 09:01.", nouveaux: [texte("Et à julie@exemple.fr.")], fil: r.fil });
      await generer(requete(titulaire, "Rappelle le 06 12 34 56 78."));
      const stables = (await dehors()).map((x) => x.consignes[0]);
      expect(stables).toHaveLength(3);
      expect(new Set(stables)).toEqual(new Set([`${STABLE}\n\n${CONSIGNE_JETONS}`]));
    });

    it("un tour rejoué au palier standard la porte aussi, une fois", async () => {
      expect(await generer(requete(titulaire, "ÉCHOUE-LÉGER Bonjour."))).toMatchObject({ palier: "standard", montee: "echec" });
      expect((await dehors()).map((x) => fois(JSON.stringify(x.corps), ECRITE))).toEqual([1, 1]);
    });

    it("le détecteur d'entités, un modèle maison, ne la lit pas", async () => {
      await generer(requete(titulaire, "Bonjour."));
      expect((await dehors()).map((x) => fois(x.consignes[0], CONSIGNE_JETONS))).toEqual([1]);
      const lus = await enMaison();
      expect(lus.length).toBeGreaterThan(0);
      for (const corps of lus) expect(corps).not.toContain(ECRITE);
    });

    it("au plafond du jour, la tâche passe aux modèles maison sans elle", async () => {
      const c = caisse(fournisseur);
      const { depense, reserve } = await c.etat();
      const id = await c.reserver(50_000_000 - depense - reserve, 50_000_000);
      try {
        expect(await generer(requete(titulaire, "Bonjour."))).toMatchObject({ route: "maison", motif: "plafond-fournisseur" });
      } finally {
        await c.regler(id, 0);
      }
      expect(await dehors()).toEqual([]);
      const lus = await enMaison();
      expect(lus.some((corps) => corps.includes(STABLE))).toBe(true);
      for (const corps of lus) expect(corps).not.toContain(ECRITE);
    });
  });

describe("la phrase des jetons et les modèles maison", () => {
  for (const [nom, demande, plus] of [
    ["au niveau strict", "Bonjour.", { niveau: "strict" }],
    ["un travail simple", "Bonjour.", { gamme: "simple" }],
    ["une donnée de classe A", "Mon IBAN est le FR76 3000 6000 0112 3456 7890 189.", {}],
  ] as [string, string, Partial<RequeteModele>][])
    it(`${nom} : elle ne part pas`, async () => {
      expect(await generer(requete("t_essai_consigne", demande, plus))).toMatchObject({ route: "maison" });
      expect(await dehors()).toEqual([]);
      const lus = await enMaison();
      expect(lus.some((corps) => corps.includes(STABLE))).toBe(true);
      for (const corps of lus) expect(corps).not.toContain(ECRITE);
    });
});

it("la réservation du coût la compte", async () => {
  // Une connexion qui tombe règle les deux appels (léger, puis standard) à leur coût maximal : ce qui a été réservé.
  const avant = (await caisse("google").etat()).depense;
  await generer(requete("t_essai_google", "COUPURE-GOOGLE Bonjour."));
  const signes = JSON.stringify([`${STABLE}\n\n${CONSIGNE_JETONS}`, VARIABLE, [], [{ role: "user", content: [{ type: "text", text: "COUPURE-GOOGLE Bonjour." }] }], []]).length;
  const attendu = coutMaximal(tarif("PRIX_GOOGLE_LEGER"), signes, 16_000) + coutMaximal(tarif("PRIX_GOOGLE_STANDARD"), signes, 16_000);
  expect((await caisse("google").etat()).depense - avant).toBe(attendu);
});
