import type { Mascotte } from "@/lib/clone-premiers-pas";
import type { VIVANTES } from "./mascottes";
import type { Esprit, Etat, Humeur, Visage } from "./moteur";

// Les visages animés du logiciel : qui vit, et quand on dessine. Un seul état pour toute la page, sans React ; un composant pose
// une image (visage.tsx) et la retire. Un seul visage vit à la fois, les autres attendent. L'image fixe reste dans la page : le
// dessin la remplace une fois prêt, et elle reprend dès qu'il n'est plus possible. Le moteur et les images ne se chargent qu'au
// premier visage qui peut vivre, et rien n'est demandé au navigateur quand rien ne bouge.

/** Où est le visage ; `fiche-tete` : le petit, à côté du nom, en haut d'une fiche. */
export type Place = "barre" | "milieu" | "entete" | "bulle" | "fiche" | "fiche-tete";
/** Les yeux fermés (en pause), ou levés (il écrit). */
export type HumeurPosee = Exclude<Humeur, "neutre">;

type Moteur = typeof Visage;

/** Un visage posé par un écran. Les instants se lisent sur performance.now() ; 0 : rien en cours. */
type Pose = {
  readonly img: HTMLImageElement;
  readonly nom: Mascotte;
  readonly place: Place;
  humeur: Humeur;
  /** On vient de le voir les yeux ouverts : s'il dort, il les ferme, au lieu d'arriver endormi. */
  eveille: boolean;
  /** Combien de fois l'écran l'a posé : le retrait d'une pose ne défait pas la suivante. */
  fois: number;
  /** Retiré, son image encore à l'écran : il finit de revenir au repos. */
  retire: boolean;
  /** La largeur de l'image, en points de la page ; 0 : cachée. */
  largeur: number;
  /** À l'écran, au moins en partie. */
  vu: boolean;
  survole: boolean;
  /** Il vit d'office jusque-là : il écrit, il vient de répondre, il lit. */
  tenu: number;
  /** Il regarde un point jusque-là. */
  regarde: number;
  /** Il lit ce qu'on écrit jusque-là : le pointeur ne l'en détourne pas. */
  lit: number;
  /** À redessiner, même sans mouvement. */
  sale: boolean;
  esprit: Esprit | null;
  dessin: Dessin | null;
  readonly fin: AbortController;
};

/** Le canevas posé par-dessus l'image : son cadre en points de la page, son côté en points d'écran. */
type Dessin = { readonly toile: HTMLCanvasElement; readonly ctx: CanvasRenderingContext2D; cadre: number; cote: number };

/** Ce que la régie surveille dans la page, tant qu'un visage y est. */
type Page = {
  readonly taille: ResizeObserver;
  readonly vue: IntersectionObserver;
  readonly marques: MutationObserver;
  readonly reduit: MediaQueryList;
  readonly fin: AbortController;
};

/** Sous cette largeur, l'image fixe reste seule. */
const LARGEUR_MIN = 30;
/** Les places où un visage vit de lui-même : la fiche passe avant le milieu de l'écran. */
const VIT_SEUL: { readonly [P in Place]?: number } = { fiche: 2, milieu: 1 };
/** Le bonjour vient tant de millisecondes après la pose, et plus du tout passé BONJOUR_FIN. */
const BONJOUR: { readonly [P in Place]?: number } = { milieu: 500, fiche: 420 };
const BONJOUR_FIN = 8000;
/** Personne n'a bougé depuis tout ce temps : les visages bougent deux fois moins souvent. */
const ABSENCE = 25_000;
/** Plus aucun visage dans la page : la carte graphique est rendue après ce délai. */
const FERMETURE = 4000;
const THEME = "data-theme-clone";

const poses = new Map<HTMLImageElement, Pose>();
let page: Page | null = null;
let fermeture: ReturnType<typeof setTimeout> | undefined;
let theme: string | null = null;
/** Les points d'écran par point de la page. */
let densite = 0;

