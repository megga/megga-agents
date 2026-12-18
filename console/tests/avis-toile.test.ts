import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Le bandeau d'avis, à travers tout le code des écrans.
 *
 * La toile (`Main.dc.html`, .avis) le pose en une règle et une surcharge de téléphone, écrites l'une sous l'autre :
 *
 *     .avis{…;padding:12px 12px 12px 18px;border-radius:16px;background:var(--c-souci);…}
 *     @container (max-width:700px){.avis{flex-wrap:wrap;row-gap:6px;padding:12px 10px 10px 14px}}
 *
 * Deux pièges, tous deux déjà tombés dans ce dépôt :
 *
 * 1. Le rayon. Le thème du logiciel échelonne ses rayons depuis `--radius: 0.75rem`, donc `rounded-2xl` vaut 21,6 px et
 *    `rounded-xl` 16,8 : ni l'un ni l'autre n'est le 16 de la toile. C'est l'écart qu'avait la carte de connexion avant
 *    M14, et que les deux bandeaux avaient encore.
 * 2. La moitié de règle. On lit la première ligne, on reprend le rayon, et on laisse le rembourrage de téléphone de la
 *    seconde. L'essai exige donc les deux ensemble, pour qu'on ne puisse plus prendre l'une sans l'autre.
 *
 * La règle tient parce que `--c-souci` ne sert qu'au bandeau : partout où ce fond paraît, ces mesures sont celles de la
 * toile.
 *
 * Le `flex-wrap` n'est pas exigé : le dépôt fait déborder le texte sur sa ligne quand la place manque, à toute largeur,
 * plutôt qu'en dessous de 700 px. Le `row-gap`, lui, n'a de sens que là où ça se replie, et le bandeau se replie à deux
 * endroits : lui-même, et le groupe du lien et du bouton qui vit dedans. Ce second n'a pas le fond `--c-souci`, donc
 * l'exiger de la seule ligne du fond ne garderait rien. La règle porte donc sur le FICHIER : dans un fichier qui dessine
 * un bandeau, toute ligne qui se replie porte le `row-gap` de la toile.
 */
const SOUCI = "bg-c-souci";
const EXIGE = ["rounded-[16px]", "@max-[700px]:pr-2.5", "@max-[700px]:pb-2.5", "@max-[700px]:pl-3.5"];
/** Le `row-gap:6px` de la même règle, pour ce qui se replie. */
const REPLI = "flex-wrap";
const ECART_REPLI = "@max-[700px]:gap-y-1.5";

function fichiers(dossier: string): string[] {
  return readdirSync(dossier).flatMap((n) => {
    const c = join(dossier, n);
    return statSync(c).isDirectory() ? fichiers(c) : /\.tsx?$/.test(n) ? [c] : [];
  });
}

describe("le bandeau d'avis", () => {
  it("porte les mesures de la toile, le rayon de 16 px et le rembourrage de téléphone", () => {
    const fautifs: string[] = [];
    let bandeaux = 0;
    let replis = 0;
    for (const f of fichiers("src")) {
      const texte = readFileSync(f, "utf8");
      if (!texte.includes(SOUCI)) continue;
      texte.split("\n").forEach((ligne, i) => {
        if (ligne.includes(SOUCI)) {
          bandeaux += 1;
          const manque = EXIGE.filter((c) => !ligne.includes(c));
          if (manque.length) fautifs.push(`${f}:${i + 1} — manque ${manque.join(", ")}`);
        }
        // Dans un fichier de bandeau, tout ce qui se replie porte le `row-gap` de la toile.
        if (ligne.includes(REPLI)) {
          replis += 1;
          if (!ligne.includes(ECART_REPLI)) fautifs.push(`${f}:${i + 1} — manque ${ECART_REPLI}`);
        }
      });
    }
    // Les deux bandeaux et leurs deux replis existent : sans cela l'essai passerait en ne regardant rien.
    expect(bandeaux).toBeGreaterThanOrEqual(2);
    expect(replis).toBeGreaterThanOrEqual(2);
    expect(fautifs).toEqual([]);
  });
});
