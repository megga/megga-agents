import type { Mascotte } from "@/lib/clone-premiers-pas";
import { FICHES, type Fiche, NILO } from "./mascottes";
import type { Corps, Esprit, Etat, Moteur, Pose } from "./moteur.js";
import { cadrer, type Cadre, detourne, gesteDe, type Gestes, type NomGeste, type NomScene, regarder, sceneDe, tenir, vers } from "./scenes";

// La mascotte de l'onboarding : une seule, qui passe d'un écran à l'autre sans se couper. Chaque geste part de la position du
// moment (des ressorts, moteur.js) et le suivant l'interrompt à tout instant. La scène finie, le temps ralentit jusqu'à l'arrêt :
// rien ne bouge ni ne se dessine tant que la personne ne fait rien. Sans WebGL2, une image fixe ; avec moins de mouvement
// demandé, une image par écran.
// C'est Nilo jusqu'au choix du clone ; la mascotte choisie prend alors sa place (mascottes/), reste vivante à cet écran, et
// accompagne la suite (Julien, 30.12.2026). Celle qui est là ne part que quand l'autre est prête : le panneau n'est jamais vide.
// Le relais ne suit que le dernier choix, à chaque image, et repart de là où il en est : ni file d'attente, ni verrou.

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
/** Le relais : sa vitesse à la sortie et à l'entrée (constantes de temps, en secondes), la présence où l'une remplace l'autre,
 * presque effacée, et le pas de côté qui l'accompagne, en parts de la hauteur de Nilo ; du côté opposé à la carte. */
const RELAIS = { sortie: 0.045, entree: 0.075, seuil: 0.13, pas: 0.06 };
/** Les moteurs gardés ouverts au choix du clone : celle qui est là et la précédente, qui revient alors en 0,15 s au lieu de 0,4.
 * Chacun prend 50 à 100 Mo, trop pour en garder plus sur un téléphone ; aux autres écrans, celui de la mascotte présente. */
const OUVERTS = 2;
/** La place des gestes de Nilo autour de son axe, en parts de sa hauteur : la toile n'est pas plus grande. Les autres y tiennent. */
const PLACE = { gauche: 0.62, droite: 0.6, dessus: 1.07 };
/** Les écrans qui lisent le choix dans le navigateur : avant cette lecture, personne n'y est appelé. */
const LUS = new Set<NomScene>(["presentation", "metier", "outils", "clone", "avatar", "limites", "portrait", "construction"]);
/** Un champ de mot de passe, même affiché en clair (`type` change, pas `autocomplete`). */
const SECRET = 'input[autocomplete$="password"]';

type Toile = {
  noeud: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  panneau: HTMLElement;
};

let toile: Toile | null = null;
let cadre: Cadre | null = null;
/** Le coin de la toile dans le panneau et sa taille, en points. */
let boite = { x: 0, y: 0, l: 0, h: 0 };

/** Une mascotte prête à dessiner ; `fixe` : en une seule image. `panne` : faute de réseau, ou de carte graphique à cet instant ;
 * `revoir` : le moment est venu de réessayer. */
type Prete = { fiche: Fiche; moteur: Moteur; fixe: boolean; panne?: boolean; revoir?: boolean };
/** Une ouverture en chemin ; `laissee` : une autre a été choisie depuis. Sans `moteur`, son code n'est pas encore arrivé. */
type Venue = { moteur?: Moteur; laissee?: boolean };
/** Les prêtes, la dernière venue à la fin ; celles en chemin, et celles qui n'ont pas pu venir. */
const pretes = new Map<Mascotte, Prete>();
const chemin = new Map<Mascotte, Venue>();
const manquees = new Set<Mascotte>();
/** Celle qui est là, et sa présence, de 0 à 1. */
let la: Prete | null = null;
let presence = 1;
/** Le visage choisi : aucun (null), ou pas encore lu dans le navigateur (undefined). */
let choix: Mascotte | null | undefined;

