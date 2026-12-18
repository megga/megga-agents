import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EcranUtilisation } from "@/app/clone/(logiciel)/utilisation/ecran";
import { ceQuiSArrete } from "@/app/clone/(logiciel)/reglages/confidentialite";
import { dateDuJour, EcranForfait } from "@/app/clone/(logiciel)/reglages/forfait";
import { centimesDuCredit, estAbonne, paiementDe, prix, prixDuPaquet, sansForfait } from "@/lib/clone-paiement";
import { utilisationDe } from "@/lib/clone-utilisation";
import { vueClone } from "@/lib/parrainage";
import { TC } from "@/lib/textes-clone";

// Forfait et crédits (lot 3 de l'audit, 3.4) : ce que la porte rend en plus (l'usage, les crédits achetés, les paquets, les
// plafonds), la section dans chaque état de l'abonnement, et ce qu'elle change ailleurs (Utilisation, la suppression du compte).

const F = TC.forfait;
const JOUR = 86_400_000;
const LE_16_DEC = Date.UTC(2026, 11, 16, 12);

const PORTE = {
  paiement: "test",
  etat: "actif",
  offre: "plus",
  rythme: "mois",
  devise: "chf",
  essaiPossible: false,
  renonciation: false,
  essai: { jours: 14, credits: 50 },
  prix: { plus: { mois: 2000, an: 19900 }, pro: { mois: 10000, an: 99000 }, ultra: { mois: 20000, an: 199000 } },
  fin: LE_16_DEC,
  attente: null,
  usage: { actif: false, plafond: 2000, credits: 0, montant: 0 },
  achetes: 0,
  prixCredit: 60,
  paquets: [100, 500, 1000],
  plafonds: [20, 50, 100, null],
};

const lu = (x: Record<string, unknown> = {}) => paiementDe({ ...PORTE, ...x })!;
/** Les espaces insécables (des prix, des dates, des milliers) lues comme des espaces : on compare les mots. */
const plat = (s: string) => s.replace(/[\u00A0\u202F]/g, " ");

describe("ce que la porte rend en plus", () => {
  it("l'usage, les crédits achetés, le prix du crédit, les paquets et les plafonds, relus champ par champ", () => {
    const p = lu({ usage: { actif: true, plafond: 5000, credits: 40, montant: 240, autre: "<script>" }, achetes: 500 });
    expect(p.usage).toEqual({ actif: true, plafond: 5000, credits: 40, montant: 240 });
    expect(p).toMatchObject({ achetes: 500, prixCredit: 60, paquets: [100, 500, 1000], plafonds: [20, 50, 100, null] });
  });

  it("une porte qui ne les dit pas encore, ou mal : l'usage éteint, rien à acheter, aucun plafond", () => {
    const p = lu({ usage: undefined, achetes: undefined, prixCredit: undefined, paquets: undefined, plafonds: undefined });
    expect(p).toMatchObject({ usage: { actif: false, plafond: null, credits: 0, montant: 0 }, achetes: 0, prixCredit: null, paquets: [], plafonds: [] });
    const x = lu({ usage: { actif: "oui", plafond: -5, credits: 1.5, montant: "2" }, achetes: -3, prixCredit: 60.5, paquets: [100, 100, "500", -1, 0], plafonds: [20, null, null, "x"] });
    // Un usage illisible (« oui », un plafond négatif) : rien de l'usage ne se règle d'ici, même avec des plafonds.
    expect(x).toMatchObject({ usage: { actif: false, plafond: null, credits: 0, montant: 0 }, achetes: 0, prixCredit: null, paquets: [100], plafonds: [] });
    // Un plafond illisible ne se dit jamais « Aucun » ; null, oui.
    expect(lu({ usage: { actif: true, plafond: "x" } }).plafonds).toEqual([]);
    expect(lu({ usage: { actif: true, plafond: null } }).plafonds).toEqual([20, 50, 100, null]);
    // Une date hors de ce que Date sait écrire : aucune date, l'écran ne tombe pas.
    expect(lu({ fin: 1e16, arret: 8.64e15 })).toMatchObject({ fin: null, arret: 8.64e15 });
  });

  it("les prix des crédits comme la porte les compte ; un abonné seulement ; paiement coupé, pas de section", () => {
    expect(plat(prix(prixDuPaquet(100, 60), "chf"))).toBe("6 CHF");
    expect(plat(prix(prixDuPaquet(500, 55), "eur"))).toBe("27,50 €");
    expect(plat(prix(prixDuPaquet(1000, 50), "chf"))).toBe("50 CHF");
    expect([60, 55, 50].map(centimesDuCredit)).toEqual(["6", "5,5", "5"]);
    expect(["actif", "impaye", "pause"].every((etat) => estAbonne(lu({ etat })))).toBe(true);
    expect(["essai", "offert", "sans"].some((etat) => estAbonne(lu({ etat })))).toBe(false);
    expect(sansForfait(lu({ paiement: "coupe", etat: "ancien" }))).toBe(true);
    expect(sansForfait(lu())).toBe(false);
    // Sans réponse de la porte, la section reste (elle dit la panne).
    expect(sansForfait(null)).toBe(false);
  });

  it("les dates à la française, au fuseau donné, l'année seulement quand ce n'est pas celle en cours", () => {
    expect(dateDuJour(LE_16_DEC, "UTC", "2026")).toBe("16\u00A0décembre");
    expect(plat(dateDuJour(Date.UTC(2027, 10, 16, 12), "UTC", "2026"))).toBe("16 novembre 2027");
    expect(plat(dateDuJour(Date.UTC(2026, 11, 1, 12), "UTC", null))).toBe("1er décembre");
    // Le 31 décembre à 23 h 30 en UTC est déjà le 1er janvier à Zurich.
    expect(plat(dateDuJour(Date.UTC(2026, 11, 31, 23, 30), "Europe/Zurich", "2026"))).toBe("1er janvier 2027");
  });
});

