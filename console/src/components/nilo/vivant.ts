import atlas from "./images/atlas.avif";
import secours from "./images/secours.webp";
import type { Esprit, Etat, Nilo as Moteur, Pose } from "./moteur.js";
import { cadrer, type Cadre, detourne, gesteDe, type Gestes, type NomGeste, type NomScene, regarder, sceneDe, tenir } from "./scenes";

// Nilo dans l'onboarding : un seul, qui passe d'un écran à l'autre sans se couper. Chaque geste part de la position du moment
// (des ressorts, moteur.js) et le suivant l'interrompt à tout instant. La scène finie, le temps ralentit jusqu'à l'arrêt : rien ne
// bouge ni ne se dessine tant que la personne ne fait rien. Sans WebGL2, une image fixe ; avec moins de mouvement demandé, une
// image par écran.

const TELEPHONE = "(max-width: 959px)";
const MOINS = "(prefers-reduced-motion: reduce)";
/** Le temps, en secondes, pour que tout soit posé ; celui du ralenti jusqu'à l'arrêt, et de la reprise. */
const POSE = 1.15;
const ARRET = 0.7;
const REPRISE = 0.1;
/** Entre deux lectures de ce qui s'écrit : la personne s'est arrêtée au moins ce temps (ms). */
const SILENCE = 3000;
/** Sans toile depuis ce temps (ms), la carte graphique est rendue. */
const OUBLI = 4000;
/** La finesse de son image : au-delà de ces points de haut, elle n'a plus de détail à donner. */
const FINESSE = 2200;
/** La place de ses gestes autour de son axe, en parts de sa hauteur : la toile n'est pas plus grande. */
const PLACE = { gauche: 0.62, droite: 0.6, dessus: 1.07 };
/** Un champ de mot de passe, même affiché en clair (`type` change, pas `autocomplete`). */
const SECRET = 'input[autocomplete$="password"]';

type Prete = {
  noeud: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  panneau: HTMLElement;
};

let toile: Prete | null = null;
let cadre: Cadre | null = null;
/** Le coin de la toile dans le panneau et sa taille, en points. */
let boite = { x: 0, y: 0, l: 0, h: 0 };

let nilo: typeof Moteur | null = null;
let esprit: Esprit | null = null;
let etat: Etat | null = null;
let fixe = false;
let charge: Promise<void> | null = null;
let oubli: ReturnType<typeof setTimeout> | undefined;

let scene: NomScene | null = null;
/** Les arrivées déjà jouées : un écran revu ne rejoue pas la sienne. */
const vues = new Set<NomScene>();
let suite: Gestes | null = null;
/** La pose de repos laissée par le dernier geste, sinon celle de l'écran. */
let reste: Pose | null = null;
let cache = false;
let champ: number | null = null;
let lu = -SILENCE;

let image = 0;
let regard = 0;
let dernier = 0;
/** Depuis combien de temps il joue ce qu'il joue, en secondes. */
let age = 0;
/** L'allure du temps, de 0 (arrêté) à 1. */
let allure = 0;
/** Son pas de côté, et la vitesse du pas. */
let pas = 0;
let elan = 0;
/** Un appareil trop lent (moins de 24 images par seconde) dessine moins fin, jamais moins fluide. */
let finesse = 1;
let lent = 0;
/** Encore trop lent au moins fin, ou très lent d'emblée : une image par écran, comme avec moins de mouvement demandé. */
let lourd = false;

const moins = () => lourd || window.matchMedia(MOINS).matches;
const enScene = () => (scene && cadre ? sceneDe(scene, cadre.cote) : null);

/** La toile à la taille de sa place dans le panneau ; elle est vide si elle a changé de taille. */
function mesurer() {
  if (!toile) return;
  const { noeud, panneau } = toile;
  const l = panneau.clientWidth;
  const h = panneau.clientHeight;
  if (!l || !h) return;
  const avant = cadre?.cote;
  cadre = cadrer(l, h, window.matchMedia(TELEPHONE).matches);
  const x = Math.max(0, Math.floor(cadre.cx - PLACE.gauche * cadre.haut));
  const y = Math.max(0, Math.floor(cadre.bas - PLACE.dessus * cadre.haut));
  boite = { x, y, l: Math.max(1, Math.min(l, Math.ceil(cadre.cx + PLACE.droite * cadre.haut)) - x), h: Math.max(1, h - y) };
  const densite = Math.min(window.devicePixelRatio || 1, 2, FINESSE / cadre.haut) * finesse;
  const L = Math.round(boite.l * densite);
  const H = Math.round(boite.h * densite);
  Object.assign(noeud.style, { left: `${boite.x}px`, top: `${boite.y}px`, width: `${boite.l}px`, height: `${boite.h}px` });
  if (noeud.width !== L || noeud.height !== H) {
    noeud.width = L;
    noeud.height = H;
  }
  if (avant && avant !== cadre.cote && etat) reposer();
}

