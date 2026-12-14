import { describe, expect, it } from "vitest";
import { agregerReleves, type ClientReleve, type JourReleve, type Releves } from "@/lib/admin/releves";
import { bento, personnesAvant, variation } from "@/lib/admin/vue";
import { acces } from "./aides";

// Le bento de la Vue d'ensemble (lot D2), d'après le relevé chiffré, sans réseau.

const jour = (personnes: number, reponse: { nombre: number; moyenne: number; p95?: number } | null, autres: Partial<JourReleve> = {}): JourReleve => ({
  tours: 10, tours_api: 1, tours_en_echec: 0, secours: 0, personnes,
  delais: reponse ? { lecture: { nombre: 0, moyenne: null }, reponse, lentes: 0 } : undefined,
  journal: { vocal_entendu: { nombre: 2 }, voix_caracteres: { nombre: 1, quantite: 300 } },
  ...autres,
});

const client = (id: string, jours: Record<string, JourReleve>, autres: Partial<ClientReleve> = {}): ClientReleve => ({
  id, entreprise: `Entreprise ${id}`, zone: "europe", actif: true, version_en_service: 1, ecart: false, releve_le: 1, silencieux: false,
  etat: null, jours,
  totaux: { tours: Object.values(jours).reduce((n, j) => n + j.tours, 0), tours_api: 0,
    tours_en_echec: Object.values(jours).reduce((n, j) => n + j.tours_en_echec, 0), secours: 1, cout: 0, sans_tarif: [] },
  ...autres,
});

const r: Releves = { depuis: "2026-11-18", periode_jours: 4, devise: "USD", clients: [
  client("garage-essai", { "2026-11-19": jour(3, { nombre: 1, moyenne: 2, p95: 5 }), "2026-11-21": jour(5, { nombre: 3, moyenne: 6, p95: 9 }, { tours_en_echec: 1 }) }),
  client("agence-essai", { "2026-11-21": jour(2, null) }, { silencieux: true }),
  client("parti-essai", { "2026-11-21": jour(99, null) }, { actif: false }),
] };

describe("le bento de la vue d'ensemble", () => {
  const a = acces({ superadmin: true });
  const b = bento(agregerReleves(r, a), r, null, a);

  it("chaque jour de la période a sa barre, à zéro sans relevé ; un client inactif ne compte pas", () => {
    expect(b.conversations.serie).toEqual([
      { jour: "2026-11-18", valeur: 0 }, { jour: "2026-11-19", valeur: 3 }, { jour: "2026-11-20", valeur: 0 }, { jour: "2026-11-21", valeur: 7 },
    ]);
    expect(b.conversations.total).toBe(10);
  });

  it("la santé : en forme sur en service, et les genres à surveiller présents, le pire d'abord", () => {
    // l'agence est silencieuse ; le garage a un tour en échec sur la période : un souci
    expect(b.sante).toEqual({ enForme: 0, enService: 2, etats: [{ sante: "silencieux", nombre: 1 }, { sante: "soucis", nombre: 1 }] });
  });

  it("les échecs en pour cent des tours, la réponse pondérée par le nombre de réponses, le cas lent du pire jour", () => {
    expect(b.echecs).toEqual({ total: 1, taux: 3.3, secours: 2 });
    expect(b.reponse.moyenne).toBe(5); // (2 × 1 + 6 × 3) / 4
    expect(b.reponse.lente).toBe(9);
  });

  it("les vocaux, et sans la liste des clients : ni pays, ni total des clients", () => {
    expect(b.vocaux).toEqual({ entendus: 6, dits: 3, caracteres: 900 });
    expect(b.pays).toBeNull();
    expect(b.service).toEqual({ enService: 2, clients: null });
  });

  it("un membre limité à un client ne voit que lui", () => {
    const limite = acces({ externe: true, droits: ["clients.voir"], perimetre: ["agence-essai"] });
    const v = bento(agregerReleves(r, limite), r, null, limite);
    expect(v.conversations.total).toBe(2);
    expect(v.sante.enService).toBe(1);
  });
});

describe("la variation des personnes sur la période d'avant", () => {
  const a = acces({ superadmin: true });
  // deux périodes de 2 jours : le 17 et le 18 avant, le 19 et le 20 dedans
  const double: Releves = { depuis: "2026-11-17", periode_jours: 4, devise: "USD", clients: [
    client("garage-essai", { "2026-11-17": jour(4, null), "2026-11-18": jour(6, null), "2026-11-19": jour(50, null) }),
    client("agence-essai", { "2026-11-18": jour(2, null) }),
    client("parti-essai", { "2026-11-17": jour(99, null) }, { actif: false }),
  ] };

  it("les personnes par jour d'avant le début, en moyenne sur les jours relevés, sans les inactifs", () => {
    expect(personnesAvant(double, a, "2026-11-19")).toBe(6); // (4 + 6 + 2) / 2 jours
    expect(personnesAvant(double, a, "2026-11-17")).toBeNull();
    const limite = acces({ externe: true, droits: ["clients.voir"], perimetre: ["agence-essai"] });
    expect(personnesAvant(double, limite, "2026-11-19")).toBe(2);
  });

  it("la variation arrondie, null sans période d'avant ou depuis zéro", () => {
    expect(variation(114, 100)).toBe(14);
    expect(variation(91, 100)).toBe(-9);
    expect(variation(5, null)).toBeNull();
    expect(variation(5, 0)).toBeNull();
  });
});
