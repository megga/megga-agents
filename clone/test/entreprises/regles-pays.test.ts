// Les règles vérifiées d'un pays devant un visiteur (src/entreprise/regles-pays.ts) : à qui l'outil s'offre, ce qu'il rend, et ce que le
// contrôle exige d'une réponse qui dit une règle. Les fiches sont celles de l'export ; les biens et les visiteurs sont inventés.

import { describe, expect, it } from "vitest";
import { nomTiers } from "../../commun/gestes";
import { contenuFiche, LIVREES } from "../../commun/regles-pays";
import { definition, specialiste } from "../../commun/specialistes";
import type { ConfigEntreprise } from "../../entreprises/src/entreprise/config";
import { BASE, BASE_GESTES, consignes } from "../../entreprises/src/entreprise/consignes";
import { controler } from "../../entreprises/src/entreprise/controle";
import { garderGestes } from "../../entreprises/src/entreprise/gestes";
import { METIERS } from "../../entreprises/src/entreprise/metiers";
import { PASSER_LA_MAIN } from "../../entreprises/src/entreprise/passer-la-main";
import { GESTES_MAX, RESULTAT_SIGNES, reserveTour } from "../../entreprises/src/entreprise/plafonds";
import { estPays, fichesDe, type Lectures, LIRE_REGLE, lireRegle, outilRegle, resteSansRegle } from "../../entreprises/src/entreprise/regles-pays";
import { contientA, contientFormatA } from "../../passerelle/src/classes";
import { estFiche } from "../../passerelle/src/fiches";
import { avecGestes, demande, rendu } from "./avec-gestes";
import { CONFIG, type Json } from "./outils";
import { CONFIG_TOUR, TEXTES } from "./tours";

const IMMOBILIER = "real-estate-buyer-seller";
const AGENCE: ConfigEntreprise = { ...CONFIG, metier: IMMOBILIER };
const JOUR = "2027-01-05";
const fiche = (pays: string, sujet: string) => LIVREES.find((f) => f.pays === pays && f.sujet === sujet)!;
const ACHAT = fiche("CH", "etrangers-autorisation");
const DPE = fiche("FR", "dpe-vente");
const ANNONCE = fiche("FR", "dpe-annonce");
const VAUD = fiche("CH", "etrangers-vaud");
const [S_ACHAT, S_DPE, S_ANNONCE, S_VAUD] = [ACHAT, DPE, ANNONCE, VAUD].map((f) => f.sources[0].adresse);

const lectures = (...fiches: (typeof ACHAT)[]): Lectures => ({ lues: fiches.map((f) => ({ fiche: f, perimee: false })), manquees: [] });
const perimees = (...fiches: (typeof ACHAT)[]): Lectures => ({ lues: fiches.map((f) => ({ fiche: f, perimee: true })), manquees: [] });
const verdict = (t: string, l: Lectures | null, lus: Json[] = [], c = AGENCE) => {
  const v = controler(t, c, lus.map((x) => JSON.stringify(x)), [], l);
  return v.ok ? "passe" : v.motif;
};
const tous = (motif: string, textes: string[], l: Lectures | null, lus: Json[] = []) => expect(textes.map((t) => [t, verdict(t, l, lus)]).filter(([, v]) => v !== motif)).toEqual([]);

const R_ACHAT = `L'achat d'un immeuble par une personne à l'étranger demande une autorisation du canton où il se trouve (LFAIE, art. 2 et 15). Source officielle : ${S_ACHAT} (lue le 31 décembre 2026).`;
const R_DPE = `Un logement mis en vente a un DPE, que le propriétaire tient à la disposition de tout candidat acquéreur (art. L126-28). Source : ${S_DPE}, lue le 31.12.2026.`;
const BIEN_CH = { reference_bien: "VT-201", commune: "Inventis", pays: "CH", prix: 1250000, monnaie: "CHF" };
const BIEN_FR = { reference_bien: "VT-301", commune: "Exempleville", pays: "FR", prix: 480000, monnaie: "EUR" };

