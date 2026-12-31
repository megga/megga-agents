import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EcranEssai } from "@/app/clone/essai/offres";
import { adresseStripe, doitChoisir, lireCookieOffre, offreVoulue, paiementDe, parMoisDeLAnnee, prix, valeurCookieOffre } from "@/lib/clone-paiement";
import { TC } from "@/lib/textes-clone";

// Le paiement du clone vu de la console (lot 3 de l'audit) : ce que la porte rend (GET /paiement) relu champ par champ, les
// adresses de Stripe seules admises, les prix à la française, et l'écran « Votre essai » (toile O7c-Essai-Offres).

const PORTE = {
  paiement: "test",
  etat: "sans",
  offre: null,
  rythme: null,
  devise: "chf",
  essaiPossible: true,
  renonciation: false,
  essai: { jours: 14, credits: 50, fin: Date.UTC(2031, 2, 15, 12), rappel: Date.UTC(2031, 2, 12, 12) },
  prix: { plus: { mois: 2000, an: 19900 }, pro: { mois: 10000, an: 99000 }, ultra: { mois: 20000, an: 199000 } },
  attente: "abonnement",
  credits: { inclus: 0 },
  inconnu: "<script>",
};

describe("ce que la porte rend", () => {
  it("relu champ par champ ; un état ou un prix illisible : rien", () => {
    const p = paiementDe(PORTE)!;
    expect(p).toMatchObject({ ouvert: true, etat: "sans", devise: "chf", essaiPossible: true, renonciation: false, attente: "abonnement", essai: { jours: 14, credits: 50 } });
    expect(p).not.toHaveProperty("inconnu");
    expect(p.prix.ultra).toEqual({ mois: 20000, an: 199000 });
    expect(paiementDe({ ...PORTE, etat: "gratuit" })).toBeNull();
    expect(paiementDe({ ...PORTE, prix: { ...PORTE.prix, pro: { mois: -1, an: 99000 } } })).toBeNull();
    expect(paiementDe(null)).toBeNull();
  });

  it("la fin d'un essai commencé maintenant et son rappel, dits par la porte ; absents ou illisibles : null, le paiement reste lisible", () => {
    const fin = Date.UTC(2027, 0, 3, 9, 30), rappel = fin - 3 * 86_400_000;
    expect(paiementDe({ ...PORTE, essai: { jours: 14, credits: 50, fin, rappel } })!.essai).toEqual({ jours: 14, credits: 50, fin, rappel });
    // Une porte d'avant (ni fin ni rappel) : la console nouvelle n'en refuse pas le paiement.
    expect(paiementDe({ ...PORTE, essai: { jours: 14, credits: 50 } })!.essai).toEqual({ jours: 14, credits: 50, fin: null, rappel: null });
    for (const x of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, "1767432600000", null, 9e15]) {
      const p = paiementDe({ ...PORTE, essai: { jours: 14, credits: 50, fin: x, rappel: x } });
      expect(p).not.toBeNull();
      expect(p!.essai).toMatchObject({ fin: null, rappel: null });
    }
  });

  it("« Votre essai » se montre seulement paiement ouvert et sans abonnement", () => {
    expect(doitChoisir(paiementDe(PORTE))).toBe(true);
    expect(doitChoisir(paiementDe({ ...PORTE, paiement: "coupe" }))).toBe(false);
    expect(doitChoisir(paiementDe({ ...PORTE, etat: "essai" }))).toBe(false);
    expect(doitChoisir(null)).toBe(false);
  });

  it("seules les pages de Stripe en https", () => {
    expect(adresseStripe("https://checkout.stripe.com/c/pay/cs_test_1")).toBe("https://checkout.stripe.com/c/pay/cs_test_1");
    expect(adresseStripe("https://billing.stripe.com/p/session/x")).toBeTruthy();
    expect(adresseStripe("https://invoice.stripe.com/i/acct/x")).toBeTruthy();
    for (const x of ["http://checkout.stripe.com/x", "https://checkout.stripe.com.pirate.example/x", "https://pirate.example/?checkout.stripe.com", "javascript:alert(1)", "https://u:p@checkout.stripe.com/x", 3])
      expect(adresseStripe(x)).toBeNull();
  });

  it("les prix à la française ; l'annuel par mois au centime inférieur", () => {
    expect(prix(2000, "chf")).toBe("20 CHF");
    expect(prix(199000, "eur")).toBe("1 990 €");
    expect(prix(parMoisDeLAnnee(19900), "chf")).toBe("16,58 CHF");
    expect(prix(0, "eur")).toBe("0 €");
  });

  it("l'offre venue du site : une offre connue, au mois par défaut", () => {
    expect(offreVoulue({ offre: "pro", rythme: "an" })).toEqual({ offre: "pro", rythme: "an" });
    expect(offreVoulue({ offre: "ultra" })).toEqual({ offre: "ultra", rythme: "mois" });
    expect(offreVoulue({ offre: "gratuite" })).toBeNull();
  });

  it("le cookie de l'offre venue du site : écrit et relu, rien d'inconnu", () => {
    expect(lireCookieOffre(valeurCookieOffre({ offre: "ultra", rythme: "an" }))).toEqual({ offre: "ultra", rythme: "an" });
    expect(lireCookieOffre("pro")).toEqual({ offre: "pro", rythme: "mois" });
    expect(lireCookieOffre("gratuite-an")).toBeNull();
    expect(lireCookieOffre(undefined)).toBeNull();
  });
});

