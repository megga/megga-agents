import { MASCOTTES, type Mascotte } from "@/lib/clone-premiers-pas";
import { type Boite, charger, type Image, ouvrir, type Partie, peindre, rendre, saitLire, type Sequence, vider } from "./sequences";

// La vie de la grille « Choisissez votre clone » : à l'ouverture, une vague y passe une fois ; ensuite une seule fait son geste à
// la fois, chacune son tour, et les autres respirent et clignent. Celle qu'on choisit vit en grand à côté : sa vignette se pose.
// La grille se tait quand la personne choisit ou écrit. Aucune ne suit le pointeur, et le survol n'y change rien.
// Un geste est un chemin d'images, parti du repos : le retour le reprend à l'envers, depuis l'image et l'allure du moment. On peut
// donc l'arrêter n'importe quand sans qu'il saute. Sans WebCodecs, avec moins de mouvement demandé, ou tant que les séquences ne
// sont pas là, l'image fixe reste : c'est la première image de la séquence.

const MOINS = "(prefers-reduced-motion: reduce)";
/** La vague : le départ de chacune, dans l'ordre de lecture (en secondes) ; plus vive que le geste entier, elle s'arrête au pic. */
export const VAGUE = { departs: [0, 0.16, 0.3, 0.54, 0.73, 0.84, 1.1, 1.27], allure: 1.25, retour: 0.5 };
/** Venue plus tard que ce temps après l'écran (ms), la vague ne passe pas : la personne lit déjà. */
const TARD = 5000;
/** Le silence avant le premier geste, entre deux gestes, après un choix, et après une lettre du prénom (en secondes). */
const SILENCE = { premier: [2.4, 3.6], entre: [1.8, 4.2], choix: [4.6, 6.4], lettre: [5, 6.5] } as const;
/** Le retour de celle qu'on vient de choisir, en secondes. */
const VITE = 0.32;
/** Une respiration, l'écart entre deux clins d'une même mascotte, et le moindre écart entre ceux de deux (en secondes). */
const SOUFFLE = [3.6, 4.8] as const;
const CLINS = [3.2, 7.5] as const;
const ENTRE_CLINS = 0.55;
/** Les images gardées ouvertes pour resservir, d'un geste à l'autre : le plus long en a 128. */
const GARDEES = 128;
/** Un clin : les paupières descendent, restent, remontent plus lentement (en secondes). */
const CLIN = { baisse: 0.07, tenue: 0.045, leve: 0.13 };

/** Un ordre qui ne se devine pas : chacune son tour, mélangées, et jamais deux fois de suite la même d'un tour à l'autre. */
export function melanger(toutes: readonly Mascotte[], derniere: Mascotte | null, hasard: () => number): Mascotte[] {
  const l = [...toutes];
  for (let i = l.length - 1; i > 0; i--) {
    const j = Math.floor(hasard() * (i + 1));
    [l[i], l[j]] = [l[j], l[i]];
  }
  if (l.length > 1 && l[0] === derniere) l.push(l.shift()!);
  return l;
}

/** Les paupières à cet instant du clin : de 0 (ouvertes) à `n` (fermées). */
export function paupieres(t: number, n: number): number {
  const { baisse, tenue, leve } = CLIN;
  const part = t < baisse ? t / baisse : t < baisse + tenue ? 1 : 1 - (t - baisse - tenue) / leve;
  return Math.round(n * Math.max(0, Math.min(1, part)));
}

/** La poitrine à cet instant de la respiration (0 à 1) : elle se remplit un peu plus vite qu'elle ne se vide. */
export function poitrine(phase: number): number {
  const p = phase % 1;
  return 0.5 - 0.5 * Math.cos(p < 0.42 ? (Math.PI * p) / 0.42 : Math.PI + (Math.PI * (p - 0.42)) / 0.58);
}