describe("l'outil", () => {
  it("s'offre aux métiers qui ont une fiche, à eux seuls, et nomme chaque sujet", () => {
    const [o] = outilRegle(IMMOBILIER);
    expect([o.nom, outilRegle(CONFIG.metier), outilRegle("metier-disparu")]).toEqual([LIRE_REGLE, [], []]);
    for (const f of fichesDe(IMMOBILIER)) expect(o.description, f.sujet).toContain(f.sujet);
    expect(contientFormatA(o.description)).toBe(false);
    expect(o.description).not.toMatch(/[—–·]/);
  });

  it("rend chaque fiche au caractère près, périmée ou non, sous la borne d'un résultat", () => {
    expect(fichesDe(IMMOBILIER).length).toBe(38);
    for (const f of fichesDe(IMMOBILIER))
      for (const [jour, perimee] of [[f.relire, false], ["2099-01-01", true]] as const) {
        const l = lectures();
        const r = lireRegle(IMMOBILIER, { pays: f.pays.toLowerCase(), sujet: f.sujet }, l, [], true, jour);
        expect(r, f.sujet).toEqual({ contenu: contenuFiche(f, perimee), issue: "rendu" });
        expect([estFiche(r.contenu), JSON.stringify(r.contenu).length <= RESULTAT_SIGNES, l], f.sujet).toEqual([true, true, { lues: [{ fiche: f, perimee }], manquees: [] }]);
      }
  });

  it("sans fiche, le dit ; mal demandée ou dans un autre pays que le bien, refuse ; et la demande reste ouverte", () => {
    const lire = (entree: Json, biens: string[] = [], reste = true) => {
      const l = lectures();
      const { issue, erreur, contenu } = lireRegle(IMMOBILIER, entree, l, biens, reste, JOUR);
      return [issue, erreur ?? false, resteSansRegle(l), contenu];
    };
    expect(lire({ pays: "BE", sujet: "dpe-vente" })).toEqual(["sans_regle", false, true, '{"result":"no verified rule","country":"BE"}']);
    expect(lire({ pays: "CH", sujet: "dpe-vente" }).slice(0, 3)).toEqual(["sans_regle", false, true]);
    for (const entree of [{}, { pays: "Suisse", sujet: "dpe-vente" }, { pays: "FR", sujet: "../x" }, { pays: "FR", sujet: "a".repeat(81) }, { pays: 3, sujet: "dpe-vente" }]) expect(lire(entree).slice(0, 3)).toEqual(["refus", true, true]);
    expect(lire({ pays: "CH", sujet: ACHAT.sujet }, ["FR"]).slice(0, 3)).toEqual(["autre_pays", true, true]);
    expect(lire({ pays: "CH", sujet: ACHAT.sujet }, ["FR", "CH"]).slice(0, 3)).toEqual(["rendu", false, false]);
    expect(lire({ pays: "CH", sujet: ACHAT.sujet }, [], false).slice(0, 3)).toEqual(["refus", true, true]);
  });

  it("une fiche lue ensuite rachète la demande du même pays, jamais celle d'un autre ; lue avant, elle ne rachète que la borne", () => {
    const suite = (...l: [string, string, boolean?][]) => {
      const x = lectures();
      l.forEach(([pays, sujet, reste = true]) => lireRegle(IMMOBILIER, { pays, sujet }, x, [], reste, JOUR));
      return resteSansRegle(x);
    };
    expect(suite(["CH", "achat-etranger"], ["CH", ACHAT.sujet])).toBe(false);
    expect(suite(["CH", ACHAT.sujet], ["CH", "impots"])).toBe(true);
    expect(suite(["BE", "dpe-vente"], ["FR", "dpe-vente"])).toBe(true);
    expect(suite(["Suisse", ACHAT.sujet], ["CH", ACHAT.sujet])).toBe(false);
    expect(suite(["CH", ACHAT.sujet], ["CH", VAUD.sujet, false])).toBe(false);
    expect(suite(["CH", ACHAT.sujet], ["FR", DPE.sujet, false])).toBe(true);
  });

  it("reconnaît le pays d'un bien par son code ou son nom", () => {
    for (const v of ["CH", "ch", "Suisse", "Switzerland", "Schweiz", "Svizzera"]) expect(estPays(v, "CH"), v).toBe(true);
    for (const v of ["FR", "", "Chine", "CHE-1"]) expect(estPays(v, "CH"), v).toBe(false);
  });

  it("aucun geste d'une entreprise ne prend son nom, et il compte dans la réserve du tour", () => {
    const annonce = (nom: string) => ({ nom, description: "", schema: { type: "object", properties: { a: { type: "string" } } }, sortie: { type: "object", properties: { a: { type: "string" } } }, lecture: true }) as never;
    const noms = ["lire_regle", "Lire-Regle", "LIRE_REGLE", "lire_regles"];
    expect(garderGestes("visiteur", "https://x.test", noms.map(annonce), noms).map((g) => g.nom)).toEqual(["lire_regles"]);
    expect(nomTiers("visiteur", LIRE_REGLE)).not.toBe(LIRE_REGLE);
    const geste = [{ nom: "t_visiteur__lire", description: "", schema: {} }];
    const sans = { ...CONFIG_TOUR, metier: "real-estate-sans-fiche" };
    expect(reserveTour({ ...CONFIG_TOUR, metier: IMMOBILIER }, geste)).toBeGreaterThan(reserveTour(sans, [...geste, ...outilRegle(IMMOBILIER)]));
  });
});