let moteur: Moteur | null = null;
let vivantes: typeof VIVANTES | null = null;
let chargement: Promise<void> | null = null;
/** Le chargement a échoué : le prochain visage posé retente. */
let panne = false;
/** Les mascottes dont l'image ou le programme a échoué : leur prochain visage retente, sauf sans carte graphique. */
const ratees = new Set<Mascotte>();

/** L'image demandée au navigateur ; 0 : aucune. */
let demandee = 0;
let alarme: ReturnType<typeof setTimeout> | undefined;
let endormie = false;
/** L'instant de la dernière image, et celui du dernier geste. */
let derniere = 0;
let activite = 0;
/** Quand personne ne vit : l'instant du prochain clignement, et à qui le tour. */
let prochain = 0;
let tour = 0;

/** Le bonjour attendu, celui du dernier visage arrivé. */
let bonjour: { v: Pose; des: number; fin: number } | null = null;
/** Les bonjours déjà dits, par place et par mascotte : une seule fois tant que la page n'est pas rechargée. */
const salues = new Set<string>();
/** La bulle qui écrivait, retirée à l'instant. */
let ecrivait: Pose | null = null;
/** Les images déjà posées : une réponse arrive toujours dans une bulle neuve. */
const connues = new WeakSet<HTMLImageElement>();
/** De quoi mesurer un texte. */
let regle: CanvasRenderingContext2D | null = null;

// ---------- poser et retirer ----------

/**
 * Cette image vit, jusqu'à l'appel de la fonction rendue. Reposée dans l'instant de son retrait (un effet React dont l'humeur
 * change), elle continue son mouvement ; sous un autre nom, l'ancien dessin part tout de suite.
 */
export function poser(img: HTMLImageElement, { nom, place, humeur, eveille = false }: { nom: Mascotte; place: Place; humeur?: HumeurPosee; eveille?: boolean }): () => void {
  page ??= ouvrirPage();
  panne = false;
  const neuve = !connues.has(img);
  connues.add(img);
  if (ratees.delete(nom)) confier(nom);
  const avant = poses.get(img);
  if (avant && (avant.nom !== nom || avant.place !== place)) oter(avant);
  const v = poses.get(img) ?? ajouter(img, nom, place, page);
  v.eveille = eveille;
  // La bulle qui écrivait s'en va dans le même rendu, et celle-ci arrive : c'est sa réponse. Un envoi refusé, lui, rend sa place à
  // la bulle d'avant.
  const relais = place === "bulle" && !humeur && ecrivait?.nom === nom && (ecrivait === v || (neuve && !ecrivait.img.isConnected)) ? ecrivait : null;
  const voulue = humeur ?? "neutre";
  if (v.retire || v.humeur !== voulue) {
    v.retire = false;
    v.humeur = voulue;
    v.tenu = voulue === "pense" ? Infinity : 0;
    signaler();
    accorder(v);
  }
  if (relais) repondre(v, relais);
  const fois = ++v.fois;
  return () => retirer(v, fois);
}

function ajouter(img: HTMLImageElement, nom: Mascotte, place: Place, { taille, vue }: Page): Pose {
  clearTimeout(fermeture);
  const v: Pose = {
    img, nom, place, humeur: "neutre", eveille: false, fois: 0, retire: false, largeur: 0, vu: false, survole: false,
    tenu: 0, regarde: 0, lit: 0, sale: true, esprit: null, dessin: null, fin: new AbortController(),
  };
  poses.set(img, v);
  brancher(v);
  taille.observe(img);
  vue.observe(img);
  const attente = BONJOUR[place];
  const n = performance.now();
  if (attente && !salues.has(`${place} ${nom}`)) bonjour = { v, des: n + attente, fin: n + BONJOUR_FIN };
  return v;
}

/** La réponse : elle reprend le mouvement de la bulle qui écrivait là où il en est, regarde ce qu'elle dit et vit un moment. */
function repondre(v: Pose, relais: Pose) {
  ecrivait = null;
  if (relais !== v) [v.esprit, relais.esprit] = [relais.esprit, null];
  signaler();
  v.tenu = performance.now() + 2300;
  if (moteur) espritDe(moteur, v).jouer("repond");
}