function peindre() {
  if (!toile || !cadre || !nilo || !etat) return;
  const { cx, bas, haut } = cadre;
  const unite = haut / 2900;
  const vue = { x: 852 + (boite.x - cx - pas * haut) / unite, y: 2905 + (boite.y - bas) / unite, l: boite.l / unite };
  // La carte graphique reprise par le navigateur, sans retour : l'image fixe.
  if (!nilo.dessiner(toile.ctx, etat, toile.noeud.width, toile.noeud.height, { vue }) && !fixe) void remplacer(nilo).then(peindre);
  if (!("la" in toile.noeud.dataset)) toile.noeud.dataset.la = "";
}

/** Un pas de temps : la scène finie, il se pose ; posé, les yeux ouverts, le temps ralentit jusqu'à l'arrêt. */
function avancer(dt: number) {
  if (!esprit || !cadre) return;
  const s = enScene();
  if (!s) return;
  if (suite && age >= suite.duree) reposer();
  const clos = cache || scene === "secret";
  const pose = !suite && age > POSE && !!etat && Math.abs(etat.ouvG - (clos ? 0 : 1)) < 0.08 && Math.abs(pas - (s.pas ?? 0)) < 0.001;
  allure = pose ? Math.max(0, allure - dt / ARRET) : Math.min(1, allure + dt / REPRISE);
  const t = dt * allure * allure * (3 - 2 * allure);
  age += t;
  // Son pas de côté : un ressort sans rebond, d'une seconde.
  const w = (2 * Math.PI) / 0.95;
  const fin = Math.exp(-w * t);
  const ecart = pas - (s.pas ?? 0);
  const b = elan + w * ecart;
  pas = (s.pas ?? 0) + (ecart + b * t) * fin;
  elan = (elan - w * b * t) * fin;
  etat = esprit.avance(t);
}

function battre(n: number) {
  image = requestAnimationFrame(battre);
  const ecart = n - (dernier || n);
  dernier = n;
  // Une image compte selon son retard, 4 au plus : un retour sur l'onglet, un seul grand écart, ne change rien.
  lent = ecart > 42 ? lent + Math.min(4, Math.ceil(ecart / 100)) : Math.max(0, lent - 0.25);
  if (lent > 12) {
    lent = 0;
    lourd = finesse < 0.5 || ecart > 400;
    finesse = lourd ? 1 : finesse * 0.7;
    mesurer();
    if (lourd) return reposer();
  }
  avancer(Math.min(0.05, ecart / 1000));
  peindre();
  if (allure === 0) arreter();
}
function arreter() {
  cancelAnimationFrame(image);
  image = 0;
}
function tourner() {
  if (image || !toile || !esprit || fixe || moins()) return;
  dernier = 0;
  if (allure === 0) allure = 0.01;
  image = requestAnimationFrame(battre);
}

function lancer(jeu: Gestes["jeu"]) {
  esprit?.jouer({ jeu: tenir(jeu), avant: 0 });
  age = 0;
  tourner();
}
function jouer(g: Gestes) {
  suite = g;
  reste = g.repos ?? null;
  lancer(g.jeu);
}
function reposer(cligne = false) {
  const s = enScene();
  if (!s || !cadre) return;
  suite = null;
  if (fixe || moins()) return figer();
  const pose = cache ? detourne(cadre.cote) : champ === null ? (reste ?? s.repos) : regarder(reste ?? s.repos, cadre.cote, champ);
  lancer([[0, cligne ? { ...pose, cligne: 1 } : pose]]);
}

/** Moins de mouvement : l'image de l'écran, posée d'un seul coup. */
function figer() {
  const s = enScene();
  if (!s || !cadre || !nilo) return;
  arreter();
  if (!fixe) {
    const vide = nilo.esprit({ eveil: false, hasard: () => 0.5 });
    for (let i = 0; i < 90; i++) vide.avance(1 / 60);
    const tenue = cache ? detourne(cadre.cote) : s.image ? null : s.repos;
    vide.jouer({ jeu: tenir(tenue ? [[0, tenue]] : s.jeu), avant: 0 });
    for (let a = 0; a < (tenue ? 1.5 : (s.image ?? 1.5)); a += 1 / 60) etat = vide.avance(1 / 60);
  }
  pas = s.pas ?? 0;
  peindre();
}

/** L'arrivée sur l'écran : sa scène la première fois, sa pose ensuite. */
function arriver() {
  const s = enScene();
  if (!s || !scene) return;
  const vue = vues.has(scene);
  vues.add(scene);
  if (fixe || moins()) return figer();
  if (vue || !s.duree) return reposer();
  jouer(s);
}

/** L'écran montré. */
export function entrer(nom: NomScene) {
  if (nom === scene) return;
  scene = nom;
  reste = null;
  cache = false;
  champ = null;
  if (etat) arriver();
}

/** Un geste de Nilo, en réponse à la personne ; sans effet quand il n'est pas à l'écran. */
export function reagir(geste: NomGeste): void {
  if (!toile || !esprit || !cadre || fixe || moins()) return;
  if (geste === "lit") {
    const depuis = performance.now() - lu;
    lu = performance.now();
    if (depuis < SILENCE) return;
  }
  jouer(gesteDe(geste, cadre.cote));
}