let esprit: Esprit | null = null;
let etat: Etat | null = null;
let oubli: ReturnType<typeof setTimeout> | undefined;

let scene: NomScene | null = null;
/** Les arrivées déjà jouées : un écran revu ne rejoue pas la sienne. */
const vues = new Set<NomScene>();
let suite: Gestes | null = null;
/** Combien de fois elle a répondu sur cet écran, pour varier ses gestes. */
let rang = 0;
/** L'écran est arrivé pendant qu'on en attendait une autre : si elle ne vient pas, celle qui est là le joue. */
let due = false;
/** La pose de repos laissée par le dernier geste, sinon celle de l'écran. */
let reste: Pose | null = null;
let cache = false;
let champ: number | null = null;
let lu = -SILENCE;

let image = 0;
let regard = 0;
let dernier = 0;
/** La dernière image de l'écran, dessinée ou non. */
let battu = 0;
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
let calme = false;
/** Encore trop lent au moins fin, ou très lent d'emblée : une image par écran, comme avec moins de mouvement demandé. */
let lourd = false;

/** Elle est là parce qu'on l'a choisie : elle reste vivante. */
const choisie = () => scene === "clone" && !!la && la.fiche.nom === choix;
/** Au choix du clone, elle a son propre repos ; ailleurs, et Nilo qui attend le choix, celui de l'écran. */
const chezElle = () => scene === "clone" && !!la && (la.fiche !== NILO || choisie());
/** Celle qui doit être là : la dernière choisie, si elle est prête à vivre ; Nilo sinon ; aucune tant que le choix n'est pas lu. */
function voulue(): Fiche | null {
  if (choix === undefined) return scene && LUS.has(scene) ? null : NILO;
  return (choix && !manquees.has(choix) && FICHES[choix]) || NILO;
}
const moins = () => lourd || window.matchMedia(MOINS).matches;
const enScene = () => (scene && cadre ? sceneDe(scene, cadre.cote, la?.fiche.jeu) : null);

/** La toile à la taille de sa place dans le panneau ; si elle en change, elle est à repeindre. */
function mesurer() {
  if (!toile) return;
  const { noeud, panneau } = toile;
  const l = panneau.clientWidth;
  const h = panneau.clientHeight;
  if (!l || !h) return;
  const avant = cadre?.cote;
  cadre = cadrer(l, h, window.matchMedia(TELEPHONE).matches, scene === "presentation");
  const x = Math.max(0, Math.floor(cadre.cx - PLACE.gauche * cadre.haut));
  const y = Math.max(0, Math.floor(cadre.bas - PLACE.dessus * cadre.haut));
  boite = { x, y, l: Math.max(1, Math.min(l, Math.ceil(cadre.cx + PLACE.droite * cadre.haut)) - x), h: Math.max(1, h - y) };
  const densite = Math.min(window.devicePixelRatio || 1, 2, FINESSE / cadre.haut) * finesse;
  const L = Math.round(boite.l * densite);
  const H = Math.round(boite.h * densite);
  Object.assign(noeud.style, { left: `${boite.x}px`, top: `${boite.y}px`, width: `${boite.l}px`, height: `${boite.h}px` });
  if (noeud.width !== L || noeud.height !== H) {
    // Changer de taille efface la toile : sans carte graphique à cet instant, sa dernière image y revient.
    const garde = la && !la.moteur.ouvert() ? document.createElement("canvas") : null;
    if (garde) {
      garde.width = noeud.width;
      garde.height = noeud.height;
      garde.getContext("2d")?.drawImage(noeud, 0, 0);
    }
    noeud.width = L;
    noeud.height = H;
    if (garde?.width && garde.height) toile.ctx.drawImage(garde, 0, 0, L, H);
  }
  if (avant && avant !== cadre.cote && etat) reposer();
}