function retirer(v: Pose, fois: number) {
  if (v.place === "bulle" && v.humeur === "pense") ecrivait = v;
  // React retire avant que l'image ne quitte la page, et pose la suite dans le même rendu : on tranche une fois celui-ci fini.
  queueMicrotask(() => {
    if (ecrivait === v) ecrivait = null;
    if (v.fois === fois && poses.get(v.img) === v) quitter(v);
  });
}

/** Retiré pour de bon : ôté tout de suite, sauf si son image est encore à l'écran, où il finit de revenir au repos. */
function quitter(v: Pose) {
  if (!v.dessin || !v.vu || !v.img.offsetWidth) return oter(v);
  v.retire = true;
  v.survole = false;
  v.tenu = v.lit = 0;
  oublier(v);
  reprendre();
}

/** Plus rien de lui dans la page : l'image fixe, seule. */
function oter(v: Pose) {
  effacer(v);
  v.fin.abort();
  page?.taille.unobserve(v.img);
  page?.vue.unobserve(v.img);
  poses.delete(v.img);
  if (bonjour?.v === v) bonjour = null;
  if (poses.size) return;
  arreter();
  fermeture = setTimeout(fermerPage, FERMETURE);
}

// ---------- qui vit ----------

/** Sa mascotte ne peut pas être dessinée : pas de carte graphique, ou une image que le réseau n'a pas rendue. */
function ratee(nom: Mascotte): boolean {
  if (!moteur?.echec(nom)) return false;
  ratees.add(nom);
  return true;
}

/** Il peut être dessiné : à l'écran, assez grand, dans un onglet visible, le mouvement permis. */
const present = (v: Pose) => v.vu && v.largeur >= LARGEUR_MIN && !document.hidden && !page?.reduit.matches && !ratee(v.nom);

/** Une fenêtre est ouverte par-dessus : le reste de la page est inerte. L'image porte elle-même aria-hidden : on regarde autour. */
const couvert = (v: Pose) => !!v.img.parentElement?.closest('[inert],[aria-hidden="true"]');

/** Celui qui vit : celui qui lit, puis le survolé, puis celui qui écrit ou répond, puis la fiche, puis le milieu de l'écran. */
function choisir(n: number): Pose | null {
  let elu: Pose | null = null;
  let rang = 0;
  for (const v of poses.values()) {
    const sien = v.lit > n ? 6 : v.survole ? 5 : v.tenu > n ? 4 : (VIT_SEUL[v.place] ?? 0);
    if (sien <= rang || v.retire || v.humeur === "dort" || !present(v) || couvert(v)) continue;
    elu = v;
    rang = sien;
  }
  return elu;
}

/** Son esprit, créé au premier besoin : un petit visage regarde un peu plus loin, pour que son regard se lise. */
function espritDe(m: Moteur, v: Pose): Esprit {
  if (!v.esprit) {
    v.esprit = m.esprit({ portee: v.largeur < 60 ? 1.2 : 1, clin: m.mesures(v.nom)?.clin });
    // Endormi dès sa création, il a les yeux fermés ; un instant plus tard, il les ferme.
    if (v.eveille) v.esprit.saute(0.001);
  }
  accorder(v);
  return v.esprit;
}

/** L'esprit prend l'humeur du moment : retiré, ou sous une fenêtre ouverte, celui qui écrivait revient au repos. */
function accorder(v: Pose) {
  if (v.esprit) v.esprit.humeur = v.retire || (v.humeur === "pense" && couvert(v)) ? "neutre" : v.humeur;
}

function oublier(v: Pose) {
  v.regarde = 0;
  v.esprit?.oublier();
}

// ---------- quand on dessine ----------

/** Une fois pour toute la page ; un échec laisse les images fixes, et le prochain visage posé retente. */
function charger() {
  if (panne) return;
  chargement ??= Promise.all([import("./moteur"), import("./mascottes")]).then(
    ([m, l]) => {
      moteur = m.Visage;
      vivantes = l.VIVANTES;
      for (const nom of Object.keys(vivantes)) confier(nom as Mascotte);
      reprendre();
    },
    () => {
      chargement = null;
      panne = true;
    },
  );
}

