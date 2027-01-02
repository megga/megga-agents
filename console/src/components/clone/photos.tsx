"use client";

import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { adressePhoto, adresseVignette } from "@/lib/clone-photos";
import { TC } from "@/lib/textes-clone";
import { IconeClone } from "./icones";
import { type CartePlateau, PlateauPieces } from "./pieces";

// Les photos d'une annonce (lib/clone-photos.ts) : carrées, recadrées au centre, dans le plateau de la conversation, dans la bulle
// du message et dans la carte d'« À valider ». Partout leur petite image ; un clic ouvre la photo entière, et l'on passe à la
// suivante aux flèches ou du doigt. Les styles sont dans globals.css (.ph-*) ; ceux de la fenêtre, ici (elle s'ouvre hors de la
// coquille).

/** Une photo à montrer : sa petite image, et l'original quand on l'a (sinon la petite, l'original étant effacé une fois ajouté). */
export type PhotoVue = { cle: string; petite: string | null; entiere?: string };
export const vueDe = (p: { id: string }): PhotoVue => ({ cle: p.id, petite: adresseVignette(p.id), entiere: adressePhoto(p.id) });

/** Une image refusée (la porte occupée) se redemande trois fois, en un peu plus d'une minute. */
const ESSAIS_MS = [4000, 12_000, 45_000];

/**
 * L'image d'une photo ; son emplacement gris reste tant qu'elle n'est pas là, ou si elle ne vient pas. Hors de l'écran, elle
 * n'est demandée qu'en y venant ; `aussitot` : sans cette attente.
 */
export function ImagePhoto({ src, ...reste }: { src: string | null; className?: string; aussitot?: boolean }) {
  return src ? <ImageEssayee key={src} src={src} {...reste} /> : null;
}
function ImageEssayee({ src, className, aussitot = false }: { src: string; className?: string; aussitot?: boolean }) {
  const [essai, setEssai] = useState(0);
  const [casse, setCasse] = useState(false);
  // Une image de ce navigateur n'a rien à redemander, et se charge aussitôt : son adresse peut lui être retirée plus tard.
  const locale = src.startsWith("blob:");
  useEffect(() => {
    if (!casse || locale || essai >= ESSAIS_MS.length) return;
    const t = setTimeout(() => {
      setEssai(essai + 1);
      setCasse(false);
    }, ESSAIS_MS[essai]);
    return () => clearTimeout(t);
  }, [casse, essai, locale]);
  if (casse) return null;
  // eslint-disable-next-line @next/next/no-img-element -- une petite image relayée par la console, jamais mise en cache
  return <img key={essai} loading={locale || aussitot ? undefined : "lazy"} src={src} alt="" draggable={false} decoding="async" className={className} onError={() => setCasse(true)} />;
}

/** Une photo du plateau ; `envoi` : son avancement, de 0 à 100, tant qu'elle n'est pas déposée. */
export type PhotoPlateau = { k: string; petite: string | null; envoi?: number };

/**
 * Le plateau quand des photos attendent : les documents et les refus sur leurs cartes, au-dessus ; les photos en grille, chacune
 * avec sa barre d'envoi et sa croix.
 */
