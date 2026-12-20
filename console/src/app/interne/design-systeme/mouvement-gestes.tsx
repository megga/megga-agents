"use client";
// Les gestes de la section Mouvement. Tout est une transition entre deux états, posés au clic : un clic contraire repart
// de l'état atteint, rien n'attend la fin d'un mouvement. Les durées lues ici (filtre, retrait) viennent des jetons, au
// ralenti compris. Les animations continues ne tournent que dans l'écran.
import { useEffect } from "react";
import { MV } from "./textes-mouvement";

const $$ = <E extends Element = HTMLElement>(s: string, r: ParentNode = document) => [...r.querySelectorAll<E>(s)] as E[];

/** Une durée de jeton en millisecondes, multipliée par le ralenti. */
function ms(el: Element, nom: string) {
  const cs = getComputedStyle(el);
  const v = cs.getPropertyValue(nom).trim();
  const k = parseFloat(cs.getPropertyValue("--k")) || 1;
  const n = parseFloat(v);
  return (v.endsWith("ms") ? n : n * 1000) * k;
}

/** Rejouer : l'état de départ posé sans transition, puis retiré à l'image suivante. */
function rejouer(c: Element) {
  c.classList.add("depart");
  void (c as HTMLElement).offsetWidth;
  requestAnimationFrame(() => c.classList.remove("depart"));
}

/** Une durée s'affiche toujours en millisecondes (« 200 ms ») ; les autres valeurs telles quelles. */
const enMs = (v: string) => {
  const m = /^(-?[\d.]+)(m?s)$/.exec(v);
  return m ? `${Math.round(parseFloat(m[1]) * (m[2] === "s" ? 1000 : 1))} ms` : v;
};
function valeurs() {
  $$("[data-mv-val]").forEach((el) => (el.textContent = enMs(getComputedStyle(el).getPropertyValue(el.dataset.mvVal!).trim())));
}
const focusables = (r: Element) => $$<HTMLElement>('button:not([disabled]), [href], input, [tabindex]:not([tabindex="-1"])', r).filter((e) => !e.closest("[hidden]"));
/** Flèches, Origine et Fin dans une liste ; rend l'élément atteint, ou null si la touche n'en est pas une. */
function deplacer(items: HTMLElement[], courant: Element | null, key: string) {
  const i = items.indexOf(courant as HTMLElement);
  const k = key === "Home" ? 0 : key === "End" ? items.length - 1
    : key === "ArrowDown" ? (i + 1) % items.length : key === "ArrowUp" ? (i - 1 + items.length) % items.length : -1;
  if (k < 0) return null;
  items[k].focus();
  return items[k];
}