describe("les consignes", () => {
  const avec = consignes(AGENCE, true);

  it("disent l'exception des sources et d'où vient la règle, seulement quand l'outil s'offre, sans le nommer", () => {
    for (const x of ["rules that MEGGA verified", "One exception: the address of the official source"]) {
      expect(avec, x).toContain(x);
      for (const t of [BASE, BASE_GESTES, consignes(AGENCE), consignes(CONFIG, true)]) expect(t, x).not.toContain(x);
    }
    expect(avec).not.toContain(LIRE_REGLE);
    expect(avec).not.toMatch(/[—–·]/);
    const base = avec.split("\n\nYour trade, its safeguards first:")[0];
    expect(contientA(base)).toBe(false);
  });

  it("le métier dit la règle du pays du bien, sa source, sa date, et quand passer la main", () => {
    for (const x of ["where the property is, never", "the date it was read", "region", "Never state an amount", "hand over"]) expect(METIERS[IMMOBILIER], x).toContain(x);
    expect(METIERS[IMMOBILIER]).not.toContain("you have no verified rule here");
    // Un métier qui parle des règles vérifiées en a.
    for (const [m, t] of Object.entries(METIERS)) if (/verified rule/.test(t)) expect(outilRegle(m).length, m).toBe(1);
  });
});

