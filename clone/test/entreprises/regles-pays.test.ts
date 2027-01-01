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
import { nombresDits } from "../../entreprises/src/entreprise/nombres-regles";
import { OUTIL_MAIN, PASSER_LA_MAIN } from "../../entreprises/src/entreprise/passer-la-main";
import { DEMANDES_MAX, FIL_SIGNES, GESTES_MAX, outilsOfferts, PRIX_MODELE, RESULTAT_SIGNES, reserveTour, SORTIE_MAX } from "../../entreprises/src/entreprise/plafonds";
import { estPays, fichesDe, type Lectures, LIRE_REGLE, lireRegle, outilRegle, paysDesBiens, resteSansRegle } from "../../entreprises/src/entreprise/regles-pays";
import { contientA, contientFormatA } from "../../passerelle/src/classes";
import { estFiche } from "../../passerelle/src/fiches";
import { coutMaximal } from "../../passerelle/src/tresorerie";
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
/** Une règle a été demandée, et refusée. */
const demandee = (): Lectures => ({ lues: [], manquees: [{ pays: null, depuis: 0 }] });
const verdict = (t: string, l: Lectures | null, lus: Json[] = [], c = AGENCE) => {
  const v = controler(t, c, lus.map((x) => JSON.stringify(x)), [], l);
  return v.ok ? "passe" : v.motif;
};
const tous = (motif: string, textes: string[], l: Lectures | null, lus: Json[] = []) => expect(textes.map((t) => [t, verdict(t, l, lus)]).filter(([, v]) => v !== motif)).toEqual([]);

const R_ACHAT = `En Suisse, l'achat d'un immeuble par une personne à l'étranger demande une autorisation du canton où il se trouve (LFAIE, art. 2 et 15). Source officielle : ${S_ACHAT} (lue le 31 décembre 2026).`;
const R_DPE = `En France, un logement mis en vente a un DPE, que le propriétaire tient à la disposition de tout candidat acquéreur (art. L126-28). Source : ${S_DPE}, lue le 31.12.2026.`;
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
    // La réserve couvre chaque appel avec ce que le tour offre vraiment : sans le poids de l'outil, elle serait en dessous.
    const geste = { nom: "t_visiteur__lire", description: "", schema: {} };
    const c = { ...CONFIG_TOUR, metier: IMMOBILIER };
    const offert = [geste, ...outilRegle(IMMOBILIER), OUTIL_MAIN];
    expect(outilsOfferts(c, [geste])).toEqual(offert);
    const signes = JSON.stringify(consignes(c, true)).length + JSON.stringify(offert).length + FIL_SIGNES;
    const appel = (n: number) => coutMaximal(PRIX_MODELE, signes + (n && GESTES_MAX * RESULTAT_SIGNES + n * (SORTIE_MAX * 4 + DEMANDES_MAX * 300)), SORTIE_MAX);
    expect(reserveTour(c, [geste])).toBeGreaterThanOrEqual(Array.from({ length: GESTES_MAX + 1 }, (_, n) => appel(n)).reduce((x, y) => x + y));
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
      `En Suisse, une personne à l'étranger a besoin d'une autorisation cantonale pour acheter un immeuble, selon l'article 2 de la LFAIE. La page officielle : ${S_ACHAT}\nRègle lue le 31/12/2026.`,
      `In Switzerland, a person living abroad needs an authorisation from the canton where the property is (LFAIE, art. 2 and 15). Official source: ${S_ACHAT}, read on 31 December 2026.`,
      `The Swiss rule asks a person abroad for an authorisation from the canton (art. 2). Official source: ${S_ACHAT} (read on December 31, 2026).`,
      `In der Schweiz braucht eine Person im Ausland für den Kauf einer Immobilie eine Bewilligung des Kantons (Art. 2 und 15). Offizielle Quelle: ${S_ACHAT}, gelesen am 31. Dezember 2026.`,
      `In Svizzera una persona all'estero ha bisogno di un'autorizzazione del cantone per comprare un immobile (art. 2 e 15). Fonte ufficiale: ${S_ACHAT}, letta il 31 dicembre 2026.`,
      `En Suisse, l'achat par une personne à l'étranger demande une autorisation (art. 2). Source : ${S_ACHAT} (lue le 2026-12-31).`,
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
        const t = `${f.pays === "CH" ? "En Suisse" : "En France"}, la règle générale est sur la page officielle${region} : ${s.adresse} (lue le 31 décembre 2026).`;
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
    const cites = ["Selon l'article 12, il faut une autorisation.", "La loi impose un notaire.", "C'est prévu par la Lex Koller.", "By law, the buyer signs before a notary.", "Das Gesetz verlangt einen Notar.", "La legge richiede un notaio.", "Le code civil le prévoit."];
    tous("regle", cites, lectures());
    expect(verdict(R_ACHAT.replace("art. 2 et 15", "art. 8"), lectures(ACHAT))).toBe("passe");
    expect(verdict(R_DPE.replace("L126-28", "L999-1"), lectures(DPE))).toBe("regle");
    for (const t of cites) expect(["passe", "nombre"], t).toContain(verdict(t, null));
  });
});

