// La réserve d'un tour et le journal d'une instance (plan 26.E, E2) : la réserve couvre le plus long appel, au prix de la passerelle ;
// chaque ligne du journal nomme l'entreprise par son empreinte.

import { describe, expect, it } from "vitest";
import { definition } from "../../commun/specialistes";
import { consignes, dossier } from "../../entreprises/src/entreprise/consignes";
import { DEMANDES_MAX, FIL_SIGNES, GESTES_MAX, PRIX_MODELE, RESULTAT_SIGNES, reserveTour, SORTIE_MAX } from "../../entreprises/src/entreprise/plafonds";
import { OUTIL_MAIN } from "../../entreprises/src/entreprise/passer-la-main";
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
        const requete = JSON.stringify([consignes(config), dossier({ maintenant: 0, langue: "fr" }), fil, [OUTIL_MAIN]]);
        const plus = coutMaximal(PRIX_MODELE, requete.length, SORTIE_MAX);
        expect(reserveTour(config)).toBeGreaterThanOrEqual(plus);
        expect(reserveTour(config)).toBeLessThan(plus + 2_000);
      }
  });

  it("avec des gestes, couvre tous les appels du tour, résultats et demandes à leur borne", () => {
    const schema = { type: "object", properties: Object.fromEntries(Array.from({ length: 30 }, (_, n) => [`champ_${n}`, { type: "string", description: "d".repeat(80) }])) };
    const outils = Array.from({ length: 8 }, (_, n) => ({ nom: `t_visiteur__lire_${n}`, description: "x".repeat(420), schema }));
    const fil: unknown[] = [{ role: "titulaire", blocs: [{ type: "texte", texte: "a".repeat(FIL_SIGNES - 60) }] }];
    let cout = 0;
    for (let n = 0; n <= GESTES_MAX; n++) {
      cout += coutMaximal(PRIX_MODELE, JSON.stringify([consignes(CONFIG_TOUR, true), dossier({ maintenant: 0, langue: "fr" }), fil, [...outils, OUTIL_MAIN]]).length, SORTIE_MAX);
      const blocs = Array.from({ length: n ? 1 : DEMANDES_MAX }, (_, i) => ({ type: "outil", id: `appel-${n}-${i}`.padEnd(40, "0"), nom: outils[0].nom, entree: { champ_1: "b".repeat(500) } }));
      const erreur = "Not done: no more lookups for this reply. Answer with what you have.";
      fil.push({ role: "clone", blocs: [{ type: "texte", texte: "c".repeat(SORTIE_MAX * 4 - JSON.stringify(blocs).length) }, ...blocs] });
      // Le modèle prend tous ses gestes d'un coup, au premier échange.
      fil.push({ role: "titulaire", blocs: blocs.map((b, i) => (!n && i < GESTES_MAX ? { type: "resultat", id: b.id, contenu: "r".repeat(RESULTAT_SIGNES - 2) } : { type: "resultat", id: b.id, contenu: erreur, erreur: true })) });
    }
    expect(reserveTour(CONFIG_TOUR, outils)).toBeGreaterThanOrEqual(cout);
    expect(reserveTour(CONFIG_TOUR, outils)).toBeLessThan(1.2 * cout);
    expect(reserveTour(CONFIG_TOUR, [])).toBe(reserveTour(CONFIG_TOUR));
  });

  it("se calcule aussi pour un métier sorti du catalogue", () => {
    expect(reserveTour({ ...CONFIG_TOUR, metier: "metier-disparu" })).toBeGreaterThan(0);
    const geste = [{ nom: "t_visiteur__lire", description: "", schema: {} }];
    expect(reserveTour({ ...CONFIG_TOUR, metier: "metier-disparu" }, geste)).toBeGreaterThan(reserveTour(CONFIG_TOUR));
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
