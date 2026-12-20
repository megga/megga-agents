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
  essai: { jours: 14, credits: 50 },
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
    renderToStaticMarkup(createElement(EcranEssai, { utilisateur: "u1", prenom: "Camille", paiement: paiementDe({ ...PORTE, ...p })!, voulue }));

  it("le premier essai : son titre, 0 CHF pendant 14 jours, trois offres « Essayer », Plus en bouton plein", () => {
    const h = ecran({});
    expect(h).toContain(TC.essai.titre);
    expect(h).toContain("0 CHF pendant 14\u00A0jours");
    for (const n of ["Plus", "Pro", "Ultra"]) expect(h).toContain(TC.essai.essayer(n));
    expect(h).toContain("20 CHF");
    expect(h).not.toContain(TC.essai.toutDeSuite);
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

  it("l'offre venue du site dès le rendu du serveur : Pro à l'année, son prix par mois, le rythme pris au clavier", () => {
    const h = ecran({}, { offre: "pro", rythme: "an" });
    expect(h).toMatch(/aria-checked="true" tabindex="0"[^>]*>À l’année/);
    // L'offre venue du site : sa carte choisie et son bouton plein (les autres, seconds).
    expect(h).toMatch(/aria-label="Pro" data-choisie="true" class="[^"]*bg-\(--ob-choisi\)[^]*?<button type="button" class="ob-btn">Essayer Pro/);
    expect(h).toContain(TC.essai.parAn(prix(99_000, "chf")));
    // Un seul arrêt de tabulation dans le choix du rythme.
    expect(h.match(/role="radio"[^>]*tabindex="0"/g)?.length).toBe(1);
  });
});