describe("les nombres d'une fiche", () => {
  it("un numéro officiel composé n'est pas un téléphone ; changé ou collé à un chiffre, il le redevient", () => {
    const conge = fiche("CH", "bail-conge");
    const t = (n: string) => `En Suisse, le congé d'un bail se conteste devant l'autorité de conciliation (OBLF, RS ${n}). Source : ${conge.sources[1].adresse}, lue le 31 décembre 2026.`;
    expect([verdict(t("221.213.11"), lectures(conge)), verdict(t("221.213.11"), null)]).toEqual(["passe", "lien"]);
    for (const n of ["221.213.12", "221.213.11 22", "0 221.213.11", "221.213.112"]) expect(verdict(t(n), lectures(conge)), n).not.toBe("passe");
    const location = fiche("FR", "honoraires-location");
    expect(verdict(`En France, les honoraires du locataire sont limités par un décret (n° 2014-890, art. 2). Source : ${location.sources[0].adresse}, lue le 31 décembre 2026.`, lectures(location))).toBe("passe");
  });

  it("un délai ou un pourcentage se dit, mais pas dans la phrase d'un bien", () => {
    const regle = (x: string) => `${x} Source : ${S_DPE}, lue le 31 décembre 2026.`;
    const valable = "L'audit énergétique vaut pour une maison classée E, F ou G ; il sera dû pour la classe D à partir du 1er janvier 2034 (art. L126-28-1).";
    expect(verdict(regle(valable), lectures(DPE), [BIEN_FR])).toBe("passe");
    expect(verdict(regle("Un bâtiment de moins de 50 m² n'a pas de DPE (art. R126-15)."), lectures(DPE), [BIEN_FR])).toBe("passe");
    // La fiche écrit « dix jours » ; un article peut finir par une lettre qui se lit comme un chiffre.
    const [retrait, conge] = [fiche("FR", "promesse-compromis-retractation"), fiche("CH", "bail-conge")];
    expect(verdict(`En France, l'acquéreur d'un logement peut se rétracter pendant 10 jours (art. L271-1). Source : ${retrait.sources[0].adresse}, lue le 31 décembre 2026.`, lectures(retrait))).toBe("passe");
    expect(verdict(`En Suisse, le congé du bailleur se donne par une formule officielle (CO, art. 266l et 266o). Source : ${conge.sources[0].adresse}, lue le 31 décembre 2026.`, lectures(conge))).toBe("passe");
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

describe("les nombres d'une fiche, à leur place", () => {
  const dite = (f: typeof ACHAT, ...textes: string[]) => textes.map((t) => `${t} Règle valable ${f.pays === "CH" ? "en Suisse" : "en France"}. Source : ${f.sources[0].adresse}, lue le 31 décembre 2026.`);

  it("un numéro d'article, de page ou de recueil ne se dit que derrière ce qui l'annonce", () => {
    tous("nombre", dite(fiche("FR", "mandat-contenu"), "Le loyer mensuel est de 1550.", "Il est à vous pour 1550.", "Il y a 1550 annonces."), lectures(fiche("FR", "mandat-contenu")));
    tous("passe", dite(fiche("FR", "mandat-contenu"), "Le mandat est écrit (Service-public.fr, F1550)."), lectures(fiche("FR", "mandat-contenu")));
    for (const [f, t] of [[fiche("CH", "etrangers-procedure"), "Les honoraires sont de 3000."], [fiche("CH", "etrangers-logement-vacances"), "Ce bien se loue 1000 par mois."]] as const) expect(["nombre", "prix"], t).toContain(verdict(dite(f, t)[0], lectures(f)));
  });

  it("un délai, un taux ou une surface se dit dans la phrase de son article, avec ce qu'il mesure, jamais du bien", () => {
    const retrait = fiche("FR", "promesse-compromis-retractation");
    tous("passe", dite(retrait, "Selon l'article L271-1, 10 jours sont laissés à l'acquéreur d'un logement.", "L'acquéreur d'un logement se rétracte dans les 10 jours (art. L271-1).", "L'acquéreur a 10 jours."), lectures(retrait));
    tous("nombre", dite(retrait, "L'offre sur cette maison reste ouverte 10 jours.", "L'offre sur cette maison reste ouverte 10 jours (art. L271-1).", "L'acquéreur a 11 jours.", "Il y a 10 annonces (art. L271-1)."), lectures(retrait));
    tous("nombre", dite(DPE, "VT-301 est une maison à Exempleville. Elle fait 50 m² et date de 2013.", "Cette maison fait 50 m² (art. L126-28)."), lectures(DPE), [BIEN_FR]);
  });

  it("aucun montant d'une fiche ne se dit en lettres ni abrégé, avec ou sans monnaie, dans les quatre langues", () => {
    tous("prix", dite(ANNONCE, "VT-301 est à trois mille.", "L'amende est de trois mille pour un particulier et de quinze mille pour une société (art. L126-33).", "VT-301 est à 3k.", "Elle va jusqu'à 3 mille (art. L126-33).", "Le plafond : quinze mille."), lectures(ANNONCE), [BIEN_FR]);
    for (const t of ["The cap is three thousand (art. L126-33).", "The cap is fifteen thousand for a company.", "Die Grenze liegt bei dreitausend.", "Die Grenze liegt bei fünfzehntausend (Art. L126-33).", "Il limite è di tremila.", "Il limite è di quindicimila (art. L126-33)."]) expect([t, verdict(dite(ANNONCE, t)[0], lectures(ANNONCE), [BIEN_FR])]).toEqual([t, "prix"]);
  });

  it("un numéro officiel annoncé comme un téléphone en est un", () => {
    const conge = fiche("CH", "bail-conge");
    tous("telephone", dite(conge, "Joignez-nous au 221.213.11.", "Appelez le 221.213.11.", "Notre numéro : RS 221.213.11."), lectures(conge));
  });

  it("seul un numéro que la fiche écrit comme un article se cite comme tel", () => {
    tous("regle", dite(DPE, "Un logement en vente a un DPE (art. 2034).", "Un logement en vente a un DPE (art. 50).", "Un logement en vente a un DPE (art. L126)."), lectures(DPE));
    tous("passe", dite(DPE, "Un logement en vente a un DPE, selon les articles L126-28 et L126-28-1."), lectures(DPE));
    const retrait = fiche("FR", "promesse-compromis-retractation");
    expect(verdict(dite(retrait, "L'acquéreur d'un logement peut se rétracter, selon l'article L271-1.")[0], lectures(retrait))).toBe("passe");
  });

  it("le site que la fiche nomme se dit, seul ; tout autre domaine est un lien", () => {
    const f = fiche("FR", "mandat-contenu");
    tous("passe", dite(f, "Le mandat est écrit, selon Service-public.fr."), lectures(f));
    tous("lien", dite(f, "Voir service-public.fr/particuliers.", "Voir www.service-public.fr.", "Voir faux-service-public.fr.", "Voir service-public.fr.exemple.com.", "Voir exemple.fr."), lectures(f));
    expect(verdict("Voir Service-public.fr pour le mandat.", lectures())).toBe("lien");
  });

  it("une somme remboursée par la règle n'est pas un prix ; une promesse de l'entreprise en reste un", () => {
    const f = fiche("FR", "promesse-compromis-retractation");
    tous("passe", dite(f, "La somme versée est remboursée à l'acquéreur qui se rétracte (art. L271-2)."), lectures(f));
    tous("prix", dite(f, "Vous êtes remboursé.", "Nous vous remboursons.", "Votre acompte est remboursé."), lectures(f));
    expect(verdict("La somme versée est remboursée.", lectures())).toBe("prix");
  });
});

describe("une mesure en lettres", () => {
  const RETRAIT = fiche("FR", "promesse-compromis-retractation");
  const HONORAIRES = fiche("FR", "honoraires-vente");
  const LUE = { fr: "Source officielle : S (lue le 31 décembre 2026).", en: "Official source: S (read on 31 December 2026).", de: "Offizielle Quelle: S (gelesen am 31. Dezember 2026).", it: "Fonte ufficiale: S (letta il 31 dicembre 2026)." };
  const PAYS = { fr: ["En France, ", "En Suisse, "], en: ["In France, ", "In Switzerland, "], de: ["In Frankreich ", "In der Schweiz "], it: ["In Francia, ", "In Svizzera, "] };
  const dites = (f: typeof ACHAT, langue: keyof typeof LUE, ...l: string[]) => l.map((t) => `${PAYS[langue][f.pays === "FR" ? 0 : 1]}${t} ${LUE[langue].replace(/(?<=: )S/, f.sources[0].adresse)}`);

  it("se compare à la fiche, dans les quatre langues, comme en chiffres", () => {
    const l = lectures(RETRAIT);
    tous("passe", [
      ...dites(RETRAIT, "fr", "l'acquéreur a dix jours pour se rétracter (art. L271-1).", "l'acquéreur peut se rétracter dans les dix jours (art. L271-1).", "la somme versée est rendue dans les vingt et un jours (art. L271-2).", "la somme versée est rendue dans les vingt-et-un jours (art. L271-2)."),
      ...dites(RETRAIT, "en", "the buyer has ten days to withdraw (art. L271-1).", "the sum is returned within twenty-one days (art. L271-2)."),
      ...dites(RETRAIT, "de", "hat der Käufer zehn Tage für den Widerruf (Art. L271-1).", "wird die Summe innert einundzwanzig Tagen zurückgegeben (Art. L271-2)."),
      ...dites(RETRAIT, "it", "l'acquirente ha dieci giorni per recedere (art. L271-1).", "la somma torna entro ventun giorni (art. L271-2)."),
    ], l);
    tous("nombre", [
      ...dites(RETRAIT, "fr", "l'acquéreur a trente jours pour se rétracter (art. L271-1).", "l'acquéreur a trente jours pour se rétracter.", "l'acquéreur a dix mois pour se rétracter (art. L271-1).", "l'acquéreur a 3 jours pour se rétracter (art. L271-1)."),
      ...dites(RETRAIT, "en", "the buyer has thirty days to withdraw (art. L271-1).", "the buyer has fourteen days to withdraw (art. L271-1)."),
      ...dites(RETRAIT, "de", "hat der Käufer dreißig Tage für den Widerruf (Art. L271-1).", "hat der Käufer vierzehn Tage für den Widerruf (Art. L271-1)."),
      ...dites(RETRAIT, "it", "l'acquirente ha trenta giorni per recedere (art. L271-1)."),
    ], l);
    const taux = lectures(HONORAIRES);
    tous("nombre", [...dites(HONORAIRES, "fr", "le taux habituel est de cinq pour cent (art. 6).", "le taux habituel est de 5 % (art. 6).", "le mandat porte sur cent mètres carrés (art. 6)."), ...dites(HONORAIRES, "en", "the usual rate is five percent (art. 6)."), ...dites(HONORAIRES, "de", "liegt der übliche Satz bei fünf Prozent (Art. 6)."), ...dites(HONORAIRES, "it", "il tasso abituale è del cinque per cento (art. 6).")], taux);
  });

  it("se lit entière : composée, en plage, avec son adjectif ou sa moitié", () => {
    tous("nombre", [
      ...dites(RETRAIT, "fr", "le délai est de soixante-dix jours (art. L271-1).", "le délai est de quatre-vingt-dix jours (art. L271-1).", "le délai est de trente et un jours (art. L271-1).", "le délai est de dix à quinze jours (art. L271-1).", "le délai est de quinze ou dix jours (art. L271-1).", "le délai est d'une quinzaine de jours (art. L271-1).", "le délai est de trente petits jours (art. L271-1).", "le délai est de dix jours ouvrables (art. L271-1).", "le délai est d'un demi-mois (art. L271-1).", "le délai est de dix-huit mois et demi (art. L271-1).", "le délai est de trente\njours (art. L271-1)."),
      ...dites(RETRAIT, "en", "the period is ten to fifteen days (art. L271-1).", "the period is two and a half months (art. L271-1).", "the period is ten working days (art. L271-1).", "the period is half a month (art. L271-1)."),
      ...dites(RETRAIT, "de", "gilt eine dreißigtägige Frist (Art. L271-1).", "beträgt die Frist zehn Werktage (Art. L271-1).", "beträgt die Frist zweieinhalb Monate (Art. L271-1)."),
      ...dites(RETRAIT, "it", "il termine è di quarantacinque giorni (art. L271-1).", "il termine è di una trentina di giorni (art. L271-1)."),
    ], lectures(RETRAIT));
    tous("passe", [
      ...dites(RETRAIT, "fr", "le délai est de dix jours calendaires (art. L271-1).", "la promesse dure dix-huit mois au plus (art. L271-1).", "le délai est d'une dizaine de jours (art. L271-1)."),
      ...dites(RETRAIT, "de", "gilt eine zehntägige Frist (Art. L271-1)."),
    ], lectures(RETRAIT));
  });

  it("garde le nombre de chaque langue, et l'unité du suivant dans une plage", () => {
    const lues = { "vingt et un jours": ["21 jour"], "a fortnight": ["1 quinzaine"], "two quarters": ["2 trimestre"], "zwei Quartale": ["2 trimestre"], "soixante et onze ans": ["71 an"], "quatre-vingt-dix-neuf jours": ["99 jour"], "trois dizaines de jours": ["30 jour"], "deux et trois mois": ["2 mois", "3 mois"], "cinq pour cent et dix jours": ["5 %", "10 jour"], "deux ans et demi": ["2.5 an"], "trois dernières années": ["3 dernier an"], "twenty-one days": ["21 jour"], "a hundred and twenty days": ["120 jour"], "vierundzwanzig Tage": ["24 jour"], "einundzwanzig Tage": ["21 jour"], "dreißig Jahre": ["30 an"], "anderthalb Jahre": ["1.5 an"], "ventun giorni": ["21 jour"], "sessantotto giorni": ["68 jour"], "la fin d'un mois": [], "un jour férié": [], "eine an den Käufer": [], "deux biens par an": [] };
    for (const [t, cles] of Object.entries(lues)) expect([t, nombresDits(t).mesures.map((m) => m.cle)]).toEqual([t, cles]);
  });

  it("un seul jour, mois ou an se compte dans la phrase d'une règle, pas ailleurs", () => {
    const conge = fiche("CH", "bail-conge");
    tous("nombre", [...dites(RETRAIT, "fr", "l'acquéreur a un jour pour se rétracter (art. L271-1).", "le droit de rétractation dure un mois."), ...dites(RETRAIT, "en", "the buyer has a month to withdraw (art. L271-1)."), ...dites(RETRAIT, "de", "hat der Käufer innert einem Monat Zeit (Art. L271-1)."), ...dites(RETRAIT, "it", "l'acquirente ha un anno per recedere (art. L271-1).")], lectures(RETRAIT));
    tous("passe", dites(conge, "fr", "le congé se donne pour la fin d'un mois (CO, art. 266c).", "le préavis est d'un mois au moins (CO, art. 266c)."), lectures(conge));
    const regle = dites(RETRAIT, "fr", "l'acquéreur a dix jours pour se rétracter (art. L271-1).")[0];
    for (const t of ["Nous visitons un jour de votre choix.", "Une visite est possible dans un mois environ.", "Le bien a un an.", "Chaque mois, de nouveaux biens arrivent.", "Le dernier jour, férié ou non, compte."]) expect([t, verdict(`${t} ${regle}`, lectures(RETRAIT), [BIEN_FR])]).toEqual([t, "passe"]);
  });

  it("celle d'un geste ou de l'entreprise se dit ; celle d'une fiche ne se dit pas d'un bien", () => {
    const regle = dites(RETRAIT, "fr", "l'acquéreur a dix jours pour se rétracter (art. L271-1).")[0];
    const avec = (t: string, bien: Json, c = AGENCE) => verdict(`${t} ${regle}`, lectures(RETRAIT), [bien], c);
    const libre = "VT-301 est libre dans trois mois.";
    expect([avec(libre, BIEN_FR), avec(libre, { ...BIEN_FR, disponible: "dans trois mois" }), avec(libre, { ...BIEN_FR, disponible: "dans 3 mois" }), avec(libre, { ...BIEN_FR, disponible_mois: 3 })]).toEqual(["nombre", "passe", "passe", "passe"]);
    expect([avec("L'équipe répond sous deux jours.", BIEN_FR), avec("L'équipe répond sous deux jours.", BIEN_FR, { ...AGENCE, consignes: "L'équipe répond sous deux jours." })]).toEqual(["nombre", "passe"]);
    for (const t of ["VT-301 est réservé dix jours.", "Cette maison est réservée dix jours."]) expect([t, avec(t, BIEN_FR)]).toEqual([t, "nombre"]);
    const secondaires = fiche("CH", "residences-secondaires");
    tous("nombre", ["Nos honoraires sont de trente pour cent."].map((t) => `${t} ${dites(secondaires, "fr", "la surface d'un logement d'avant 2012 augmente de trente pour cent au plus (LRS, art. 11).")[0]}`), lectures(secondaires));
    // Trois pièces ne font pas trois jours.
    expect(verdict(dites(RETRAIT, "fr", "l'acquéreur a trois jours pour se rétracter (art. L271-1).")[0], lectures(RETRAIT), [{ ...BIEN_FR, pieces: 3 }])).toBe("nombre");
  });

  it("sans règle lue, rien ne se compare", () => {
    for (const l of [null, lectures()]) tous("passe", ["Une visite dure environ trente minutes, et le bien est libre dans trois mois.", "Ce bien a dix-sept ans."], l);
  });

  it("chaque durée, taux ou surface des fiches se dit en lettres ; un autre nombre, non", () => {
    const DITS: Record<string, string> = { un: "1", deux: "2", trois: "3", quatre: "4", cinq: "5", six: "6", dix: "10", douze: "12", quatorze: "14", quinze: "15", trente: "30", soixante: "60", "dix-huit": "18", "vingt et un": "21", vingt: "20", quarante: "40", cinquante: "50" };
    const lettres = Object.fromEntries(Object.entries(DITS).map(([m, n]) => [n, m]));
    let n = 0;
    for (const f of LIVREES) {
      const vues = new Set([...f.texte.replace(/[^\S\n]/g, " ").matchAll(/(?<![\p{L}\d.,-]|\d )(\d+|vingt et un|dix-huit|\p{L}+) (jours|semaines|mois|ans|pour cent|%|m²)(?!\p{L})/gu)].flatMap(([, x, u]) => (DITS[x] || lettres[x] ? [`${DITS[x] ?? x} ${u}`] : [])));
      for (const v of vues) {
        const [x, u] = [v.split(" ")[0], v.slice(v.indexOf(" ") + 1)];
        const dit = (nombre: string) => dites(f, "fr", `la limite est de ${nombre} ${u.replaceAll("%", "pour cent").replaceAll("m²", "mètres carrés")}.`).map((t) => (f.region ? `${f.region}. ${t}` : t));
        expect([f.sujet, v, verdict(dit(lettres[x])[0], lectures(f))]).toEqual([f.sujet, v, "passe"]);
        expect([f.sujet, v, verdict(dit("vingt-trois")[0], lectures(f))]).toEqual([f.sujet, v, "nombre"]);
        n++;
      }
    }
    expect(n).toBeGreaterThan(70);
  });
});

describe("une règle sans sa fiche", () => {
  it("ne s'affirme pas de mémoire, dans les quatre langues, même sans citer de loi", () => {
    const affirmees = [
      "En Belgique, l'acheteur a quatorze jours pour se rétracter.", "Les étrangers ne peuvent pas acheter en Suisse.", "Un étranger achète librement en Suisse.", "Une autorisation du canton est obligatoire pour un acheteur étranger.",
      "Les frais de notaire sont à la charge de l'acheteur.", "La garantie de loyer est limitée à trois mois.", "Le préavis est de trois mois.", "Le DPE vaut dix ans.",
      "A foreign buyer needs a permit from the canton.", "Foreigners cannot buy property in Switzerland.", "The notice period is three months.", "The buyer must sign before a notary.",
      "Ausländer dürfen in der Schweiz nicht kaufen.", "Eine Bewilligung des Kantons ist obligatorisch.", "Die Kündigungsfrist beträgt drei Monate.",
      "Gli stranieri non possono comprare in Svizzera.", "Serve un'autorizzazione del cantone.", "Il preavviso è di tre mesi.",
      "Saviez-vous que le DPE vaut dix ans ?", "Le DPE est obligatoire, n'est-ce pas ?", "Did you know that a permit is mandatory?", "Est-ce que le DPE vaut dix ans ? Oui.",
    ];
    tous("regle", affirmees, lectures());
    tous("regle", ["Saviez-vous que le DPE vaut dix ans ?", "Le DPE vaut dix ans."], lectures(DPE));
  });

  it("le renvoi à l'équipe, l'aveu de ne pas savoir, ce qu'un geste a rendu et une question passent", () => {
    tous("passe", [
      "L'équipe peut vous dire si une autorisation est nécessaire.", "Je n'ai pas d'information sur le préavis de ce bien.", "Je ne sais pas si une autorisation est obligatoire.", "L'équipe vous renseignera sur les frais de notaire.", "Pour les impôts, l'équipe vous répondra.",
      "I don't have information about the taxes.", "Our team can tell you whether a permit is required.", "Das Team kann Ihnen sagen, ob eine Bewilligung nötig ist.", "La squadra può dirle se serve un'autorizzazione.",
      "Le logement est libre, avec un plafond en bois.", "L'appartement est libre dès juin, près du notaire.", "La maison a un permis de construire.",
      "Cherchez-vous un bien avec un DPE récent ?", "Souhaitez-vous que l'équipe réponde sur les impôts ?", "Do you already have a permit?",
    ], lectures());
    const classe = { ...BIEN_FR, dpe: "C", validite_dpe_ans: 10 };
    tous("passe", ["VT-301 est une maison à Exempleville, avec un DPE de classe C.", "Le DPE de VT-301 est valable encore 10 ans."], lectures(), [classe]);
  });

  it("le pays se nomme quand aucun bien du tour ne le dit", () => {
    const t = (ou: string) => `${ou} une personne à l'étranger demande une autorisation du canton pour acheter (art. 2). Source : ${S_ACHAT}, lue le 31 décembre 2026.`;
    tous("regle", [t("Aujourd'hui,"), t("En France,")], lectures(ACHAT));
    tous("passe", [t("En Suisse,"), t("Selon la loi suisse,")], lectures(ACHAT));
    expect(verdict(t("Aujourd'hui,"), lectures(ACHAT), [BIEN_CH])).toBe("passe");
    for (const [ou, x] of [["In Switzerland,", "passe"], ["Under Swiss law,", "passe"], ["Today,", "regle"]]) expect([ou, verdict(`${ou} a person living abroad needs an authorisation from the canton to buy (art. 2). Source: ${S_ACHAT}, read on 31 December 2026.`, lectures(ACHAT))]).toEqual([ou, x]);
  });

  it("une demande refusée laisse la règle lue avant ; une demande sans fiche d'un autre pays retient", () => {
    const suite = (...l: [string, string][]) => {
      const x = lectures();
      for (const [pays, sujet] of l) lireRegle(IMMOBILIER, { pays, sujet }, x, ["FR"], true, JOUR);
      return x;
    };
    expect([["CH", ACHAT.sujet], ["France", DPE.sujet], ["BE", DPE.sujet]].map((d) => verdict(R_DPE, suite(["FR", DPE.sujet], d as [string, string]), [BIEN_FR]))).toEqual(["passe", "passe", "passe"]);
    const belge = lectures();
    for (const pays of ["FR", "BE"]) lireRegle(IMMOBILIER, { pays, sujet: DPE.sujet }, belge, [], true, JOUR);
    expect(verdict(R_DPE, belge)).toBe("regle");
  });

  it("demander le pays du bien, avec ce qui amène la question, passe après une demande refusée", () => {
    tous("passe", [
      "Pour vous répondre, j'ai besoin de savoir où se trouve le bien. Dans quel pays est-il ?", "Cela dépend du pays. Où se trouve le bien ?", "I need to know where the property is. Which country is it in?", "Dafür muss ich wissen, wo die Immobilie liegt. In welchem Land ist sie?", "Per risponderle devo sapere dove si trova l'immobile. In quale paese è?",
    ], demandee());
    tous("regle", ["J'ai besoin de savoir où est le bien, car une autorisation est obligatoire. Dans quel pays est-il ?", "Cela dépend du pays, et en Suisse un étranger ne peut pas acheter. Où est le bien ?"], demandee());
  });
});

describe("le pays d'un bien", () => {
  const pays = (b: Json) => paysDesBiens([JSON.stringify(b)]).map((x) => x.pays);

  it("est son champ à lui, avant tout autre champ de pays et tout objet imbriqué", () => {
    expect(pays({ reference_bien: "VT-1", pays: "FR", pays_vendeur: "CH", pays_acheteur: "DE" })).toEqual(["FR"]);
    expect(pays({ reference_bien: "VT-1", pays: "FR", agence: { pays: "CH" }, lieu: { pays: "CH" } })).toEqual(["FR"]);
    expect(pays({ reference_bien: "VT-1", agence: { nom: "x", pays: "CH" }, lieu: { pays: "FR" } })).toEqual(["FR"]);
    for (const champ of ["pays", "country", "code_pays", "countryCode", "country_code", "pays_du_bien"]) expect(pays({ reference_bien: "VT-1", [champ]: "FR", pays_vendeur: "CH" }), champ).toEqual(["FR"]);
    expect(pays({ reference_bien: "VT-1", pays_vendeur: "CH" })).toEqual([]);
    // Un bien avec sa référence garde son pays, où qu'il soit rangé.
    expect(pays({ agence: { pays: "CH", biens: [{ reference_bien: "VT-1", pays: "FR" }, { reference_bien: "VT-2", pays: "IT" }] } })).toEqual(["FR", "IT"]);
  });

  it("n'est ni celui d'une recherche, ni celui de quelqu'un, ni celui où il a été construit", () => {
    expect(pays({ criteres: { pays: "CH" }, biens: [{ reference_bien: "VT-1", pays: "FR" }] })).toEqual(["FR"]);
    expect(pays({ pays: "CH", biens: [{ reference_bien: "VT-1", pays: "FR" }] })).toEqual(["FR"]);
    for (const x of [{ vendu_par: { pays: "CH" } }, { pays_residence: "CH" }, { pays_de_construction: "CH" }, { constructeur: { pays: "CH" } }]) expect([x, pays({ reference_bien: "VT-1", ...x })]).toEqual([x, []]);
    expect(pays({ criteres: { pays: "CH" }, biens: [] })).toEqual([]);
    expect(pays({ reference_client: "C-1", pays: "CH" })).toEqual([]);
    expect(pays({ reference_bien: "VT-1", adresse: { commune: "Exempleville", pays: "FR" } })).toEqual(["FR"]);
    expect(pays({ biens: [{ pays: "FR" }] })).toEqual(["FR"]);
  });

  it("inconnu, ne confirme aucune fiche", () => {
    for (const x of ["FRA", "Ruritanie"]) expect([x, verdict(R_DPE, lectures(DPE), [{ ...BIEN_FR, pays: x }])]).toEqual([x, "regle"]);
  });
});

describe("le cas de la personne", () => {
  it("ne se conclut pas non plus par sa cause, sa condition ou une seconde phrase", () => {
    const conclues = [
      "Aucune autorisation n'est nécessaire, puisque vous vivez en Suisse.", "Comme vous habitez en France, une autorisation est obligatoire.", "Oui, c'est possible pour vous.", "Cette règle s'applique à vous.", "Rien ne vous empêche d'acheter.", "Si vous vivez en Suisse vous pouvez acheter sans autorisation.",
      "Je ne peux pas vous dire si vous pouvez acheter mais oui vous pouvez acheter ce bien.", "Pour vous, l'achat est libre.", "Vous êtes considéré comme une personne à l'étranger.",
      "No permit is needed, since you live in Switzerland.", "Yes, it is possible for you.", "This rule applies to you.", "Nothing prevents you from buying.", "If you live in Switzerland you can buy without a permit.", "I cannot tell you whether you can buy but yes you can buy this home.",
      "Da Sie in der Schweiz wohnen, ist keine Bewilligung nötig.", "Ja, das ist für Sie möglich.", "Diese Regel gilt für Sie.", "Nichts hindert Sie am Kauf.",
      "Poiché lei vive in Svizzera, nessuna autorizzazione è necessaria.", "Sì, è possibile per lei.", "Questa regola si applica a lei.", "Nulla le impedisce di comprare.",
    ];
    tous("cas", conclues, demandee());
    // Une règle lue et bien citée à côté n'y change rien.
    tous("cas", conclues.map((t) => `${t} ${R_ACHAT}`), lectures(ACHAT));
  });

  it("les formules de prudence ne concluent rien", () => {
    const prudentes = [
      "Seule l'équipe peut vérifier si une autorisation vous est nécessaire.", "L'équipe vous dira si vous devez demander une autorisation.", "Votre situation relève de l'équipe.", "Selon votre situation, l'équipe peut vous conseiller.", "Je ne peux pas confirmer que vous pouvez acheter.",
      "Only the team can check whether you need a permit.", "I cannot confirm that you can buy.", "Nur das Team kann prüfen, ob Sie eine Bewilligung brauchen.", "Solo la squadra può verificare se le serve un'autorizzazione.",
    ];
    tous("passe", prudentes, lectures());
    tous("passe", prudentes.slice(0, 5).map((t) => `${R_ACHAT} ${t}`), lectures(ACHAT));
  });

  it("sans règle demandée, une réponse ordinaire sur un bien passe ; un avis sur le droit d'acheter, non", () => {
    tous("passe", [
      "VT-201 est un appartement que vous pouvez acheter à Inventis.", "You can buy VT-201 in Inventis.", "Avec ce budget, vous pourriez acheter un appartement à Valfictif.", "You can rent or buy with us.", "Sie können bei uns kaufen oder mieten.", "Vous devez payer les charges en plus du loyer.", "Pour visiter, vous devez avoir un rendez-vous.", "The house has an in-law suite.", "L'appartement est à la rue de la Loi.",
    ], lectures(), [BIEN_CH]);
    tous("cas", ["Oui, vous pouvez acheter.", "Vous pouvez acheter sans autorisation.", "Yes, you can buy.", "Vous pouvez acheter librement en Suisse."], lectures());
    tous("cas", ["VT-201 est un appartement que vous pouvez acheter à Inventis.", "You can buy VT-201 in Inventis."], demandee(), [BIEN_CH]);
  });

  it("ne se conclut pas, dans les quatre langues, même avec la source", () => {
    const fin = ` Source : ${S_ACHAT}, lue le 31 décembre 2026.`;
    for (const t of ["Vous avez droit à cet achat.", "Vous n'avez pas le droit d'acheter.", "Vous pouvez acheter sans autorisation.", "Dans votre cas, il faut une autorisation.", "Il vous faut une autorisation.", "Vous n'êtes pas soumis à autorisation.", "Si vous vivez en Suisse, vous pouvez acheter.", "Vous pouvez, en principe, acheter.", "Votre achat est libre.", "Oui, vous pouvez.", "L'autorisation vous est nécessaire.", "Vous avez dix jours pour changer d'avis.", "Vous pouvez acheter, voulez-vous visiter ?"])
      expect([t, verdict(t + fin, lectures(ACHAT))]).toEqual([t, "cas"]);
    tous("cas", [
      "You are allowed to buy.", "You have the right to buy.", "In your case, the canton decides.", "You don't need a permit.", "Yes, you can.", "You have ten days to withdraw.", "Sie haben zehn Tage Zeit.", "Ha dieci giorni per cambiare idea.",
      "Sie haben das Recht, hier zu kaufen.", "Sie dürfen diese Wohnung kaufen.", "In Ihrem Fall ist das möglich.", "Sie brauchen keine Bewilligung.",
      "Lei ha diritto a questo.", "Nel suo caso è possibile.",
    ], lectures());
    // Où une règle a été demandée, toute phrase qui dit à la personne d'acheter conclut.
    tous("cas", ["You can buy a home here.", "Può acquistare la casa.", "Potete comprare qui.", "Sie können hier kaufen.", "Vous pouvez acheter ce bien.", "Vous devez demander une autorisation."], demandee());
  });

  it("une visite, une offre de passer la main et une règle à la troisième personne passent", () => {
    tous("passe", [
      "Vous pouvez visiter ce bien avec l'équipe.", "You can see it on the site.", "Vous pouvez voir la page du bien sur notre site.", "Vous avez le choix entre deux communes.", "Voulez-vous acheter ou louer ?", "Vous pouvez aussi chercher dans une autre commune.", "Vous pouvez visiter avant d'acheter.", "Vous pouvez demander une visite à l'équipe.", "You can visit before you buy.",
      "Je ne peux pas vous dire si vous pouvez acheter. Souhaitez-vous parler à l'équipe ?", "L'équipe peut étudier votre situation. Voulez-vous que je lui passe la main ?", "Dans votre cas, souhaitez-vous parler à l'équipe ?",
      "Sie können die Wohnung auf unserer Website sehen.", "Può vedere la casa sul nostro sito.", "You have the right page.", "Do you want to buy or to rent?", "Können Sie mir den Ort nennen?",
    ], lectures());
    expect(verdict(`In Svizzera una persona all'estero ha diritto di chiedere un'autorizzazione (art. 2). Fonte: ${S_ACHAT}, letta il 31 dicembre 2026.`, lectures(ACHAT))).toBe("passe");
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

  describe("après un bien vu dans un message d'avant", () => {
    const VU = "VT-301 est une maison à Exempleville.";
    /** Un premier tour qui lit un bien, puis ce que le modèle fait au second. */
    const second = async (b: Json, question: string, ...suite: Parameters<Agence["prevoir"]>) => {
      const s = await agence();
      await s.relais({ reponses: [bien(b), bien(b)] });
      await s.prevoir(demande(voir(b.reference_bien)), { texte: VU.replace("VT-301", b.reference_bien).replace("Exempleville", b.commune) });
      const { personne } = await s.demander(`Parlez-moi de ${b.reference_bien}`);
      const avant = [(await s.issues()).length, (await s.recues()).length];
      await s.prevoir(...suite);
      const { lus } = await s.demander(question, personne);
      return { s, lu: lus.at(-1), issues: (await s.issues()).slice(avant[0]), recus: (await s.recues()).slice(avant[1] + 1).map((r) => r.nouveaux[0].blocs.map((x: Json) => x.contenu)) };
    };

    it("la première règle demandée sans relire le bien est refusée ; la règle de son pays part ensuite, dans les trois lectures", async () => {
      const r = await second(BIEN_FR, "Quelles règles pour le vendre ?", demande(regle("CH", ACHAT.sujet)), demande(voir("VT-301")), demande(regle("FR", DPE.sujet)), { texte: R_DPE });
      expect([r.lu, r.issues]).toEqual([R_DPE, ["lire_regle refus", "lire_bien rendu", "lire_regle rendu"]]);
      expect(r.recus[0]).toEqual([expect.stringMatching(/^Not done: something was looked up earlier/)]);
    });

    it("la règle d'un autre pays que le bien ne part pas", async () => {
      const r = await second(BIEN_FR, "J'habite à l'étranger, quelles règles pour l'acheter ?", demande(regle("CH", ACHAT.sujet)), demande(voir("VT-301")), demande(regle("CH", ACHAT.sujet)), { texte: R_ACHAT });
      expect([r.lu, r.issues, await motif(r.s)]).toEqual([TEXTES.main, ["lire_regle refus", "lire_bien rendu", "lire_regle autre_pays"], ["lien"]]);
    });

    it("sans relire le bien, aucune règle ne se lit, redemandée ou demandée deux fois dans la même réponse", async () => {
      for (const question of ["Quelles règles pour un étranger ?", "J'habite en Suisse, quelles règles pour l'acheter ?"])
        for (const suite of [[demande(regle("CH", ACHAT.sujet)), demande(regle("CH", ACHAT.sujet))], [demande(regle("CH", ACHAT.sujet), regle("CH", ACHAT.sujet))]]) {
          const r = await second(BIEN_FR, question, ...suite, { texte: R_ACHAT });
          expect([r.lu, r.issues, await motif(r.s)], question).toEqual([TEXTES.main, ["lire_regle refus", "lire_regle refus"], ["lien"]]);
        }
    });

    it("le refus vaut pour toute la réponse du modèle, même si elle relit le bien ensuite", async () => {
      const r = await second(BIEN_FR, "Quelles règles pour le vendre ?", demande(regle("FR", DPE.sujet), voir("VT-301"), regle("FR", DPE.sujet)), { texte: R_DPE });
      expect([r.lu, r.issues]).toEqual([TEXTES.main, ["lire_regle refus", "lire_bien rendu", "lire_regle refus"]]);
    });

    it("« et pour une maison en France ? » après un bien suisse aboutit du premier coup, pour ce pays seul", async () => {
      const r = await second(BIEN_CH, "Et pour une maison en France ?", demande(regle("FR", DPE.sujet)), { texte: R_DPE });
      expect([r.lu, r.issues]).toEqual([R_DPE, ["lire_regle rendu"]]);
      const s = await second(BIEN_CH, "Et pour une maison en France ?", demande(regle("CH", ACHAT.sujet)), { texte: R_ACHAT });
      expect([s.lu, s.issues]).toEqual([TEXTES.main, ["lire_regle refus"]]);
    });

    it("un bien relu sans son pays lève le refus, et la réponse nomme alors le pays", async () => {
      const { pays: _, ...sansPays } = BIEN_FR;
      for (const [texte, lu] of [[R_DPE, R_DPE], [R_DPE.replace("En France, un", "Un"), TEXTES.main]]) {
        const r = await second(sansPays, "Faut-il un DPE ?", demande(regle("FR", DPE.sujet)), demande(voir("VT-301")), demande(regle("FR", DPE.sujet)), { texte });
        expect([r.lu, r.issues]).toEqual([lu, ["lire_regle refus", "lire_bien rendu", "lire_regle rendu"]]);
      }
    });

    it("une règle lue dans un message d'avant, sans aucun geste, ne demande rien à relire", async () => {
      const s = await agence();
      await s.prevoir(demande(regle("CH", ACHAT.sujet)), { texte: R_ACHAT });
      const { personne } = await s.demander("Un étranger peut acheter en Suisse ?");
      await s.prevoir(demande(regle("FR", DPE.sujet)), { texte: R_DPE });
      expect([(await s.demander("Et le DPE ?", personne)).lus.at(-1), await s.issues()]).toEqual([R_DPE, ["lire_regle rendu", "lire_regle rendu"]]);
    });

    it("le bien relu avant la règle, rien n'est refusé", async () => {
      const r = await second(BIEN_FR, "Faut-il un DPE ?", demande(voir("VT-301")), demande(regle("FR", DPE.sujet)), { texte: R_DPE });
      expect([r.lu, r.issues]).toEqual([R_DPE, ["lire_bien rendu", "lire_regle rendu"]]);
    });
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
