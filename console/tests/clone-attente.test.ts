import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AvisArgent } from "@/app/clone/(logiciel)/avis-argent";
import { avisDe, cloneEnAttente, paiementDe } from "@/lib/clone-paiement";
import { TC } from "@/lib/textes-clone";

// Le logiciel qui attend (lot 3 de l'audit, 3.5 ; toile, Main) : l'avis de l'argent selon l'état de l'abonnement, et ce qu'il
// propose ; le clone attend (sans saisie, rien ne se valide) seulement quand la porte le dit.

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }));

const PORTE = {
  paiement: "test", etat: "actif", offre: "plus", rythme: "mois", devise: "chf", essaiPossible: false, renonciation: false,
  prix: { plus: { mois: 2000, an: 19900 }, pro: { mois: 10000, an: 99000 }, ultra: { mois: 20000, an: 199000 } },
  essai: { jours: 14, credits: 50 }, fin: Date.UTC(2026, 11, 16), impayeLe: Date.UTC(2026, 10, 16), attente: null,
  periodeFin: Date.UTC(2026, 11, 16, 12), credits: { inclus: 400, recharges: 0, offerts: 0, achetes: 0, usage: 0, utilises: 328, reste: 72 },
  usage: { actif: false, plafond: 2000, credits: 0, montant: 0 }, achetes: 0, prixCredit: 60, paquets: [100, 500, 1000], plafonds: [20, 50, 100, null],
};
const lu = (x: Record<string, unknown> = {}) => paiementDe({ ...PORTE, ...x })!;
const plat = (s: string) => s.replace(/[  ]/g, " ");
const rendu = (x: Record<string, unknown> = {}) => {
  const p = lu(x);
  const avis = avisDe(p);
  return avis ? plat(renderToStaticMarkup(createElement(AvisArgent, { avis, paiement: p, nom: "Zephi", facteurs: { cle: false, code: true } }))) : "";
};

describe("l'avis de l'argent", () => {
  it("se lit de l'état de l'abonnement, et dit quand le clone attend", () => {
    expect(avisDe(lu())).toMatchObject({ genre: "vingt", attend: false, reste: 72 });
    expect(avisDe(lu({ credits: { inclus: 400, reste: 200 } }))).toBeNull();
    expect(avisDe(lu({ attente: "credits" }))).toMatchObject({ genre: "credits", attend: true });
    expect(avisDe(lu({ attente: "plafond" }))).toMatchObject({ genre: "plafond", attend: true, plafond: 2000 });
    expect(avisDe(lu({ etat: "essai", attente: "essai" }))).toMatchObject({ genre: "essai", attend: true });
    expect(avisDe(lu({ etat: "impaye" }))).toMatchObject({ genre: "impaye", attend: false });
    expect(avisDe(lu({ etat: "pause", attente: "pause" }))).toMatchObject({ genre: "pause", attend: true });
    expect(avisDe(lu({ etat: "sans", attente: "abonnement" }))).toMatchObject({ genre: "abonnement", attend: true });
    // Paiement coupé, porte muette : rien.
    expect(avisDe(lu({ paiement: "coupe", etat: "ancien" }))).toBeNull();
    expect(avisDe(null)).toBeNull();
    expect(cloneEnAttente(lu({ attente: "plafond" }))).toBe(true);
    expect(cloneEnAttente(lu({ etat: "impaye" }))).toBe(false);
  });

  it("les crédits épuisés : la date, acheter des crédits (la fenêtre d'achat), continuer à l'usage", () => {
    const h = rendu({ attente: "credits" });
    expect(h).toContain(plat(TC.attente.credits("16 décembre")));
    expect(h).toContain('href="/clone/reglages/forfait?acheter=1"');
    expect(h).toContain(TC.forfait.continuerUsage);
    // L'usage déjà allumé (un paiement refusé) : pas de « Continuer à l'usage ».
    expect(rendu({ attente: "credits", usage: { actif: true, plafond: 2000 } })).not.toContain(TC.forfait.continuerUsage);
  });

  it("le plafond, l'essai, le paiement refusé, la pause, l'abonnement terminé : le texte de la toile et son geste", () => {
    expect(rendu({ attente: "plafond" })).toContain(plat(TC.attente.plafond("20 CHF")));
    expect(rendu({ attente: "plafond" })).toContain(TC.attente.changerPlafond);
    expect(rendu({ etat: "essai", attente: "essai" })).toContain(TC.forfait.commencerMaintenant);
    const refuse = rendu({ etat: "impaye" });
    expect(refuse).toContain(plat(TC.attente.impaye("20 CHF", "16 novembre")));
    expect(refuse).toContain(">Payer<");
    // Acheter : jamais en impayé ni en pause (la porte le refuse).
    expect(rendu({ etat: "pause", attente: "pause" })).not.toContain("acheter=1");
    expect(rendu({ etat: "pause", attente: "pause" })).toContain(plat(TC.attente.pause("Zephi", "20 CHF", "16 novembre")));
    expect(rendu({ etat: "sans", attente: "abonnement" })).toContain(TC.attente.choisirOffre);
  });

  it("les 20 % : se ferment ; sans date de fin connue, ne paraissent pas", () => {
    const h = rendu();
    expect(h).toContain(plat(TC.attente.vingt("72", "16 décembre")));
    expect(h).toContain(`aria-label="${TC.attente.fermer}"`);
    expect(rendu({ periodeFin: null })).toBe("");
  });
});
