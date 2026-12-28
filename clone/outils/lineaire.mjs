// Une mesure de durée qui tient sur une machine chargée, pour les essais de outils/*.test.mjs. Elle compare deux façons de
// faire le même travail : en PARTS morceaux, puis d'un seul tenant. En temps linéaire, les deux coûtent autant ; en temps
// quadratique, le tout coûte PARTS fois plus. Une machine lente ou occupée ralentit les deux de la même façon.
import assert from "node:assert/strict";

export const PARTS = 8;
/** Linéaire : environ 1. Quadratique : environ PARTS. Entre les deux, la moyenne géométrique (2,8), arrondie. */
export const RAPPORT = 3;
const PASSAGES_MIN = 3;
const PASSAGES_MAX = 8;

/**
 * Le temps de processeur de ce programme, en millisecondes : il n'avance pas pendant qu'un autre occupe la machine. Le
 * système compte la somme avec précision, mais sa répartition entre programme et noyau (`user`, `system`) est estimée.
 */
const calcul = () => {
  const { user, system } = process.cpuUsage();
  return (user + system) / 1000;
};

function mesurer(f) {
  const debut = calcul();
  f();
  return calcul() - debut;
}

/**
 * Lève si `entier` coûte plus de RAPPORT fois PARTS passages de `morceau` (un texte ou un arbre PARTS fois plus court), ou plus de
 * `limite` ms de processeur. Les deux mesures alternent, et chacune garde son meilleur passage : le bruit ne fait qu'allonger une
 * mesure. Des passages de plus n'ont lieu que tant que le compte n'y est pas ; un coût vraiment trop haut les rate tous.
 */
export function verifierLineaire(nom, { morceau, entier, limite }) {
  // Aucun bruit n'explique un tel écart : au-delà, inutile d'insister.
  const demesure = 5 * limite;
  let parts = Infinity;
  let tout = Infinity;
  const tient = () => tout < limite && tout < RAPPORT * Math.max(parts, 1);
  for (let i = 0; i < PASSAGES_MAX && (i < PASSAGES_MIN || !tient()); i++) {
    let ms = 0;
    for (let k = 0; k < PARTS; k++) {
      ms += mesurer(morceau);
      // Les morceaux seuls dépassent déjà : le tout, plus cher encore, pourrait tourner des heures.
      assert.ok(ms <= demesure, `${nom} : déjà plus de ${demesure} ms de processeur avant la fin des ${PARTS} morceaux, pour une limite de ${limite} ms`);
    }
    parts = Math.min(parts, ms);
    tout = Math.min(tout, mesurer(entier));
    if (tout > demesure) break;
  }
  const mesures = `${tout.toFixed(1)} ms de processeur d'un seul tenant, ${parts.toFixed(1)} ms en ${PARTS} morceaux`;
  assert.ok(tout < limite, `${nom} : ${mesures}, pour une limite de ${limite} ms`);
  assert.ok(tout < RAPPORT * Math.max(parts, 1), `${nom} : ${mesures}, le coût n'est pas linéaire`);
}