/** Une mascotte donnée au moteur, qui ne charge son image qu'au premier dessin. */
function confier(nom: Mascotte) {
  if (moteur && vivantes) moteur.ajouter(nom, vivantes[nom].mesures, vivantes[nom].image);
}

/** Dans combien de secondes vient cet instant ; passé, il ne vient plus. */
const dans = (instant: number, n: number) => (instant >= n ? (instant - n) / 1000 : Infinity);

/** Une image : chacun avance d'un pas, et ceux qui bougent sont redessinés. */
function avancer(n: number) {
  demandee = 0;
  // Un écran à 120 images par seconde n'en demande pas deux fois plus.
  if (n - derniere < 11) return demander();
  const secondes = Math.min(0.05, (n - derniere) / 1000);
  derniere = n;
  for (const v of [...poses.values()]) if (v.dessin && ratee(v.nom)) fixer(v);
  // Sous une fenêtre ouverte, aucun visage de plus ne se dessine, sauf ceux qui s'endorment : la pause se demande dans les Réglages.
  const suivis = [...poses.values()].filter((v) => present(v) && (v.dessin || v.humeur === "dort" || !couvert(v)));
  if (!moteur) {
    if (suivis.length) charger();
    return endormir();
  }
  const m = moteur;
  const lent = n - activite > ABSENCE;
  const elu = choisir(n);
  // Une mascotte se prépare à la fois, celle du visage qui vit d'abord. On repasse la voir : rien ne tourne en l'attendant.
  let reveil = (elu ? [elu, ...suivis] : suivis).some((v) => !m.prete(v.nom)) ? 0.06 : Infinity;
  reveil = Math.min(reveil, saluer(m, n));
  let bouge = false;
  for (const v of suivis) {
    // Pas encore prête, ou perdue avec la carte graphique : elle sera redessinée.
    if (!m.prete(v.nom, false)) {
      v.sale = true;
      continue;
    }
    const esprit = espritDe(m, v);
    if (v.regarde && (n > v.regarde || (elu && v !== elu))) oublier(v);
    const etat = esprit.avance(secondes, v === elu, lent);
    if (v.sale || !esprit.calme) dessiner(m, v, etat);
    v.sale = !esprit.calme;
    if (!esprit.calme) bouge = true;
    else if (v.retire) oter(v);
    else reveil = Math.min(reveil, esprit.reveil, dans(v.regarde, n), dans(v.tenu, n));
  }
  if (!elu && !bouge) {
    const calmes = suivis.filter((v) => v.dessin && !v.retire && v.humeur !== "dort" && v.place !== "fiche-tete" && !couvert(v));
    const attente = clignerAuTour(calmes, n, lent);
    if (attente) reveil = Math.min(reveil, attente);
    else bouge = true;
  }
  if (bouge) demander();
  else endormir(reveil);
}

/** Personne ne vit : un visage au repos cligne ou jette un regard, chacun son tour. Rend l'attente en secondes, 0 s'il vient de bouger. */
function clignerAuTour(calmes: Pose[], n: number, lent: boolean): number {
  if (!calmes.length) return Infinity;
  prochain ||= n + 2500 + Math.random() * 3500;
  if (n < prochain) return dans(prochain, n);
  prochain = n + (5000 + Math.random() * 5000) * (lent ? 2 : 1);
  const { esprit } = calmes[tour++ % calmes.length];
  if (Math.random() < 0.7) esprit?.clignoter();
  else esprit?.regardVers(Math.random() < 0.5 ? -0.8 : 0.8, -0.1 + Math.random() * 0.4, 0.8 + Math.random() * 0.5);
  return 0;
}

/** Le bonjour attendu, une fois sa mascotte prête. Rend dans combien de secondes il est prévu. */
function saluer(m: Moteur, n: number): number {
  if (!bonjour) return Infinity;
  const { v, des, fin } = bonjour;
  if (n < des) return dans(des, n);
  if (n > fin || v.retire || v.humeur === "dort") bonjour = null;
  else if (present(v) && !couvert(v) && m.prete(v.nom, false)) {
    bonjour = null;
    salues.add(`${v.place} ${v.nom}`);
    activite = n;
    espritDe(m, v).jouer("bonjour");
  }
  return Infinity;
}

