import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TA } from "@/lib/admin/textes";
import { TCA } from "@/lib/admin/textes-clones";
import { TP } from "@/lib/admin/textes-parrainage";
import { TS } from "@/lib/admin/textes-securite";
import { METIERS } from "@/lib/metiers";
import { T } from "@/lib/textes";
import { TC } from "@/lib/textes-clone";

/** Des valeurs d'essai pleines, puis vides : un texte qui dépend d'une valeur facultative est lu dans ses deux branches. */
const PLEINES = ["Alix", "à l'accueil de votre agence", "Lyon", "https://app.megga.ai", "securite@megga.ai"];
const VIDES = PLEINES.map(() => "");

/**
 * Les textes d'un objet de textes, à toute profondeur (TA.genres, par exemple). Une fonction est appelée avec les valeurs
 * d'essai, et son résultat est lu de la même façon : TC.droitsConnexion rend une liste de lignes, pas une chaîne.
 */
function textesDe(v: unknown): string[] {
  if (typeof v === "string") return [v];
  if (typeof v === "function") {
    const f = v as (...a: unknown[]) => unknown;
    return [...textesDe(f(...PLEINES)), ...textesDe(f(...VIDES))];
  }
  if (v && typeof v === "object") return Object.values(v).flatMap(textesDe);
  return [];
}

function tousLesTextes(): string[] {
  const t: string[] = [...textesDe(T), ...textesDe(TA), ...textesDe(TP), ...textesDe(TC)];
  for (const m of METIERS) t.push(m.nom, m.sous, m.qui);
  return t;
}

function fichiers(dossier: string): string[] {
  return readdirSync(dossier).flatMap((n) => {
    const c = join(dossier, n);
    return statSync(c).isDirectory() ? fichiers(c) : /\.(tsx?|css)$/.test(n) ? [c] : [];
  });
}

describe("les textes visibles", () => {
  it("n'ont ni point médian, ni tiret long ou demi-cadratin", () => {
    for (const t of tousLesTextes()) expect(t, t).not.toMatch(/[·–—]/);
  });

  it("ont l'espace insécable de la typographie française", () => {
    for (const t of tousLesTextes()) {
      expect(t, t).not.toMatch(/ [?:!;»]/);
      expect(t, t).not.toMatch(/« /);
    }
  });

  it("disent « e-mail », jamais « courriel » (vocabulaire de Julien)", () => {
    for (const t of [...tousLesTextes(), ...textesDe(TCA), ...textesDe(TS)]) expect(t, t).not.toMatch(/courriel/i);
  });

  it("sont en français dans tout le code de l'écran (ni point médian ni tiret long nulle part)", () => {
    for (const f of fichiers(join(__dirname, "../src"))) {
      if (f.includes("tete-source")) continue;
      // Le gabarit des e-mails, copie à l'octet près de clone/commun/courriels.ts : sa table des chasses de Poppins mesure
      // ces signes, sans les écrire ; ses textes sont vérifiés par les essais du clone.
      if (f.endsWith("courriels-gabarit.ts")) continue;
      expect(readFileSync(f, "utf8"), f).not.toMatch(/[·–—]/);
    }
  });
});
