"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { BornesVitesse, ChoixVoix, VoixAgent } from "@/lib/clone-agents";
import { defilementVers, etirementA, partDe, texteVitesse, vitesseA, vitesseAuClavier } from "@/lib/clone-voix";
import { TC } from "@/lib/textes-clone";
import { useAgents } from "./agents";
import { ICONES_FICHE } from "./icones-fiche";

// La voix d'un agent, dans sa fiche (toile « Logiciel du clone », Main, .f-voix) : la ligne, puis les voix, la vitesse et la
// langue. Un choix s'applique au toucher, avant la réponse de la porte (agents.tsx, reglerVoix). Les voix, leurs langues et les
// bornes de la vitesse viennent de la porte.

const A = TC.agents;
const reduit = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Un panneau qui s'ouvre se montre en entier : la fiche défile seule, jusqu'à sa ligne s'il est plus haut que la vue. */
function reveler(panneau: HTMLElement) {
  const f = panneau.closest<HTMLElement>(".ag-fiche");
  if (!f) return;
  // Sans nom à elle, la fiche a la pastille de l'en-tête posée sur son haut : la ligne s'arrête dessous.
  const reserve = f.querySelector(":scope > .ag-qui") ? 8 : parseFloat(getComputedStyle(f).paddingTop);
  const ici = f.scrollTop;
  const debut = f.getBoundingClientRect().top - ici;
  const haut = (panneau.previousElementSibling ?? panneau).getBoundingClientRect().top - debut - reserve;
  const cible = defilementVers({ ici, vue: f.clientHeight - (parseFloat(f.style.scrollPaddingBottom) || 0), haut, bas: panneau.getBoundingClientRect().bottom - debut + 16 });
  if (Math.abs(cible - ici) >= 1) f.scrollTo({ top: cible, behavior: reduit() ? "auto" : "smooth" });
}

/** Ce qu'une ligne ouvre, juste sous elle. */
function Deplie({ className, children }: { className?: string; children: React.ReactNode }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (el.current) reveler(el.current);
  }, []);
  return (
    <div ref={el} className={className}>
      {children}
    </div>
  );
}

/**
 * Des choix à un seul arrêt de tabulation, comme les couleurs de la fiche : les flèches passent de l'un à l'autre sans rien
 * envoyer, Espace ou Entrée choisit.
 */
