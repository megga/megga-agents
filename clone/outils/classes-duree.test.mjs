// La durée de la recherche des mots sensibles (passerelle/src/classes.ts), sous Node : dans workerd, l'horloge ne bouge pas
// pendant un calcul. Un texte huit fois plus long demande environ huit fois plus de temps, quel que soit le morceau répété.
// Les deux longueurs se comparent entre elles, en temps de calcul : la charge de la machine ne fausse pas leur rapport.
import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";

// Réuni par esbuild, comme à la mise en ligne : la console lit aussi ce module, dont les imports n'ont pas d'extension.
const charger = async (fichier) => {
  const { outputFiles } = await build({ entryPoints: [new URL(`../passerelle/src/${fichier}`, import.meta.url).pathname], bundle: true, format: "esm", write: false, logLevel: "error" });
  return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString("base64")}`);
};
const { contientA } = await charger("classes.ts");
const { nouvelleTable, pseudonymiser, pseudonymiserLu } = await charger("pseudonymes.ts");

const COURT = 5_000;
const FOIS = 8;
/** Linéaire : 8 fois. Quadratique : 64 fois. Entre les deux, avec de la marge pour une mesure bruitée. */
const RAPPORT = 24;
/** Sous cette durée, le long texte est lu trop vite pour que le rapport veuille dire quelque chose. */
const NEGLIGEABLE_MS = 60;

/** Le temps de calcul de ce programme, en millisecondes : il n'avance pas pendant qu'un autre occupe la machine. */
const calcul = () => process.cpuUsage().user / 1000;

/** La plus courte de plusieurs mesures ; une seule suffit sous `assez`. */
function duree(texte, assez = 0, lire = contientA) {
  let ms = Infinity;
  for (let i = 0; i < 4 && ms >= assez; i++) {
    const debut = calcul();
    lire(texte);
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

// Les numéros d'assuré (passerelle/src/assures.ts) : chaque début possible, avec chaque séparateur, sans jamais en faire un.
const CHIFFRES = ["7 ", "8 ", "1.", "7-", "756 ", "756\n", "80 250 ", "80\n", "1\n", "7'569'", "7,569,", "2A ", "1   ", "a 756 92 17 07 69 84 ", "  ", `2A${" ".repeat(200)}`, "1800512345678 ", "NIR 1850578990094,", "80 100 125 160 200 "];

test("une longue suite de chiffres se lit et se masque dans un temps proportionnel à sa longueur", () => {
  const masquer = (t) => pseudonymiser(t, nouvelleTable(), []);
  for (const [nom, lire] of [["classe", contientA], ["sas", masquer]])
    for (const m of CHIFFRES) {
      const texte = (n) => m.repeat(Math.ceil(n / m.length));
      const long = duree(texte(COURT * FOIS), NEGLIGEABLE_MS, lire);
      if (long < NEGLIGEABLE_MS) continue;
      const court = Math.max(duree(texte(COURT), 0, lire), 1);
      assert.ok(long < court * RAPPORT, `${nom}, ${JSON.stringify(m)} répété : ${Math.round(court)} ms pour ${COURT} signes, ${Math.round(long)} ms pour ${COURT * FOIS}`);
    }
});

// Les adresses dont le numéro suit la rue (passerelle/src/pseudonymes.ts) : chaque début possible, puis des adresses entières.
const ADRESSES = [
  "rue ", "rue de la ", "rue du lac   ", "Rue du Lac ", "Rue du 1er Août ", "Rue du Lac 12-", "Via ", "Am ", "Am Bach ", "St. ", "Aa", "strasse", "Bahnhofstrasse ", "Bahnhofstrasse-", "case postale ", "1204 Genève ", "1204 Genève-",
  "rue du Lac 3, ", "rue du Lac 3 1204 Genève ", "Durand Rue du Lac 3\n", `rue${" ".repeat(200)}`,
];

test("une longue suite d'adresses se masque dans un temps proportionnel à sa longueur", () => {
  const masquer = (t) => pseudonymiser(t, nouvelleTable(), []);
  masquer("Rue du Lac 3");
  for (const m of ADRESSES) {
    const texte = (n) => m.repeat(Math.ceil(n / m.length));
    const long = duree(texte(COURT * FOIS), NEGLIGEABLE_MS, masquer);
    if (long < NEGLIGEABLE_MS) continue;
    const court = Math.max(duree(texte(COURT), 0, masquer), 1);
    assert.ok(long < court * RAPPORT, `${JSON.stringify(m)} répété : ${Math.round(court)} ms pour ${COURT} signes, ${Math.round(long)} ms pour ${COURT * FOIS}`);
  }
});

// Un très long mot derrière une adresse : il se lit depuis son début, pas depuis chacune de ses lettres.
const LONGS_MOTS = {
  "des capitales": (n) => `Rue du Lac 3, 1204 Genève\tMme Petra ${"A".repeat(n)} Müller\tPaulin Durandot`,
  "des capitales et des apostrophes": (n) => `Rue du Lac 3, 1204 Genève\tMme Petra ${"A'".repeat(n / 2)}A Müller\tPaulin Durandot`,
};

test("un très long mot derrière une adresse se masque dans un temps proportionnel à sa longueur", () => {
  const masquer = (t) => pseudonymiser(t, nouvelleTable(), []);
  masquer("Rue du Lac 3");
  for (const [forme, texte] of Object.entries(LONGS_MOTS)) {
    const long = duree(texte(COURT * FOIS), NEGLIGEABLE_MS, masquer);
    if (long < NEGLIGEABLE_MS) continue;
    const court = Math.max(duree(texte(COURT), 0, masquer), 1);
    assert.ok(long < court * RAPPORT, `${forme} : ${Math.round(court)} ms pour ${COURT} signes, ${Math.round(long)} ms pour ${COURT * FOIS}`);
  }
});

// La fin de la ligne d'une rue se cherche une fois, pas depuis chaque ville qui la suit. Il faut une très longue ligne pour le voir.
test("une très longue ligne de villes derrière une rue se masque dans un temps proportionnel à sa longueur", () => {
  const masquer = (t) => pseudonymiser(t, nouvelleTable(), []);
  const texte = (n) => `Rue du Lac 3, ${"1204 Genève, ".repeat(n)}`;
  const court = Math.max(duree(texte(4_000), 0, masquer), 1);
  const long = duree(texte(4_000 * FOIS), NEGLIGEABLE_MS, masquer);
  assert.ok(long < court * RAPPORT, `${Math.round(court)} ms pour 4000 villes, ${Math.round(long)} ms pour ${4_000 * FOIS}`);
});

// Des adresses et des noms tous différents : chaque valeur se cherche dans la table sans la relire entière.
const lettres = (i) => (i < 26 ? "" : lettres(Math.floor(i / 26) - 1)) + "abcdefghijklmnopqrstuvwxyz"[i % 26];
const DIFFERENTES = {
  "la rue, puis la ville": (i) => `Rue du X${lettres(i)} ${(i % 90) + 1}, ${1000 + (i % 8000)} V${lettres(i)}`,
  "la rue, puis un nom": (i) => `Rue du X${lettres(i)} ${(i % 90) + 1}\t${1000 + (i % 8000)}\tPaul D${lettres(i)}`,
  "le nom, la rue, la ville": (i) => `Paul D${lettres(i)}\tRue du X${lettres(i)} ${(i % 90) + 1}\t${1000 + (i % 8000)} V${lettres(i)}`,
  "des lettres accentuées": (i) => `Mme Mül${lettres(i)}é-Zoé Müller-Rüegg\tÉl${lettres(i)} SA\tRue du X${lettres(i)} ${(i % 90) + 1}\t${1000 + (i % 8000)} Vé${lettres(i)}`,
};

test("des adresses toutes différentes se masquent dans un temps proportionnel à leur nombre", () => {
  const masquer = (t) => pseudonymiser(t, nouvelleTable(), []);
  for (const [forme, ecrire] of Object.entries(DIFFERENTES)) {
    const texte = (n) => Array.from({ length: n }, (_, i) => ecrire(i)).join("\n");
    const long = duree(texte(600 * FOIS), NEGLIGEABLE_MS, masquer);
    if (long < NEGLIGEABLE_MS) continue;
    const court = Math.max(duree(texte(600), 0, masquer), 1);
    assert.ok(long < court * RAPPORT, `${forme} : ${Math.round(court)} ms pour 600 adresses, ${Math.round(long)} ms pour ${600 * FOIS}`);
  }
});

// Un prénom que portent beaucoup de noms connus, écrit seul : ces noms ne se cherchent pas un par un, puisque leur autre mot n'est pas là.
test("un prénom seul ne fait pas chercher tous les noms qui le portent", () => {
  const texte = (vu) => Array.from({ length: 1200 }, (_, i) => `Rue du X${lettres(i)} ${(i % 90) + 1}\t${1000 + (i % 8000)}\tPaul D${lettres(i)}\tvu par ${vu}`).join("\n");
  const masquer = (t) => pseudonymiser(t, nouvelleTable(), []);
  const sans = Math.max(duree(texte("lui"), 0, masquer), 1);
  const avec = duree(texte("paul"), Infinity, masquer);
  assert.ok(avec < sans * 6, `${Math.round(sans)} ms sans ce prénom, ${Math.round(avec)} ms avec`);
});

// Des adresses que coupe une fin de ligne échappée : un code postal resté seul ne les fait pas chercher une par une.
test("un code postal seul ne fait pas chercher toutes les adresses échappées qui le portent", () => {
  const texte = (fin) => `${Array.from({ length: 1200 }, (_, i) => `Rue du Lac ${(i % 90) + 1} 1450 Zoé\\nMül${lettres(i)}é`).join(" ")} Rue du Lac 3 ${fin}`;
  const masquer = (t) => pseudonymiserLu(t, nouvelleTable(), []);
  const sans = Math.max(duree(texte("payé"), 0, masquer), 1);
  const avec = duree(texte("1450"), Infinity, masquer);
  assert.ok(avec < sans * 4, `${Math.round(sans)} ms sans ce code postal, ${Math.round(avec)} ms avec`);
});

// Des horodatages tous différents, comme les rend un outil : chaque valeur masquée se compare aux précédentes, et le temps monterait au carré.
const HORODATAGES = {
  "un JSON": (l) => JSON.stringify(l.map((x, id) => ({ id, date_updated: x }))),
  "un CSV": (l) => l.map((x, i) => `${i};${x};payé`).join("\n"),
  "un journal": (l) => l.map((x) => `2027-01-20 10:12:44 service en route ${x}`).join("\n"),
};

test("des horodatages tous différents, dans une donnée, se lisent et se masquent dans un temps proportionnel à leur nombre", () => {
  const masquer = (t) => pseudonymiser(t, nouvelleTable(), []);
  for (const [nom, lire] of [["classe", contientA], ["sas", masquer]])
    for (const [forme, ecrire] of Object.entries(HORODATAGES)) {
      const texte = (n) => ecrire(Array.from({ length: n }, (_, i) => 1_800_500_500_000 + i * 137_001));
      const long = duree(texte(1000 * FOIS), NEGLIGEABLE_MS, lire);
      if (long < NEGLIGEABLE_MS) continue;
      const court = Math.max(duree(texte(1000), 0, lire), 1);
      assert.ok(long < court * RAPPORT, `${nom}, ${forme} : ${Math.round(court)} ms pour 1000 valeurs, ${Math.round(long)} ms pour ${1000 * FOIS}`);
    }
});
