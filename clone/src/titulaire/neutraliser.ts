// Le préfixe « MEGGA: » neutralisé dans un texte venu d'ailleurs (lot C) : seul le message d'une reprise (reprise.ts) le porte.
// À part, pour que moteur.ts et reprise.ts ne s'importent pas l'un l'autre.

/** Les signes qui ne se voient pas (format, séparateurs de ligne, remplissages) : retirés avant de chercher le préfixe. */
const INVISIBLES = /[\p{Cf}\p{Zl}\p{Zp}\p{M}\u115F\u1160\u17B4\u17B5\u180B-\u180F\u2800\u3164\uFFA0]/u;
/** Les sosies courants des lettres de « MEGGA » et du deux-points (cyrilliques, grecs, petites capitales, deux-points modificatifs). */
const SOSIES: Record<string, string> = {
  "\u0410": "a", "\u0430": "a", "\u0391": "a", "\u03B1": "a", "\u1D00": "a",
  "\u0415": "e", "\u0435": "e", "\u0395": "e", "\u03B5": "e", "\u1D07": "e",
  "\u041C": "m", "\u043C": "m", "\u039C": "m", "\u1D0D": "m",
  "\u050C": "g", "\u050D": "g", "\u0261": "g", "\u0262": "g", "\u13C0": "g",
  "\uA789": ":", "\u2236": ":", "\u02F8": ":", "\u05C3": ":", "\u205A": ":", "\uFE30": ":", "\u02D0": ":",
};

/**
 * Seul MEGGA écrit « MEGGA: » au modèle (le message d'une reprise). Dans un texte venu d'ailleurs (ce qu'un outil rend, la
 * conversation récente), le préfixe devient « MEGGA - », même déguisé : pleine chasse, signes invisibles, lettres espacées,
 * sosies d'autres alphabets, autre deux-points. Le reste du texte ne change pas.
 */
export function neutraliserMegga(texte: string): string {
  if (!texte) return texte;
  // Une vue normalisée du texte, chaque unité reliée à la place du signe d'origine.
  let vue = "";
  const debut: number[] = [];
  const fin: number[] = [];
  let i = 0;
  for (const c of texte) {
    const j = i + c.length;
    for (const n of c.normalize("NFKD")) {
      if (INVISIBLES.test(n)) continue;
      const x = (SOSIES[n] ?? n).toLowerCase();
      vue += x;
      for (let u = 0; u < x.length; u++) {
        debut.push(i);
        fin.push(j);
      }
    }
    i = j;
  }
  let sortie = "";
  let k = 0;
  for (const r of vue.matchAll(/m\s*e\s*g\s*g\s*a\s*:/g)) {
    const a = debut[r.index];
    if (a < k) continue;
    sortie += `${texte.slice(k, a)}MEGGA -`;
    k = fin[r.index + r[0].length - 1];
  }
  return k ? sortie + texte.slice(k) : texte;
}
