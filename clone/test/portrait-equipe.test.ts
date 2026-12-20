// L'équipe proposée par le Portrait (src/titulaire/portrait/equipe.ts, lot O5b), avec des vecteurs factices : les
// exclusions de Julien (réponse 2), les seuils, le bonus des outils, le métier bref, le repli sans modèle, l'équipe tirée
// des outils pour un métier vide.

import { describe, expect, it } from "vitest";
import { definition } from "../commun/specialistes";
import { decoderVecteur } from "../commun/specialistes-vecteurs";
import {
  bonus,
  candidats,
  CATEGORIES_EXCLUES,
  equipeParOutils,
  estBref,
  INGENIERIE_EXCLUE,
  proposable,
  BONUS_FAMILLE,
  BONUS_MAX,
  CANDIDATS_MAX,
  REPLI_ECART,
  REPLI_SEUIL,
  repli,
  SEUIL,
  SEUIL_BREF,
} from "../src/titulaire/portrait/equipe";
import { catalogueFactice, metierFactice, vecteurFactice } from "./portrait-factice";

/** Un vecteur à exactement ce cosinus de la cible : la cible, plus un vecteur rendu orthogonal à elle. */
function aCosinus(cible: Float32Array, c: number): Float32Array {
  const autre = vecteurFactice("autre");
  let p = 0;
  for (let i = 0; i < cible.length; i++) p += autre[i] * cible[i];
  const orth = autre.map((x, i) => x - p * cible[i]);
  const n = Math.hypot(...orth);
  return cible.map((x, i) => c * x + Math.sqrt(1 - c * c) * (orth[i] / n));
}

const d = definition();
const vecteurs = catalogueFactice();

describe("ce que le Portrait ne propose jamais", () => {
  it("les spécialistes exclus de l'ingénierie existent, sont de l'ingénierie, et en laissent sept", () => {
    const ingenierie = d.specialistes.filter((s) => s.categorie === "engineering").map((s) => s.id);
    expect(new Set(INGENIERIE_EXCLUE).size).toBe(INGENIERIE_EXCLUE.length);
    for (const id of INGENIERIE_EXCLUE) expect(ingenierie, id).toContain(id);
    expect(ingenierie.filter((id) => proposable(d, id)).sort()).toEqual([
      "engineering-cms-developer",
      "engineering-drupal-performance",
      "engineering-drupal-shopping-cart",
      "engineering-electrical-engineer",
      "engineering-it-service-manager",
      "engineering-wordpress-performance",
      "engineering-wordpress-shopping-cart",
    ]);
  });

  it("aucun jeu vidéo ni informatique spatiale, même quand le métier leur ressemble", () => {
    const exclus = d.specialistes.filter((s) => CATEGORIES_EXCLUES.includes(s.categorie)).map((s) => s.id);
    expect(exclus.length).toBe(27);
    expect(exclus.some((id) => proposable(d, id))).toBe(false);
    const c = candidats(metierFactice("jeu", exclus.slice(0, 2)), [], { vecteurs });
    expect(c).toEqual([]);
    expect(candidats(vecteurFactice("engineering-ai-engineer"), [], { vecteurs })).toEqual([]);
  });

  it("un identifiant inconnu n'est pas proposable", () => {
    expect(proposable(d, "inconnu")).toBe(false);
  });
});