function Choix({ nom, className, choisi, choix, choisir }: { nom: string; className: string; choisi: string; choix: { cle: string; nom: string; sous?: string }[]; choisir: (cle: string) => void }) {
  // Le choix qui a le focus ; sans lui, celui en cours, ou le premier s'il n'est plus dans la liste.
  const [vise, setVise] = useState<string | null>(null);
  const arret = Math.max(0, choix.findIndex((c) => c.cle === (vise ?? choisi)));
  return (
    <div
      role="radiogroup"
      aria-label={nom}
      className={className}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setVise(null)}
      onKeyDown={(e) => {
        const pas = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
        if (!pas) return;
        e.preventDefault();
        const boutons = e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]');
        boutons[(arret + pas + boutons.length) % boutons.length]?.focus();
      }}
    >
      {choix.map((c, i) => (
        <button key={c.cle} type="button" role="radio" aria-checked={c.cle === choisi} tabIndex={i === arret ? 0 : -1} onFocus={() => setVise(c.cle)} onClick={() => choisir(c.cle)}>
          {c.sous === undefined ? (
            c.nom
          ) : (
            <span className="t">
              <b>{c.nom}</b>
              {c.sous && <span>{c.sous}</span>}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

export function LigneVoix({ agent, voix, ouvert, basculer, dire, chevron }: { agent: number; voix: VoixAgent; ouvert: boolean; basculer: () => void; /** Le souci de la fiche. */ dire: (souci: string | null) => void; chevron: React.ReactNode }) {
  const { listeVoix: liste, lireVoix, reglerVoix } = useAgents();
  const [langues, setLangues] = useState(false);
  const ligneLangue = useRef<HTMLButtonElement>(null);
  const choisir = (choix: ChoixVoix) => {
    dire(null);
    void reglerVoix(agent, choix).then((r) => {
      if (!r.ok) dire(r.erreur);
    });
  };
  const icone = ICONES_FICHE.Voice;
  return (
    <>
      <button
        type="button"
        aria-expanded={ouvert && !!liste}
        onClick={() => {
          setLangues(false);
          // La liste manque encore (en panne) : relue, et la ligne s'ouvre quand elle est là.
          if (!ouvert || liste) basculer();
          else dire(null);
          if (!liste) void lireVoix().then((lue) => !lue && dire(TC.erreurGenerale));
        }}
      >
        <svg width="20" height="20" viewBox={icone.vb} aria-hidden>
          <path fill="currentColor" d={icone.d} />
        </svg>
        <span className="libelle">{A.voix}</span>
        <span className="val">{voix.nom}</span>
        {chevron}
      </button>
      {ouvert && liste && (
        <Deplie className="ag-liste ag-voix">
          <Choix
            nom={A.voix}
            className="ag-voix-liste"
            choisi={voix.cle}
            choix={liste.voix.map((v) => ({ cle: v.cle, nom: v.nom, sous: v.caractere }))}
            // Même la voix montrée : celle de départ change avec la mascotte tant qu'aucune n'est choisie.
            choisir={(cle) => choisir({ cle })}
          />
          <Jauge valeur={voix.vitesse} bornes={liste.vitesse} regler={(vitesse) => choisir({ vitesse })} />
          <button ref={ligneLangue} type="button" aria-expanded={langues} onClick={() => setLangues((x) => !x)}>
            <span className="libelle">{A.langue}</span>
            <span className="val">{A.langues[voix.langue] ?? voix.langue}</span>
            {chevron}
          </button>
          {langues && (
            <Deplie>
              <Choix
                nom={A.langue}
                className="ag-langues"
                choisi={voix.langue}
                choix={["auto", ...liste.langues].filter((l) => A.langues[l]).map((l) => ({ cle: l, nom: A.langues[l] }))}
                choisir={(langue) => {
                  // La liste se referme : le focus qu'elle portait revient à sa ligne.
                  if (document.activeElement?.closest(".ag-langues")) ligneLangue.current?.focus({ preventScroll: true });
                  setLangues(false);
                  if (langue !== voix.langue) choisir({ langue });
                }}
              />
            </Deplie>
          )}
        </Deplie>
      )}
    </>
  );
}

/**
 * Le ressort de la jauge (la toile : animer, peindre). `x` : la place montrée, de 0 à 1 ; `eti` : l'étirement au-delà d'un bord.
 * Il repart toujours d'où il est, et suit le temps écoulé : la même allure à 60 et à 120 images par seconde. Il écrit la
 * transformation lui-même, sans passer par React.
 */
function ressortDe(boite: HTMLElement, plein: HTMLElement, depart: number) {
  const j = { x: depart, v: 0, cible: depart, eti: 0, ve: 0, cibleEti: 0, prise: false };
  let image = 0;
  let avant = 0;
  const peindre = () => {
    plein.style.transform = `translateX(${((Math.min(1, Math.max(0, j.x)) - 1) * 100).toFixed(2)}%)`;
    boite.style.transformOrigin = j.eti < 0 ? "right center" : "left center";
    boite.style.transform = j.prise || j.eti ? `scale(${(1 + Math.abs(j.eti)).toFixed(4)}, ${j.prise ? 1.08 : 1})` : "";
  };
  const immobile = () => [j.v, j.cible - j.x, j.ve, j.cibleEti - j.eti].every((e) => Math.abs(e) < 0.0005);
  const poser = () => {
    cancelAnimationFrame(image);
    image = 0;
    Object.assign(j, { x: j.cible, v: 0, eti: j.cibleEti, ve: 0 });
    peindre();
  };
  const animer = (t: number) => {
    // Un pas vaut un soixantième de seconde ; une image en retard en compte deux au plus.
    const pas = Math.min(2, avant ? (t - avant) / (1000 / 60) : 1);
    avant = t;
    j.v = (j.v + (j.cible - j.x) * 0.2 * pas) * 0.7 ** pas;
    j.x += j.v * pas;
    j.ve = (j.ve + (j.cibleEti - j.eti) * 0.22 * pas) * 0.68 ** pas;
    j.eti += j.ve * pas;
    if (immobile()) return poser();
    peindre();
    image = requestAnimationFrame(animer);
  };
  const lancer = () => {
    if (reduit()) {
      j.cibleEti = 0;
      return poser();
    }
    peindre();
    if (image || immobile()) return;
    avant = 0;
    image = requestAnimationFrame(animer);
  };
  peindre();
  return {
    viser: (cible: number, etirement = 0) => {
      j.cible = cible;
      j.cibleEti = etirement;
      lancer();
    },
    /** Sous le doigt, elle grossit ; lâchée, elle reprend sa taille. */
    saisir: (prise: boolean) => {
      j.prise = prise && !reduit();
      j.cibleEti = 0;
      lancer();
    },
    /** Au clavier : droit au but. */
    poser: (cible: number) => {
      j.cible = cible;
      j.cibleEti = 0;
      poser();
    },
    arreter: () => {
      cancelAnimationFrame(image);
      image = 0;
    },
  };
}

/** La pause, au clavier, avant d'envoyer la vitesse. */
const PAUSE = 400;

/** La vitesse : elle suit le doigt, s'aimante sur la normale et n'envoie qu'au relâchement. */
function Jauge({ valeur, bornes, regler }: { valeur: number; bornes: BornesVitesse; regler: (v: number) => void }) {
  const boite = useRef<HTMLDivElement>(null);
  const plein = useRef<HTMLDivElement>(null);
  const ressort = useRef<ReturnType<typeof ressortDe>>(undefined);
  const prise = useRef<{ doigt: number; x: number; gauche: number; largeur: number; suit: boolean; v: number; oublier: () => void }>(undefined);
  const attente = useRef<{ minuteur: ReturnType<typeof setTimeout>; partir: () => void }>(undefined);
  // La vitesse pas encore envoyée : sous le doigt, ou au clavier avant la pause.
  const [enCours, setEnCours] = useState<number | null>(null);
  const montree = enCours ?? valeur;
  const part = partDe(montree, bornes);
  // À chaque rendu, la jauge vise ce qu'elle montre ; pendant un glissement, le doigt vise lui-même, avec son étirement.
  useLayoutEffect(() => {
    if (!boite.current || !plein.current) return;
    ressort.current ??= ressortDe(boite.current, plein.current, part);
    if (!prise.current) ressort.current.viser(part);
  });
  // La fiche fermée ou le panneau replié pendant la pause du clavier : le réglage part quand même.
  useEffect(
    () => () => {
      prise.current?.oublier();
      attente.current?.partir();
      ressort.current?.arreter();
    },
    [],
  );

  const suivre = (x: number) => {
    const p = prise.current;
    if (!p) return;
    const place = (x - p.gauche) / p.largeur;
    p.suit = true;
    p.v = vitesseA(place, bornes);
    ressort.current?.viser(partDe(p.v, bornes), etirementA(place));
    setEnCours(p.v);
  };
  /** Le doigt parti, ou le geste annulé : la jauge reprend sa taille et revient à la vitesse réglée. */
  const lacher = () => {
    prise.current?.oublier();
    prise.current = undefined;
    ressort.current?.saisir(false);
    ressort.current?.viser(partDe(valeur, bornes));
    setEnCours(null);
  };

  return (
    <div
      ref={boite}
      className="ag-vitesse"
      role="slider"
      tabIndex={0}
      aria-label={A.vitesse}
      aria-valuemin={bornes.min}
      aria-valuemax={bornes.max}
      aria-valuenow={montree}
      aria-valuetext={texteVitesse(montree, bornes.normale)}
      onPointerDown={(e) => {
        // Un seul doigt à la fois, et le bouton principal.
        if (prise.current || e.button !== 0) return;
        attente.current?.partir();
        e.currentTarget.setPointerCapture(e.pointerId);
        const r = e.currentTarget.getBoundingClientRect();
        // Échap annule le glissement avant de fermer la fiche.
        const echap = (k: KeyboardEvent) => {
          if (k.key !== "Escape") return;
          k.preventDefault();
          k.stopPropagation();
          lacher();
        };
        window.addEventListener("keydown", echap, true);
        prise.current = { doigt: e.pointerId, x: e.clientX, gauche: r.left, largeur: r.width, suit: false, v: valeur, oublier: () => window.removeEventListener("keydown", echap, true) };
        ressort.current?.saisir(true);
        // Au toucher, la vitesse attend un geste de côté : la fiche peut encore défiler sous ce doigt.
        if (e.pointerType !== "touch") suivre(e.clientX);
      }}
      onPointerMove={(e) => {
        const p = prise.current;
        if (p?.doigt === e.pointerId && (p.suit || Math.abs(e.clientX - p.x) > 4)) suivre(e.clientX);
      }}
      onPointerUp={(e) => {
        const p = prise.current;
        if (p?.doigt !== e.pointerId) return;
        // Un simple toucher pose la vitesse sous le doigt.
        if (!p.suit) suivre(e.clientX);
        lacher();
        if (p.v !== valeur) regler(p.v);
      }}
      onPointerCancel={(e) => prise.current?.doigt === e.pointerId && lacher()}
      onLostPointerCapture={(e) => prise.current?.doigt === e.pointerId && lacher()}
      onKeyDown={(e) => {
        const v = e.altKey || e.ctrlKey || e.metaKey ? null : vitesseAuClavier(e.key, montree, bornes);
        if (v === null) return;
        e.preventDefault();
        if (prise.current || v === montree) return;
        ressort.current?.poser(partDe(v, bornes));
        setEnCours(v);
        clearTimeout(attente.current?.minuteur);
        const partir = () => {
          clearTimeout(attente.current?.minuteur);
          attente.current = undefined;
          setEnCours(null);
          if (v !== valeur) regler(v);
        };
        attente.current = { minuteur: setTimeout(partir, PAUSE), partir };
      }}
      onBlur={() => attente.current?.partir()}
    >
      <div ref={plein} className="plein" />
      <span>{A.vitesse}</span>
      <span>{texteVitesse(montree, bornes.normale)}</span>
    </div>
  );
}