/** La présentation a son cadrage sur un téléphone : en y entrant, en la quittant, celle qui est là reparaît en fondu à sa
 * nouvelle place ; sa tête ne saute pas, ne gonfle pas. Le style est lu une fois effacée : sans cela, aucun fondu ne part.
 * Carte graphique reprise à cet instant : elle reste effacée le temps de la rouvrir, sa dernière image serait déformée ici. */
function recadrer() {
  mesurer();
  if (!toile || !etat || cadre?.cote !== "dessous") return;
  delete toile.noeud.dataset.la;
  void getComputedStyle(toile.noeud).opacity;
  peindre();
}

/** Où sont ses pieds, dans un panneau de hauteur `h` : le bord les coupe toutes à la même part de leur hauteur, sauf `coupe`. */
const sousElle = ({ taille, coupe = 1 }: Fiche, { bas }: { bas: number }, h: number) => h + (bas - h) * taille * coupe;

function peindre() {
  if (!toile || !cadre || !la || !etat) return;
  const { fiche, moteur, fixe } = la;
  const { cx, haut, cote } = cadre;
  const unite = (haut * fiche.taille) / fiche.hauteur;
  const bas = sousElle(fiche, cadre, boite.y + boite.h);
  const decale = pas * haut * fiche.taille + (1 - presence) * RELAIS.pas * haut * (cote === "droite" ? -1 : 1);
  const vue = { x: fiche.axe + (boite.x - cx - decale) / unite, y: fiche.pied + (boite.y - bas) / unite, l: boite.l / unite };
  toile.ctx.globalAlpha = presence;
  // La carte graphique reprise par le navigateur : sa dernière image reste, le temps de la rouvrir.
  if (!moteur.dessiner(toile.ctx, etat, toile.noeud.width, toile.noeud.height, { vue }) && !fixe) return void rouvrir(la);
  if (!("la" in toile.noeud.dataset)) toile.noeud.dataset.la = "";
}

/** Le relais : celle qui n'est plus voulue s'efface dès que l'autre est prête, et l'autre paraît. */
function relayer(dt: number) {
  const f = voulue();
  const p = f && pretes.get(f.nom);
  const part = !!p && p !== la;
  presence += ((part ? 0 : 1) - presence) * (1 - Math.exp(-dt / (part ? RELAIS.sortie : RELAIS.entree)));
  if (part && presence < RELAIS.seuil) changer(p);
  else if (!part && presence < 1 && presence > 0.996) {
    presence = 1;
    ranger();
  }
}

/** Un pas de temps : la scène finie, il se pose ; posé, les yeux ouverts, le temps ralentit jusqu'à l'arrêt. */
function avancer(dt: number) {
  if (!esprit || !cadre) return;
  const s = enScene();
  if (!s) return;
  if (suite && age >= suite.duree) reposer();
  const clos = cache || scene === "secret";
  const seule = presence === 1 && !choisie() && voulue() === la?.fiche;
  const pose = seule && !suite && age > POSE && !!etat && Math.abs(etat.ouvG - (clos ? 0 : 1)) < 0.08 && Math.abs(pas - (s.pas ?? 0)) < 0.001;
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
  // Le retard se mesure d'une image de l'écran à la suivante : celles qu'elle saute exprès, calme, n'en sont pas un.
  const retard = n - (battu || n);
  battu = n;
  // Une image compte selon son retard, 4 au plus : un retour sur l'onglet, un seul grand écart, ne change rien.
  lent = chemin.size ? 0 : retard > 42 ? lent + Math.min(4, Math.ceil(retard / 100)) : Math.max(0, lent - 0.25);
  if (lent > 12) {
    lent = 0;
    lourd = finesse < 0.5 || retard > 400;
    finesse = lourd ? 1 : finesse * 0.7;
    mesurer();
    if (lourd) return reposer();
  }
  const ecart = n - (dernier || n);
  // Vivante et calme : trente images par seconde suffisent.
  if (calme && ecart < 30 && dernier) return;
  dernier = n;
  const dt = Math.min(0.05, ecart / 1000);
  const avant = etat;
  relayer(dt);
  avancer(dt);
  calme = presence === 1 && !suite && !!avant && !!etat && Math.abs(etat.lacet - avant.lacet) + Math.abs(etat.tangage - avant.tangage) < 0.0006 * (ecart / 16) && avant.ouvG === etat.ouvG;
  peindre();
  if (allure === 0) arreter();
}
function arreter() {
  cancelAnimationFrame(image);
  image = 0;
}
function tourner() {
  calme = false;
  if (image || !toile || !esprit || la?.fixe || moins()) return;
  dernier = battu = 0;
  if (allure === 0) allure = 0.01;
  image = requestAnimationFrame(battre);
}