describe("la section", () => {
  const ecran = (x: Record<string, unknown> = {}) => plat(renderToStaticMarkup(createElement(EcranForfait, { initial: lu(x), facteurs: { cle: false, code: true } })));

  it("abonné au mois : l'offre, le prochain paiement, « Gérer » vers Stripe ; les offres ; les crédits épuisés", () => {
    const h = ecran();
    expect(h).toContain(plat(F.auMois("Plus")));
    expect(h).toContain(plat(F.prochainPaiement("20 CHF", "16 décembre")));
    expect(h).toMatch(new RegExp(`${TC.gerer}<svg`));
    expect(h).toContain(F.votreOffre);
    expect(h).toContain(plat(F.passerA("Pro")));
    expect(h).toContain(plat(F.passerA("Ultra")));
    expect(h).not.toContain(TC.essai.choisir("Pro"));
    expect(h).toContain(F.creditsEpuises);
    expect(h).toContain(F.acheterDesCredits);
    // L'usage éteint : l'interrupteur, sans plafond à choisir.
    expect(h).toMatch(/role="switch" aria-checked="false" aria-label="Continuer à l’usage"/);
    expect(h).not.toContain(F.plafondDuMois);
    // Un seul arrêt de tabulation dans le choix du rythme, au mois.
    expect(h).toMatch(/role="radio" aria-checked="true" tabindex="0"[^>]*>Mensuel/);
  });

  it("à l'année, l'usage allumé, en euros : le prix par mois, le plafond du mois, les crédits achetés", () => {
    const h = ecran({ offre: "pro", rythme: "an", devise: "eur", prixCredit: 55, plafonds: [100, 200, 500, null], usage: { actif: true, plafond: 20000, credits: 10, montant: 55 }, achetes: 1000 });
    expect(h).toContain(plat(F.aLAnnee("Pro")));
    expect(h).toContain("82,50 €");
    expect(h).toContain(plat(TC.essai.parAn("990 €")));
    expect(h).toContain(plat(F.achetes("1 000")));
    expect(h).toContain(F.plafondDuMois);
    expect(h).toMatch(/role="radio" aria-checked="true"[^>]*>200 €/);
    expect(h).toContain(F.aucun);
  });

  it("l'essai : jusqu'à sa fin, puis le prix ; épuisé, « Commencer maintenant » ; ni achat ni usage", () => {
    const h = ecran({ etat: "essai", offre: "pro", finEssai: LE_16_DEC - 10 * JOUR, fin: null, attente: "essai" });
    expect(h).toContain(plat(F.essaiDe("Pro")));
    expect(h).toContain(plat(F.jusquAu("6 décembre", "100 CHF", false)));
    expect(h).toContain(F.creditsEssaiEpuises);
    expect(h).toContain(F.commencerMaintenant);
    expect(h).not.toContain(F.creditsEpuises);
    expect(h).not.toContain(F.acheterDesCredits);
    // L'essai qui n'est pas épuisé : pas de « Commencer maintenant ».
    expect(ecran({ etat: "essai", offre: "pro", finEssai: LE_16_DEC })).not.toContain(F.commencerMaintenant);
    // Annulé pendant l'essai : l'accès jusqu'à sa fin, et « Reprendre ».
    const annule = ecran({ etat: "essai", offre: "pro", arret: LE_16_DEC, attente: "essai" });
    expect(annule).toContain(plat(F.annule("16 décembre")));
    expect(annule).toContain(F.reprendre);
    expect(annule).not.toContain(F.commencerMaintenant);
  });

  it("résilié : l'accès jusqu'à l'arrêt, « Reprendre »", () => {
    const h = ecran({ arret: LE_16_DEC });
    expect(h).toContain(plat(F.resilie("16 décembre")));
    expect(h).toContain(F.reprendre);
    expect(h).not.toContain(plat(F.prochainPaiement("20 CHF", "16 décembre")));
  });

  it("impayé et en pause : « Payer », plein, vers la facture ; l'usage reste réglable, acheter non", () => {
    const impaye = ecran({ etat: "impaye", impayeLe: LE_16_DEC - 30 * JOUR });
    expect(impaye).toContain(plat(F.paiementRefuseLe("20 CHF", "16 novembre")));
    expect(impaye).toMatch(/bg-c-accent[^"]*"[^>]*>Payer<svg/);
    expect(impaye).toContain(F.continuerUsage);
    expect(impaye).not.toContain(F.acheterDesCredits);
    const pause = ecran({ etat: "pause", offre: "ultra", rythme: "an" });
    expect(pause).toContain(plat(F.enPause("1 990 CHF")));
    expect(pause).toContain(F.payer);
  });

  it("sans abonnement : « Aucun abonnement », « Choisir » sans flèche ; rien des crédits épuisés", () => {
    const h = ecran({ etat: "sans", offre: null, rythme: null, fin: null });
    expect(h).toContain(F.aucunAbonnement);
    for (const n of ["Plus", "Pro", "Ultra"]) expect(h).toContain(TC.essai.choisir(n));
    expect(h).not.toContain(F.votreOffre);
    expect(h).not.toMatch(/Choisir Pro<svg/);
    expect(h).not.toContain(F.creditsEpuises);
  });

  it("l'accès offert : l'offre seule, ni portail, ni changement, ni achat", () => {
    const h = ecran({ etat: "offert", offre: "pro", rythme: null, fin: null });
    expect(h).toContain(F.votreOffre);
    expect(h).not.toContain(TC.gerer);
    expect(h).not.toContain(plat(F.passerA("Ultra")));
    expect(h).not.toContain(F.creditsEpuises);
  });

  it("les textes de la section : ni point médian ni espace avant les deux-points et les questions", () => {
    const h = ecran({ usage: { actif: true, plafond: 2000, credits: 0, montant: 0 } });
    expect(h).not.toMatch(/[·–—]/);
    expect(F.usageConfirmer("6", "20 CHF")).toBe("Continuer à l’usage, 6 centimes le crédit, jusqu’à 20 CHF par mois ?");
    expect(F.usageConfirmer("5,5", null)).toBe("Continuer à l’usage, 5,5 centimes le crédit, sans plafond ?");
    expect(F.commencerConfirmer("Plus", "20 CHF")).toBe("Commencer Plus maintenant, 20 CHF ?");
  });
});

describe("le parrainage (la toile, Reglages, .pp-carte)", () => {
  const VUE = { code: "ABCDEFGH", lien_chemin: "/clone/inscription?parrain=ABCDEFGH", credits: { parrain: 100, filleul: 100 }, plafond: 10, annee: { recompenses: 2, restants: 8 }, inscrits: 3, recompenses: 2, suspendu: false };
  const ecran = (vue: unknown, origine: string | null = "https://app.megga.ai") =>
    plat(renderToStaticMarkup(createElement(EcranForfait, { initial: lu(), facteurs: { cle: false, code: true }, parrainage: vue === null ? null : vueClone(vue), origine })));

  it("la carte : ce que chacun reçoit, « Inviter quelqu’un », les crédits offerts et les nombres, après les crédits épuisés", () => {
    const h = ecran(VUE);
    expect(h).toContain(F.parrainage);
    expect(h).toContain(F.parrainageTitre("100", "100"));
    expect(h).toContain(F.parrainageQuand);
    expect(h).toMatch(new RegExp(`<button type="button"[^>]*>${F.inviter}</button>`));
    expect(h).toContain(F.creditsOfferts);
    expect(h).toContain("3 inscriptions, 2 abonnements");
    expect(h).toMatch(/tabular-nums">200</);
    expect(h.indexOf(F.creditsEpuises)).toBeLessThan(h.indexOf(F.parrainage));
    // Le lien ne se montre qu'à une copie refusée ; jamais qui s'est inscrit.
    expect(h).not.toContain("ABCDEFGH");
  });

  it("au singulier, et les milliers groupés", () => {
    expect(ecran({ ...VUE, inscrits: 1, recompenses: 0 })).toContain("1 inscription, 0 abonnement");
    expect(ecran({ ...VUE, inscrits: 1200, recompenses: 1000 })).toContain("1 200 inscriptions, 1 000 abonnements");
  });

  it("code suspendu : ni promesse ni bouton, la suspension le dit", () => {
    const h = ecran({ ...VUE, code: null, lien_chemin: null, suspendu: true });
    expect(h).toContain(TC.parrainageSuspendu);
    expect(h).not.toContain(F.parrainageTitre("100", "100"));
    expect(h).not.toContain(F.inviter);
  });

  it("nombres inconnus : un trait, sans ligne de nombres ; sans vue ou sans crédits connus, rien", () => {
    const h = ecran({ ...VUE, inscrits: "?", recompenses: null });
    expect(h).toMatch(/tabular-nums">-</);
    expect(h).not.toContain("inscription");
    expect(ecran(null)).not.toContain(F.creditsOfferts);
    expect(ecran({ ...VUE, credits: {} })).not.toContain(F.creditsOfferts);
  });

  it("sans origine connue côté serveur : la carte, sans bouton tant que le navigateur n'a pas donné son adresse", () => {
    const h = ecran(VUE, null);
    expect(h).toContain(F.parrainageTitre("100", "100"));
    expect(h).not.toContain(F.inviter);
  });
});

describe("ailleurs dans les Réglages", () => {
  const UTILISATION = {
    periode: { debut: "2026-11-22", fin: "2026-12-05", renouvellement: "2026-12-06", aujourdhui: "2026-11-27" },
    jauge: { inclus: 50, recharges: 0, utilises: 12, reste: 38 },
    jours: [{ jour: "2026-11-23", credits: 12, services: {}, agents: { clone: 12 } }],
    services: [],
    agents: [{ id: "clone", nom: "Zephi", credits: 12 }],
  };
  const u = utilisationDe(UTILISATION)!;

  it("Utilisation pendant l'essai : ses crédits, sur 50, et sa fin à la place du renouvellement", () => {
    const h = plat(renderToStaticMarkup(createElement(EcranUtilisation, { u, essai: true })));
    expect(h).toContain(TC.utilisation.creditsEssai);
    expect(h).toContain(TC.utilisation.sur("50"));
    expect(h).toContain(plat(TC.utilisation.finEssai("6 déc.")));
    expect(h).not.toContain(TC.utilisation.creditsDuMois);
    expect(h).not.toContain("renouvellement");
  });

  it("Utilisation au-delà de l'offre : sa ligne, les crédits et ce que l'usage a payé", () => {
    const h = plat(renderToStaticMarkup(createElement(EcranUtilisation, { u, auDela: { credits: 46, montant: 276, devise: "chf" } })));
    expect(h).toContain(TC.utilisation.creditsDuMois);
    expect(h).toContain(plat(TC.utilisation.auDela("46", "2,76 CHF")));
    expect(renderToStaticMarkup(createElement(EcranUtilisation, { u }))).not.toContain("Au-delà");
  });

  it("la suppression du compte dit ce qui s'arrête : l'essai, l'abonnement d'un abonné, rien sinon", () => {
    expect(ceQuiSArrete({ etat: "essai", offre: "pro" })).toBe(TC.essaiArrete);
    expect(ceQuiSArrete({ etat: "actif", offre: "pro" })).toBe("Votre abonnement Pro s’arrête aussi.");
    expect(ceQuiSArrete({ etat: "pause", offre: "plus" })).toBe(TC.abonnementArrete("Plus"));
    for (const a of [{ etat: "sans", offre: null }, { etat: "ancien", offre: null }, { etat: "offert", offre: "ultra" }, null] as const) expect(ceQuiSArrete(a)).toBeNull();
  });
});