describe("l'écran « Votre essai »", () => {
  const ecran = (p: Record<string, unknown>, voulue: { offre: "plus" | "pro" | "ultra"; rythme: "mois" | "an" } | null = null) =>
    renderToStaticMarkup(createElement(EcranEssai, { utilisateur: "u1", prenom: "Camille", paiement: paiementDe({ ...PORTE, ...p })!, voulue, mascotte: null }));

  it("le premier essai : son titre, Pro coché, un seul bouton « Essayer Pro », trois lignes d'informations", () => {
    const h = ecran({});
    expect(h).toContain(TC.essai.titre);
    expect(h.match(/class="ob-btn"/g)?.length).toBe(1);
    expect(h).toContain(`>${TC.essai.essayer("Pro")}</button>`);
    // Un seul groupe de boutons radio, Pro coché par défaut ; les prix au mois.
    expect(h.match(/role="radio" aria-checked="true"/g)?.length).toBe(1);
    expect(h).toMatch(/role="radio" aria-checked="true" tabindex="0"[^>]*><span class="ob-of-haut"><span class="ob-of-nom"[^>]*>Pro</);
    expect(h).toContain(`${prix(2_000, "chf")}<span class="ob-of-rythme">${TC.essai.parMois}</span>`);
    // Les trois lignes : le premier prélèvement, le rappel, la résiliation ; les dates s'écrivent dans le navigateur (fuseau de
    // l'appareil), le serveur garde leur place.
    expect(h.match(/class="ob-rang"/g)?.length).toBe(3);
    expect(h).toContain(TC.essai.prelevement);
    expect(h).toContain(TC.essai.resilier);
    expect(h).not.toContain(TC.essai.toutDeSuite);
    // « Se déconnecter » à gauche du pied, avant le bouton (un ordinateur partagé).
    expect(h).toMatch(new RegExp(`>${TC.seDeconnecter}</button>.*class="ob-btn"`));
    // La lecture des mails à l'onboarding n'est plus dans les offres (décision H).
    expect(h).not.toMatch(/historique|mails lus/);
  });

  it("sans essai hors de Suisse : « Votre offre », « Choisir », en euros, la demande de commencer tout de suite d'abord", () => {
    const h = ecran({ essaiPossible: false, renonciation: true, devise: "eur" });
    expect(h).toContain(TC.essai.titreSans);
    expect(h).toContain(TC.essai.choisir("Pro"));
    expect(h).toContain(TC.essai.toutDeSuite);
    expect(h).toContain("100 €");
    expect(h).not.toContain("pendant 14\u00A0jours");
    // La demande pas encore cochée : les boutons sont dits éteints.
    expect(h).toContain('aria-disabled="true"');
  });

  it("l'offre venue du site dès le rendu du serveur : Ultra à l'année cochée, son prix de l'année, un seul arrêt de tabulation", () => {
    const h = ecran({}, { offre: "ultra", rythme: "an" });
    expect(h).toMatch(/aria-pressed="true" data-t="À l’année"/);
    expect(h).toMatch(/role="radio" aria-checked="true" tabindex="0"[^>]*><span class="ob-of-haut"><span class="ob-of-nom"[^>]*>Ultra</);
    expect(h).toContain(`>${TC.essai.essayer("Ultra")}</button>`);
    // À l'année : le prix par mois, puis le total de l'année (le format de Réglages › Forfait).
    expect(h).toContain(`${prix(parMoisDeLAnnee(199_000), "chf")}<span class="ob-of-rythme">${TC.essai.parAn(prix(199_000, "chf"))}</span>`);
    expect(h).toContain(`${prix(parMoisDeLAnnee(19_900), "chf")}<span class="ob-of-rythme">${TC.essai.parAn(prix(19_900, "chf"))}</span>`);
    expect(h.match(/role="radio"[^>]*tabindex="0"/g)?.length).toBe(1);
  });

  it("les dates de l'essai viennent de la porte : sans elles (une porte ancienne), ni prélèvement ni rappel", () => {
    const avec = ecran({ essai: { jours: 14, credits: 50, fin: Date.UTC(2031, 2, 15, 12), rappel: Date.UTC(2031, 2, 12, 12) } });
    expect(avec.match(/class="ob-rang"/g)?.length).toBe(3);
    const sans = ecran({ essai: { jours: 14, credits: 50 } });
    expect(sans).not.toContain(TC.essai.prelevement);
    expect(sans.match(/class="ob-rang"/g)?.length).toBe(1);
  });

  it("sans essai en Suisse : ni date ni rappel, la résiliation seule, rien d'éteint", () => {
    const h = ecran({ essaiPossible: false, renonciation: false });
    expect(h).not.toContain(TC.essai.prelevement);
    expect(h.match(/class="ob-rang"/g)?.length).toBe(1);
    expect(h).toContain(TC.essai.resilier);
    expect(h).not.toContain(TC.essai.toutDeSuite);
    expect(h).not.toContain('aria-disabled="true"');
  });
});