function lancer(jeu: Gestes["jeu"], corps?: Corps) {
  esprit?.jouer({ jeu: tenir(jeu), corps, avant: 0 });
  age = 0;
  tourner();
}
function jouer(g: Gestes) {
  suite = g;
  reste = g.repos ?? null;
  lancer(g.jeu, g.corps);
}
/** Sa pose de repos : celle de l'écran, ou la sienne ; tournée vers la carte si quelque chose y prend son regard. */
function repos(): Pose | null {
  if (!cadre || !la) return null;
  if (cache) return detourne(cadre.cote);
  const a = reste ?? (!chezElle() ? enScene()?.repos : champ === null ? la.fiche.repos : { ...vers(cadre.cote), ...la.fiche.repos });
  return a && champ !== null ? regarder(a, cadre.cote, champ) : (a ?? null);
}
function reposer(cligne = false) {
  const pose = repos();
  if (!pose) return;
  suite = null;
  if (la?.fixe || moins()) return figer();
  lancer([[0, cligne ? { ...pose, cligne: 1 } : pose]]);
}

/** Moins de mouvement : l'image de l'écran, posée d'un seul coup. */
function figer() {
  const s = enScene();
  if (!s || !cadre || !la) return;
  arreter();
  presence = 1;
  if (!la.fixe) {
    const vide = la.moteur.esprit({ eveil: false, hasard: () => 0.5 });
    for (let i = 0; i < 90; i++) vide.avance(1 / 60);
    const tenue = cache ? detourne(cadre.cote) : chezElle() ? la.fiche.repos : s.image ? null : s.repos;
    vide.jouer(tenue ? { jeu: tenir([[0, tenue]]), avant: 0 } : { jeu: tenir(s.jeu), corps: s.corps, avant: 0 });
    for (let a = 0; a < (tenue ? 1.5 : (s.image ?? 1.5)); a += 1 / 60) etat = vide.avance(1 / 60);
  }
  pas = s.pas ?? 0;
  peindre();
}

/** L'arrivée sur l'écran : sa scène la première fois, sa pose ensuite, ou si c'est elle qu'on a choisie. */
function arriver() {
  due = false;
  const s = enScene();
  if (!s || !scene) return;
  const vue = vues.has(scene);
  vues.add(scene);
  if (la?.fixe || moins()) return figer();
  if (vue || !s.duree || choisie()) return reposer();
  jouer(s);
}
/** Le petit geste de celle qu'on vient de choisir. */
function saluer() {
  if (!la) return;
  if (la.fixe || moins()) return figer();
  if (suite !== la.fiche.arrivee) jouer(la.fiche.arrivee);
}

