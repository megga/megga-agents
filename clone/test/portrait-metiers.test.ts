// Le jeu de métiers du Portrait (test/portrait-metiers.json, lot O5b) : 48 cas, en français, allemand, italien et anglais,
// courts, longs, hors catalogue, sensibles et vides, chacun avec les spécialistes attendus parmi les candidats.
//
// En CI, le jeu est rejoué avec des vecteurs factices (test/portrait-factice.ts) : un métier y est proche de ses attendus,
// ce qui essaie la mécanique (exclusions, seuils, bonus, bref, repli, outils) et la cohérence du jeu, jamais le sens.
// Le calibrage réel, avec bge-m3, se fait une fois les vecteurs du catalogue calculés :
//   node --env-file=$HOME/.config/megga/cloudflare-ai.env clone/outils/vecteurs-catalogue.mjs --jeu
//   cd clone && npx vitest run test/portrait-metiers.test.ts
// Le premier écrit test/portrait-metiers-vecteurs.json (les vecteurs des métiers du jeu, des textes d'essai publics) ; le
// second rejoue alors aussi le bloc « réel » : il imprime, cas par cas, les candidats et le rappel des attendus, et exige un
// rappel moyen d'au moins RAPPEL_MIN. C'est là que se calibrent SEUIL, SEUIL_BREF, BONUS_FAMILLE et le repli (equipe.ts),
// en rejouant le jeu à chaque changement de seuil ou de consigne, et la base se note dans ce fichier.
//
// La version française des vecteurs (commun/specialistes-vecteurs-fr.json, outils/vecteurs-catalogue.mjs --texte=fr), une
// fois calculée, est rejouée elle aussi dans son propre bloc, sur le même jeu : elle imprime son rappel à côté de celui de la
// version lue par l'instance, sans rien exiger tant qu'elle n'est pas retenue. Les deux blocs tournent ensemble parce que
// les essais tournent dans workerd, où l'environnement du shell n'arrive pas : `npx vitest run test/portrait-metiers.test.ts`.

import { describe, expect, it } from "vitest";
import { definition, VERSION } from "../commun/specialistes";
import { decoderVecteur, vecteursCatalogue } from "../commun/specialistes-vecteurs";
import versionFr from "../commun/specialistes-vecteurs-fr.json";
import { type Candidat, candidats, equipeParOutils, estBref, proposable, repli } from "../src/titulaire/portrait/equipe";
import { catalogueFactice, metierFactice } from "./portrait-factice";
import jeu from "./portrait-metiers.json";
import reels from "./portrait-metiers-vecteurs.json";

type Cas = { id: string; langue: string; genre: string; travail: string; outils: string[]; attendus: string[] };
const CAS = jeu.cas as Cas[];
const d = definition();
/** Le rappel moyen exigé sur les vrais vecteurs [S] : la base se note après le premier calcul. */
const RAPPEL_MIN = 0.7;

describe("le jeu de métiers", () => {
  it("au moins 40 cas, dans les quatre langues et tous les genres, aux identifiants uniques", () => {
    expect(CAS.length).toBeGreaterThanOrEqual(40);
    expect(new Set(CAS.map((c) => c.id)).size).toBe(CAS.length);
    for (const l of ["fr", "de", "it", "en"]) expect(CAS.filter((c) => c.langue === l).length, l).toBeGreaterThanOrEqual(5);
    for (const g of ["normal", "court", "long", "hors", "sensible", "vide"]) expect(CAS.some((c) => c.genre === g), g).toBe(true);
  });

  it("chaque attendu est un spécialiste proposable, trois au plus", () => {
    for (const c of CAS) {
      expect(c.attendus.length, c.id).toBeLessThanOrEqual(3);
      for (const a of c.attendus) expect(proposable(d, a), `${c.id} : ${a}`).toBe(true);
    }
  });

  it("le genre court suit estBref ; un long dépasse 500 caractères", () => {
    for (const c of CAS.filter((x) => x.genre === "court")) expect(estBref(c.travail), c.id).toBe(true);
    for (const c of CAS.filter((x) => x.genre === "long")) expect(c.travail.length, c.id).toBeGreaterThan(500);
  });
});