/** Le visage à cet instant, par-dessus son image. Le canevas la déborde, pour que ce qui se dresse sur la tête ait la place de bouger. */
function dessiner(m: Moteur, v: Pose, etat: Etat) {
  const dessin = v.dessin ?? nouveauDessin();
  if (!dessin) return;
  const { toile, ctx } = dessin;
  // L'image et son débord en points d'écran entiers : sinon, à 125 %, le navigateur retaille le dessin et le floute.
  const points = Math.min(window.devicePixelRatio || 1, 3);
  const image = Math.round(v.largeur * points);
  const debord = Math.round(m.bord(v.largeur) * points);
  const cote = image + 2 * debord;
  const cadre = cote / points;
  if (dessin.cadre !== cadre || dessin.cote !== cote) {
    dessin.cadre = cadre;
    dessin.cote = cote;
    toile.width = toile.height = cote;
    toile.style.cssText = `position:absolute;left:${-debord / points}px;top:${-debord / points}px;width:${cadre}px;height:${cadre}px;max-width:none;pointer-events:none`;
  }
  if (!m.dessiner(ctx, v.nom, etat, cote, debord / image)) return effacer(v);
  if (v.dessin) return;
  v.dessin = dessin;
  v.img.style.visibility = "hidden";
  v.img.parentElement?.append(toile);
}

function nouveauDessin(): Dessin | null {
  const toile = document.createElement("canvas");
  toile.setAttribute("aria-hidden", "true");
  const ctx = toile.getContext("2d");
  return ctx && { toile, ctx, cadre: 0, cote: 0 };
}

/** Le dessin s'en va avec sa mémoire, l'image fixe reprend. */
function effacer(v: Pose) {
  if (!v.dessin) return;
  const { toile } = v.dessin;
  v.dessin = null;
  v.img.style.visibility = "";
  toile.remove();
  toile.width = toile.height = 0;
}

/** Il ne peut plus être dessiné : l'image fixe, et l'oubli s'il était déjà retiré. */
const fixer = (v: Pose) => (v.retire ? oter(v) : effacer(v));

function demander() {
  demandee = requestAnimationFrame(avancer);
}

/** Plus rien ne bouge : on repasse dans ce délai, ou au prochain geste. */
function endormir(secondes = Infinity) {
  endormie = true;
  if (secondes < 1e6) alarme = setTimeout(reprendre, secondes * 1000 + 4);
}

/** Repartir. Le temps passé sans dessiner compte ; les ressorts, eux, n'ont pas bougé. */
function reprendre() {
  clearTimeout(alarme);
  if (demandee || !poses.size || document.hidden) return;
  const n = performance.now();
  if (endormie || !derniere) {
    if (derniere) for (const v of poses.values()) v.esprit?.saute((n - derniere) / 1000);
    derniere = n - 16;
    endormie = false;
  }
  demander();
}

function arreter() {
  cancelAnimationFrame(demandee);
  clearTimeout(alarme);
  demandee = 0;
  endormie = true;
}

/** Quelqu'un est là, ou quelque chose arrive à un visage. */
function signaler() {
  activite = performance.now();
  reprendre();
}

// ---------- ce qui se passe dans la page ----------

function ouvrirPage(): Page {
  const racine = document.documentElement;
  const fin = new AbortController();
  const { signal } = fin;
  window.addEventListener("pointermove", suivre, { passive: true, signal });
  window.addEventListener("pointerdown", suivre, { passive: true, signal });
  window.addEventListener("resize", redimensionner, { signal });
  racine.addEventListener("pointerleave", partir, { signal });
  document.addEventListener("input", lire, { signal });
  document.addEventListener("visibilitychange", changerDOnglet, { signal });
  const reduit = window.matchMedia("(prefers-reduced-motion: reduce)");
  reduit.addEventListener("change", refaire, { signal });
  const taille = new ResizeObserver((entrees) => {
    for (const { target, contentRect } of entrees) mesurer(poses.get(target as HTMLImageElement), Math.round(contentRect.width));
    reprendre();
  });
  const vue = new IntersectionObserver((entrees) => {
    for (const { target, isIntersecting } of entrees) voir(poses.get(target as HTMLImageElement), isIntersecting);
    reprendre();
  });
  const marques = new MutationObserver(relireLaPage);
  marques.observe(racine, { subtree: true, attributes: true, attributeFilter: [THEME, "inert", "aria-hidden"] });
  theme = racine.getAttribute(THEME);
  densite = window.devicePixelRatio;
  activite = performance.now();
  return { taille, vue, marques, reduit, fin };
}