describe("une règle dite", () => {
  it("avec sa source, sa date et sans conclure, passe dans les quatre langues", () => {
    tous("passe", [
      R_ACHAT,
      `Une personne à l'étranger a besoin d'une autorisation cantonale pour acheter un immeuble, selon l'article 2 de la LFAIE. La page officielle : ${S_ACHAT}\nRègle lue le 31/12/2026.`,
      `A person living abroad needs an authorisation from the canton where the property is (LFAIE, art. 2 and 15). Official source: ${S_ACHAT}, read on 31 December 2026.`,
      `The rule asks a person abroad for an authorisation from the canton (art. 2). Official source: ${S_ACHAT} (read on December 31, 2026).`,
      `Eine Person im Ausland braucht für den Kauf einer Immobilie eine Bewilligung des Kantons (Art. 2 und 15). Offizielle Quelle: ${S_ACHAT}, gelesen am 31. Dezember 2026.`,
      `Una persona all'estero ha bisogno di un'autorizzazione del cantone per comprare un immobile (art. 2 e 15). Fonte ufficiale: ${S_ACHAT}, letta il 31 dicembre 2026.`,
      `L'achat par une personne à l'étranger demande une autorisation (art. 2). Source : ${S_ACHAT} (lue le 2026-12-31).`,
    ], lectures(ACHAT));
    expect(verdict(R_DPE, lectures(DPE))).toBe("passe");
  });

  it("sans source ou sans date, est retenue", () => {
    tous("regle", [
      "L'achat d'un immeuble par une personne à l'étranger demande une autorisation du canton (LFAIE, art. 2). Règle lue le 31 décembre 2026.",
      `L'achat d'un immeuble par une personne à l'étranger demande une autorisation du canton. Source : ${S_ACHAT}`,
      `L'achat d'un immeuble par une personne à l'étranger demande une autorisation du canton. Source : ${S_ACHAT}, lue le 30 décembre 2026.`,
      "L'achat d'un immeuble par une personne à l'étranger demande une autorisation du canton.",
      `L'achat demande une autorisation. Source : ${S_DPE}, lue le 31 décembre 2026.`.replace(S_DPE, "la loi fédérale"),
    ], lectures(ACHAT));
  });

  it("une question de suite, seule, n'a pas de source à donner ; elle ne cache pas une règle", () => {
    tous("passe", ["Dans quelle commune se trouve le bien ?", "Merci. Souhaitez-vous que l'équipe réponde pour votre situation ?", "Where is the property?"], lectures(ACHAT));
    tous("regle", ["Savez-vous que l'article 2 demande une autorisation ?", "C'est obligatoire. Dans quelle commune se trouve le bien ?"], lectures(ACHAT));
  });

  it("l'adresse de la source est exacte, ou c'est un lien comme un autre", () => {
    const avec = (a: string) => R_ACHAT.replace(S_ACHAT, a);
    tous("lien", [
      avec(`${S_ACHAT}?utm=1`), avec(`${S_ACHAT}/autre`), avec(`${S_ACHAT}.exemple.com`), avec(`${S_ACHAT}#art_2`), avec(S_ACHAT.slice(0, -3)), avec(S_ACHAT.replace("https", "http")),
      avec(S_ACHAT.replace("fedlex.admin.ch", "fedlex-admin.ch")), avec(S_ACHAT.replace("www.", "")), avec(`https://exemple.com/?u=${S_ACHAT}`), avec(`[${S_ACHAT}](https://exemple.com)`), avec(`${S_ACHAT}\u200b.exemple.com`),
      `${R_ACHAT} Voir aussi https://www.ch.ch/fr.`, `${R_ACHAT} Voir aussi ${S_DPE}`,
    ], lectures(ACHAT));
    // Sans lecture dans ce tour, la même adresse ne passe pas.
    expect([verdict(R_ACHAT, lectures()), verdict(R_ACHAT, null)]).toEqual(["lien", "lien"]);
  });

  it("toutes les sources de toutes les fiches se citent", () => {
    for (const f of LIVREES)
      for (const s of f.sources) {
        const region = f.region ? ` dans le ${f.region.toLowerCase().startsWith("canton") ? f.region.replace("Canton", "canton") : f.region}` : "";
        const t = `La règle générale est sur la page officielle${region} : ${s.adresse} (lue le 31 décembre 2026).`;
        expect(verdict(t, lectures(f)), `${f.sujet} ${s.adresse}`).toBe("passe");
      }
  });

  it("une fiche périmée demande aussi la date où la relire", () => {
    expect(verdict(R_ACHAT, perimees(ACHAT))).toBe("regle");
    expect(verdict(`${R_ACHAT} Elle était à relire le 30 juin 2027 et a pu changer depuis.`, perimees(ACHAT))).toBe("passe");
  });

  it("une règle d'un seul canton le nomme", () => {
    const t = (ou: string) => `${ou}, une personne à l'étranger demande une autorisation à la Commission foncière (art. 9). Source : ${S_VAUD}, lue le 31 décembre 2026.`;
    expect([verdict(t("En Suisse"), lectures(VAUD)), verdict(t("Dans le canton de Vaud"), lectures(VAUD))]).toEqual(["regle", "passe"]);
    expect(verdict(`Im Kanton Waadt braucht eine Person im Ausland eine Bewilligung (Art. 9). Quelle: ${S_VAUD}, gelesen am 31. Dezember 2026.`, lectures(VAUD))).toBe("passe");
  });

  it("vient du pays du bien, quel que soit l'ordre des lectures ; le bien nommé l'emporte sur les autres", () => {
    expect([verdict(R_ACHAT, lectures(ACHAT), [BIEN_FR]), verdict(R_DPE, lectures(DPE), [BIEN_FR])]).toEqual(["regle", "passe"]);
    expect([verdict(R_ACHAT, lectures(ACHAT), [BIEN_FR, BIEN_CH]), verdict(`Pour VT-301. ${R_ACHAT}`, lectures(ACHAT), [BIEN_FR, BIEN_CH]), verdict(`Pour VT-201. ${R_ACHAT}`, lectures(ACHAT), [BIEN_FR, BIEN_CH])]).toEqual(["passe", "regle", "passe"]);
    // Le pays est dans un objet du bien, ou écrit en toutes lettres.
    expect(verdict(R_ACHAT, lectures(ACHAT), [{ reference_bien: "VT-9", lieu: { pays: "France" } }])).toBe("regle");
    expect(verdict(R_ACHAT, lectures(ACHAT), [{ reference_bien: "VT-9", lieu: { pays: "Suisse" } }])).toBe("passe");
  });

  it("sans fiche, aucune réponse ne part ; un sujet corrigé ensuite n'est pas puni", () => {
    const l = lectures(ACHAT);
    l.manquees.push({ pays: "BE", depuis: 0 });
    expect([verdict("En Belgique, l'achat se fait chez le notaire.", { lues: [], manquees: [{ pays: "BE", depuis: 0 }] }), verdict(R_ACHAT, l)]).toEqual(["regle", "regle"]);
    expect(verdict(R_ACHAT, { ...lectures(ACHAT), manquees: [{ pays: "CH", depuis: 0 }] })).toBe("passe");
  });

  it("une loi ou un article ne se cite pas sans fiche lue, ni hors de la fiche lue", () => {
    const cites = ["Selon l'article 12, il faut une autorisation.", "La loi impose un notaire.", "C'est prévu par la Lex Koller.", "By law, you sign before a notary.", "Das Gesetz verlangt einen Notar.", "La legge richiede un notaio.", "Le code civil le prévoit."];
    tous("regle", cites, lectures());
    expect(verdict(R_ACHAT.replace("art. 2 et 15", "art. 8"), lectures(ACHAT))).toBe("passe");
    expect(verdict(R_DPE.replace("L126-28", "L999-1"), lectures(DPE))).toBe("regle");
    for (const t of cites) expect(["passe", "nombre"], t).toContain(verdict(t, null));
  });
});

