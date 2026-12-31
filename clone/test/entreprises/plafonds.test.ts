// La réserve d'un tour et le journal d'une instance (plan 26.E, E2) : la réserve couvre le plus long appel, au prix de la passerelle ;
// chaque ligne du journal nomme l'entreprise par son empreinte.

import { describe, expect, it } from "vitest";
import { definition } from "../../commun/specialistes";
import { consignes, dossier } from "../../entreprises/src/entreprise/consignes";
import { FIL_SIGNES, PRIX_MODELE, reserveTour, SORTIE_MAX } from "../../entreprises/src/entreprise/plafonds";
import { coutMaximal, lirePrix } from "../../passerelle/src/tresorerie";
// @ts-ignore : le fichier tel qu'il est écrit.
import PASSERELLE from "../../passerelle/wrangler.jsonc?raw";
import { CONFIG_TOUR } from "./tours";

describe("la réserve d'un tour", () => {
  it("est au prix que la passerelle applique au modèle d'un tour", () => {
    expect(PRIX_MODELE).toEqual(lirePrix(PASSERELLE.match(/"PRIX_MAISON_GRAND":\s*"([^"]+)"/)![1]));
  });

  it("couvre le plus long appel que la configuration permet, sans le dépasser d'un multiple", () => {
    const longue = "Répondre « oui ». \n".repeat(1100).slice(0, 20_000);
    // Un historique à sa borne, compté comme la passerelle le compte : beaucoup de courts messages, faits de guillemets.
    const message = (texte: string) => ({ role: "titulaire", blocs: [{ type: "texte", texte }] });
    const courts = Array.from({ length: 29 }, () => message('"'.repeat(20)));
    const fil = [...courts, message("a".repeat(FIL_SIGNES - JSON.stringify([...courts, message("")]).length))];
    expect(JSON.stringify(fil).length).toBe(FIL_SIGNES);
    const metiers = definition().specialistes.map((s) => s.id);
    // Des consignes de toutes longueurs : l'arrondi de la réserve ne cache pas ce qui y manquerait.
    const longueurs = Array.from({ length: 14 }, (_, n) => longue.slice(0, 1_000 + n * 450));
    for (const metier of [CONFIG_TOUR.metier, metiers[0], metiers.at(-1)!])
      for (const texte of [CONFIG_TOUR.consignes, longue, ...longueurs]) {
        const config = { ...CONFIG_TOUR, metier, consignes: texte };
        const requete = JSON.stringify([consignes(config), dossier({ maintenant: 0, langue: "fr" }), fil, []]);
        const plus = coutMaximal(PRIX_MODELE, requete.length, SORTIE_MAX);
        expect(reserveTour(config)).toBeGreaterThanOrEqual(plus);
        expect(reserveTour(config)).toBeLessThan(plus + 2_000);
      }
  });

  it("se calcule aussi pour un métier sorti du catalogue", () => {
    expect(reserveTour({ ...CONFIG_TOUR, metier: "metier-disparu" })).toBeGreaterThan(0);
  });
});

describe("le journal d'une instance", () => {
  // @ts-ignore : import.meta.glob est lu par vite au moment de l'essai.
  const SOURCES = import.meta.glob("../../entreprises/src/entreprise/*.ts", { eager: true, query: "?raw", import: "default" }) as Record<string, string>;

  it("n'a qu'une plume, qui écrit l'empreinte de l'entreprise", () => {
    const ecrivent = Object.entries(SOURCES).filter(([, t]) => /\bconsole\./.test(t)).map(([f]) => f.split("/").at(-1));
    expect(ecrivent).toEqual(["journal.ts"]);
    const journal = Object.entries(SOURCES).find(([f]) => f.endsWith("/journal.ts"))![1];
    expect([...journal.matchAll(/console\.log\((.*)\)/g)].map((m) => m[1])).toEqual([expect.stringMatching(/\bentreprise\b/)]);
  });
});