function fermerPage() {
  page?.fin.abort();
  page?.taille.disconnect();
  page?.vue.disconnect();
  page?.marques.disconnect();
  page = null;
  moteur?.fermer();
}

/** Sa taille a changé. Sa mascotte déjà prête, il est dessiné avant que la page ne s'affiche : jamais l'image fixe entre deux dessins. */
function mesurer(v: Pose | undefined, largeur: number) {
  if (!v) return;
  v.largeur = largeur;
  v.sale = true;
  if (largeur < LARGEUR_MIN) return fixer(v);
  if (page?.reduit.matches || (!v.dessin && couvert(v)) || !moteur?.prete(v.nom, false)) return;
  dessiner(moteur, v, espritDe(moteur, v).avance(0, false));
}

/** Il entre à l'écran, ou il en sort. */
function voir(v: Pose | undefined, vu: boolean) {
  if (!v) return;
  v.vu = vu;
  v.sale = true;
  if (!vu && v.retire) oter(v);
}

/** Seuls un zoom ou un autre écran font tout redessiner : la taille de chaque visage est suivie à part. */
function redimensionner() {
  if (window.devicePixelRatio === densite) return;
  densite = window.devicePixelRatio;
  refaire();
}

/** La densité de l'écran, ou le réglage du mouvement, a changé. */
function refaire() {
  for (const v of [...poses.values()]) {
    v.sale = true;
    if (page?.reduit.matches) fixer(v);
  }
  reprendre();
}

/** Au retour sur l'onglet, chaque dessin est refait une fois (iOS peut vider les canevas en arrière-plan), et celui qui vit cligne. */
function changerDOnglet() {
  if (document.hidden) return arreter();
  for (const v of poses.values()) v.sale = true;
  reprendre();
  choisir(performance.now())?.esprit?.clignoter();
}

/** Une fenêtre s'est ouverte ou fermée par-dessus, ou le thème a changé : le clair éblouit celui qui vit, le sombre lui ouvre grand les yeux. */
function relireLaPage() {
  const avant = theme;
  theme = document.documentElement.getAttribute(THEME);
  reprendre();
  if (theme === avant || (theme !== "clair" && theme !== "sombre")) return;
  const esprit = choisir(performance.now())?.esprit;
  if (!esprit) return;
  signaler();
  esprit.jouer(theme === "sombre" ? "nuit" : "eblouit");
  if (theme === "clair") esprit.clignoter();
}

/** Regarder un point de l'écran, tant de millisecondes. `loin` : à combien de largeurs du visage l'attention tombe de moitié ; 0 : jamais. */
function viser(v: Pose, x: number, y: number, duree: number, loin = 0) {
  if (!v.esprit) return;
  const r = v.img.getBoundingClientRect();
  // Plus le visage est petit, plus le point compte vite.
  const portee = Math.max(70, r.width * 2.6);
  const dx = x - r.left - r.width / 2;
  const dy = y - r.top - r.height * 0.52;
  signaler();
  v.esprit.regarder(dx / portee, dy / (portee * 0.85), loin ? 1 / (1 + (dx * dx + dy * dy) / (loin * r.width) ** 2) : 1);
  v.regarde = performance.now() + duree;
}

