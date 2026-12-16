import { describe, expect, it } from "vitest";
import type { AbonnementClone, Jauge } from "@/lib/admin/argent-clones-vue";
import { etatDuClone, forfaitsDuFiltre, initiales, jour, lignesActivite, nomDuPays, nomForfait, panneauForfait, repartition } from "@/lib/admin/clones-ecran";

// L'écran Clones à l'habit de la toile (Clones.dc.html, 06.12.2026) : ce qui se calcule sans la porte ni la base. L'état d'un
// clone suit la règle de la porte (clone/src/porte/admin.ts : actif s'il est venu dans les 7 jours comptés depuis le début du
// jour UTC) ; les répartitions du résumé, les initiales des cartes, les mesures d'Activité et le panneau Forfait.

const MIDI = new Date("2026-12-06T12:00:00Z");

describe("etatDuClone", () => {
  it("coupé l'emporte sur tout", () => {
    expect(etatDuClone(true, "2026-12-06", MIDI)).toBe("coupe");
  });
  it("actif s'il est venu dans les 7 jours, ce jour compris", () => {
    expect(etatDuClone(false, "2026-12-06", MIDI)).toBe("actif");
    expect(etatDuClone(false, "2026-11-30", MIDI)).toBe("actif");
  });
  it("inactif au-delà, ou jamais venu", () => {
    expect(etatDuClone(false, "2026-11-29", MIDI)).toBe("inactif");
    expect(etatDuClone(false, null, MIDI)).toBe("inactif");
    expect(etatDuClone(false, "illisible", MIDI)).toBe("inactif");
  });
});

describe("initiales", () => {
  it("le début des deux premiers mots avant l'arobase", () => {
    expect(initiales("marie.dupont@exemple.ch")).toBe("MD");
    expect(initiales("jean_luc-x@exemple.ch")).toBe("JL");
  });
  it("un seul mot : ses deux premières lettres", () => {
    expect(initiales("zoe@exemple.ch")).toBe("ZO");
    expect(initiales("z@exemple.ch")).toBe("Z");
  });
});

describe("jour", () => {
  it("à Zurich, en JJ.MM.AAAA", () => {
    expect(jour("2026-11-24T23:30:00Z")).toBe("25.11.2026");
    expect(jour("2026-11-24")).toBe("24.11.2026");
  });
  it("une valeur illisible reste telle quelle", () => {
    expect(jour("hier")).toBe("hier");
  });
});

describe("noms", () => {
  it("forfaits et pays, « Autres » pour ce que la porte fond", () => {
    expect(nomForfait("plus")).toBe("Plus");
    expect(nomForfait("inconnu")).toBe("inconnu");
    expect(nomForfait("autres")).toBe("Autres");
    expect(nomDuPays("ch")).toBe("Suisse");
    expect(nomDuPays("autres")).toBe("Autres");
  });
});

describe("repartition", () => {
  it("du plus grand au plus petit, autres en dernier, la part en pour cent", () => {
    const l = repartition({ autres: 30, ch: 50, fr: 120, de: 0 }, nomDuPays);
    expect(l.map((r) => r.cle)).toEqual(["fr", "ch", "autres"]);
    expect(l.map((r) => r.part)).toEqual([60, 25, 15]);
    expect(l[0].nom).toBe("France");
  });
  it("vide sans valeur", () => {
    expect(repartition({}, nomForfait)).toEqual([]);
  });
});

describe("forfaitsDuFiltre", () => {
  it("les forfaits que les titulaires ont, connus de la console, par nom", () => {
    expect(forfaitsDuFiltre({ pro: 3, plus: 9, bizarre: 1 })).toEqual([
      { cle: "plus", nom: "Plus" },
      { cle: "pro", nom: "Pro" },
    ]);
  });
  it("Plus et Pro sans totaux", () => {
    expect(forfaitsDuFiltre(null).map((f) => f.cle)).toEqual(["plus", "pro"]);
  });
});

describe("lignesActivite", () => {
  it("les mesures de la toile, dans son ordre ; ni crédits ni mesure inconnue", () => {
    const l = lignesActivite({ inclus: 400, cout_micro: 38_204_000, taches: 1200, initialise: 1, inconnue: 3, a_valider: 0 });
    expect(l.map((r) => r.nom)).toEqual(["Tâches", "À valider", "Coût total", "Instance prête"]);
    expect(l[0].val).toBe("1\u202F200");
    expect(l[2].val).toBe("38,20 $");
    expect(l[3].val).toBe("Oui");
  });
});

describe("panneauForfait", () => {
  const credits: Jauge = { inclus: 400, recharges: 0, offerts: 0, achetes: 0, usage: 0, utilises: 0, reste: 400 };
  const ab = (x: Partial<AbonnementClone>): AbonnementClone => ({ etat: "actif", offre: "plus", rythme: "mois", devise: "chf", fin: null, finEssai: null, arret: null, impayeLe: null, credits, ...x });
  const maintenant = Date.parse("2026-12-06T12:00:00Z");
  it("au mois, renouvelé le jour de sa fin", () => {
    expect(panneauForfait(ab({ fin: Date.parse("2026-12-24T10:00:00Z") }), maintenant)).toEqual({ paiement: "Au mois", renouvellement: "24.12", sous: null, souci: false });
  });
  it("à l'année", () => {
    expect(panneauForfait(ab({ rythme: "an" }), maintenant).paiement).toBe("À l'année");
  });
  it("résilié : pas de renouvellement, la résiliation dite", () => {
    const p = panneauForfait(ab({ fin: Date.parse("2026-12-24T10:00:00Z"), arret: Date.parse("2026-12-24T10:00:00Z") }), maintenant);
    expect(p.renouvellement).toBeNull();
    expect(p.sous).toBeTruthy();
  });
  it("paiement refusé : le souci", () => {
    const p = panneauForfait(ab({ etat: "impaye", impayeLe: Date.parse("2026-12-01T10:00:00Z") }), maintenant);
    expect(p).toMatchObject({ paiement: "Au mois", renouvellement: null, souci: true });
    expect(p.sous).toBeTruthy();
  });
  it("sans abonnement payant : son nom", () => {
    expect(panneauForfait(ab({ etat: "aucun" as AbonnementClone["etat"], offre: null }), maintenant).paiement).toBe("Aucun abonnement");
  });
});