describe("le jeu rejoué avec des vecteurs factices", () => {
  const vecteurs = catalogueFactice();
  for (const c of CAS.filter((x) => x.travail.trim())) {
    it(`${c.id} (${c.langue}, ${c.genre})`, () => {
      const liste = candidats(metierFactice(c.id, c.attendus), c.outils, { bref: estBref(c.travail), vecteurs });
      const ids = liste.map((x) => x.id);
      expect([...ids].sort()).toEqual([...c.attendus].sort());
      expect(ids.every((id) => proposable(d, id))).toBe(true);
      // Sans modèle, le repli garde les plus nets, jamais un autre que les candidats.
      const r = repli(liste);
      expect(r.every((id) => ids.includes(id))).toBe(true);
      expect(r.length).toBeLessThanOrEqual(3);
    });
  }

  it("les métiers vides : l'équipe vient des outils", () => {
    for (const c of CAS.filter((x) => !x.travail.trim())) {
      const e = equipeParOutils(c.outils);
      expect(e, c.id).toEqual(c.attendus);
      for (const id of e) expect(proposable(d, id)).toBe(true);
    }
  });
});

/** L'empreinte du jeu, comme outils/vecteurs-catalogue.mjs la calcule (empreinteTextes). */
async function empreinteJeu(cas: Cas[]): Promise<string> {
  const texte = cas.map((c) => `${c.id}\n${c.travail}`).join("\n\n");
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texte));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const reel = (reels as { statut: string }).statut === "calcule" && vecteursCatalogue() !== null;
const metiersReels = () => (reels as unknown as { metiers: Record<string, string> }).metiers;

/** Le jeu rejoué sur une version des vecteurs du catalogue : le rappel moyen et, cas par cas, les candidats et le repli. */
function rejouer(nom: string, vecteurs?: ReadonlyMap<string, ArrayLike<number>>): number {
  const metiers = metiersReels();
  const lignes: string[] = [];
  const rappels: number[] = [];
  for (const c of CAS.filter((x) => x.travail.trim())) {
    const liste: Candidat[] = candidats(decoderVecteur(metiers[c.id]), c.outils, { bref: estBref(c.travail), ...(vecteurs ? { vecteurs } : {}) });
    const ids = liste.map((x) => x.id);
    const trouves = c.attendus.filter((a) => ids.includes(a)).length;
    if (c.attendus.length) rappels.push(trouves / c.attendus.length);
    lignes.push(
      `${c.id.padEnd(24)} ${c.attendus.length ? `${trouves}/${c.attendus.length}` : "0 att."} ${liste
        .slice(0, 5)
        .map((x) => `${x.id}:${x.score.toFixed(2)}`)
        .join(" ")} | repli ${repli(liste).join(",") || "rien"}`,
    );
  }
  const moyen = rappels.reduce((a, b) => a + b, 0) / rappels.length;
  console.log(`Portrait, calibrage (${nom}) : rappel moyen ${moyen.toFixed(3)} sur ${rappels.length} cas\n${lignes.join("\n")}`);
  return moyen;
}

describe.skipIf(!reel)("le jeu rejoué avec les vrais vecteurs (calibrage)", () => {
  it("les vecteurs du jeu sont ceux de ses textes", async () => {
    const pleins = CAS.filter((c) => c.travail.trim());
    expect((reels as unknown as { jeu: string }).jeu, "le jeu a changé : relancer outils/vecteurs-catalogue.mjs --jeu").toBe(await empreinteJeu(pleins));
  });

  it(`le rappel moyen des attendus parmi les candidats atteint ${RAPPEL_MIN}`, () => {
    expect(rejouer("version lue par l'instance")).toBeGreaterThanOrEqual(RAPPEL_MIN);
  });
});

const fr = versionFr as { statut: string; catalogue: number; recette: number; specialistes: Record<string, string> };

describe.skipIf(!reel || fr.statut !== "calcule")("le jeu rejoué avec la version française des vecteurs (comparaison)", () => {
  it("la version française couvre les spécialistes du catalogue, pour sa VERSION, en recette 2", () => {
    expect(fr.catalogue).toBe(VERSION);
    expect(fr.recette).toBe(2);
    expect(Object.keys(fr.specialistes).sort()).toEqual(definition().specialistes.map((s) => s.id).sort());
  });

  it("imprime son rappel à côté de celui de la version lue par l'instance", () => {
    const vecteurs = new Map(Object.entries(fr.specialistes).map(([id, v]) => [id, decoderVecteur(v)]));
    const mixte = rejouer("version lue par l'instance");
    const francais = rejouer("version française", vecteurs);
    console.log(`Portrait, comparaison : version lue ${mixte.toFixed(3)}, version française ${francais.toFixed(3)}`);
    expect(Number.isFinite(francais)).toBe(true);
  });
});
