"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { IconeClone } from "@/components/clone/icones";
import { ImagePhoto, VoirPhotos, vueDe } from "@/components/clone/photos";
import { adresseVignette, aCouverture, type Cadre, deplacer, type EnvoiPhotos, motDeRaison, type PhotosAValider, placeSous, raisonSousLaGrille, retirer, voisine, type VuePhoto } from "@/lib/clone-photos";
import { TC } from "@/lib/textes-clone";
import { ETEINT, OCCUPE } from "../gestes";
import { BTN, BTN2 } from "./styles";

// La carte des photos d'une annonce : la grille dans l'ordre où elles iront sur l'annonce, et le bas de la carte selon où en est
// leur envoi (lire, modifier, en route, refusée, coupé). En modification, la grille est un seul arrêt du tabulateur : les flèches
// choisissent, Alt et une flèche déplacent, Suppr retire ; à la souris, et au doigt après un appui long, la photo se glisse.

/** L'ordre en cours de modification, et la photo choisie : gardés par la file, même quand une autre carte est montrée. */
export type OrdrePhotos = { liste: readonly VuePhoto[]; choisie: string };
export const ordreDe = (liste: readonly VuePhoto[]): OrdrePhotos => ({ liste, choisie: liste[0].id });

const FLECHES = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"]);
/** L'appui long qui prend une photo au doigt ; avant, le doigt fait défiler. */
const APPUI_MS = 350;
/** Le pointeur a bougé : la souris prend la photo, le doigt renonce à l'appui long. */
const ECART = 6;
/** Près d'un bord, la grille défile sous la photo tenue. */
const BORD = 44;

type Prise = { id: string; pointeur: number; x: number; y: number; depart: OrdrePhotos; places: Cadre[]; taille: number };

/** Le premier parent qui défile en hauteur : la grille à l'ordinateur, le corps de la carte au téléphone. */
function defilant(el: HTMLElement | null): HTMLElement | null {
  for (let e = el; e; e = e.parentElement) if (/auto|scroll/.test(getComputedStyle(e).overflowY)) return e;
  return null;
}