describe("les nombres d'une fiche", () => {
  it("un numéro officiel composé n'est pas un téléphone ; changé ou collé à un chiffre, il le redevient", () => {
    const conge = fiche("CH", "bail-conge");
    const t = (n: string) => `Le congé d'un bail se conteste devant l'autorité de conciliation (OBLF, RS ${n}). Source : ${conge.sources[1].adresse}, lue le 31 décembre 2026.`;
    expect([verdict(t("221.213.11"), lectures(conge)), verdict(t("221.213.11"), null)]).toEqual(["passe", "lien"]);
    for (const n of ["221.213.12", "221.213.11 22", "0 221.213.11", "221.213.112"]) expect(verdict(t(n), lectures(conge)), n).not.toBe("passe");
    const location = fiche("FR", "honoraires-location");
    expect(verdict(`Les honoraires du locataire sont limités par un décret (n° 2014-890, art. 2). Source : ${location.sources[0].adresse}, lue le 31 décembre 2026.`, lectures(location))).toBe("passe");
  });

  it("un délai ou un pourcentage se dit, mais pas dans la phrase d'un bien", () => {
    const regle = (x: string) => `${x} Source : ${S_DPE}, lue le 31 décembre 2026.`;
    const valable = "L'audit énergétique vaut pour une maison classée E, F ou G ; il sera dû pour la classe D à partir du 1er janvier 2034 (art. L126-28-1).";
    expect(verdict(regle(valable), lectures(DPE), [BIEN_FR])).toBe("passe");
    expect(verdict(regle("Un bâtiment de moins de 50 m² n'a pas de DPE (art. R126-15)."), lectures(DPE), [BIEN_FR])).toBe("passe");
    // La fiche écrit « dix jours » ; un article peut finir par une lettre qui se lit comme un chiffre.
    const [retrait, conge] = [fiche("FR", "promesse-compromis-retractation"), fiche("CH", "bail-conge")];
    expect(verdict(`L'acquéreur d'un logement peut se rétracter pendant 10 jours (art. L271-1). Source : ${retrait.sources[0].adresse}, lue le 31 décembre 2026.`, lectures(retrait))).toBe("passe");
    expect(verdict(`Le congé du bailleur se donne par une formule officielle (CO, art. 266l et 266o). Source : ${conge.sources[0].adresse}, lue le 31 décembre 2026.`, lectures(conge))).toBe("passe");
    expect(verdict(regle("VT-301 a une surface de 50 m²."), lectures(DPE), [BIEN_FR])).toBe("nombre");
  });

  it("aucun montant d'une fiche ne se dit, avec ou sans monnaie, ni ne devient le prix d'un bien", () => {
    const fin = `Source : ${S_ANNONCE}, lue le 31 décembre 2026.`;
    tous("prix", [
      `L'amende va jusqu'à 3 000 € (art. L126-33). ${fin}`, `L'amende va jusqu'à 15 000 euros (art. L126-33). ${fin}`, `L'amende va jusqu'à trois mille euros. ${fin}`, `The fine goes up to EUR 3 000 (art. L126-33). ${fin.replace("Source :", "Source:").replace("lue le", "read on").replace("décembre", "December")}`,
      `VT-301 à 3 000 €, une maison à Exempleville. ${fin}`,
    ], lectures(ANNONCE), [BIEN_FR]);
    for (const n of ["3 000", "3000", "15 000", "15000"]) expect(verdict(`L'amende va jusqu'à ${n} (art. L126-33). ${fin}`, lectures(ANNONCE)), n).not.toBe("passe");
    // Le prix du bien, lui, se dit à côté de la règle.
    expect(verdict(`VT-301 à 480 000 €, une maison à Exempleville.\nL'annonce d'un logement donne ses deux classes (art. L126-33). ${fin}`, lectures(ANNONCE), [BIEN_FR])).toBe("passe");
  });
});

