// La durée de la recherche des mots sensibles (passerelle/src/classes.ts), sous Node : dans workerd, l'horloge ne bouge pas
// pendant un calcul. Un texte huit fois plus long demande environ huit fois plus de temps, quel que soit le morceau répété.
// Les deux longueurs se comparent entre elles, en temps de calcul : la charge de la machine ne fausse pas leur rapport.
import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";

// Réuni par esbuild, comme à la mise en ligne : la console lit aussi ce module, dont les imports n'ont pas d'extension.
const { outputFiles } = await build({ entryPoints: [new URL("../passerelle/src/classes.ts", import.meta.url).pathname], bundle: true, format: "esm", write: false, logLevel: "error" });
const { contientA } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString("base64")}`);

const COURT = 5_000;
const FOIS = 8;
/** Linéaire : 8 fois. Quadratique : 64 fois. Entre les deux, avec de la marge pour une mesure bruitée. */
const RAPPORT = 24;
/** Sous cette durée, le long texte est lu trop vite pour que le rapport veuille dire quelque chose. */
const NEGLIGEABLE_MS = 60;

/** Le temps de calcul de ce programme, en millisecondes : il n'avance pas pendant qu'un autre occupe la machine. */
const calcul = () => process.cpuUsage().user / 1000;

/** La plus courte de plusieurs mesures ; une seule suffit sous `assez`. */
function duree(texte, assez = 0) {
  let ms = Infinity;
  for (let i = 0; i < 4 && ms >= assez; i++) {
    const debut = calcul();
    contientA(texte);
    ms = Math.min(ms, calcul() - debut);
  }
  return ms;
}

const MORCEAUX = [
  "a'", "a-", "a ", "a, ", "'", "(", "é ", "1 ", "1'", "1 000 ", "9999 ", "12, ", "Paul ", "Paul est ", "Aa-Aa ",
  "mon fils ", "mon fils a b c ", "mon fils (", "nos enfants a, ", "my child ", "my son is ", "mein Sohn ", "mio figlio ",
  "salaire ", "salaire a b c d ", "mon salaire a ", "salary of ", "je gagne ", "je gagne 1 000 ", "Paul gagne 5000 ", "Lohn von ",
  "membre du ", "in a union ", "je suis ", "I'm a ", "ich bin sehr ", "sono una ", "Marie is very ",
  "je vote ", "je vote pour la ", "logo ", "un logo je vote ", "voto per la ", "ich stimme für ",
  "j'ai mal à la ", "une fracture de la ", "la fiche de paie a b c ", "the payslip a b c ",
];

test("un texte huit fois plus long se lit en environ huit fois plus de temps", () => {
  contientA("Je suis syndiqué.");
  for (const m of MORCEAUX) {
    const texte = (n) => `${m.repeat(Math.ceil(n / m.length))}é`;
    const long = duree(texte(COURT * FOIS), NEGLIGEABLE_MS);
    if (long < NEGLIGEABLE_MS) continue;
    const court = Math.max(duree(texte(COURT)), 1);
    assert.ok(long < court * RAPPORT, `« ${m} » répété : ${Math.round(court)} ms pour ${COURT} signes, ${Math.round(long)} ms pour ${COURT * FOIS}`);
  }
});
