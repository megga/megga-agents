// Le plafond du mois du pont chez un abonné (src/titulaire/pont.ts, moisAtteint ; docs/pont-agent-clone.md), le paiement ouvert.
// À part de pont.test.ts : un fichier d'essais n'a que cinquante inscriptions (PLACES_GRATUITES, vitest.config.ts).

import { describe, expect, it } from "vitest";
import { OFFRES } from "../commun/offres";
import { BORNES_PONT, deposer, poserLien } from "../src/titulaire/pont";
import { dans, inscrire } from "./c3-outils";

describe("un tiers ne fait pas dépenser sans borne", () => {
  it("abonné : la part suit la période payée, et une descente d'offre attend le renouvellement", async () => {
    const g = await inscrire("pont-abonne@exemple.fr");
    const CLIENT = "entreprise-abonnee";
    const JOUR = 86_400_000;
    const etats = await dans(g.titulaire, async (m) => {
      const c = m as unknown as { env: object };
      const avant = c.env;
      c.env = new Proxy(avant, { get: (e, k) => (k === "PAIEMENT" ? "reel" : Reflect.get(e, k)) });
      try {
        const poser = (r: Record<string, string | number>) => {
          for (const [cle, v] of Object.entries(r)) m.sql("INSERT INTO reglages (cle, valeur) VALUES (?, ?) ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur", cle, String(v));
        };
        const etat = async (ref: string) => {
          const r = await deposer(m as never, { client: CLIENT, ref, question: "Une question de visiteur." });
          return typeof r === "string" ? r : r.etat;
        };
        const payees = (credits: number, le: number) => {
          m.sql("INSERT INTO taches (id, origine, gamme, etat, credits, cree_le) VALUES (?, 'contenu', 'standard', 'finie', ?, ?)", `t-${le}`, credits, le);
          m.sql("INSERT INTO pont_questions (client, ref, question_c, recu_le, etat, tache) VALUES (?, ?, '', ?, 'repondue', ?)", CLIENT, `r-${le}`, le, `t-${le}`);
        };
        poserLien(m as never, CLIENT, true);
        const t = Date.now();
        // Abonné à Pro depuis 40 jours, au mois : la période en cours a commencé il y a 10 jours.
        poser({ abo_mode: "reel", abo_etat: "actif", abo_paye: "1", abo_rythme: "mois", abo_offre: "pro", abo_debut: t - 10 * JOUR, abo_fin: t + 20 * JOUR });
        payees(499, t - 11 * JOUR);
        const l = [await etat("avant-la-periode")];
        payees(OFFRES.plus.credits * BORNES_PONT.partDuMois, t - 5 * JOUR);
        // Descendu à Plus : les crédits de Pro valent jusqu'au renouvellement, leur quart aussi.
        poser({ abo_offre: "plus" });
        l.push(await etat("descendu"));
        // Une période de Plus, qui contient ces 100 crédits : sa part est prise.
        poser({ abo_debut: t - 6 * JOUR, abo_fin: t + 24 * JOUR });
        l.push(await etat("plus"));
        poser({ abo_debut: t - 4 * JOUR, abo_fin: t + 26 * JOUR });
        l.push(await etat("renouvele"));
        return l;
      } finally {
        c.env = avant;
      }
    });
    expect(etats).toEqual(["recue", "recue", "indisponible", "recue"]);
  });
});