export function PlateauPhotos({
  cartes,
  photos,
  retirerCarte,
  retirer,
  ouvrir,
  rendreFocus,
}: {
  cartes: readonly CartePlateau[];
  photos: readonly PhotoPlateau[];
  retirerCarte: (k: string) => void;
  retirer: (k: string) => void;
  ouvrir: (rang: number) => void;
  /** La dernière photo retirée, le focus n'a plus où aller ici ; `clavier` : retirée sans souris ni doigt. */
  rendreFocus: (clavier: boolean) => void;
}) {
  const grille = useRef<HTMLUListElement>(null);
  if (!photos.length) return <PlateauPieces pieces={cartes} retirer={retirerCarte} />;
  return (
    <div className="ph-plateau" role="group" aria-label={TC.pieces.plateau}>
      <PlateauPieces pieces={cartes} retirer={retirerCarte} dansGroupe />
      <ul ref={grille} className="ph-attente">
        {photos.map((p, i) => (
          <li key={p.k} className="ph">
            <button type="button" className="ph-vue" aria-label={TC.photos.rang(i + 1, photos.length)} onClick={() => ouvrir(i)}>
              <ImagePhoto src={p.petite} />
              {p.envoi !== undefined && (
                <span className="pj-barre" role="progressbar" aria-label={TC.pieces.envoi} aria-valuemin={0} aria-valuemax={100} aria-valuenow={p.envoi}>
                  <i style={{ "--p": `${p.envoi}%` } as React.CSSProperties} />
                </span>
              )}
            </button>
            <button
              type="button"
              className="ph-x"
              aria-label={TC.photos.retirerRang(i + 1)}
              onClick={(e) => {
                const clavier = e.detail === 0;
                retirer(p.k);
                // Le focus passe à la photo qui prend sa place.
                requestAnimationFrame(() => {
                  const l = grille.current?.children;
                  if (!l?.length) return rendreFocus(clavier);
                  l[Math.min(i, l.length - 1)].querySelector("button")?.focus({ preventScroll: true });
                });
              }}
            >
              <span>
                <IconeClone nom="retirer" className="size-4" />
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Les photos d'un message, dans une seule bulle : sept par rangée, la bulle se serre sur elles ; un clic ouvre la photo entière. */
export function GroupePhotos({ photos, ouvrir }: { photos: readonly PhotoVue[]; ouvrir: (rang: number) => void }) {
  return (
    <ul className="ph-groupe" aria-label={TC.pieces.plateau} style={{ "--n": Math.min(photos.length, 7) } as React.CSSProperties}>
      {photos.map((p, i) => (
        <li key={p.cle} className="ph">
          <button type="button" className="ph-vue" aria-label={TC.photos.rang(i + 1, photos.length)} onClick={() => ouvrir(i)}>
            <ImagePhoto src={p.petite} />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Une photo seule dans un message : la carte d'une photo jointe ; le clone n'en garde pas le nom, elle n'a pas de ligne. */
export function PhotoSeule({ photo, proportion, ouvrir }: { photo: PhotoVue; /** Largeur sur hauteur : la bulle a sa taille avant l'image. */ proportion: number; ouvrir: () => void }) {
  return (
    <span className="doc-msg photo" style={{ width: Math.round(180 * Math.min(16 / 9, Math.max(3 / 4, proportion))) }}>
      <button type="button" className="doc-ouvrir" aria-label={TC.photos.rang(1, 1)} onClick={ouvrir} />
      <span className="doc-vue">
        <ImagePhoto src={photo.petite} />
      </span>
    </span>
  );
}

const ROND =
  "grid size-9 flex-none place-items-center rounded-full border-0 bg-transparent text-c-texte-3 outline-none hover:bg-c-creux hover:text-c-texte focus-visible:shadow-[0_0_0_1px_var(--c-accent)] aria-disabled:cursor-default aria-disabled:bg-transparent aria-disabled:text-eteint-texte max-sm:size-11";
/** Un glissement du doigt d'au moins 40 points, plus large que haut, passe à la photo voisine. */
const GLISSE = 40;

/** La photo entière, et ses voisines : les flèches du clavier, celles de la fenêtre, ou un glissement du doigt. `rang` null : fermée. */
export function VoirPhotos({ photos, rang, aller }: { photos: readonly PhotoVue[]; rang: number | null; aller: (rang: number | null) => void }) {
  // La photo reste dessinée pendant que la fenêtre se referme.
  const [dernier, setDernier] = useState(0);
  if (rang !== null && rang !== dernier) setDernier(rang);
  const n = Math.min(rang ?? dernier, photos.length - 1);
  const p = photos[n];
  const depart = useRef<{ x: number; y: number } | null>(null);
  const passer = (de: number) => {
    if (rang !== null && photos[n + de]) aller(n + de);
  };
  return (
    <Dialog open={rang !== null && !!p} onOpenChange={(o) => !o && aller(null)}>
      <DialogContent
        showCloseButton={false}
        className="flex w-[calc(100%-32px)] max-w-[560px] flex-col gap-[14px] rounded-2xl p-[18px] sm:max-w-[560px]"
        onKeyDown={(e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
          e.preventDefault();
          passer(e.key === "ArrowLeft" ? -1 : 1);
        }}
      >
        {p && (
          <>
            <div className="flex items-center justify-between gap-3">
              <DialogTitle className="m-0 truncate text-[17px] leading-6 font-medium text-c-texte tabular-nums">{TC.photos.rang(n + 1, photos.length)}</DialogTitle>
              <DialogDescription className="sr-only">{TC.pieces.plateau}</DialogDescription>
              <div className="flex flex-none items-center gap-1">
                {photos.length > 1 && (
                  <>
                    <button type="button" aria-label={TC.photos.avant} title={TC.photos.avant} aria-disabled={n === 0} className={ROND} onClick={() => passer(-1)}>
                      <IconeClone nom="chevronGauche" className="size-4" />
                    </button>
                    <button type="button" aria-label={TC.photos.apres} title={TC.photos.apres} aria-disabled={n === photos.length - 1} className={ROND} onClick={() => passer(1)}>
                      <IconeClone nom="chevronGauche" className="size-4 -scale-x-100" />
                    </button>
                  </>
                )}
                <button type="button" aria-label={TC.pieces.fermerApercu} className={ROND} onClick={() => aller(null)}>
                  <IconeClone nom="retirer" className="size-5" />
                </button>
              </div>
            </div>
            {/* Une hauteur fixe : d'une photo large à une photo haute, la fenêtre et ses flèches ne bougent pas. */}
            <div
              className="flex h-[min(62vh,520px)] touch-pan-y items-center justify-center overflow-hidden rounded-2xl bg-c-creux select-none"
              onPointerDown={(e) => {
                depart.current = { x: e.clientX, y: e.clientY };
              }}
              onPointerCancel={() => {
                depart.current = null;
              }}
              onPointerUp={(e) => {
                const d = depart.current;
                depart.current = null;
                const dx = d ? e.clientX - d.x : 0;
                if (d && Math.abs(dx) >= GLISSE && Math.abs(dx) > Math.abs(e.clientY - d.y)) passer(dx > 0 ? -1 : 1);
              }}
            >
              <PhotoEntiere key={p.cle} photo={p} />
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** La petite image d'abord, déjà là, puis l'original par-dessus une fois chargé, au même endroit ; effacé depuis, la petite reste. */
function PhotoEntiere({ photo: p }: { photo: PhotoVue }) {
  const [prete, setPrete] = useState(false);
  const classe = "absolute inset-0 block size-full object-contain";
  return (
    <span className="relative block size-full">
      {!prete && <ImagePhoto src={p.petite} className={classe} aussitot />}
      {/* eslint-disable-next-line @next/next/no-img-element -- la même, en entier */}
      {p.entiere && <img src={p.entiere} alt="" draggable={false} decoding="async" onLoad={() => setPrete(true)} className={`${classe} ${prete ? "" : "invisible"}`} />}
    </span>
  );
}