/** L'autre prend la place, déjà posée : ce qu'on voit d'elle en premier est une pose, jamais un départ. */
function changer(p: Prete) {
  const releve = !!la;
  la = p;
  pretes.delete(p.fiche.nom);
  pretes.set(p.fiche.nom, p);
  suite = reste = null;
  due = false;
  age = elan = 0;
  champ = releve ? (viser() ?? null) : null;
  esprit = p.moteur.esprit({ eveil: false });
  const pose = choisie() ? p.fiche.depart : releve ? repos() : null;
  if (pose) esprit.jouer({ jeu: tenir([[0, pose]]), avant: 0 });
  for (let i = 0; i < 90; i++) etat = esprit.avance(1 / 60);
  pas = enScene()?.pas ?? 0;
  mesurer();
  if (choisie()) saluer();
  else if (releve && scene === "clone") reposer();
  else arriver();
  peindre();
  // La première venue trouve parfois un champ déjà sous la main : elle le regarde, ou s'en détourne.
  if (!releve) auFocus();
  if (presence === 1) ranger();
}
/** La mémoire de la carte graphique : au choix du clone, les dernières venues restent ouvertes ; ailleurs, elle seule. */
function ranger() {
  const garde = scene === "clone" ? OUVERTS : 1;
  for (const [n, p] of pretes) {
    if (pretes.size <= garde) return;
    if (p === la) continue;
    p.moteur.fermer();
    pretes.delete(n);
  }
}

/** Faire venir celle qui doit être là ; rappelée à chaque changement, elle ne suit que le dernier. */
function appeler() {
  const f = voulue();
  if (!f || !toile) return;
  // Des choix coup sur coup : huit ouvertures à la fois prendraient plus de 1 Go. Celles qu'on ne veut plus s'arrêtent où elles en sont.
  for (const [n, v] of chemin) {
    // Choisie de nouveau avant que son code arrive : rien n'est perdu, elle continue.
    if (n === f.nom && !v.moteur) v.laissee = false;
    if (n === f.nom || n === la?.fiche.nom || v.laissee) continue;
    v.laissee = true;
    v.moteur?.fermer();
  }
  const p = pretes.get(f.nom);
  // Gardée ouverte, elle a pu perdre sa carte graphique entre-temps : elle revient comme la première fois.
  if (!p || (p !== la && !p.fixe && !p.moteur.ouvert())) {
    pretes.delete(f.nom);
    return void amener(f);
  }
  // Une panne l'avait laissée en image fixe : elle y reste pendant qu'on réessaie.
  if (p.revoir) void amener(f);
  if (p === la && due) arriver();
  if (p !== la && (!la || la.fixe || moins())) changer(p);
  else if (p !== la || presence < 1) tourner();
  else ranger();
}
async function amener(f: Fiche) {
  // Deux à la fois au plus, celle qui s'arrête comprise : la fin de l'une rappelle celle qu'on veut. Un code attendu pour rien ne compte pas.
  if (chemin.has(f.nom) || [...chemin.values()].filter((v) => v.moteur || !v.laissee).length > 1) return;
  const ici: Venue = {};
  chemin.set(f.nom, ici);
  const deja = pretes.get(f.nom);
  if (deja) deja.revoir = false;
  let venue = false;
  try {
    const p = await charger(f, ici);
    if (p) pretes.set(f.nom, p);
    venue = true;
  } catch {
    // Une panne du réseau : Nilo la remplace jusqu'à l'écran ou au choix suivant ; sans lui, le dégradé reste seul.
    if (!pretes.has(f.nom)) manquees.add(f.nom);
  }
  chemin.delete(f.nom);
  if (!toile) return oublier();
  if (venue || f !== NILO) appeler();
}

/** Ce qu'une panne a empêché de venir se redemande à chaque écran et à chaque choix. */
function redemander() {
  manquees.clear();
  for (const p of pretes.values()) p.revoir = p.panne;
}

/** L'écran montré. */
export function entrer(nom: NomScene) {
  if (nom === scene) return;
  const autreCadre = (nom === "presentation") !== (scene === "presentation");
  scene = nom;
  if (autreCadre) recadrer();
  rang = 0;
  suite = reste = null;
  cache = false;
  champ = null;
  // Le choix pas encore lu : celle qui est déjà là joue l'écran.
  due = !!etat && !!la;
  if (due && (voulue() ?? la?.fiche) === la?.fiche) arriver();
  redemander();
  queueMicrotask(appeler);
}