/** L'image du chemin à cette distance du repos, entre deux images. */
export function auChemin(chemin: readonly number[], d: number): number {
  if (d <= 0) return 0;
  let a = 0;
  let b = chemin.length - 1;
  if (d >= chemin[b]) return b;
  while (b - a > 1) {
    const m = (a + b) >> 1;
    if (chemin[m] <= d) a = m;
    else b = m;
  }
  return a + (d - chemin[a]) / (chemin[b] - chemin[a] || 1);
}
const distance = (chemin: readonly number[], i: number) => {
  const a = Math.min(chemin.length - 1, Math.floor(i));
  const b = Math.min(chemin.length - 1, a + 1);
  return chemin[a] + (chemin[b] - chemin[a]) * (i - a);
};

/** Un geste en cours : il va, ou il revient. */
export type Geste = { image: number; fin: number; allure: number; retour: number; sens: "va" | "vient"; loin: number; elan: number };
export const partir = (fin: number, allure: number, retour: number): Geste => ({ image: 0, fin, allure, retour, sens: "va", loin: 0, elan: 0 });

type Chemin = Pick<Sequence, "chemin" | "pont" | "tour">;
/** Revenir, de l'image et de l'allure du moment ; déjà sur le retour, seulement plus vite. */
export function revenir(g: Geste, s: Chemin, retour = g.retour): void {
  if (g.sens === "va") {
    const avant = distance(s.chemin, Math.max(0, g.image - 1));
    if (g.image > s.tour) g.image = s.pont[Math.min(s.pont.length, Math.round(g.image) - s.tour) - 1] ?? s.tour;
    g.loin = distance(s.chemin, g.image);
    // Son élan à l'aller, en chemin par seconde ; au bout du geste, ou dans des mains qui battent, il n'en a plus.
    g.elan = g.image < s.tour && g.image < g.fin ? Math.max(0, g.loin - avant) * 60 * g.allure : 0;
    g.sens = "vient";
  }
  g.retour = Math.min(g.retour, retour);
}
/** Un pas de temps ; rend faux quand le geste est fini, revenu au repos. */
export function avancer(g: Geste, s: Chemin, dt: number): boolean {
  if (g.sens === "va") {
    g.image += dt * 60 * g.allure;
    if (g.image < g.fin) return true;
    g.image = g.fin;
    revenir(g, s);
    return true;
  }
  // Un ressort sans rebond, arrivé à un centième près dans la durée du retour.
  const w = 6.6 / g.retour;
  const e = Math.exp(-w * dt);
  const b = g.elan + w * g.loin;
  g.loin = (g.loin + b * dt) * e;
  g.elan = (g.elan - w * b * dt) * e;
  if (g.loin < 6) return false;
  g.image = auChemin(s.chemin, g.loin);
  return true;
}

type Vignette = {
  nom: Mascotte;
  noeud: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  s: Sequence;
  /** Le repos, la poitrine et les paupières restent ouverts ; le geste, seulement le temps de le jouer. */
  repos: Image;
  images: Map<number, Image>;
  geste: Map<number, Image> | null;
  joue: Geste | null;
  /** Sa respiration : sa durée, où elle en est, et sa force, de 0 (immobile) à 1. */
  periode: number;
  phase: number;
  force: number;
  /** Depuis quand elle cligne, et quand elle clignera. */
  clin: number;
  prochain: number;
  /** Ce qui est peint. */
  vu: string;
};

export type Vie = { choisir: (m: Mascotte | null) => void; taire: () => void; fermer: () => void };

let passee = false;

const entiere = (s: Sequence): Boite => [0, 0, s.cote, s.cote];
const entre = ([a, b]: readonly [number, number]) => a + Math.random() * (b - a);