describe("les candidats", () => {
  it("au plus CANDIDATS_MAX, au-dessus du seuil, du meilleur au moins bon", () => {
    const proches = d.specialistes.filter((s) => proposable(d, s.id)).slice(0, 2).map((s) => s.id);
    // Deux spécialistes mêlés : chacun vers 0,70, les autres vers 0.
    const c = candidats(metierFactice("large", proches), [], { vecteurs });
    expect(c.map((x) => x.id).sort()).toEqual([...proches].sort());
    expect(c.every((x) => x.score >= SEUIL)).toBe(true);
    // Tous les spécialistes au même vecteur : tous à 1, l'ordre des identifiants départage, CANDIDATS_MAX retenus.
    const tous = new Map([...vecteurs].map(([id]) => [id, vecteurFactice("meme")]));
    const plein = candidats(vecteurFactice("meme"), [], { vecteurs: tous });
    expect(plein.length).toBe(CANDIDATS_MAX);
    expect(plein.map((x) => x.id)).toEqual([...plein.map((x) => x.id)].sort());
  });

  it("un vecteur sans rapport ne donne rien ; aucun vecteur de catalogue non plus", () => {
    expect(candidats(vecteurFactice("rien"), [], { vecteurs })).toEqual([]);
    expect(candidats([], [], { vecteurs })).toEqual([]);
    expect(candidats(vecteurFactice("rien"), [], { vecteurs: new Map() })).toEqual([]);
  });

  it("le seuil d'un métier bref s'applique quand il est donné", () => {
    // Le seuil calibré est le même pour un métier bref (equipe.ts) ; l'option reste lue.
    expect(SEUIL_BREF).toBeGreaterThanOrEqual(SEUIL);
    const juste = aCosinus(vecteurFactice("finance-bookkeeper-controller"), SEUIL_BREF + 0.01);
    expect(candidats(juste, [], { vecteurs, bref: true }).map((x) => x.id)).toContain("finance-bookkeeper-controller");
    const dessous = aCosinus(vecteurFactice("finance-bookkeeper-controller"), SEUIL_BREF - 0.01);
    expect(candidats(dessous, [], { vecteurs, bref: true })).toEqual([]);
  });

  it("un outil coché ajoute BONUS_FAMILLE par famille du spécialiste qui le contient, BONUS_MAX au plus", () => {
    const s = d.specialistes.find((x) => x.id === "finance-bookkeeper-controller")!;
    expect(bonus(d, s.familles_applications, new Set())).toBe(0);
    expect(bonus(d, s.familles_applications, new Set(["quickbooks"]))).toBeCloseTo(BONUS_FAMILLE);
    expect(bonus(d, s.familles_applications, new Set(["quickbooks", "stripe", "airtable"]))).toBeCloseTo(BONUS_MAX);
    // Le bonus fait passer un spécialiste juste sous le seuil.
    const v = aCosinus(vecteurFactice(s.id), SEUIL - BONUS_FAMILLE / 2);
    expect(candidats(v, [], { vecteurs }).map((x) => x.id)).not.toContain(s.id);
    expect(candidats(v, ["quickbooks"], { vecteurs }).map((x) => x.id)).toContain(s.id);
    // Un outil mal formé ne compte pas.
    expect(candidats(v, ["QuickBooks !"], { vecteurs }).map((x) => x.id)).not.toContain(s.id);
  });
});

describe("le métier bref", () => {
  it("moins de 20 caractères ou moins de 3 mots", () => {
    expect(estBref("plombier")).toBe(true);
    expect(estBref("Je suis plombier")).toBe(true);
    expect(estBref("Plombier chauffagiste indépendant")).toBe(false);
    expect(estBref("Je suis plombier à Sion")).toBe(false);
    expect(estBref("")).toBe(true);
  });
});

describe("le repli sans modèle", () => {
  it("au plus 3, chacun d'au moins REPLI_SEUIL et à moins de REPLI_ECART du premier", () => {
    const e = REPLI_ECART / 4;
    expect(repli([])).toEqual([]);
    expect(
      repli([
        { id: "b", score: REPLI_SEUIL + e },
        { id: "a", score: REPLI_SEUIL + 2 * e },
        { id: "c", score: REPLI_SEUIL - e },
        { id: "d", score: REPLI_SEUIL + e },
        { id: "e", score: REPLI_SEUIL },
        { id: "f", score: REPLI_SEUIL + e / 2 },
      ]),
    ).toEqual(["a", "b", "d"]);
    expect(repli([{ id: "a", score: REPLI_SEUIL - 0.001 }])).toEqual([]);
    expect(repli([{ id: "a", score: REPLI_SEUIL + 0.1 }, { id: "b", score: REPLI_SEUIL + 0.1 - REPLI_ECART }])).toEqual(["a"]);
  });
});

describe("l'équipe tirée des outils (métier vide)", () => {
  it("au plus 3, chacun couvre des outils que les précédents ne couvrent pas", () => {
    const e = equipeParOutils(["quickbooks", "hubspot", "instagram"]);
    expect(e.length).toBeGreaterThan(0);
    expect(e.length).toBeLessThanOrEqual(3);
    expect(e.every((id) => proposable(d, id))).toBe(true);
    const couverts = new Set(e.flatMap((id) => d.specialistes.find((s) => s.id === id)!.familles_applications.flatMap((f) => d.familles[f])));
    for (const o of ["quickbooks", "hubspot", "instagram"]) expect(couverts.has(o), o).toBe(true);
  });

  it("aucun outil, ou des outils hors des familles : personne", () => {
    expect(equipeParOutils([])).toEqual([]);
    expect(equipeParOutils(["gmail"])).toEqual([]);
  });

  it("un seul outil : un seul spécialiste", () => {
    expect(equipeParOutils(["quickbooks"]).length).toBe(1);
  });
});

describe("le décodage des vecteurs rangés", () => {
  it("lit les octets signés que le script écrit (outils/vecteurs-catalogue.mjs, encoder([0.5, -1, 0.25, 0]))", () => {
    const v = decoderVecteur("QIEgAA==");
    const n = Math.hypot(64, 127, 32);
    expect([...v].map((x) => Number(x.toFixed(5)))).toEqual([64 / n, -127 / n, 32 / n, 0].map((x) => Number(x.toFixed(5))));
  });
});