export function GrillePhotos({ photos, ordre, changer, attend }: { photos: PhotosAValider; ordre: OrdrePhotos | null; changer: (o: OrdrePhotos) => void; attend: boolean }) {
  const grille = useRef<HTMLUListElement>(null);
  const fantome = useRef<HTMLImageElement>(null);
  const [rang, setRang] = useState<number | null>(null);
  const [tenue, setTenue] = useState<{ id: string; taille: number } | null>(null);
  const edition = ordre !== null;
  const liste = ordre?.liste ?? photos.liste;
  const refus = photos.envoi?.etat === "refusee" ? photos.envoi : null;
  const choisie = ordre?.choisie ?? refus?.photo ?? null;
  const couverture = aCouverture(photos);
  // L'état du dernier rendu, lu par les gestes du pointeur (posés une fois pour toute la prise).
  const vif = useRef({ ordre, changer });
  useLayoutEffect(() => {
    vif.current = { ordre, changer };
  });
  // Le clavier a changé la photo choisie : le focus la suit, à sa nouvelle place.
  const suivre = useRef(false);
  const bouton = (id: string | null) => [...(grille.current?.children ?? [])].find((li) => (li as HTMLElement).dataset.photo === id)?.querySelector("button");
  useLayoutEffect(() => {
    if (!suivre.current) return;
    suivre.current = false;
    bouton(choisie)?.focus();
  });
  // La photo refusée, plus bas dans la grille : elle se montre.
  const refusee = refus?.photo;
  useEffect(() => {
    if (refusee) bouton(refusee)?.scrollIntoView({ block: "nearest" });
  }, [refusee]);

  const cadres = (): Cadre[] => [...(grille.current?.children ?? [])].map((li) => li.getBoundingClientRect());
  const touche = (e: React.KeyboardEvent) => {
    if (!ordre || attend || e.ctrlKey || e.metaKey) return;
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      suivre.current = true;
      return changer(retirer(ordre.liste, ordre.choisie));
    }
    if (!FLECHES.has(e.key)) return;
    e.preventDefault();
    const i = ordre.liste.findIndex((p) => p.id === ordre.choisie);
    const vers = voisine(cadres(), i, e.key);
    if (vers === i) return;
    suivre.current = true;
    changer(e.altKey ? { ...ordre, liste: deplacer(ordre.liste, ordre.choisie, vers) } : { ...ordre, choisie: ordre.liste[vers].id });
  };

  // La prise. Les emplacements sont mesurés une fois, au départ : ils ne dépendent que du rang, et la photo ne bat pas entre deux
  // places quand la couverture, plus grande, change de contenu.
  const fin = useRef<(() => void) | null>(null);
  useEffect(() => () => fin.current?.(), []);
  const prendre = useCallback((li: HTMLElement, id: string, e: { pointerId: number; x: number; y: number }, tactile: boolean) => {
    const o = vif.current.ordre;
    const g = grille.current;
    if (!o || !g) return;
    const boite = defilant(g);
    const zero = boite?.scrollTop ?? 0;
    const r = li.getBoundingClientRect();
    const prise: Prise = {
      id,
      pointeur: e.pointerId,
      x: e.x,
      y: e.y,
      depart: { ...o, choisie: id },
      places: [...g.children].map((c) => c.getBoundingClientRect()),
      taille: Math.min(r.width, 132),
    };
    vif.current.changer(prise.depart);
    setTenue({ id, taille: prise.taille });
    const placer = () => {
      if (fantome.current) fantome.current.style.transform = `translate3d(${prise.x - prise.taille / 2}px, ${prise.y - prise.taille / 2}px, 0)`;
      const vers = placeSous(prise.places, prise.x, prise.y + (boite?.scrollTop ?? 0) - zero);
      const ici = vif.current.ordre;
      if (vers < 0 || !ici) return;
      const suite = deplacer(ici.liste, id, vers);
      if (suite !== ici.liste) {
        vif.current.ordre = { liste: suite, choisie: id };
        vif.current.changer(vif.current.ordre);
      }
    };
    let image = 0;
    const defiler = () => {
      if (boite) {
        const b = boite.getBoundingClientRect();
        const pas = prise.y < b.top + BORD ? -6 : prise.y > b.bottom - BORD ? 6 : 0;
        if (pas) {
          boite.scrollTop += pas;
          placer();
        }
      }
      image = requestAnimationFrame(defiler);
    };
    image = requestAnimationFrame(() => {
      placer();
      defiler();
    });
    const bouge = (ev: PointerEvent) => {
      if (ev.pointerId !== prise.pointeur) return;
      prise.x = ev.clientX;
      prise.y = ev.clientY;
      placer();
    };
    const clore = (garder: boolean) => {
      cancelAnimationFrame(image);
      window.removeEventListener("pointermove", bouge);
      window.removeEventListener("pointerup", lacher);
      window.removeEventListener("pointercancel", annuler);
      window.removeEventListener("keydown", echap, true);
      window.removeEventListener("touchmove", retenir);
      fin.current = null;
      if (!garder) vif.current.changer(prise.depart);
      setTenue(null);
    };
    const lacher = (ev: PointerEvent) => ev.pointerId === prise.pointeur && clore(true);
    const annuler = (ev: PointerEvent) => ev.pointerId === prise.pointeur && clore(false);
    const echap = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape") return;
      ev.preventDefault();
      ev.stopPropagation();
      clore(false);
    };
    // Au doigt, la page défilerait sous la photo tenue.
    const retenir = (ev: TouchEvent) => ev.cancelable && ev.preventDefault();
    window.addEventListener("pointermove", bouge);
    window.addEventListener("pointerup", lacher);
    window.addEventListener("pointercancel", annuler);
    window.addEventListener("keydown", echap, true);
    if (tactile) window.addEventListener("touchmove", retenir, { passive: false });
    fin.current = () => clore(true);
  }, []);
  const appuyer = (e: React.PointerEvent<HTMLLIElement>, id: string) => {
    if (!edition || attend || !e.isPrimary || e.button !== 0 || fin.current) return;
    const li = e.currentTarget;
    const tactile = e.pointerType !== "mouse";
    const depart = { pointerId: e.pointerId, x: e.clientX, y: e.clientY };
    let minuterie: ReturnType<typeof setTimeout> | undefined;
    const arret = () => {
      clearTimeout(minuterie);
      window.removeEventListener("pointermove", bouge);
      window.removeEventListener("pointerup", arret);
      window.removeEventListener("pointercancel", arret);
      if (fin.current === arret) fin.current = null;
    };
    const bouge = (ev: PointerEvent) => {
      if (ev.pointerId !== depart.pointerId || Math.hypot(ev.clientX - depart.x, ev.clientY - depart.y) < ECART) return;
      arret();
      if (!tactile) prendre(li, id, { pointerId: ev.pointerId, x: ev.clientX, y: ev.clientY }, false);
    };
    fin.current = arret;
    window.addEventListener("pointermove", bouge);
    window.addEventListener("pointerup", arret);
    window.addEventListener("pointercancel", arret);
    if (tactile)
      minuterie = setTimeout(() => {
        arret();
        prendre(li, id, depart, true);
      }, APPUI_MS);
  };

  // Le rang annoncé après un déplacement, pas après un simple choix.
  const place = ordre ? ordre.liste.findIndex((p) => p.id === ordre.choisie) : -1;
  const ids = ordre?.liste.map((p) => p.id).join(",");
  const [dit, setDit] = useState<{ ids?: string; choisie: string | null; n: number; mot: string }>({ ids, choisie, n: liste.length, mot: "" });
  if (dit.ids !== ids || dit.choisie !== choisie)
    setDit({ ids, choisie, n: liste.length, mot: ordre && dit.ids !== undefined && dit.ids !== ids && dit.choisie === choisie && dit.n === liste.length ? TC.photos.rang(place + 1, liste.length) : "" });

  const vues = liste.map(vueDe);
  return (
    <>
      <ul ref={grille} className={edition ? "ph-ordre edition" : "ph-ordre"} onKeyDown={edition ? touche : undefined} onContextMenu={edition ? (e) => e.preventDefault() : undefined}>
        {liste.map((p, i) => {
          const enCause = refus?.photo === p.id;
          const grande = couverture && i === 0;
          const raison = enCause && !raisonSousLaGrille(refus.raison) ? motDeRaison(refus.raison) : null;
          const mot = raison ?? (grande ? TC.photos.couverture : null);
          const nom = TC.photos.rang(i + 1, liste.length, enCause ? motDeRaison(refus.raison) : (mot ?? undefined));
          return (
            <li key={p.id} data-photo={p.id} className={`ph${grande ? " couverture" : ""}${choisie === p.id ? " choisie" : ""}${tenue?.id === p.id ? " tenue" : ""}`} onPointerDown={edition ? (e) => appuyer(e, p.id) : undefined}>
              <button
                type="button"
                className="ph-vue"
                aria-label={nom}
                aria-pressed={ordre ? choisie === p.id : undefined}
                tabIndex={ordre && choisie !== p.id ? -1 : undefined}
                onClick={() => (ordre ? !attend && changer({ ...ordre, choisie: p.id }) : setRang(i))}
              >
                <ImagePhoto src={adresseVignette(p.id)} />
              </button>
              {mot && (
                <span className={raison ? "ph-mot err" : "ph-mot"} aria-hidden="true">
                  {mot}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {edition && (
        <p role="status" className="sr-only">
          {dit.mot}
        </p>
      )}
      <VoirPhotos photos={vues} rang={edition ? null : rang} aller={setRang} />
      {tenue &&
        createPortal(
          // eslint-disable-next-line @next/next/no-img-element -- la petite image déjà à l'écran, sous le pointeur
          <img ref={fantome} src={adresseVignette(tenue.id)} alt="" className="ph-tenue" style={{ width: tenue.taille, height: tenue.taille, transform: "translate3d(-999px, 0, 0)" }} />,
          document.body,
        )}
    </>
  );
}

/** Les gestes sur la photo choisie : quatre flèches et « Retirer ». Éteints au bord, et quand il ne reste qu'une photo. */
function Outils({ ordre, changer, attend }: { ordre: OrdrePhotos; changer: (o: OrdrePhotos) => void; attend: boolean }) {
  const { liste, choisie } = ordre;
  const i = liste.findIndex((p) => p.id === choisie);
  const d = liste.length - 1;
  const fleche = (nom: string, icone: "chevronGauche" | "chevronsGauche", droite: boolean, vers: number, eteint: boolean) => (
    <button
      type="button"
      aria-label={nom}
      title={nom}
      aria-disabled={attend || eteint}
      className={`${BTN2} ${OCCUPE} w-9 px-0! @max-[700px]:h-11 @max-[700px]:w-auto @max-[700px]:min-w-9 @max-[700px]:flex-[0_1_44px]!`}
      onClick={() => !attend && !eteint && changer({ ...ordre, liste: deplacer(liste, choisie, vers) })}
    >
      <IconeClone nom={icone} className={droite ? "size-4 -scale-x-100" : "size-4"} />
    </button>
  );
  return (
    <div role="toolbar" aria-label={TC.photos.choisie} className="ph-outils">
      {fleche(TC.photos.enPremier, "chevronsGauche", false, 0, i <= 0)}
      {fleche(TC.photos.avant, "chevronGauche", false, i - 1, i <= 0)}
      {fleche(TC.photos.apres, "chevronGauche", true, i + 1, i >= d)}
      {fleche(TC.photos.enDernier, "chevronsGauche", true, d, i >= d)}
      <button
        type="button"
        aria-disabled={attend || d < 1}
        className={`${BTN2} ${OCCUPE} ml-1.5 @max-[700px]:ml-auto @max-[700px]:h-11 @max-[700px]:flex-none!`}
        onClick={() => !attend && d > 0 && changer(retirer(liste, choisie))}
      >
        {TC.photos.retirer}
      </button>
    </div>
  );
}

function Avancement({ envoi }: { envoi: EnvoiPhotos }) {
  return (
    <div className="ph-avance" role="progressbar" aria-label={TC.envoiEnCours} aria-valuemin={0} aria-valuemax={envoi.total} aria-valuenow={envoi.faites} aria-valuetext={TC.photos.avancement(envoi.faites, envoi.total)}>
      <span>
        <i style={{ width: `${(envoi.faites / envoi.total) * 100}%` }} />
      </span>
      <span>{TC.photos.avancement(envoi.faites, envoi.total)}</span>
    </div>
  );
}

/** Le bas de la carte. `ajouter` : le geste (le « oui », ou sa reprise) ; `ecarter` n'est pas ici, c'est la croix de la carte. */
export function PiedPhotos({
  photos,
  ordre,
  changer,
  modifier,
  annuler,
  ajouter,
  ecarterRefusee,
  attend,
  eteinte,
  cadenas,
  modifierRef,
}: {
  photos: PhotosAValider;
  ordre: OrdrePhotos | null;
  changer: (o: OrdrePhotos) => void;
  modifier: () => void;
  annuler: () => void;
  ajouter: () => void;
  ecarterRefusee: () => void;
  attend: boolean;
  eteinte: boolean;
  cadenas: React.ReactNode;
  modifierRef: React.Ref<HTMLButtonElement>;
}) {
  const e = photos.envoi;
  const tel = "@max-[700px]:h-11";
  const actions = "flex justify-end gap-2.5";
  const geste = (mot: string) => (
    <button type="button" aria-disabled={attend || eteinte} className={`${BTN} ${eteinte ? ETEINT : OCCUPE} ${tel}`} onClick={ajouter}>
      {cadenas}
      {mot}
    </button>
  );
  if (e?.etat === "en_route" || e?.etat === "ajoutees") return <Avancement envoi={e} />;
  if (e?.etat === "refusee")
    return (
      <div className="flex flex-none flex-col gap-3">
        {raisonSousLaGrille(e.raison) && <p className="m-0 text-[14px] leading-5 text-c-rouge">{motDeRaison(e.raison)}</p>}
        <p role="status" className="m-0 text-[14px] leading-5 text-c-texte-2">
          {TC.photos.refusee}
        </p>
        <div className={actions}>
          {/* La seule photo : il n'en resterait aucune, la carte s'écarte. */}
          <button type="button" aria-disabled={attend || photos.liste.length < 2 || !e.photo} className={`${BTN} ${OCCUPE} ${tel}`} onClick={ecarterRefusee}>
            {TC.photos.retirerPhoto}
          </button>
        </div>
      </div>
    );
  if (e?.etat === "coupee")
    return (
      <div className="flex flex-none flex-col gap-3">
        <Avancement envoi={e} />
        <p role="status" className="m-0 text-[14px] leading-5 text-c-texte-2">
          {TC.photos.coupee}
        </p>
        <div className={actions}>{geste(TC.reessayer)}</div>
      </div>
    );
  if (ordre)
    return (
      <div className="ph-pied">
        <Outils ordre={ordre} changer={changer} attend={attend} />
        <div className={actions}>
          <button type="button" aria-disabled={attend} className={`${BTN2} ${OCCUPE} ${tel}`} onClick={annuler}>
            {TC.annuler}
          </button>
          {geste(TC.photos.ajouter)}
        </div>
      </div>
    );
  return (
    <div className={`${actions} flex-none`}>
      <button ref={modifierRef} type="button" aria-disabled={attend} className={`${BTN2} ${OCCUPE} ${tel}`} onClick={modifier}>
        {TC.modifier}
      </button>
      {geste(TC.photos.ajouter)}
    </div>
  );
}