/** Le visage choisi pour le clone ; `undefined` tant que le navigateur n'est pas lu. */
export function choisir(m: Mascotte | null | undefined) {
  if (m === choix) return;
  choix = m;
  redemander();
  if (scene === "clone" && etat && la) {
    due = false;
    if (choisie()) saluer();
    else reposer();
  }
  queueMicrotask(appeler);
}

/** Un geste en réponse à la personne ; sans effet quand aucune mascotte n'est à l'écran. */
export function reagir(geste: NomGeste): void {
  if (!toile || !esprit || !cadre || !la || la.fixe || moins()) return;
  if (geste === "lit") {
    const depuis = performance.now() - lu;
    lu = performance.now();
    if (depuis < SILENCE) return;
  }
  // La construction avance pendant qu'elle dirige déjà : ce geste-là se finit.
  if (geste === "etape" && suite) return;
  const g = gesteDe(geste, cadre.cote, la.fiche.jeu, rang);
  if (!g) return;
  rang++;
  jouer(g);
}

/** Ce que la personne a sous la main, dans la page. */
function sousLaMain(): HTMLElement | null {
  const actif = document.activeElement;
  return actif instanceof HTMLElement && toile?.panneau.parentElement?.contains(actif) ? actif : null;
}
/** La hauteur du champ actif, vue de ses yeux ; rien si aucun champ n'a la main, ou si c'est son propre portrait. */
function viser(): number | undefined {
  const actif = sousLaMain();
  if (!toile || !cadre || !la || !actif?.matches("input, textarea, select, button, a")) return;
  if (choisie() && actif.dataset.mascotte === choix) return;
  const { fiche } = la;
  const r = actif.getBoundingClientRect();
  const panneau = toile.panneau.getBoundingClientRect();
  const haut = cadre.haut * fiche.taille;
  const yeux = panneau.top + sousElle(fiche, cadre, panneau.height) - (fiche.yeux / fiche.hauteur) * haut;
  return Math.max(-1, Math.min(1, (r.top + r.height / 2 - yeux) / (0.42 * haut)));
}
/** Elle suit ce que la personne fait : un regard vers le champ actif ; devant un mot de passe, elle se détourne. */
function suivre() {
  regard = 0;
  if (!toile || !cadre || !etat) return;
  const actif = sousLaMain();
  // L'œil du champ (afficher le mot de passe) compte comme le champ.
  const secret = !!actif && (actif.matches(SECRET) || !!actif.parentElement?.querySelector(`:scope > ${SECRET}`));
  if (secret !== cache) {
    cache = secret;
    return reposer();
  }
  if (cache) return;
  const h = viser();
  if (h === undefined) {
    // Son portrait a la main : elle quitte la carte des yeux.
    if (champ === null || !choisie() || actif?.dataset.mascotte !== choix) return;
    champ = null;
    if (!suite && !la?.fixe && !moins()) reposer();
    return;
  }
  const loin = champ === null ? 1 : Math.abs(h - champ);
  if (loin < 0.08) return;
  champ = h;
  if (!suite && cadre.cote === "droite" && !la?.fixe && !moins()) reposer(loin > 0.5);
}
function auFocus() {
  regard ||= requestAnimationFrame(suivre);
}

/** On la touche : l'antenne recule, l'œil se ferme, la queue s'enroule, le corps hoche la tête. */
function auDoigt(e: PointerEvent) {
  if (!toile || !cadre || !esprit || !la || la.fixe || moins()) return;
  const { fiche } = la;
  const r = toile.noeud.getBoundingClientRect();
  const unite = (cadre.haut * fiche.taille) / fiche.hauteur;
  const x = (e.clientX - r.left + boite.x - cadre.cx) / unite - pas * fiche.hauteur;
  const y = fiche.pied + (e.clientY - r.top + boite.y - sousElle(fiche, cadre, boite.y + boite.h)) / unite;
  const ou = fiche.touche(Math.abs(x), y);
  if (!ou) return;
  if (ou === "corps") esprit.toucher();
  else esprit.toucher(ou, x < 0 ? -1 : 1);
  if (!suite) age = 0;
  tourner();
}