export function MouvementGestes() {
  useEffect(() => {
    /* Les animations continues des pièces (chargement, dictée), partout dans la page : seulement dans l'écran */
    const pieces = new IntersectionObserver((es) => es.forEach((e) => e.target.classList.toggle("joue", e.isIntersecting)));
    // Les copies de .ds-voir sont remplacées à chaque ancre : elles ne sont pas observées, pour ne rien garder de détaché.
    const observerPieces = () => $$(".ds-mvt, .ds-barres").filter((e) => !e.closest("[data-mv-continu], .ds-voir")).forEach((e) => pieces.observe(e));
    observerPieces();
    document.addEventListener("ds:rendu", observerPieces);
    const finPieces = () => { pieces.disconnect(); document.removeEventListener("ds:rendu", observerPieces); };
    const racine = document.querySelector<HTMLElement>("[data-mv-racine]");
    if (!racine) return finPieces;

    /* Le mouvement réduit suit l'appareil, puis la commande de la section */
    const mq = matchMedia("(prefers-reduced-motion: reduce)");
    const reduit = (on: boolean) => {
      racine.toggleAttribute("data-reduit", on);
      racine.querySelector('[data-mv="reduit"]')?.setAttribute("aria-pressed", String(on));
    };
    reduit(mq.matches);
    const changeMq = (e: MediaQueryListEvent) => reduit(e.matches);
    mq.addEventListener("change", changeMq);

    valeurs();
    document.addEventListener("ds:rendu", valeurs);

    /* Les entrées partent la première fois qu'elles paraissent */
    const cibles = $$(".ds-mv-cible", racine);
    cibles.forEach((c) => c.classList.add("depart"));
    const entree = new IntersectionObserver((es) => es.forEach((e) => {
      if (!e.isIntersecting) return;
      e.target.classList.remove("depart");
      entree.unobserve(e.target);
    }), { threshold: 0.5 });
    cibles.forEach((c) => entree.observe(c));

    /* Les animations continues : seulement dans l'écran */
    const continu = new IntersectionObserver((es) => es.forEach((e) => e.target.classList.toggle("joue", e.isIntersecting)));
    $$("[data-mv-continu]", racine).forEach((c) => continu.observe(c));

    /* Le retrait : chaque liste garde son contenu de départ pour Rejouer */
    const modeles = new Map<Element, string>();
    $$(".ds-mv-cartes", racine).forEach((l) => modeles.set(l, l.innerHTML));

    const minuteurs = new Map<Element, number[]>();
    const annuler = (cle: Element) => { (minuteurs.get(cle) ?? []).forEach(clearTimeout); minuteurs.set(cle, []); };
    const plus = (cle: Element, f: () => void, t: number) => minuteurs.get(cle)!.push(window.setTimeout(f, t));

    let declencheur: HTMLElement | null = null;
    const fermerFenetre = (scene: Element) => {
      scene.setAttribute("data-mv-etat", "ferme");
      declencheur?.focus();
      declencheur = null;
    };
    const fermerMenus = () => $$<HTMLElement>(".ds-mv-menu", racine).forEach((m) => { m.hidden = true; m.classList.remove("entre", "instant"); });
    const ouvrirMenu = (zone: HTMLElement, x: number, y: number, clavier: boolean) => {
      const m = zone.querySelector<HTMLElement>(".ds-mv-menu")!;
      m.classList.remove("entre", "instant");
      m.classList.add(clavier ? "instant" : "entre");
      m.hidden = false;
      const max = (zone.clientWidth - m.offsetWidth), maxY = (zone.clientHeight - m.offsetHeight);
      m.style.left = `${Math.max(0, Math.min(x, max))}px`;
      m.style.top = `${Math.max(0, Math.min(y, maxY))}px`;
      if (clavier) m.querySelector<HTMLElement>("button")?.focus();
      else requestAnimationFrame(() => requestAnimationFrame(() => m.classList.remove("entre")));
    };

    const sujetOptions = (s: Element) => $$<HTMLElement>('[role="option"]', s);
    const fermerSujet = (s: Element, rendre = false) => {
      const b = s.querySelector<HTMLElement>('[data-mv="sujet"]')!;
      b.setAttribute("aria-expanded", "false");
      if (rendre) b.focus();
    };
    const ouvrirSujet = (s: Element) => {
      s.querySelector('[data-mv="sujet"]')!.setAttribute("aria-expanded", "true");
      const o = sujetOptions(s);
      (o.find((x) => x.getAttribute("aria-selected") === "true") ?? o[0])?.focus({ preventScroll: true });
    };
    const choisirSujet = (o: HTMLElement) => {
      const s = o.closest(".ds-mv-sujet")!;
      sujetOptions(s).forEach((x) => x.setAttribute("aria-selected", String(x === o)));
      const ind = s.querySelector<HTMLElement>(".ds-indice")!;
      ind.textContent = o.textContent;
      ind.classList.add("choisi");
      fermerSujet(s, true);
    };

    const filtrer = (b: HTMLElement) => {
      const bloc = b.closest(".ds-mv-filtre")!;
      $$("[data-mv=\"filtre\"]", bloc).forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      annuler(bloc);
      const f = b.dataset.f ?? "";
      const cartes = $$(".ds-mv-article", bloc);
      const garde = (c: HTMLElement) => f === "" || c.dataset.e === f;
      cartes.forEach((c) => { if (!garde(c) && !c.hidden) c.classList.add("sort"); else c.classList.remove("sort"); });
      const attente = ms(bloc, "--ds-mouvement-site-filtre-duree-sortie") + ms(bloc, "--ds-mouvement-site-filtre-attente");
      plus(bloc, () => {
        cartes.forEach((c) => {
          if (!garde(c)) { c.hidden = true; c.classList.remove("sort"); return; }
          if (c.hidden) { c.classList.add("entre"); c.hidden = false; }
        });
        requestAnimationFrame(() => requestAnimationFrame(() => cartes.forEach((c) => c.classList.remove("entre"))));
      }, attente);
    };

    const retirer = (carte: HTMLElement) => {
      const liste = carte.parentElement!;
      const autres = $$(".ds-mv-carte-v:not(.sort)", liste).filter((c) => c !== carte);
      const avant = new Map(autres.map((c) => [c, c.getBoundingClientRect().top]));
      const haut = carte.offsetTop;
      carte.classList.add("sort");
      carte.style.top = `${haut}px`;
      carte.querySelector("button")?.setAttribute("tabindex", "-1");
      autres.forEach((c) => {
        const dy = avant.get(c)! - c.getBoundingClientRect().top;
        if (!dy) return;
        c.classList.remove("resserre");
        c.style.transform = `translateY(${dy}px)`;
      });
      void liste.offsetWidth;
      requestAnimationFrame(() => autres.forEach((c) => { c.classList.add("resserre"); c.style.transform = ""; }));
      if (!minuteurs.has(liste)) minuteurs.set(liste, []);
      plus(liste, () => carte.remove(), ms(liste, "--ds-mouvement-logiciel-retrait-duree-sortie"));
    };

    const recevoir = (b: HTMLElement) => {
      const fil = b.closest(".ds-mv-demo")!.querySelector<HTMLElement>(".ds-mv-fil")!;
      const enBas = fil.scrollHeight - fil.scrollTop - fil.clientHeight < 2;
      const p = document.createElement("p");
      p.className = "ds-mv-msg entre";
      p.textContent = MV.d.message;
      fil.append(p);
      while (fil.children.length > 8) fil.firstElementChild!.remove();
      if (enBas) fil.scrollTop = fil.scrollHeight;
      requestAnimationFrame(() => requestAnimationFrame(() => p.classList.remove("entre")));
    };

    const clic = (e: MouseEvent) => {
      const t = e.target as Element;
      if (!t.closest(".ds-mv-menu")) fermerMenus();
      $$(".ds-mv-sujet", racine).filter((s) => !s.contains(t)).forEach((s) => fermerSujet(s));
      const b = t.closest<HTMLElement>("[data-mv]");
      if (!b || !racine.contains(b)) {
        const o = t.closest<HTMLElement>('.ds-mv-sujet-liste [role="option"]');
        if (o) choisirSujet(o);
        return;
      }
      const act = b.dataset.mv!;
      const demo = b.closest(".ds-mv-demo");
      const basculer = (el: Element, attr: string) => el.setAttribute(attr, String(el.getAttribute(attr) !== "true"));
      if (act === "lent") { basculer(b, "aria-pressed"); racine.toggleAttribute("data-lent", b.getAttribute("aria-pressed") === "true"); valeurs(); return; }
      if (act === "reduit") { reduit(b.getAttribute("aria-pressed") !== "true"); return; }
      if (act === "rejouer") {
        const liste = demo?.querySelector(".ds-mv-cartes");
        if (liste) { annuler(liste); liste.innerHTML = modeles.get(liste) ?? liste.innerHTML; return; }
        const c = demo?.querySelector(".ds-mv-cible");
        if (c) rejouer(c);
        return;
      }
      if (act.startsWith("etat:")) {
        const [a, z] = ({ panneau: ["sorti", "entre"], graphite: ["eteint", "allume"], fiche: ["ferme", "ouvert"] } as Record<string, [string, string]>)[act.slice(5)];
        const el = demo!.querySelector("[data-mv-etat]")!;
        const on = el.getAttribute("data-mv-etat") !== z;
        el.setAttribute("data-mv-etat", on ? z : a);
        b.setAttribute("aria-pressed", String(on));
        return;
      }
      if (act === "arret") { basculer(b, "aria-pressed"); demo!.querySelector(".ds-mv-defile")!.classList.toggle("arrete", b.getAttribute("aria-pressed") === "true"); return; }
      if (act === "charge") { b.classList.toggle("charge"); b.setAttribute("aria-busy", String(b.classList.contains("charge"))); return; }
      if (act === "question" || act === "deplier") { basculer(b, "aria-expanded"); return; }
      if (act === "sujet") { const s = b.closest(".ds-mv-sujet")!; if (b.getAttribute("aria-expanded") === "true") fermerSujet(s); else ouvrirSujet(s); return; }
      if (act === "filtre") { filtrer(b); return; }
      if (act === "recevoir") { recevoir(b); return; }
      if (act === "inter") { basculer(b, "aria-checked"); return; }
      if (act === "valider") { retirer(b.closest<HTMLElement>(".ds-mv-carte-v")!); return; }
      if (act === "fenetre-ouvrir") {
        const scene = demo!.querySelector<HTMLElement>(".ds-mv-scene-fen")!;
        declencheur = b;
        scene.setAttribute("data-mv-etat", "ouvert");
        scene.querySelector<HTMLElement>(".ds-mv-fen")!.focus({ preventScroll: true });
        return;
      }
      if (act === "fenetre-fermer") { fermerFenetre(b.closest(".ds-mv-scene-fen")!); return; }
      if (act === "tache") {
        const ligne = b.closest<HTMLElement>(".ds-mv-ligne-tache")!;
        const enCours = ligne.getAttribute("aria-busy") === "true";
        ligne.setAttribute("aria-busy", String(!enCours));
        b.textContent = enCours ? MV.d.lancer : MV.d.arreter;
        if (!enCours) {
          // Une tâche relancée repart à zéro.
          $$(".ds-mv-traits i", ligne).forEach((i) => { i.style.animation = "none"; void i.offsetWidth; i.style.animation = ""; });
        }
      }
    };

    const menu = (e: MouseEvent) => {
      const zone = (e.target as Element).closest<HTMLElement>("[data-mv-menu]");
      if (!zone) return;
      e.preventDefault();
      const r = zone.getBoundingClientRect();
      ouvrirMenu(zone, e.clientX - r.left, e.clientY - r.top, false);
    };

    const touche = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const zone = t.closest<HTMLElement>("[data-mv-menu]");
      if (zone && (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10"))) {
        e.preventDefault();
        ouvrirMenu(zone, 16, 40, true);
        return;
      }
      const ouvert = racine.querySelector<HTMLElement>('.ds-mv-scene-fen[data-mv-etat="ouvert"]');
      /* La fenêtre ouverte garde le focus : Tab tourne entre ses commandes */
      if (ouvert && e.key === "Tab") {
        const fen = ouvert.querySelector<HTMLElement>(".ds-mv-fen")!;
        const f = focusables(fen);
        if (!f.length) { e.preventDefault(); fen.focus(); return; }
        const i = f.indexOf(document.activeElement as HTMLElement);
        if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && (i === f.length - 1 || i < 0)) { e.preventDefault(); f[0].focus(); }
        return;
      }
      /* Le menu : flèches, Origine et Fin ; Entrée choisit et le ferme */
      const mOuvert = t.closest<HTMLElement>(".ds-mv-menu");
      if (mOuvert) {
        if (deplacer($$<HTMLElement>('[role="menuitem"]', mOuvert), t, e.key)) { e.preventDefault(); return; }
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fermerMenus(); mOuvert.closest<HTMLElement>("[data-mv-menu]")?.focus(); return; }
      }
      /* La liste du formulaire : flèche bas l'ouvre ; dedans, flèches, Origine, Fin, Entrée ; Tab la ferme */
      const s = t.closest(".ds-mv-sujet");
      if (s) {
        if (t.matches('[data-mv="sujet"]') && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); ouvrirSujet(s); return; }
        if (t.matches('[role="option"]')) {
          if (deplacer(sujetOptions(s), t, e.key)) { e.preventDefault(); return; }
          if (e.key === "Enter" || e.key === " ") { e.preventDefault(); choisirSujet(t); return; }
          if (e.key === "Tab") { fermerSujet(s); return; }
        }
      }
      if (e.key !== "Escape") return;
      if (ouvert) { e.preventDefault(); fermerFenetre(ouvert); return; }
      const m = $$<HTMLElement>(".ds-mv-menu", racine).find((x) => !x.hidden);
      if (m) { e.preventDefault(); fermerMenus(); m.closest<HTMLElement>("[data-mv-menu]")?.focus(); return; }
      if (s) fermerSujet(s, true);
    };

    /* Le menu se ferme quand le focus le quitte */
    const sortie = (e: FocusEvent) => {
      const m = (e.target as Element).closest?.(".ds-mv-menu");
      if (m && !m.contains(e.relatedTarget as Node | null)) fermerMenus();
    };

    document.addEventListener("click", clic);
    document.addEventListener("contextmenu", menu);
    document.addEventListener("keydown", touche);
    document.addEventListener("focusout", sortie);
    return () => {
      finPieces();
      document.removeEventListener("focusout", sortie);
      mq.removeEventListener("change", changeMq);
      document.removeEventListener("ds:rendu", valeurs);
      entree.disconnect(); continu.disconnect();
      minuteurs.forEach((l) => l.forEach(clearTimeout));
      document.removeEventListener("click", clic);
      document.removeEventListener("contextmenu", menu);
      document.removeEventListener("keydown", touche);
    };
  }, []);
  return null;
}
