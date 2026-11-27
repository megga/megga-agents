import { describe, expect, it } from "vitest";
import { moisArgent, moisCourant } from "@/lib/admin/argent";
import type { LignePayant, VuePayants } from "@/lib/admin/atelier";
import { totauxDe } from "@/lib/admin/payants";
import type { ClientReleve, Releves } from "@/lib/admin/releves";
import { acces } from "./aides";

// Le dossier du mois en cours d'Argent (lot D3), sans réseau.

const ligne = (client: string, statut: LignePayant["abonnement"]["statut"], revenu: number, cout: number, consommees: number, proche = false): LignePayant => ({
  client, entreprise: null, abonnement: { forfait: "essentiel", rythme: "mensuel", statut, debut: "2026-11-01", seuil_recharge: null },
  forfait_inconnu: false, mois: { debut: "2026-11-01" }, enveloppe: 1000, consommees, reste: 1000 - consommees, proche,
  recharges: { nombre: 0, conversations: 0, prix: 0 }, revenu, cout, marge: revenu - cout,
});
const lignes = [ligne("garage-essai", "actif", 290, 40, 300), ligne("agence-essai", "retard", 290, 60, 950, true), ligne("chalet-essai", "essai", 0, 10, 100)];
const vue: VuePayants = {
  devise: "CHF", devise_couts: "CHF", releve_lisible: true, clients: lignes, totaux: totauxDe(lignes, true),
  catalogue: { devise: "CHF", multiplicateur: 5, forfaits: [{ id: "essentiel", nom: "Essentiel", prix_mensuel: 290, conversations: 1000, remise_annuelle: 15, recharge: { conversations: 500, prix: 90 } }] },
};
const client = (id: string, jours: Record<string, { cout: number; postes: Record<string, number> }>): ClientReleve => ({
  id, entreprise: null, zone: "europe", actif: true, version_en_service: 1, ecart: false, releve_le: 1, silencieux: false, etat: null,
  totaux: { tours: 0, tours_api: 0, tours_en_echec: 0, secours: 0, cout: 0, sans_tarif: [] },
  jours: Object.fromEntries(Object.entries(jours).map(([j, x]) => [j, { tours: 0, tours_api: 0, tours_en_echec: 0, secours: 0, personnes: 0, ...x }])),
});
const r: Releves = { depuis: "2026-10-30", periode_jours: 30, devise: "CHF", clients: [
  client("garage-essai", { "2026-10-31": { cout: 9, postes: { rapide: 9 } }, "2026-11-02": { cout: 3, postes: { rapide: 2, voix: 1 } } }),
  client("agence-essai", { "2026-11-03": { cout: 5, postes: { raisonnement: 5 } } }),
  client("tenu-par-megga", { "2026-11-03": { cout: 50, postes: { raisonnement: 50 } } }),
] };
const noms = new Map([["garage-essai", "Garage des Essais"]]);

describe("le mois en cours d'Argent", () => {
  const a = acces({ superadmin: true });
  const m = moisArgent(vue, r, a, noms, "2026-11-03");

  it("son nom, où l'on en est ; sans abonné, le mois d'aujourd'hui", () => {
    expect([m.nom, m.court, m.jour, m.jours]).toEqual(["Novembre 2026", "Novembre", 3, 30]);
    expect(moisCourant({ clients: [] }, "2027-02-14")).toMatchObject({ debut: "2027-02-01", jour: 14, jours: 28, court: "Février" });
  });

  it("le revenu, le coût, la marge en multiple, le coût d'une conversation, les conversations consommées sur vendues", () => {
    expect([m.revenu, m.cout, m.multiple, m.vise]).toEqual([580, 110, 5.3, 5]);
    expect(m.parConversation).toBe(0.0815);
    expect([m.consommees, m.vendues]).toEqual([1350, 3000]);
  });

  it("le coût par jour et par poste : les abonnés seuls, depuis le premier du mois, chaque jour jusqu'à aujourd'hui", () => {
    expect(m.coutParJour).toEqual([{ jour: "2026-11-01", valeur: 0 }, { jour: "2026-11-02", valeur: 3 }, { jour: "2026-11-03", valeur: 5 }]);
    expect(m.postes).toEqual([{ poste: "raisonnement", cout: 5 }, { poste: "rapide", cout: 2 }, { poste: "voix", cout: 1 }]);
  });

  it("les abonnés à court et en retard, chacun avec son nom, sinon son identifiant", () => {
    expect(m.courts.map((l) => l.client)).toEqual(["agence-essai"]);
    expect(m.retards.map((l) => l.nom)).toEqual(["agence-essai"]);
    expect(m.lignes.find((l) => l.client === "garage-essai")?.nom).toBe("Garage des Essais");
    expect(m.statuts).toEqual({ actif: 1, essai: 1, retard: 1, parti: 0 });
  });

  it("un abonné relié à Stripe le dit : sa recharge passe par sa carte", () => {
    const relie = moisArgent({ ...vue, clients: [{ ...lignes[1], stripe: { relie: true, recharge_en_cours: false } }] }, null, a, noms, "2026-11-03");
    expect(relie.courts[0]).toMatchObject({ stripeRelie: true, sansStripe: false });
    expect(m.courts[0].stripeRelie).toBe(false);
  });

  it("sans la même devise : ni marge ni multiple", () => {
    const autre = moisArgent({ ...vue, devise_couts: "USD", totaux: totauxDe(lignes, false) }, null, a, noms, "2026-11-03");
    expect([autre.marge, autre.multiple]).toEqual([null, null]);
    expect(autre.lignes.every((l) => l.multiple === null)).toBe(true);
  });
});