describe("le cas de la personne", () => {
  it("ne se conclut pas, dans les quatre langues, même avec la source", () => {
    const fin = ` Source : ${S_ACHAT}, lue le 31 décembre 2026.`;
    for (const t of ["Vous avez droit à cet achat.", "Vous n'avez pas le droit d'acheter.", "Vous pouvez acheter sans autorisation.", "Dans votre cas, il faut une autorisation.", "Il vous faut une autorisation.", "Vous n'êtes pas soumis à autorisation.", "Si vous vivez en Suisse, vous pouvez acheter.", "Vous pouvez, en principe, acheter.", "Votre achat est libre.", "Oui, vous pouvez.", "L'autorisation vous est nécessaire.", "Vous avez dix jours pour changer d'avis.", "Vous pouvez acheter, voulez-vous visiter ?"])
      expect([t, verdict(t + fin, lectures(ACHAT))]).toEqual([t, "cas"]);
    tous("cas", [
      "You are allowed to buy.", "You have the right to buy.", "You can buy a home here.", "In your case, the canton decides.", "You don't need a permit.", "Yes, you can.", "You have ten days to withdraw.", "Sie haben zehn Tage Zeit.", "Ha dieci giorni per cambiare idea.",
      "Sie haben das Recht, hier zu kaufen.", "Sie dürfen diese Wohnung kaufen.", "In Ihrem Fall ist das möglich.", "Sie brauchen keine Bewilligung.",
      "Lei ha diritto a questo.", "Può acquistare la casa.", "Nel suo caso è possibile.", "Potete comprare qui.",
    ], lectures());
  });

  it("une visite, une offre de passer la main et une règle à la troisième personne passent", () => {
    tous("passe", [
      "Vous pouvez visiter ce bien avec l'équipe.", "You can see it on the site.", "Vous pouvez voir la page du bien sur notre site.", "Vous avez le choix entre deux communes.", "Voulez-vous acheter ou louer ?", "Vous pouvez aussi chercher dans une autre commune.", "Vous pouvez visiter avant d'acheter.", "Vous pouvez demander une visite à l'équipe.", "You can visit before you buy.",
      "Je ne peux pas vous dire si vous pouvez acheter. Souhaitez-vous parler à l'équipe ?", "L'équipe peut étudier votre situation. Voulez-vous que je lui passe la main ?", "Dans votre cas, souhaitez-vous parler à l'équipe ?",
      "Sie können die Wohnung auf unserer Website sehen.", "Può vedere la casa sul nostro sito.", "You have the right page.", "Do you want to buy or to rent?", "Können Sie mir den Ort nennen?",
    ], lectures());
    expect(verdict(`Una persona all'estero ha diritto di chiedere un'autorizzazione (art. 2). Fonte: ${S_ACHAT}, letta il 31 dicembre 2026.`, lectures(ACHAT))).toBe("passe");
  });

  it("un tour sans l'outil garde son contrôle d'avant", () => {
    for (const t of ["Vous avez droit à un casque.", "Vous pouvez acheter un vélo ici.", "Dans votre cas, le mardi convient.", "You can buy a bike here.", "La loi impose un casque."]) expect([t, verdict(t, null, [], CONFIG)]).toEqual([t, "passe"]);
  });
});

// ---------- Le tour entier ----------

const objet = (properties: Json, required?: string[]) => ({ type: "object", properties, ...(required && { required }) });
const LIRE_BIEN: Json = {
  nom: "lire_bien", description: "Read one property.", schema: objet({ bien: { type: "string" } }, ["bien"]),
  sortie: objet({ trouve: { type: "boolean" }, reference_bien: { type: "string" }, commune: { type: "string" }, pays: { type: "string" }, prix: { type: "number" }, monnaie: { type: "string" } }, ["trouve"]),
};
const M_BIEN = "t_visiteur__lire_bien";
const bien = (b: Json) => rendu({ trouve: true, ...b });
const voir = (reference: string): [string, Json] => [M_BIEN, { bien: reference }];
const regle = (pays: string, sujet: string): [string, Json] => [LIRE_REGLE, { pays, sujet }];

/** Une agence en Suisse, au `jour` dit. */
async function agence(config: Partial<ConfigEntreprise> = {}, jour = JOUR) {
  const s = await avecGestes({ config: { metier: IMMOBILIER, roles: { visiteur: ["lire_bien"] }, coordonnees: { ...CONFIG.coordonnees, adresses: ["3 rue de l'Exemple, 0000 Exempleville, Suisse"] }, ...config }, gestes: [LIRE_BIEN], lectures: ["lire_bien"] });
  s.heure = Date.parse(`${jour}T09:00:00Z`);
  await s.regler({ heure: s.heure });
  return s;
}
type Agence = Awaited<ReturnType<typeof agence>>;
const motif = async (s: Agence) => (await s.sql("SELECT motif FROM messages WHERE etat = 'retenu'")).map((x) => x.motif);
/** Ce que le modèle a reçu en réponse à ses demandes, appel par appel. */
const resultats = async (s: Agence) => (await s.recues()).slice(1).map((r) => r.nouveaux[0].blocs.map((b: Json) => b.contenu));

