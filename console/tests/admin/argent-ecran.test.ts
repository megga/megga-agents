import { describe, expect, it } from "vitest";
import type { LigneArgent } from "@/lib/admin/argent";
import {
  adresseArgent, arcsAnneau, bascule, couleurPastille, dateCourte, entonnoir, initiales, meilleursClients, quiDe,
  rechargeCommune, remiseCommune, revenuParOffre, routeArgent, vuesOuvertes,
} from "@/lib/admin/argent-ecran";
import type { Forfait, VuePayants } from "@/lib/admin/atelier";
import { TAG } from "@/lib/admin/textes-argent";
import { acces } from "./aides";

// L'écran Argent (toile Console MEGGA, Argent.dc.html) : ce que chaque côté ouvre selon les droits, la bascule, et les
// calculs de ses blocs (meilleurs clients, anneau du revenu par offre, entonnoir du parrainage), sans serveur.

const superadmin = acces({ superadmin: true });
const finance = acces({ role: "finance", droits: ["clients.voir", "couts.voir", "tarifs.regler", "comptes.voir"] });
const exploitation = acces({ role: "exploitation", droits: ["clients.voir", "clones.voir", "clones.gerer"] });
const lecture = acces({ role: "lecture", droits: ["clients.voir", "comptes.voir"] });

describe("ce que chaque côté ouvre", () => {
  it("un superadmin : tout côté entreprises ; côté clones, le mois, les forfaits, le parrainage, jamais les tarifs", () => {
    expect(vuesOuvertes(superadmin, true)).toEqual({ entreprises: ["mois", "forfaits", "tarifs", "parrainage"], clones: ["mois", "forfaits", "parrainage"] });
  });
  it("sans la porte, aucun côté clones", () => {
    expect(vuesOuvertes(superadmin, false).clones).toEqual([]);
  });
  it("Finance n'a que les entreprises, Exploitation que le parrainage des clones, Lecture rien", () => {
    expect(vuesOuvertes(finance, true)).toEqual({ entreprises: ["mois", "forfaits", "tarifs", "parrainage"], clones: ["forfaits"] });
    expect(vuesOuvertes(exploitation, true)).toEqual({ entreprises: [], clones: ["parrainage"] });
    expect(vuesOuvertes(lecture, true)).toEqual({ entreprises: [], clones: [] });
  });
});

describe("les adresses et la bascule", () => {
  it("le côté vient de ?qui=clones ; tout le reste vaut les entreprises", () => {
    expect(quiDe("clones")).toBe("clones");
    expect(quiDe(undefined)).toBe("entreprises");
    expect(quiDe(["clones"])).toBe("entreprises");
    expect(quiDe("autre")).toBe("entreprises");
  });
  it("le mois est à /admin/argent, les autres vues dessous, ?qui=clones pour les clones", () => {
    expect(adresseArgent("mois", "entreprises")).toBe("/admin/argent");
    expect(adresseArgent("tarifs", "entreprises")).toBe("/admin/argent/tarifs");
    expect(adresseArgent("parrainage", "clones")).toBe("/admin/argent/parrainage?qui=clones");
  });
  it("une vue fermée de ce côté mène à la même de l'autre côté, puis à la première ouverte ; rien d'ouvert : null", () => {
    const tout = vuesOuvertes(superadmin, true);
    expect(routeArgent(tout, "tarifs", "entreprises")).toEqual({ vue: "tarifs", qui: "entreprises" });
    expect(routeArgent(tout, "tarifs", "clones")).toEqual({ vers: "/admin/argent/tarifs" });
    const ex = vuesOuvertes(exploitation, true);
    expect(routeArgent(ex, "mois", "entreprises")).toEqual({ vers: "/admin/argent/parrainage?qui=clones" });
    expect(routeArgent(ex, "parrainage", "clones")).toEqual({ vue: "parrainage", qui: "clones" });
    expect(routeArgent(vuesOuvertes(lecture, true), "mois", "entreprises")).toBeNull();
  });
  it("la bascule mène à la même vue de l'autre côté s'il l'a, sinon à sa première ; un seul côté, pas de bascule", () => {
    const tout = vuesOuvertes(superadmin, true);
    expect(bascule(tout, "parrainage")).toEqual([
      { qui: "entreprises", href: "/admin/argent/parrainage" },
      { qui: "clones", href: "/admin/argent/parrainage?qui=clones" },
    ]);
    expect(bascule(tout, "tarifs")[1]).toEqual({ qui: "clones", href: "/admin/argent?qui=clones" });
    expect(bascule(vuesOuvertes(exploitation, true), "parrainage")).toEqual([]);
    expect(bascule(vuesOuvertes(superadmin, false), "mois")).toEqual([]);
  });
});

const ligne = (client: string, nom: string, revenu: number, forfait: string | null = "Essentiel") =>
  ({ client, nom, revenu, forfait: forfait ? { nom: forfait } : null }) as unknown as LigneArgent;

describe("les meilleurs clients du mois", () => {
  it("du plus gros revenu au plus petit, la part à une décimale, sans ceux qui n'ont rien rapporté", () => {
    const c = meilleursClients([ligne("a", "Agence", 100), ligne("b", "Boulangerie", 200), ligne("c", "Chalet", 0), ligne("d", "Domaine", 100, null)]);
    expect(c.map((x) => [x.client, x.part, x.offre])).toEqual([["b", 50, "Essentiel"], ["a", 25, "Essentiel"], ["d", 25, null]]);
    expect(meilleursClients([ligne("a", "A", 1), ligne("b", "B", 2)]).map((x) => x.part)).toEqual([66.7, 33.3]);
    expect(meilleursClients([])).toEqual([]);
  });
});

