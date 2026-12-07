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
  devise: "CHF", devise_couts: "CHF", releve_lisible: true, clients: lignes, totaux: totauxDe(lignes, "CHF", "CHF"),
  catalogue: { devise: "CHF", multiplicateur: 5, forfaits: [{ id: "essentiel", nom: "Essentiel", prix_mensuel: 290, conversations: 1000, remise_annuelle: 15, recharge: { conversations: 500, prix: 90 } }] },
};
const client = (id: string, jours: Record<string, { cout: number; postes: Record<string, number>; personnes?: number }>): ClientReleve => ({
  id, entreprise: null, zone: "europe", actif: true, version_en_service: 1, ecart: false, releve_le: 1, silencieux: false, etat: null,
  totaux: { tours: 0, tours_api: 0, tours_en_echec: 0, secours: 0, cout: 0, sans_tarif: [] },
  jours: Object.fromEntries(Object.entries(jours).map(([j, x]) => [j, { tours: 0, tours_api: 0, tours_en_echec: 0, secours: 0, personnes: 0, ...x }])),
});
const r: Releves = { depuis: "2026-10-30", periode_jours: 30, devise: "CHF", clients: [
  client("garage-essai", { "2026-10-31": { cout: 9, postes: { rapide: 9 }, personnes: 7 }, "2026-11-02": { cout: 3, postes: { rapide: 2, voix: 1 }, personnes: 4 } }),
  client("agence-essai", { "2026-11-03": { cout: 5, postes: { raisonnement: 5 }, personnes: 6 } }),
  client("tenu-par-megga", { "2026-11-03": { cout: 50, postes: { raisonnement: 50 } } }),
] };
const noms = new Map([["garage-essai", "Garage des Essais"]]);

describe("le mois en cours d'Argent", () => {
  const a = acces({ superadmin: true });
  const m = moisArgent(vue, r, a, noms, "2026-11-03");

  it("le mois civil d'aujourd'hui, même quand le premier abonné compte le sien depuis le 17 du mois d'avant", () => {
    expect([m.nom, m.court, m.jour, m.jours]).toEqual(["Novembre 2026", "Novembre", 3, 30]);
    expect(moisCourant("2027-02-14")).toMatchObject({ debut: "2027-02-01", jour: 14, jours: 28, court: "Février" });
    const decale = { ...lignes[1], mois: { debut: "2026-10-17" }, abonnement: { ...lignes[1].abonnement, debut: "2026-09-17" } };
    const autre = moisArgent({ ...vue, clients: [decale, lignes[0]] }, r, a, noms, "2026-11-03");
    expect([autre.nom, autre.jour, autre.coutParJour.length]).toEqual(["Novembre 2026", 3, 3]);
  });

  it("le coût du relevé depuis le 1er (d'accord avec les barres et les postes), le revenu de l'atelier, le multiple, le coût d'une conversation", () => {
    expect([m.revenu, m.cout, m.multiple, m.vise]).toEqual([580, 8, 72.5, 5]);
    expect(m.parConversation).toBe(0.8);
    expect(m.lignes.map((l) => [l.client, l.cout, l.multiple])).toEqual([["garage-essai", 3, 96.7], ["agence-essai", 5, 58], ["chalet-essai", 0, null]]);
  });

  it("sans relevé lisible, le coût que l'atelier compte", () => {
    const sans = moisArgent(vue, null, a, noms, "2026-11-03");
    expect([sans.cout, sans.multiple, sans.parConversation]).toEqual([110, 5.3, 0.0815]);
  });

  it("les conversations consommées, sur celles vendues : les enveloppes de tous, sauf les partis", () => {
    expect([m.consommees, m.vendues]).toEqual([1350, 3000]);
    const parti = moisArgent({ ...vue, clients: [...lignes, ligne("parti-essai", "parti", 0, 0, 0)] }, r, a, noms, "2026-11-03");
    expect(parti.vendues).toBe(3000);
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

  it("le coût dans une autre devise, sans aucun taux réglé pour le lire : ni marge ni multiple", () => {
    const autre = moisArgent({ ...vue, devise_couts: "USD", totaux: totauxDe(lignes, "CHF", "USD") }, null, a, noms, "2026-11-03");
    expect([autre.marge, autre.multiple]).toEqual([null, null]);
    expect(autre.lignes.every((l) => l.multiple === null)).toBe(true);
    // le coût reste montré, tel que compté, dans sa devise
    expect([autre.cout, autre.deviseCouts]).toEqual([null, "USD"]);
    expect(autre.coutBrut).toBe(totauxDe(lignes, "CHF", "USD").cout);
  });
});