/** Celui qui vit suit le pointeur, sauf s'il lit, écrit ou vient de répondre. */
function suivre(e: PointerEvent) {
  const n = performance.now();
  activite = n;
  const v = choisir(n);
  if (!v || v.lit > n || (v.tenu > n && !v.survole)) return;
  viser(v, e.clientX, e.clientY, e.pointerType === "touch" ? 1300 : 2400, VIT_SEUL[v.place] && e.type === "pointermove" ? 3.5 : 0);
}

/** La souris quitte la page : les regards se détournent bientôt. Un doigt la quitte dès qu'il se lève : le regard reste le temps prévu. */
function partir(e: PointerEvent) {
  if (e.pointerType === "touch") return;
  for (const v of poses.values()) detourner(v, 350);
  reprendre();
}

function detourner(v: Pose, delai: number) {
  if (v.regarde) v.regarde = Math.min(v.regarde, performance.now() + delai);
}

/** Dans la barre et l'en-tête, survoler le lien ou le bouton le fait vivre ; là où il vit de lui-même, on le touche. */
function brancher(v: Pose) {
  const { signal } = v.fin;
  const zone = v.place === "barre" || v.place === "entete" ? v.img.closest<HTMLElement>("a,button") : null;
  zone?.addEventListener(
    "pointerenter",
    (e) => {
      if (e.pointerType !== "mouse") return;
      v.survole = true;
      viser(v, e.clientX, e.clientY, 2400);
    },
    { signal },
  );
  zone?.addEventListener(
    "pointerleave",
    () => {
      v.survole = false;
      detourner(v, 300);
      reprendre();
    },
    { signal },
  );
  if (VIT_SEUL[v.place]) v.img.parentElement?.addEventListener("pointerdown", (e) => toucher(v, e), { signal });
}

/** On le touche : ce qui se dresse sur sa tête, un œil, ou ailleurs. */
function toucher(v: Pose, e: PointerEvent) {
  const mesures = moteur?.mesures(v.nom);
  if (e.button || !mesures || !v.esprit || !v.dessin) return;
  const { carre, centres, touche } = mesures;
  const r = v.img.getBoundingClientRect();
  const x = carre[0] + ((e.clientX - r.left) / r.width) * carre[2];
  const y = carre[1] + ((e.clientY - r.top) / r.height) * carre[2];
  const cote = x < touche.axe ? -1 : 1;
  const oeil = centres[cote < 0 ? "G" : "D"];
  signaler();
  if (y < touche.haut) v.esprit.toucher("tige", cote);
  else if (Math.hypot(x - oeil[0], y - oeil[1]) < touche.oeil) v.esprit.toucher("oeil", cote);
  else v.esprit.toucher();
}

/** On écrit : celui qui vit regarde le curseur ; à défaut, ou s'il n'est que survolé dans la barre, celui de la conversation. */
function lire(e: Event) {
  const champ = e.target as HTMLTextAreaElement;
  if (champ.tagName !== "TEXTAREA") return;
  const n = performance.now();
  let v = choisir(n);
  if (!v || (v.survole && !VIT_SEUL[v.place])) v = [...poses.values()].filter((b) => (b.place === "bulle" || b.place === "milieu") && !b.retire).pop() ?? v;
  if (!v?.esprit || v.humeur !== "neutre" || !present(v) || couvert(v)) return;
  v.lit = n + 1600;
  if (!VIT_SEUL[v.place]) v.tenu = Math.max(v.tenu, n + 1700);
  viser(v, ...curseur(champ), 1600);
}

/** Où est le curseur à l'écran : au bout de ce qui le précède sur sa ligne, au milieu de la hauteur du champ. */
function curseur(champ: HTMLTextAreaElement): [number, number] {
  const r = champ.getBoundingClientRect();
  const style = getComputedStyle(champ);
  const marge = parseFloat(style.paddingLeft) || 0;
  const avant = champ.value.slice(0, champ.selectionEnd);
  regle ??= document.createElement("canvas").getContext("2d");
  if (!regle) return [r.left + marge, r.top + r.height / 2];
  regle.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  const long = regle.measureText(avant.slice(avant.lastIndexOf("\n") + 1)).width;
  return [r.left + marge + (long % Math.max(40, r.width - 2 * marge)), r.top + r.height / 2];
}