const payant = (forfait: string, revenu: number, recharges = 0) => ({ abonnement: { forfait }, revenu, recharges: { nombre: recharges ? 1 : 0, conversations: 0, prix: recharges } });
const forfait = (id: string, nom: string, remise = 15, recharge: Forfait["recharge"] = { conversations: 500, prix: 90 }) =>
  ({ id, nom, prix_mensuel: 100, conversations: 1000, remise_annuelle: remise, recharge }) as Forfait;

describe("le revenu par offre", () => {
  it("le revenu sans les recharges sous chaque forfait, dans l'ordre du catalogue, puis toutes les recharges en orange", () => {
    const v = {
      catalogue: { devise: "CHF", multiplicateur: 5, forfaits: [forfait("essentiel", "Essentiel"), forfait("pro", "Pro"), forfait("vide", "Vide")] },
      clients: [payant("pro", 300), payant("essentiel", 290, 90), payant("ancien", 10)],
    } as unknown as Pick<VuePayants, "catalogue" | "clients">;
    const p = revenuParOffre(v);
    expect(p.map((x) => [x.cle, x.nom, x.montant, x.part])).toEqual([
      ["essentiel", "Essentiel", 200, 33],
      ["pro", "Pro", 300, 50],
      ["ancien", "ancien", 10, 2],
      ["recharges", TAG.recharges, 90, 15],
    ]);
    expect(p[3].couleur).toBe("var(--c-hb-orange)");
    expect(new Set(p.slice(0, 3).map((x) => x.couleur)).size).toBe(3);
  });
  it("aucun revenu : aucune part", () => {
    expect(revenuParOffre({ catalogue: { devise: "CHF", multiplicateur: 5, forfaits: [] }, clients: [] } as unknown as Pick<VuePayants, "catalogue" | "clients">)).toEqual([]);
  });
});

describe("les arcs de l'anneau", () => {
  const C = 2 * Math.PI * 15.9;
  it("une seule part fait le cercle entier, sans écart", () => {
    const [a] = arcsAnneau([{ montant: 5, couleur: "x" }]);
    expect(Number(a.dasharray.split(" ")[0])).toBeCloseTo(C, 1);
    expect(Number(a.dashoffset)).toBeCloseTo(C / 4, 1);
  });
  it("chaque arc a sa longueur moins l'écart, et commence où finit le précédent", () => {
    const a = arcsAnneau([{ montant: 1, couleur: "a" }, { montant: 0, couleur: "z" }, { montant: 3, couleur: "b" }]);
    expect(a.map((x) => x.couleur)).toEqual(["a", "b"]);
    expect(Number(a[0].dasharray.split(" ")[0])).toBeCloseTo(C / 4 - 3, 1);
    expect(Number(a[1].dasharray.split(" ")[0])).toBeCloseTo((3 * C) / 4 - 3, 1);
    expect(Number(a[1].dashoffset)).toBeCloseTo(-(C / 4 + 1.5) + C / 4, 1);
    expect(arcsAnneau([{ montant: 0, couleur: "a" }])).toEqual([]);
  });
});

describe("la pastille d'une entreprise", () => {
  it("les initiales du premier et du dernier mot, sans les articles", () => {
    expect(initiales("Garage des Essais")).toBe("GE");
    expect(initiales("La Boulangerie")).toBe("B");
    expect(initiales("chalet-du-lac")).toBe("CL");
    expect(initiales("  ")).toBe("?");
  });
  it("toujours la même couleur pour le même nom, une couleur des jetons", () => {
    expect(couleurPastille("Garage des Essais")).toBe(couleurPastille("Garage des Essais"));
    expect(couleurPastille("x")).toMatch(/^var\(--/);
  });
});

describe("le résumé des forfaits", () => {
  it("la remise et la recharge communes, ou null quand elles diffèrent", () => {
    expect(remiseCommune([forfait("a", "A"), forfait("b", "B")])).toBe(15);
    expect(remiseCommune([forfait("a", "A"), forfait("b", "B", 10)])).toBeNull();
    expect(remiseCommune([])).toBeNull();
    expect(rechargeCommune([forfait("a", "A"), forfait("b", "B")])).toEqual({ conversations: 500, prix: 90 });
    expect(rechargeCommune([forfait("a", "A"), forfait("b", "B", 15, { conversations: 200, prix: 40 })])).toBeNull();
    expect(rechargeCommune([forfait("a", "A", 15, null)])).toBeNull();
  });
});

describe("l'entonnoir du parrainage", () => {
  it("inscrits : tous les parrainages ; ont payé : récompensés et au plafond ; un total absent compte 0", () => {
    expect(entonnoir({ codes: 12, inscrits: 3, recompenses: 4, plafond: 1, refuses: 2, conversations_donnees: 500 })).toEqual({ codes: 12, inscrits: 10, ontPaye: 5, offerts: 500 });
    expect(entonnoir({ credits_donnes: 40 })).toEqual({ codes: 0, inscrits: 0, ontPaye: 0, offerts: 40 });
  });
});

describe("la date de la liste", () => {
  it("jj.mm.aaaa à Zurich, « - » sans date", () => {
    expect(dateCourte("2026-11-26T23:30:00Z")).toBe("27.11.2026");
    expect(dateCourte(null)).toBe("-");
    expect(dateCourte("pas une date")).toBe("-");
  });
});
