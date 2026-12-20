"use client";
// Les gestes de la page, repris du script de la pré-production (l.551 à 707) : échelle des cadres, entrée, bascules,
// pouces, groupes de choix à un seul arrêt de tabulation, Pays au clavier (modèle combobox de l'APG), « Continuer » qui
// s'allume, liens des accords. En plus : la section courante de la navigation, les valeurs et contrastes
// du tableau des couleurs lus dans la page. Tout écoute le document, comme la PP ; « ds:rendu » relance les mesures.
import { useEffect } from "react";
import { sansAccent, T } from "./textes";

const $$ = <E extends Element = HTMLElement>(s: string, r: ParentNode = document) => [...r.querySelectorAll<E>(s)] as E[];

function ajuster() {
  $$("[data-paire]").forEach((p) => {
    const W = p.clientWidth;
    const [a, b] = [...p.children] as HTMLElement[];
    let s1: number, s2: number;
    if (W < 736) { s1 = W / 1440; s2 = Math.min(1, W / 390); }
    else { s1 = (W - 24) / (1440 + (390 * 900) / 844); s2 = (s1 * 900) / 844; }
    ([[a, s1], [b, s2]] as [HTMLElement, number][]).forEach(([o, s]) => {
      o.style.width = `${Math.floor(+o.dataset.w! * s)}px`;
      o.style.height = `${Math.floor(+o.dataset.h! * s)}px`;
      (o.firstElementChild as HTMLElement).style.setProperty("--s", String(s));
    });
  });
  $$("[data-fen]").forEach((f) => (f.firstElementChild as HTMLElement).style.setProperty("--s", String(f.clientWidth / 1440)));
}

function poser(b: HTMLElement, anime?: boolean) {
  const on = b.querySelector<HTMLElement>('button[aria-pressed="true"]');
  if (!on) return;
  b.style.setProperty("--px", `${on.offsetLeft}px`);
  b.style.setProperty("--pw", `${on.offsetWidth}px`);
  if (anime) b.classList.add("pret");
}
const poserTout = () => $$(".ds-bascule").forEach((b) => poser(b));

function suivre(el: HTMLElement | null) {
  if (!el) return;
  const p = el.parentElement?.querySelector<HTMLElement>(":scope > .ds-pouce");
  if (!p) return;
  const H = el.clientHeight, S = el.scrollHeight;
  if (S - H < 1) { p.classList.remove("vu"); return; }
  const piste = H - 16, haut = Math.max(24, (piste * H) / S);
  p.style.height = `${haut}px`;
  p.style.top = `${el.offsetTop + 8 + ((piste - haut) * el.scrollTop) / (S - H)}px`;
  p.classList.add("vu");
}
function montrerListes() {
  $$(".ds-cadre .ds-contenu .ds-liste-d").forEach((ld) => {
    const ct = ld.closest<HTMLElement>(".ds-contenu")!;
    if (!ct.clientHeight) return;
    const k = ct.getBoundingClientRect().height / ct.clientHeight;
    const d = (ld.getBoundingClientRect().bottom - ct.getBoundingClientRect().bottom) / k + parseFloat(getComputedStyle(ct).paddingBottom);
    if (d > 0.5) ct.scrollTop += Math.ceil(d);
  });
}
function defilements() {
  montrerListes();
  $$("[data-defile]").forEach((el) => { suivre(el); el.onscroll = () => suivre(el); });
}