/** Donner vie aux vignettes d'une grille ; rend de quoi lui dire ce que la personne fait, et l'arrêter. */
export function animer(grille: HTMLElement): Vie {
  const ouverte = performance.now();
  const mouvement = window.matchMedia(MOINS);
  const vignettes: Vignette[] = [];
  let choisie: Mascotte | null = null;
  let arret: AbortController | null = null;
  let boucle = 0;
  let dernier = 0;
  /** Le temps de la grille, en secondes ; il s'arrête avec elle. */
  let t = 0;
  let vague: { debut: number; reste: Vignette[] } | null = null;
  /** Celles que la vague attend encore, dès avant son départ ; ensuite, c'est son `reste`. */
  let attendues: Vignette[] = [];
  /** Avant cet instant, aucun geste ; avant `muette`, ni clin ni respiration. */
  let calme = 0;
  let muette = 0;
  let dernierClin = -1;
  let tour: Mascotte[] = [];
  let derniere: Mascotte | null = null;
  /** Celle dont le geste se prépare. */
  let prete: Vignette | null = null;
  let lent = 0;
  let touchee = false;
  const ardoise = document.createElement("canvas");
  // Des toiles sans carte graphique : elles sont petites, et mesuré, la carte y perdrait 60 Mo de plus.
  const encre = ardoise.getContext("2d", { willReadFrequently: true });

  async function venir() {
    const ici = new AbortController();
    arret = ici;
    if (!encre || !(await saitLire())) return;
    // La vague ne passe qu'une fois, à l'ouverture, si la personne n'a encore rien fait.
    const veut = () => !passee && !touchee && !choisie && !document.hidden && performance.now() - ouverte < TARD;
    const suites = await Promise.all(MASCOTTES.map((m) => charger(m, ici.signal).catch(() => null)));
    for (const [k, s] of suites.entries()) {
      const nom = MASCOTTES[k];
      const noeud = grille.querySelector<HTMLCanvasElement>(`[data-mascotte="${nom}"] canvas`);
      const ctx = noeud?.getContext("2d", { willReadFrequently: true });
      if (!s || !noeud || !ctx) continue;
      try {
        const images = await ouvrir(s, s.geste.de - 1, (i) => (i < s.clin.de ? (i ? s.souffle.boite : entiere(s)) : s.clin.boite), ici.signal);
        vignettes.push({ nom, noeud, ctx, s, repos: images.get(0)!, images, geste: null, joue: null, periode: entre(SOUFFLE), phase: 0, force: 0, clin: -1, prochain: 0, vu: "" });
      } catch {
        // Une séquence que ce navigateur ne lit pas : cette vignette garde son image fixe.
      }
      if (ici.signal.aborted) return;
    }
    if (!vignettes.length) return;
    // Les gestes de la vague s'ouvrent l'un après l'autre : elle part quand les premiers sont là, les autres la précèdent.
    const reste = (attendues = veut() ? [...vignettes] : []);
    let parti = false;
    for (const [i, v] of [...reste].entries()) {
      if (i === 3) parti = partons(reste);
      // La personne a déjà choisi ou écrit, ou la vague est passée sans lui.
      if (!reste.includes(v)) continue;
      if (!(await preparer(v, v.s.pic)) || !reste.includes(v)) lacher(v);
      if (ici.signal.aborted) return;
    }
    if (!parti) partons(reste);
  }
  function partons(reste: Vignette[]): true {
    vague = reste.length ? { debut: t + 0.05, reste } : null;
    passee ||= !!vague;
    if (!vague) vider(GARDEES);
    calme = Math.max(calme, t + (vague ? VAGUE.departs[VAGUE.departs.length - 1] + 1.1 : 0) + entre(SILENCE.premier));
    for (const v of vignettes) v.prochain = t + (vague ? 2.6 : 0.6) + Math.random() * CLINS[1];
    tourner();
    return true;
  }

  /** Ouvrir son geste jusqu'à cette image ; rend faux s'il ne peut pas l'être. */
  function preparer(v: Vignette, jusqua: number): Promise<boolean> {
    const { de, boite } = v.s.geste;
    if (!arret) return Promise.resolve(false);
    return ouvrir(v.s, de + jusqua - 1, (i) => (i < de ? null : boite), arret.signal).then(
      (images) => {
        lacher(v);
        v.geste = images;
        return true;
      },
      () => false,
    );
  }
  /** Son geste est fini : ses images resservent au suivant. */
  function lacher(v: Vignette) {
    if (v.geste) rendre(v.geste.values());
    v.geste = v.joue = null;
  }

  const posee = (v: Vignette) => v.nom === choisie || t < muette;
  function battre(n: number) {
    boucle = requestAnimationFrame(battre);
    const ecart = dernier ? n - dernier : 16;
    dernier = n;
    // Un appareil qui ne suit pas : la grille revient à ses images fixes, la grande mascotte passe d'abord.
    lent = ecart > 42 ? lent + 1 : Math.max(0, lent - 0.5);
    if (lent > 30) return eteindre();
    const dt = Math.min(0.05, ecart / 1000);
    t += dt;
    if (vague) {
      const { debut, reste } = vague;
      while (reste.length) {
        const v = reste[0];
        const retard = t - debut - VAGUE.departs[MASCOTTES.indexOf(v.nom)];
        // Pas encore ouvert, il part un peu après son tour ; trop tard, la vague est passée sans lui.
        if (retard < 0 || (!v.geste && retard < 0.25)) break;
        reste.shift();
        if (v.geste) v.joue = partir(v.s.pic, VAGUE.allure, VAGUE.retour);
      }
      if (!reste.length && !vignettes.some((v) => v.joue)) {
        vague = null;
        vider(GARDEES);
      }
    } else suivant();
    for (const v of vignettes) vivre(v, dt);
  }

  /** Le geste d'après : une seule à la fois, préparée un peu avant, partie quand sa poitrine est au repos. */
  function suivant() {
    if (prete) {
      if (t < calme || !prete.geste || prete.force > 0.04 || prete.clin >= 0) return;
      const { s } = prete;
      prete.joue = partir(s.geste.n, 1, s.retour);
      calme = t + s.geste.n / 60 + s.retour + entre(SILENCE.entre);
      prete = null;
      return;
    }
    if (t < calme - 0.7 || vignettes.some((v) => v.joue)) return;
    tour = tour.filter((m) => m !== choisie);
    if (!tour.length) tour = melanger(vignettes.map((v) => v.nom).filter((m) => m !== choisie), derniere, Math.random);
    const v = vignettes.find((w) => w.nom === tour[0]);
    tour.shift();
    if (!v) return;
    derniere = v.nom;
    prete = v;
    void preparer(v, v.s.geste.n).then((oui) => {
      if (prete !== v) return lacher(v);
      if (oui) return;
      // Le décodeur refuse : un essai par silence, pas un par image.
      prete = null;
      calme = t + entre(SILENCE.entre);
    });
  }
  function renoncer() {
    if (prete) lacher(prete);
    prete = null;
  }

  function vivre(v: Vignette, dt: number) {
    if (v.joue && !avancer(v.joue, v.s, dt)) {
      lacher(v);
      v.phase = 0;
    }
    const repose = !!v.joue || !!vague || v === prete || posee(v);
    v.force += ((repose ? 0 : 1) - v.force) * (1 - Math.exp(-dt / 0.22));
    if (repose && v.force < 0.02) v.phase = v.force = 0;
    else v.phase = (v.phase + dt / v.periode) % 1;
    if (v.clin >= 0) {
      v.clin += dt;
      if (v.clin > CLIN.baisse + CLIN.tenue + CLIN.leve) v.clin = -1;
    } else if (!repose && t >= v.prochain && t - dernierClin > ENTRE_CLINS) {
      v.clin = 0;
      dernierClin = t;
      v.prochain = t + entre(CLINS);
      v.periode = entre(SOUFFLE);
    }
    montrer(v);
  }

  /** Peindre ce qu'elle montre, si ce n'est pas déjà peint. */
  function montrer(v: Vignette) {
    if (!encre) return;
    const { s, noeud, ctx } = v;
    const image = v.joue ? Math.round(v.joue.image) : 0;
    const souffle = image ? 0 : Math.round(v.force * poitrine(v.phase) * s.souffle.n);
    const clin = image || v.clin < 0 ? 0 : paupieres(v.clin, s.clin.n);
    const dit = `${image} ${souffle} ${clin}`;
    if (dit === v.vu) return;
    if (ardoise.width !== s.cote) ardoise.width = ardoise.height = s.cote;
    peindre(encre, v.repos, entiere(s));
    const poser = (p: Partie, i: number, ou: Map<number, Image> | null) => {
      const im = i ? ou?.get(p.de + i - 1) : null;
      if (im) peindre(encre, im, p.boite);
    };
    poser(s.souffle, souffle, v.images);
    poser(s.clin, clin, v.images);
    poser(s.geste, image, v.geste);
    ctx.clearRect(0, 0, noeud.width, noeud.height);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(ardoise, 0, 0, noeud.width, noeud.height);
    if (!v.vu) noeud.parentElement!.dataset.vivante = "";
    v.vu = dit;
  }

  /** Les toiles à la finesse de l'écran, jamais plus que les séquences. */
  function mesurer() {
    for (const v of vignettes) {
      const l = Math.min(v.s.cote, Math.round(v.noeud.clientWidth * (window.devicePixelRatio || 1)));
      if (!l || v.noeud.width === l) continue;
      v.noeud.width = v.noeud.height = l;
      v.vu &&= "-";
      montrer(v);
    }
  }
  function tourner() {
    if (boucle || !vignettes.length || document.hidden) return;
    mesurer();
    dernier = 0;
    boucle = requestAnimationFrame(battre);
  }
  function arreter() {
    cancelAnimationFrame(boucle);
    boucle = 0;
  }
  /** Tout remettre au repos, d'un coup : personne ne regarde, ou tout s'arrête. */
  function poser() {
    vague = null;
    attendues.length = 0;
    renoncer();
    for (const v of vignettes) {
      lacher(v);
      v.phase = v.force = 0;
      v.clin = -1;
    }
  }
  /** Rendre les images fixes, et la mémoire. */
  function eteindre() {
    arret?.abort();
    arret = null;
    arreter();
    poser();
    for (const v of vignettes) {
      delete v.noeud.parentElement?.dataset.vivante;
      v.noeud.width = v.noeud.height = 0;
    }
    vignettes.length = 0;
    vider();
  }

  /** Les gestes en cours reviennent ; ceux de la vague qui n'étaient pas partis ne partent plus. */
  function calmer(silence: readonly [number, number]) {
    touchee = true;
    for (const v of attendues) lacher(v);
    attendues.length = 0;
    renoncer();
    for (const v of vignettes) if (v.joue) revenir(v.joue, v.s, v.nom === choisie ? VITE : undefined);
    calme = t + entre(silence);
  }

  const auMouvement = () => {
    eteindre();
    if (!mouvement.matches) void venir();
  };
  const aLOnglet = () => {
    if (!document.hidden) return tourner();
    arreter();
    poser();
    // La vague arrêtée laisse les images de huit gestes : un seul en garde.
    vider(GARDEES);
    for (const v of vignettes) montrer(v);
    calme = t + entre(SILENCE.premier);
  };
  const taille = new ResizeObserver(mesurer);
  taille.observe(grille);
  mouvement.addEventListener("change", auMouvement);
  document.addEventListener("visibilitychange", aLOnglet);
  // Après l'affichage de l'écran : l'arrivée de la carte passe d'abord.
  const attente = setTimeout(() => !mouvement.matches && void venir(), 300);

  return {
    choisir(m) {
      if (m === choisie) return;
      const deja = choisie;
      choisie = m;
      // À l'arrivée sur l'écran, le visage gardé n'est pas un choix de l'instant, mais il pose aussi sa vignette.
      calmer(SILENCE.choix);
      const v = vignettes.find((w) => w.nom === deja);
      if (v) v.prochain = t + entre(CLINS);
    },
    taire() {
      calmer(SILENCE.lettre);
      muette = calme - 1.5;
    },
    fermer() {
      clearTimeout(attente);
      taille.disconnect();
      mouvement.removeEventListener("change", auMouvement);
      document.removeEventListener("visibilitychange", aLOnglet);
      eteindre();
    },
  };
}