/** En une seule image, quand le navigateur ne peut pas la dessiner. */
async function remplacer(p: Prete) {
  p.fixe = true;
  if (p === la) {
    arreter();
    presence = 1;
  }
  const i = new Image();
  i.src = p.fiche.secours;
  await i.decode();
  p.moteur.secours = i;
}

/** Ouvrir son moteur ; rend faux quand elle restera en image fixe : pour de bon, ou le temps d'une panne (`p.panne`). */
async function ouvrir(p: Prete, ici: Venue): Promise<boolean> {
  p.panne = false;
  // Le réseau ou la carte graphique peut manquer un instant : un second essai suffit souvent.
  for (let i = 0; i < 2 && !ici.laissee; i++) {
    try {
      await p.moteur.charger(p.fiche.atlas);
      return await p.moteur.preparer();
    } catch {
      p.panne = true;
    }
  }
  return false;
}
/** Celle qui est là a perdu sa carte graphique : une autre, ou l'image fixe s'il n'y en a plus. */
async function rouvrir(p: Prete) {
  const { nom } = p.fiche;
  if (chemin.has(nom)) return;
  const ici: Venue = { moteur: p.moteur };
  chemin.set(nom, ici);
  try {
    if (!(await ouvrir(p, ici)) && !ici.laissee && pretes.get(nom) === p) await remplacer(p);
  } catch {
    // L'image fixe ne vient pas non plus : la dernière dessinée reste.
  }
  chemin.delete(nom);
  if (!toile) return oublier();
  // Écartée pendant ce temps : plus personne ne la refermerait.
  if (pretes.get(nom) !== p) p.moteur.fermer();
  peindre();
  tourner();
  // Un choix a pu attendre sa place, ou elle-même.
  appeler();
}
async function charger(fiche: Fiche, ici: Venue): Promise<Prete | null> {
  const moteur = await fiche.moteur();
  if (ici.laissee) return null;
  ici.moteur = moteur;
  const p: Prete = { fiche, moteur, fixe: false };
  const vive = await ouvrir(p, ici);
  if (ici.laissee) return null;
  if (!vive) await remplacer(p);
  return p;
}

function oublier() {
  // Encore en chemin : la fin du chargement s'en occupe.
  if (chemin.size) return;
  for (const p of pretes.values()) p.moteur.fermer();
  pretes.clear();
  la = esprit = etat = scene = suite = reste = champ = null;
  choix = undefined;
  presence = 1;
  cache = false;
}

/** Poser la mascotte sur sa toile, dans le panneau de la coquille ; rend de quoi l'ôter. */
export function poser(noeud: HTMLCanvasElement): () => void {
  const ctx = noeud.getContext("2d");
  const panneau = noeud.parentElement;
  if (!ctx || !panneau) return () => {};
  clearTimeout(oubli);
  const ce: Toile = { noeud, ctx, panneau };
  toile = ce;
  // Déjà en scène à la page d'avant : il y est encore à celle-ci, sans se fondre (posé avant toute mesure, qui lirait le style).
  if (etat) noeud.dataset.la = "";
  mesurer();
  peindre();
  if (etat) {
    tourner();
    auFocus();
  }
  // Après les effets de ce rendu : l'écran et le visage choisi sont connus.
  redemander();
  queueMicrotask(appeler);
  const mouvement = window.matchMedia(MOINS);
  const changer = () => {
    if (!etat) return;
    reposer();
    // Un relais en cours ne se joue plus : celle qu'on attend prend la place d'un coup.
    appeler();
  };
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
