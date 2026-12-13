import { describe, expect, it } from "vitest";
import { SECTIONS } from "@/components/clone/sections-reglages";
import {
  cheminReglages,
  cleRecentes,
  debutMot,
  garderRecente,
  lignesReglages,
  lireRecentes,
  morceaux,
  motsDe,
  noter,
  oublierRecentes,
  plat,
  ranger,
  retirerRecente,
  vueSection,
} from "@/lib/clone-recherche";
import { TS } from "@/lib/admin/textes-securite";
import { TC } from "@/lib/textes-clone";

// La recherche du logiciel (planche Recherche) : la note, le gras et les recherches récentes, comme le script de la planche.

const C = cleRecentes("compte-a");

class Memoire {
  m = new Map<string, string>();
  get length() {
    return this.m.size;
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null;
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
}

describe("recherche : chercher", () => {
  it("compare sans accents ni majuscules, lettre pour lettre", () => {
    expect(plat("Éléonore")).toBe("eleonore");
    expect(plat("l’agenda")).toBe("l'agenda");
    expect(plat("Éa😀b").length).toBe([..."Éa😀b"].length);
  });

  it("veut que chaque mot commence un mot du texte", () => {
    expect(debutMot("marc rossi", "marc")).toBe(true);
    expect(debutMot("refuser les demarchages", "marc")).toBe(false);
    expect(noter(motsDe("marc"), "Refuser les démarchages", "")).toBe(-1);
    expect(noter(motsDe("marc"), "Marc Rossi", "")).toBe(3);
  });

  it("note le titre qui commence, puis les mots du titre, puis le reste", () => {
    const m = motsDe("contenu createur");
    expect(noter(m, "Créateur de contenu", "")).toBe(2);
    expect(noter(motsDe("createur"), "Créateur de contenu", "")).toBe(3);
    expect(noter(motsDe("image"), "Gardien de marque", "Garde votre image cohérente partout")).toBe(0);
    expect(noter([], "Tout", "")).toBe(-1);
  });

  it("tient œ, ø ou ß pour des lettres, et un texte décomposé pour le même", () => {
    expect(noter(motsDe("ur"), "Sœur", "")).toBe(-1);
    expect(noter(motsDe("ecole"), "e\u0301cole", "")).toBe(3);
    expect(morceaux(motsDe("ecole"), "e\u0301cole")).toEqual([{ t: "\u00e9cole", m: true }]);
  });

  it("une seule lettre ne cherche que le début des titres", () => {
    expect(noter(motsDe("g"), "Gardien de marque", "")).toBe(3);
    expect(noter(motsDe("m"), "Gardien de marque", "")).toBe(2);
    expect(noter(motsDe("i"), "Gardien de marque", "image")).toBe(-1);
  });

  it("range les mieux notés d'abord, l'ordre d'origine ensuite, sans ceux qui manquent", () => {
    const l = ranger([
      { k: "a", note: 0 },
      { k: "b", note: 3 },
      { k: "c", note: -1 },
      { k: "d", note: 3 },
    ]);
    expect(l.map((x) => x.k)).toEqual(["b", "d", "a"]);
  });
});

describe("recherche : le gras", () => {
  it("marque les mots trouvés, au début d'un mot seulement", () => {
    expect(morceaux(motsDe("mar"), "Marc et le démarchage")).toEqual([
      { t: "Mar", m: true },
      { t: "c et le démarchage", m: false },
    ]);
  });

  it("garde le texte d'origine, accents compris", () => {
    const l = morceaux(motsDe("ele"), "Éléonore");
    expect(l.map((p) => p.t).join("")).toBe("Éléonore");
    expect(l[0]).toEqual({ t: "Élé", m: true });
  });

  it("un long texte commence un peu avant le premier mot trouvé", () => {
    const texte = `${"mot ".repeat(30)}facture de novembre`;
    const l = morceaux(motsDe("facture"), texte, 54);
    expect(l[0]!.t).toBe("… ");
    expect(l.find((p) => p.m)?.t).toBe("facture");
  });

  it("sans mot trouvé, rend le texte entier", () => {
    expect(morceaux(motsDe("zz"), "  Bonjour  Camille ")).toEqual([{ t: "Bonjour Camille", m: false }]);
  });
});

describe("recherche : les sections", () => {
  it("montrent quelques lignes, puis « Voir les N » ou « Voir plus » au-delà du plafond", () => {
    expect(vueSection(2, 3, 200, false)).toEqual({ vus: 2, voir: null });
    expect(vueSection(10, 3, 200, false)).toEqual({ vus: 3, voir: 10 });
    expect(vueSection(10, 3, 200, true)).toEqual({ vus: 10, voir: null });
    expect(vueSection(283, 3, 60, false)).toEqual({ vus: 3, voir: "plus" });
    expect(vueSection(283, 3, 60, true)).toEqual({ vus: 60, voir: null });
  });

  it("ont les textes de la planche", () => {
    expect(TC.recherche.voirLes(12)).toBe("Voir les 12");
    expect(TC.recherche.retirer("julie")).toBe("Retirer « julie »");
  });
});

describe("recherche : les recherches récentes", () => {
  it("gardent les cinq dernières, la plus récente en tête, sans doublon d'accent ou de majuscule", () => {
    const s = new Memoire();
    for (const q of ["un", "deux", "trois", "quatre", "cinq", "six"]) garderRecente(s, C, q);
    expect(lireRecentes(s, C)).toEqual(["six", "cinq", "quatre", "trois", "deux"]);
    garderRecente(s, C, "Quatre ");
    expect(lireRecentes(s, C)).toEqual(["Quatre", "six", "cinq", "trois", "deux"]);
  });

  it("se retirent une à une", () => {
    const s = new Memoire();
    garderRecente(s, C, "julie");
    garderRecente(s, C, "marc");
    retirerRecente(s, C, "julie");
    expect(lireRecentes(s, C)).toEqual(["marc"]);
  });

  it("ignorent une valeur abîmée ou étrangère", () => {
    const s = new Memoire();
    s.setItem(C, "pas du json");
    expect(lireRecentes(s, C)).toEqual([]);
    s.setItem(C, JSON.stringify(["a", 3, null, "", "b", "a", "x".repeat(900)]));
    expect(lireRecentes(s, C)).toEqual(["a", "b", "x".repeat(200)]);
    expect(lireRecentes(null, C)).toEqual([]);
    garderRecente(s, C, "   ");
    expect(lireRecentes(s, C)).toEqual(["a", "b", "x".repeat(200)]);
  });

  it("ne gardent pas une recherche démesurée", () => {
    const s = new Memoire();
    garderRecente(s, C, "x".repeat(1000));
    expect(lireRecentes(s, C)[0]!.length).toBe(200);
  });

  it("sont rangées par compte et s'effacent pour les autres comptes", () => {
    const s = new Memoire();
    const B = cleRecentes("compte-b");
    garderRecente(s, C, "julie");
    garderRecente(s, B, "marc");
    s.setItem("clone-recherches", JSON.stringify(["ancienne"]));
    s.setItem("clone-theme", "sombre");
    expect(lireRecentes(s, B)).toEqual(["marc"]);
    oublierRecentes(s, B);
    expect(lireRecentes(s, C)).toEqual([]);
    expect(lireRecentes(s, B)).toEqual(["marc"]);
    expect(s.getItem("clone-recherches")).toBeNull();
    expect(s.getItem("clone-theme")).toBe("sombre");
    oublierRecentes(s);
    expect(lireRecentes(s, B)).toEqual([]);
  });
});

describe("une routine trouvée", () => {
  it("dit « Prévu », puis quand, avec une virgule et sans majuscule au milieu", async () => {
    const { TC } = await import("@/lib/textes-clone");
    expect(TC.recherche.prevu("Chaque lundi, 9 h")).toBe("Prévu, chaque lundi, 9 h");
    expect(TC.recherche.prevu("Demain, 8 h 30")).toBe("Prévu, demain, 8 h 30");
  });
});

describe("les lignes des Réglages", () => {
  const trouvees = (q: string, forfait = true) =>
    ranger(lignesReglages(forfait).map((l) => ({ ...l, note: noter(motsDe(q), l.titre, `${l.mots} ${TC.sectionsReglages[l.section]}`) }))).map((l) => l.titre);

  it("mènent chacune à une section des Réglages de la console, ou à une de ses pages", () => {
    const ids = SECTIONS.map((s) => s.id);
    for (const l of lignesReglages(true)) {
      expect(ids, l.cle).toContain(l.section);
      expect(TC.sectionsReglages[l.section], l.cle).toBeTruthy();
      expect(["", "activite"], l.cle).toContain(l.page);
    }
    expect(cheminReglages({ section: "compte", page: "activite" })).toBe("/clone/reglages/compte/activite");
    expect(cheminReglages({ section: "general", page: "" })).toBe("/clone/reglages/general");
  });

  it("gardent les textes de la planche, au signe près", () => {
    const titres = lignesReglages(true).map((l) => l.titre);
    expect(titres).toContain("Vérifier l’orthographe pendant la saisie");
    expect(titres).toContain("Clés d’accès");
    expect(titres).toContain("Continuer à l’usage");
    // Ce qui n'a pas de place dans les Réglages de la console n'est pas cherché.
    for (const t of ["Accent", "Langue", "Fuseau horaire", "Photo de profil", "Point du jour", "Garder vos conversations", "Parrainage", "Payer"]) expect(titres).not.toContain(t);
  });

  it("taisent Forfait et crédits quand la section n'est pas au menu", () => {
    expect(lignesReglages(false).some((l) => l.section === "forfait")).toBe(false);
    expect(trouvees("crédits", false)).toEqual(["Utilisation"]);
    // Le nom de la section compte, comme dans la planche : toutes les lignes de Forfait et crédits viennent.
    expect(trouvees("crédits")).toEqual(["Forfait et crédits", "Acheter des crédits", "Utilisation", "Abonnement", "Factures", "Continuer à l’usage", "Plafond du mois"]);
  });

  it("se trouvent par leurs mots, comme dans la planche", () => {
    expect(trouvees("déconnexion")).toEqual(["Se déconnecter"]);
    expect(trouvees("mot de passe")).toEqual(["Mot de passe"]);
    expect(trouvees("sombre")).toEqual(["Thème"]);
    expect(trouvees("passkey")).toEqual(["Clés d’accès"]);
  });

  it("font ressortir leur ligne, la ligne du compte ou rien", () => {
    const ligne = Object.fromEntries(lignesReglages(true).map((l) => [l.cle, l.ligne]));
    expect(ligne.theme).toBe("Thème");
    expect(ligne.deconnexion).toBe("@compte");
    expect(ligne.factures).toBe("Abonnement");
    expect(ligne.motDePasse).toBe("Mot de passe");
    expect(ligne.coordonnees).toBe("");
  });

  it("visent un texte qui commence vraiment la ligne des Réglages", () => {
    // Le texte montré dans les Réglages de la console, ligne par ligne : s'il change, la ligne ne ressortirait plus.
    const page: Record<string, string> = {
      theme: TC.theme,
      bulles: TC.vosBulles,
      orthographe: TC.orthographe,
      donnees: TC.toutesVosDonnees,
      supprimer: TC.supprimerLeCompte,
      cles: TS.cles,
      motDePasse: TC.motDePasseTitre,
      doubleAuthentification: TS.titre,
      abonnement: TC.forfait.abonnement,
      factures: TC.forfait.abonnement,
      acheter: TC.forfait.acheterDesCredits,
      usage: TC.forfait.continuerUsage,
      plafond: TC.forfait.plafondDuMois,
    };
    for (const l of lignesReglages(true)) {
      if (!l.ligne || l.ligne === "@compte") continue;
      expect(page[l.cle], l.cle).toBeDefined();
      expect(plat(page[l.cle]!).startsWith(plat(l.ligne)), l.cle).toBe(true);
      if (l.repli) expect(l.repli).toBe(TC.forfait.creditsEpuises);
    }
  });
});