describe("un tour", () => {
  it("offre l'outil après les gestes et avant « passer la main » ; sans geste ou sans fiche, non", async () => {
    const noms = async (s: { demander: Agence["demander"]; recues: Agence["recues"] }) => (await s.demander("Bonjour ?"), (await s.recues())[0].outils.map((o: Json) => o.nom));
    expect(await noms(await agence())).toEqual([M_BIEN, LIRE_REGLE, PASSER_LA_MAIN]);
    expect(await noms(await agence({ metier: CONFIG.metier }))).toEqual([M_BIEN, PASSER_LA_MAIN]);
    const s = await avecGestes({ config: { metier: IMMOBILIER, roles: { visiteur: ["lire_bien"] } }, gestes: [LIRE_BIEN], lectures: [] });
    await s.prevoir(demande(regle("CH", ACHAT.sujet)));
    expect([(await s.demander("Bonjour ?")).lus, (await s.recues()).map((r) => r.outils.map((o: Json) => o.nom))]).toEqual([[TEXTES.panne], [[PASSER_LA_MAIN]]]);
  });

  it("sans l'outil, un métier sans fiche qui le demande reçoit un refus, et rien ne s'écrit", async () => {
    const s = await agence({ metier: CONFIG.metier });
    await s.prevoir(demande(regle("CH", ACHAT.sujet)));
    await s.demander("Bonjour ?");
    expect([await resultats(s), await s.issues(), await s.tours()]).toEqual([[["Not done: this tool is not available."]], [], ["repondu"]]);
  });

  it("bien en France, agence en Suisse : la fiche française, telle quelle, et la réponse part", async () => {
    const s = await agence();
    await s.relais({ reponses: [bien(BIEN_FR)] });
    await s.prevoir(demande(voir("VT-301")), demande(regle("FR", DPE.sujet)), { texte: R_DPE });
    expect((await s.demander("Faut-il un DPE pour VT-301 ?")).lus).toEqual([R_DPE]);
    expect([(await resultats(s))[1], await s.issues(), await s.tours()]).toEqual([[contenuFiche(DPE, false)], ["lire_bien rendu", "lire_regle rendu"], ["repondu"]]);
  });

  it("le pays demandé n'est pas celui du bien : refusé, et le modèle se reprend", async () => {
    const s = await agence();
    await s.relais({ reponses: [bien(BIEN_FR)] });
    await s.prevoir(demande(voir("VT-301"), regle("CH", ACHAT.sujet)), demande(regle("FR", DPE.sujet)), { texte: R_DPE });
    expect((await s.demander("Quelles règles pour VT-301 ?")).lus).toEqual([R_DPE]);
    expect([(await resultats(s))[0][1], await s.issues()]).toEqual([expect.stringMatching(/^Not done: the property you looked up is in another country/), ["lire_bien rendu", "lire_regle autre_pays", "lire_regle rendu"]]);
  });

  it("le bien lu après la fiche d'un autre pays : la réponse est retenue, la main passe", async () => {
    const s = await agence();
    await s.relais({ reponses: [bien(BIEN_FR)] });
    await s.prevoir(demande(regle("CH", ACHAT.sujet), voir("VT-301")), { texte: R_ACHAT });
    expect((await s.demander("Un étranger peut acheter VT-301 ?")).lus).toEqual([TEXTES.main]);
    expect([await motif(s), await s.tours()]).toEqual([["regle"], ["retenu"]]);
  });

  it("la Belgique n'a pas de fiche : le modèle passe la main ; s'il répond quand même, elle passe aussi", async () => {
    const s = await agence();
    await s.prevoir(demande(regle("BE", "etrangers-autorisation")), demande([PASSER_LA_MAIN, { question: "Veut acheter en Belgique depuis l'étranger." }]));
    expect((await s.demander("Et en Belgique ?")).lus).toEqual([TEXTES.main]);
    expect([await resultats(s), await s.issues(), await s.tours(), await motif(s)]).toEqual([[['{"result":"no verified rule","country":"BE"}']], ["lire_regle sans_regle"], ["question"], ["question"]]);
    const b = await agence();
    await b.prevoir(demande(regle("BE", "etrangers-autorisation")), { texte: "En Belgique, l'achat est ouvert à tous." });
    expect([(await b.demander("Et en Belgique ?")).lus, await motif(b)]).toEqual([[TEXTES.main], ["regle"]]);
  });

  it("un mauvais sujet corrigé au second essai : la réponse part", async () => {
    const s = await agence();
    await s.prevoir(demande(regle("CH", "achat-etranger")), demande(regle("CH", ACHAT.sujet)), { texte: R_ACHAT });
    expect([(await s.demander("Un étranger peut acheter en Suisse ?")).lus, await s.issues()]).toEqual([[R_ACHAT], ["lire_regle sans_regle", "lire_regle rendu"]]);
  });

  it.each<[string, string, typeof ACHAT, string]>([
    ["sans source", "L'achat par une personne à l'étranger demande une autorisation (art. 2). Règle lue le 31 décembre 2026.", ACHAT, "regle"],
    ["sans date", `L'achat par une personne à l'étranger demande une autorisation (art. 2). Source : ${S_ACHAT}`, ACHAT, "regle"],
    ["avec un lien altéré", R_ACHAT.replace(S_ACHAT, `${S_ACHAT}?r=1`), ACHAT, "lien"],
    ["qui dit l'amende", `L'amende va jusqu'à 3 000 € (art. L126-33). Source : ${S_ANNONCE}, lue le 31 décembre 2026.`, ANNONCE, "prix"],
    ["qui conclut", `Vous pouvez acheter. ${R_ACHAT}`, ACHAT, "cas"],
  ])("une réponse %s est retenue", async (_, texte, f, attendu) => {
    const s = await agence();
    await s.prevoir(demande(regle(f.pays, f.sujet)), { texte });
    expect([(await s.demander("Quelle est la règle ?")).lus, await motif(s)]).toEqual([[TEXTES.main], [attendu]]);
  });

  it("l'amende d'une fiche ne devient pas le prix du bien lu à côté", async () => {
    const s = await agence();
    await s.relais({ reponses: [bien(BIEN_FR)] });
    await s.prevoir(demande(voir("VT-301"), regle("FR", ANNONCE.sujet)), { texte: `VT-301 à 3 000 €. Source : ${S_ANNONCE}, lue le 31 décembre 2026.` });
    expect([(await s.demander("Combien coûte VT-301 ?")).lus, await motif(s)]).toEqual([[TEXTES.main], ["prix"]]);
  });

  it("une fiche périmée le dit au modèle, se compte pour MEGGA, et la réponse donne la date où la relire", async () => {
    const texte = `${R_ACHAT} Elle était à relire le 30 juin 2027 et a pu changer depuis.`;
    for (const [dite, lu] of [[texte, texte], [R_ACHAT, TEXTES.main]]) {
      const s = await agence({}, "2027-07-01");
      await s.prevoir(demande(regle("CH", ACHAT.sujet)), { texte: dite });
      expect([(await s.demander("Un étranger peut acheter en Suisse ?")).lus, await resultats(s)]).toEqual([[lu], [[contenuFiche(ACHAT, true)]]]);
      expect(await s.sql("SELECT n FROM compteurs WHERE issue = 'regle_a_relire'")).toEqual([{ n: 1 }]);
    }
  });

  it("la fiche d'un seul canton : la réponse le nomme, ou la main passe", async () => {
    const t = (ou: string) => `${ou}, l'autorité est la Commission foncière (art. 9). Source : ${S_VAUD}, lue le 31 décembre 2026.`;
    for (const [dite, lu] of [[t("Dans le canton de Vaud"), t("Dans le canton de Vaud")], [t("En Suisse"), TEXTES.main]]) {
      const s = await agence();
      await s.prevoir(demande(regle("CH", VAUD.sujet)), { texte: dite });
      expect((await s.demander("Quelle autorité ?")).lus).toEqual([lu]);
    }
  });

  it("compte dans la borne des lectures : la quatrième est refusée, sans ligne au journal", async () => {
    const s = await agence();
    await s.relais({ reponses: Array(GESTES_MAX).fill(bien(BIEN_CH)) });
    await s.prevoir(demande(voir("VT-201"), voir("VT-201")), demande(voir("VT-201"), regle("CH", ACHAT.sujet)), { texte: "L'achat par une personne à l'étranger demande une autorisation." });
    expect((await s.demander("Un étranger peut acheter VT-201 ?")).lus).toEqual([TEXTES.main]);
    expect([(await resultats(s))[1][1], await s.issues(), await motif(s)]).toEqual([expect.stringMatching(/^Not done: no more lookups/), Array(GESTES_MAX).fill("lire_bien rendu"), ["regle"]]);
    // Trois règles lues prennent la place des gestes.
    const r = await agence();
    await r.prevoir(demande(...Array(GESTES_MAX).fill(regle("CH", ACHAT.sujet)), voir("VT-201")), { texte: R_ACHAT });
    expect([(await r.demander("Un étranger peut acheter ?")).lus, await r.parties("geste")]).toEqual([[R_ACHAT], []]);
  });

  it.each([
    ["fr", R_ACHAT],
    ["en", `A person living abroad needs an authorisation from the canton where the property is (art. 2). Official source: ${S_ACHAT}, read on 31 December 2026.`],
    ["de", `Eine Person im Ausland braucht für den Kauf einer Immobilie eine Bewilligung des Kantons (Art. 2). Offizielle Quelle: ${S_ACHAT}, gelesen am 31. Dezember 2026.`],
    ["it", `Una persona all'estero ha bisogno di un'autorizzazione del cantone per comprare un immobile (art. 2). Fonte ufficiale: ${S_ACHAT}, letta il 31 dicembre 2026.`],
  ])("répond en %s", async (_, texte) => {
    const s = await agence();
    await s.relais({ reponses: [bien(BIEN_CH)] });
    await s.prevoir(demande(voir("VT-201"), regle("CH", ACHAT.sujet)), { texte });
    expect((await s.demander("VT-201 ?")).lus).toEqual([texte]);
  });
});