/** Il suit ce que la personne fait : un regard vers le champ actif ; devant un mot de passe, il se détourne. */
function suivre() {
  regard = 0;
  if (!toile || !cadre || !etat) return;
  const actif = document.activeElement;
  const la = actif instanceof HTMLElement && toile.panneau.parentElement?.contains(actif) ? actif : null;
  // L'œil du champ (afficher le mot de passe) compte comme le champ.
  const secret = !!la && (la.matches(SECRET) || !!la.parentElement?.querySelector(`:scope > ${SECRET}`));
  if (secret !== cache) {
    cache = secret;
    return reposer();
  }
  if (cache || !la?.matches("input, textarea, select, button, a")) return;
  const r = la.getBoundingClientRect();
  const yeux = toile.panneau.getBoundingClientRect().top + cadre.bas - 0.718 * cadre.haut;
  const h = Math.max(-1, Math.min(1, (r.top + r.height / 2 - yeux) / (0.42 * cadre.haut)));
  const loin = champ === null ? 1 : Math.abs(h - champ);
  if (loin < 0.08) return;
  champ = h;
  if (!suite && cadre.cote === "droite" && !fixe && !moins()) reposer(loin > 0.5);
}
function auFocus() {
  regard ||= requestAnimationFrame(suivre);
}

/** On le touche : l'antenne recule, l'œil se ferme, le corps hoche la tête. */
function auDoigt(e: PointerEvent) {
  if (!toile || !cadre || !esprit || fixe || moins()) return;
  const r = toile.noeud.getBoundingClientRect();
  const unite = cadre.haut / 2900;
  const x = (e.clientX - r.left + boite.x - cadre.cx - pas * cadre.haut) / unite;
  const y = 2905 + (e.clientY - r.top + boite.y - cadre.bas) / unite;
  const cote = x < 0 ? -1 : 1;
  const u = Math.abs(x);
  if (y > 40 && y < 400 && u > 130 && u < 600) esprit.toucher("tige", cote);
  else if (Math.hypot(u - 250, y - 822) < 145) esprit.toucher("oeil", cote);
  else if (y > 330 && y < 2800 && u < 700) esprit.toucher();
  else return;
  if (!suite) age = 0;
  tourner();
}

/** Nilo en une seule image, quand le navigateur ne peut pas le dessiner. */
async function remplacer(moteur: typeof Moteur) {
  fixe = true;
  arreter();
  const i = new Image();
  i.src = secours.src;
  await i.decode();
  moteur.secours = i;
}

async function charger() {
  const { Nilo } = await import("./moteur.js");
  let peut = false;
  try {
    await Nilo.charger(atlas.src);
    peut = await Nilo.preparer();
  } catch {
    // Une image que le navigateur ne sait pas lire, ou une carte graphique qui refuse.
  }
  if (!peut) await remplacer(Nilo);
  nilo = Nilo;
  if (!toile) return oublier();
  esprit = Nilo.esprit({ eveil: false });
  for (let i = 0; i < 90; i++) etat = esprit.avance(1 / 60);
  mesurer();
  pas = enScene()?.pas ?? 0;
  arriver();
  peindre();
  auFocus();
}

function oublier() {
  // Encore en chemin : la fin du chargement s'en occupe.
  if (!nilo) return;
  nilo.fermer();
  nilo = esprit = etat = charge = scene = suite = reste = champ = null;
  cache = fixe = false;
}

/** Poser Nilo sur sa toile, dans le panneau de la coquille ; rend de quoi l'ôter. */
export function poser(noeud: HTMLCanvasElement): () => void {
  const ctx = noeud.getContext("2d");
  const panneau = noeud.parentElement;
  if (!ctx || !panneau) return () => {};
  clearTimeout(oubli);
  const ce: Prete = { noeud, ctx, panneau };
  toile = ce;
  // Déjà en scène à la page d'avant : il y est encore à celle-ci, sans se fondre (posé avant toute mesure, qui lirait le style).
  if (etat) noeud.dataset.la = "";
  mesurer();
  peindre();
  if (etat) {
    tourner();
    auFocus();
  }
  // Une panne du réseau : le dégradé reste seul, comme aujourd'hui.
  charge ??= charger().catch(() => {
    charge = null;
  });
  const mouvement = window.matchMedia(MOINS);
  const changer = () => etat && reposer();
  const taille = new ResizeObserver(() => {
    mesurer();
    peindre();
  });
  taille.observe(panneau);
  mouvement.addEventListener("change", changer);
  noeud.addEventListener("pointerdown", auDoigt);
  // Une panne de la carte graphique vide la toile ; rendue, elle est redessinée.
  noeud.addEventListener("contextrestored", peindre);
  document.addEventListener("focusin", auFocus);
  document.addEventListener("focusout", auFocus);
  return () => {
    taille.disconnect();
    mouvement.removeEventListener("change", changer);
    noeud.removeEventListener("pointerdown", auDoigt);
    noeud.removeEventListener("contextrestored", peindre);
    document.removeEventListener("focusin", auFocus);
    document.removeEventListener("focusout", auFocus);
    if (toile !== ce) return;
    arreter();
    toile = null;
    oubli = setTimeout(oublier, OUBLI);
  };
}