/* Valeurs et contrastes du tableau des couleurs (WCAG 2.1), lus dans le sous-arbre de chaque mode */
function rvb(hex: string) {
  let h = hex.trim().replace("#", "");
  if (/^[0-9a-f]{3}$/i.test(h)) h = [...h].map((c) => c + c).join("");
  if (!/^[0-9a-f]{6}$/i.test(h)) return null;
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
}
const lum = (c: number[]) => {
  const [r, g, b] = c.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
function couleurs() {
  $$("[data-hex]").forEach((el) => {
    const v = getComputedStyle(el).getPropertyValue(el.dataset.hex!).trim();
    const h = v.replace("#", "");
    el.textContent = (/^[0-9a-f]{3}$/i.test(h) ? `#${[...h].map((c) => c + c).join("")}` : v).toUpperCase();
  });
  $$("[data-contraste]").forEach((el) => {
    const [a, b] = el.dataset.contraste!.split("|");
    const cs = getComputedStyle(el);
    const x = rvb(cs.getPropertyValue(a)), y = rvb(cs.getPropertyValue(b));
    if (!x || !y) { el.textContent = ""; return; }
    const [l1, l2] = [lum(x), lum(y)].sort((m, n) => n - m);
    el.textContent = `${((l1 + 0.05) / (l2 + 0.05)).toFixed(2).replace(".", ",")}:1`;
  });
}

function roving(g: Element) {
  const rs = $$('[role="radio"]', g);
  const on = rs.find((r) => r.getAttribute("aria-checked") === "true") ?? rs[0];
  rs.forEach((r) => (r.tabIndex = r === on ? 0 : -1));
}

type P = { b: HTMLElement; cherche: HTMLInputElement; bouton: HTMLElement; opts: HTMLElement[] };
const paysDe = (el: Element): P => {
  const b = el.closest<HTMLElement>("[data-pays]")!;
  return { b, cherche: b.querySelector("[data-pays-cherche]")!, bouton: b.querySelector("[data-pays-bouton]")!, opts: $$('[role="option"]', b) };
};
function activer(P: P, o: HTMLElement | null | undefined) {
  P.opts.forEach((x) => x.classList.toggle("actif", x === o));
  if (o) { P.cherche.setAttribute("aria-activedescendant", o.id); o.scrollIntoView({ block: "nearest", inline: "nearest" }); }
  else P.cherche.removeAttribute("aria-activedescendant");
}
function verifier(el: EventTarget | null) {
  const carte = (el as Element | null)?.closest?.(".ds-carte-ob");
  if (!carte) return;
  const b = carte.querySelector<HTMLElement>("[data-requis]");
  if (!b) return;
  const ok = b.dataset.requis === "presque"
    ? !!carte.querySelector('[role="option"][aria-selected="true"]') && $$<HTMLInputElement>(".ds-lignes .ds-case input", carte).every((x) => x.checked)
    : !!carte.querySelector<HTMLTextAreaElement>("textarea.ds-dictee-texte")?.value.trim();
  if (ok) b.removeAttribute("aria-disabled"); else b.setAttribute("aria-disabled", "true");
}
function choisirPays(o: HTMLElement) {
  const P = paysDe(o);
  P.opts.forEach((x) => x.setAttribute("aria-selected", String(x === o)));
  const ch = P.bouton.querySelector<HTMLElement>(".ds-indice")!;
  ch.textContent = o.textContent;
  ch.classList.add("choisi");
  verifier(o);
}

export function Gestes() {
  useEffect(() => {
    const page = document.querySelector<HTMLElement>(".ds")!;
    ajuster();
    const ro = new ResizeObserver(ajuster);
    ro.observe(document.querySelector(".ds-page")!);

    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("vu"); io.unobserve(e.target); } }), { threshold: 0.25 });
    $$(".ds-cadre-out").forEach((o) => io.observe(o));

    /* La section où l'on lit : au premier tiers de l'écran */
    const liens = $$<HTMLAnchorElement>(".ds-nav a");
    const nav = new IntersectionObserver((es) => es.forEach((e) => {
      if (!e.isIntersecting) return;
      liens.forEach((a) => (a.dataset.section === e.target.id ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current")));
    }), { rootMargin: "-33% 0px -66% 0px" });
    $$("[data-section-cible]").forEach((s) => nav.observe(s));

    const rendu = () => { poserTout(); defilements(); couleurs(); };
    rendu();
    let monte = true;
    void document.fonts?.ready.then(() => { if (monte) rendu(); });
    addEventListener("load", rendu);
    document.addEventListener("ds:rendu", rendu);
    $$("[data-radio]").forEach(roving);

    const clic = (e: MouseEvent) => {
      const t = e.target as Element;
      const ba = t.closest<HTMLElement>(".ds-bascule button");
      if (ba) {
        const b = ba.parentElement!;
        if (!b.hasAttribute("data-bascule-mode")) $$("button", b).forEach((x) => x.setAttribute("aria-pressed", String(x === ba)));
        requestAnimationFrame(() => poser(b, true));
        return;
      }
      const r = t.closest<HTMLElement>('[data-radio] [role="radio"]');
      if (r) {
        const g = r.closest("[data-radio]")!;
        $$('[role="radio"]', g).forEach((x) => x.setAttribute("aria-checked", String(x === r)));
        roving(g);
        if (g.hasAttribute("data-offres")) {
          const btn = g.closest(".ds-carte-ob")?.querySelector("[data-essayer]");
          if (btn) btn.textContent = T.essayer(r.dataset.offre!);
          suivre(g.closest<HTMLElement>("[data-defile]"));
        }
        return;
      }
      const c = t.closest("[data-choix]");
      if (c) { c.setAttribute("aria-checked", String(c.getAttribute("aria-checked") !== "true")); return; }
      const pb = t.closest("[data-bascule]");
      if (pb) { pb.setAttribute("aria-pressed", String(pb.getAttribute("aria-pressed") !== "true")); return; }
      const m = t.closest("[data-micro]");
      if (m) { m.setAttribute("aria-pressed", String(m.getAttribute("aria-pressed") !== "true")); return; }
      const o = t.closest<HTMLElement>('[data-pays] [role="option"]');
      if (o) { choisirPays(o); return; }
      const va = t.closest<HTMLElement>("[data-va]");
      if (va) {
        const art = document.getElementById(va.dataset.va!);
        if (!art) return;
        art.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
        art.querySelector<HTMLElement>(".ds-cadre:not([inert]) .ds-ecran-titre")?.focus({ preventScroll: true });
      }
    };
    const lien = (e: MouseEvent) => { if ((e.target as Element).closest("[data-lien]")) { e.preventDefault(); e.stopPropagation(); } };
    const touche = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const r = t.closest<HTMLElement>('[data-radio] [role="radio"]');
      if (r && ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"].includes(e.key)) {
        e.preventDefault();
        const rs = $$('[role="radio"]', r.closest("[data-radio]")!);
        const k = (rs.indexOf(r) + (e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1) + rs.length) % rs.length;
        rs[k].focus(); rs[k].scrollIntoView({ inline: "nearest", block: "nearest" }); rs[k].click();
        return;
      }
      if (t.matches("[data-pays-bouton]") && e.key === "ArrowDown") {
        e.preventDefault();
        const P = paysDe(t);
        P.cherche.focus();
        activer(P, P.opts.find((x) => x.getAttribute("aria-selected") === "true" && !x.hidden) ?? P.opts.find((x) => !x.hidden));
        return;
      }
      if (!t.matches("[data-pays-cherche]")) return;
      const P = paysDe(t), vis = P.opts.filter((x) => !x.hidden), a = vis.indexOf(P.opts.find((x) => x.classList.contains("actif"))!);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (!vis.length) return;
        const k = a < 0 ? (e.key === "ArrowDown" ? 0 : vis.length - 1) : Math.min(vis.length - 1, Math.max(0, a + (e.key === "ArrowDown" ? 1 : -1)));
        activer(P, vis[k]);
      } else if (e.key === "Enter") { e.preventDefault(); if (a >= 0) choisirPays(vis[a]); }
      else if (e.key === "Escape") { e.preventDefault(); activer(P, null); P.bouton.focus(); }
    };
    const saisie = (e: Event) => {
      const t = e.target as HTMLInputElement;
      if (t.matches("[data-pays-cherche]")) {
        const P = paysDe(t), q = sansAccent(t.value.trim());
        P.opts.forEach((x) => (x.hidden = q !== "" && !sansAccent(x.textContent ?? "").includes(q)));
        P.b.querySelector<HTMLElement>(".ds-vide-res")!.hidden = P.opts.some((x) => !x.hidden);
        activer(P, null);
        suivre(P.b.querySelector<HTMLElement>(".ds-opts"));
      }
      verifier(t);
    };
    const change = (e: Event) => verifier(e.target);
    const sortie = (e: FocusEvent) => { const t = e.target as HTMLElement; if (t.matches?.("[data-pays-cherche]")) activer(paysDe(t), null); };

    page.addEventListener("click", lien, true);
    document.addEventListener("click", clic);
    document.addEventListener("keydown", touche);
    document.addEventListener("input", saisie);
    document.addEventListener("change", change);
    document.addEventListener("focusout", sortie);
    return () => {
      monte = false;
      ro.disconnect(); io.disconnect(); nav.disconnect();
      removeEventListener("load", rendu);
      document.removeEventListener("ds:rendu", rendu);
      page.removeEventListener("click", lien, true);
      document.removeEventListener("click", clic);
      document.removeEventListener("keydown", touche);
      document.removeEventListener("input", saisie);
      document.removeEventListener("change", change);
      document.removeEventListener("focusout", sortie);
    };
  }, []);
  return null;
}
