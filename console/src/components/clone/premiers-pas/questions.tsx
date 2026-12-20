"use client";

import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { IconeClone } from "@/components/clone/icones";
import { AVATAR, avatarValide, LIMITES, LIMITES_SURES, MASCOTTES, type Mascotte, prenomDuClone, type Regle } from "@/lib/clone-premiers-pas";
import { TC } from "@/lib/textes-clone";
import { Bouton, Ecran, Fa, LienDiscret, Pied } from "../onboarding/coquille";
import { CHOIX } from "./scenes";

// Les écrans de l'onboarding K, dans la coquille commune (pré-production validée par Julien le 20.12.2026, écrans 3, 5 et 6) :
// votre métier, votre clone et son avatar, ses limites ; vos outils (l'écran 4) sont dans outils.tsx. Chaque écran reçoit sa
// réponse et dit ce qui change ; le parcours (parcours.tsx) garde les réponses et passe d'un écran à l'autre.

const P = TC.premiersPas;

/**
 * Le fond d'une image transparente gardée en JPEG (Safari, sans WebP) : le fond de la zone de l'avatar, la place claire de la
 * coquille, lu dans la page (la variable --ob-place, onboarding.css).
 */
let FOND_JPEG = "";
function lireFond() {
  FOND_JPEG = getComputedStyle(document.documentElement).getPropertyValue("--ob-place").trim();
}

/**
 * « Son prénom », le même champ à « Votre clone » et à l'avatar : un prénom que la porte refuserait se dit sous le champ, tout
 * de suite, plutôt qu'après les questions.
 */
function ChampPrenom({ nom, ecrire, champ, requis }: { nom: string; ecrire: (v: string) => void; champ?: React.Ref<HTMLInputElement>; requis?: boolean }) {
  const refuse = prenomDuClone(nom) === false;
  return (
    <>
      <label className="ob-ch">
        <span className="ob-lib">{P.sonPrenom}</span>
        <input
          ref={champ}
          id="clone-prenom"
          type="text"
          autoComplete="off"
          spellCheck={false}
          maxLength={LIMITES.nom}
          value={nom}
          onChange={(e) => ecrire(e.target.value)}
          aria-required={requis || undefined}
          aria-invalid={refuse || undefined}
          aria-describedby={refuse ? "clone-prenom-refus" : undefined}
          className={`ob-in${refuse ? " ob-err" : ""}`}
        />
      </label>
      {refuse && (
        <p id="clone-prenom-refus" role="alert" className="ob-msg-err">
          {TC.nomInvalide}
        </p>
      )}
    </>
  );
}

/**
 * Votre clone : huit visages, aucun coché d'avance, et son prénom (facultatif : vide, le clone porte le nom de sa mascotte) ;
 * ou un avatar importé (sa sous-adresse). « Continuer » attend un visage, ou l'avatar et son prénom.
 */
export function ChoixClone({ choisi, avatar, nom, ecrireNom, choisir, versAvatar, continuer }: {
  /** La mascotte cochée ; aucune tant que rien n'est choisi, ou quand le clone est un avatar importé. */
  choisi: Mascotte | null;
  /** Le clone est l'avatar importé. */
  avatar: boolean;
  nom: string;
  ecrireNom: (v: string) => void;
  choisir: (m: Mascotte) => void;
  versAvatar: () => void;
  continuer: () => void;
}) {
  const groupe = useRef<HTMLDivElement>(null);
  const prenom = prenomDuClone(nom);
  const pret = prenom !== false && (!!choisi || (avatar && prenom !== null));
  // Un groupe de boutons radio : les flèches passent d'un visage à l'autre et le choisissent ; Tab n'entre que sur le choisi.
  function clavier(e: React.KeyboardEvent) {
    // Alt, Ctrl ou Cmd avec une flèche : le retour du navigateur, pas un autre visage.
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const pas = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!pas) return;
    e.preventDefault();
    // Au clavier, l'anneau du focus revient même après un clic (la classe « souris » de layout.tsx ne part qu'avec Tab).
    document.documentElement.classList.remove("souris");
    // Depuis le visage qui a la main (aucun n'est coché tant que rien n'est choisi).
    const ici = (e.target as HTMLElement).closest<HTMLElement>("[data-mascotte]")?.dataset.mascotte;
    const i = Math.max(0, MASCOTTES.indexOf((ici ?? choisi ?? MASCOTTES[0]) as Mascotte));
    const m = MASCOTTES[(i + pas + MASCOTTES.length) % MASCOTTES.length];
    choisir(m);
    groupe.current?.querySelector<HTMLButtonElement>(`[data-mascotte="${m}"]`)?.focus();
  }
  return (
    <Ecran
      titre={P.choisirClone}
      pied={
        <Pied gauche={<LienDiscret onClick={versAvatar}>{P.importerAvatar}</LienDiscret>}>
          <Bouton eteint={!pret} onClick={continuer}>
            {TC.continuer}
          </Bouton>
        </Pied>
      }
    >
      <div ref={groupe} role="radiogroup" aria-label={P.choisirClone} aria-required="true" onKeyDown={clavier} className="ob-masc">
        {MASCOTTES.map((m, i) => {
          const coche = m === choisi;
          return (
            <button key={m} type="button" role="radio" aria-checked={coche} data-mascotte={m} tabIndex={coche || (!choisi && i === 0) ? 0 : -1} onClick={() => choisir(m)}>
              <span className="ob-place">
                {/* eslint-disable-next-line @next/next/no-img-element -- une petite image fixe ; le nom est écrit dessous */}
                <img src={CHOIX[m].src} alt="" aria-hidden draggable={false} width={CHOIX[m].width} height={CHOIX[m].height} />
                <span className="ob-coche" aria-hidden="true">
                  <Fa nom="coche" />
                </span>
              </span>
              {m}
            </button>
          );
        })}
      </div>
      <ChampPrenom nom={nom} ecrire={ecrireNom} />
    </Ecran>
  );
}

/** Le navigateur sait-il écrire le WebP (Safari, non) ? Demandé une fois. */
let webp: boolean | null = null;
function ecritWebp(): boolean {
  if (webp === null) webp = document.createElement("canvas").toDataURL("image/webp").startsWith("data:image/webp");
  return webp;
}

/**
 * L'image choisie, réduite dans le navigateur (512 px de côté au plus) : en WebP ; sans WebP (Safari), une image opaque (une
 * photo) en JPEG, une image transparente en PNG, plus petite s'il le faut pour garder la transparence, puis en JPEG sur le
 * fond de la zone. Null si ce n'est pas une image que le navigateur sait lire, ou si elle reste trop lourde.
 */
async function reduire(f: File): Promise<string | null> {
  if (!f.type.startsWith("image/")) return null;
  const url = URL.createObjectURL(f);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const dessiner = (cote: number, fond?: string) => {
      const k = Math.min(1, cote / Math.max(img.naturalWidth, img.naturalHeight));
      const toile = document.createElement("canvas");
      toile.width = Math.max(1, Math.round(img.naturalWidth * k));
      toile.height = Math.max(1, Math.round(img.naturalHeight * k));
      const c = toile.getContext("2d");
      if (c && fond) {
        c.fillStyle = fond;
        c.fillRect(0, 0, toile.width, toile.height);
      }
      c?.drawImage(img, 0, 0, toile.width, toile.height);
      return toile;
    };
    const essai = (d: string, type: string) => (d.startsWith(`data:${type};`) && avatarValide(d) ? d : null);
    const toile = dessiner(AVATAR.cote);
    if (ecritWebp()) return essai(toile.toDataURL("image/webp", 0.86), "image/webp");
    const pixels = toile.getContext("2d")?.getImageData(0, 0, toile.width, toile.height).data;
    let transparente = false;
    for (let i = 3; pixels && i < pixels.length; i += 4)
      if (pixels[i] < 255) {
        transparente = true;
        break;
      }
    if (transparente)
      for (const cote of [AVATAR.cote, 384, 256]) {
        const d = essai(dessiner(cote).toDataURL("image/png"), "image/png");
        if (d) return d;
      }
    return essai(dessiner(AVATAR.cote, FOND_JPEG).toDataURL("image/jpeg", 0.86), "image/jpeg");
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** L'avatar : une image de la galerie (ou déposée sur l'ordinateur) devient le visage du clone, avec un prénom. */
export function Avatar({ image: imageInitiale, nom, ecrireNom, continuer }: {
  image: string | null;
  /** « Son prénom », le même que celui de l'écran « Votre clone » : obligatoire pour l'avatar. */
  nom: string;
  ecrireNom: (v: string) => void;
  continuer: (image: string) => void;
}) {
  const [image, setImage] = useState<string | null>(imageInitiale);
  const [survol, setSurvol] = useState(false);
  // Le nombre de refus : chacun est annoncé, même le deuxième de suite.
  const [refus, setRefus] = useState(0);
  const fichier = useRef<HTMLInputElement>(null);
  const champ = useRef<HTMLInputElement>(null);

  async function prendre(f: File | undefined) {
    setSurvol(false);
    if (!f) return;
    lireFond();
    const d = await reduire(f);
    if (!d) return setRefus((n) => n + 1);
    setRefus(0);
    setImage(d);
    // « Choisir une image » s'en va : la main passe au prénom.
    requestAnimationFrame(() => champ.current?.focus());
  }
  // Le prénom, obligatoire ici, que la porte acceptera.
  const pret = !!image && !!prenomDuClone(nom);

  return (
    <Ecran
      titre={P.avatarTitre}
      pied={
        image ? (
          <Pied gauche={<LienDiscret onClick={() => fichier.current?.click()}>{P.changerImage}</LienDiscret>}>
            <Bouton eteint={!pret} onClick={() => pret && continuer(image)}>
              {TC.continuer}
            </Bouton>
          </Pied>
        ) : (
          <Pied>
            <Bouton onClick={() => fichier.current?.click()}>{P.choisirImage}</Bouton>
          </Pied>
        )
      }
    >
      <input
        ref={fichier}
        type="file"
        accept="image/*"
        tabIndex={-1}
        aria-hidden
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          void prendre(f);
        }}
      />
      {/* La rangée et la colonne bornées à la zone : sans elles, max-h-full ne retient rien et une image haute est coupée. */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setSurvol(true);
        }}
        onDragLeave={() => setSurvol(false)}
        onDrop={(e) => {
          e.preventDefault();
          void prendre(e.dataTransfer.files[0]);
        }}
        className={`relative grid h-[240px] flex-none grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] place-items-center overflow-hidden rounded-[14px] transition-colors duration-200 ${survol ? "bg-hover text-muted-ink" : "bg-champ text-faint"}`}
      >
        {image ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- l'image locale choisie, encore dans le navigateur */}
            <img src={image} alt={P.avatarTitre} className="block max-h-full max-w-full object-contain motion-safe:animate-[av-entre_.4s_cubic-bezier(.22,1,.36,1)_both]" />
            {/* Une autre image refusée : l'image d'avant reste, le refus se dit en bas de la zone. */}
            {refus > 0 && (
              <span key={refus} role="alert" className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-[10px] bg-eleve px-3 py-1.5 text-[14px] leading-5 whitespace-nowrap text-rouge">
                {P.formatRefuse}
              </span>
            )}
          </>
        ) : (
          <span className="flex flex-col items-center gap-2.5">
            <IconeClone nom="image" className="size-11" />
            {refus > 0 && (
              <span key={refus} role="alert" className="text-[14px] leading-5 text-rouge">
                {P.formatRefuse}
              </span>
            )}
          </span>
        )}
      </div>
      <ChampPrenom nom={nom} ecrire={ecrireNom} champ={champ} requis />
    </Ecran>
  );
}

/**
 * Votre métier : en quelques mots, comme on le dirait. La carte haute (468 px), la zone en prend la place ; sa rangée du bas
 * garde la place du bouton « Dicter » (lot O4). « Continuer » attend un mot.
 */
export function Travail({ texte, ecrire, passer, continuer }: {
  texte: string;
  ecrire: (v: string) => void;
  passer: () => void;
  continuer: () => void;
}) {
  const vide = !texte.trim();
  return (
    <Ecran
      titre={P.travailTitre}
      haute
      pied={
        <Pied passer={<LienDiscret onClick={passer}>{TC.passer}</LienDiscret>}>
          <Bouton eteint={vide} onClick={continuer}>
            {TC.continuer}
          </Bouton>
        </Pied>
      }
    >
      <div className="ob-in ob-zone">
        <textarea
          id="premiers-pas-travail"
          aria-label={P.travail}
          maxLength={LIMITES.travail}
          value={texte}
          onChange={(e) => ecrire(e.target.value)}
          className="ob-vx-texte"
        />
        <div className="ob-vx-bas" />
      </div>
    </Ecran>
  );
}

/** La case de la pré-production (.case) : 20 px, liseré d'un point, noire une fois cochée ; fixe pour une protection. */
function Case({ coche, fixe = false, basculer, children }: { coche: boolean; fixe?: boolean; basculer: () => void; children: React.ReactNode }) {
  return (
    <label className="ob-case">
      <input type="checkbox" checked={coche} disabled={fixe} onChange={basculer} />
      <b>
        <Fa nom="coche" className="size-[11px] fill-current" />
      </b>
      <span>{children}</span>
    </label>
  );
}

/**
 * Ses limites : ce que le clone ne fait jamais seul. Les trois protections, cochées et fixes, puis les limites que les outils
 * cochés rendent possibles (`proposees`) ; « Autre règle » ouvre le champ de la règle écrite.
 */
export function Regles({ proposees, choisies, basculer, autre, ecrireAutre, passer, continuer }: {
  proposees: readonly Regle[];
  choisies: readonly Regle[];
  basculer: (r: Regle) => void;
  autre: string;
  ecrireAutre: (v: string) => void;
  passer: () => void;
  continuer: () => void;
}) {
  const [ouvert, setOuvert] = useState(autre !== "");
  const champ = useRef<HTMLInputElement>(null);
  return (
    <Ecran
      titre={P.reglesTitre}
      pied={
        <Pied passer={<LienDiscret onClick={passer}>{TC.passer}</LienDiscret>}>
          <Bouton onClick={continuer}>{TC.continuer}</Bouton>
        </Pied>
      }
    >
      <div className="ob-lignes">
        {proposees.map((r) => {
          const fixe = LIMITES_SURES.includes(r);
          return (
            <Case key={r} coche={fixe || choisies.includes(r)} fixe={fixe} basculer={() => basculer(r)}>
              {P.regles[r]}
            </Case>
          );
        })}
      </div>
      {ouvert ? (
        <label className="ob-ch">
          <span className="ob-lib">{P.autreRegle}</span>
          <input
            ref={champ}
            id="premiers-pas-regle"
            type="text"
            autoComplete="off"
            maxLength={LIMITES.autre}
            value={autre}
            onChange={(e) => ecrireAutre(e.target.value)}
            className="ob-in"
          />
        </label>
      ) : (
        <div>
          <button
            type="button"
            className="ob-puce ob-plus"
            onClick={() => {
              // Le champ prend la place de la puce, et la main.
              flushSync(() => setOuvert(true));
              champ.current?.focus();
            }}
          >
            <Fa nom="plus" />
            {P.autreRegle}
          </button>
        </div>
      )}
    </Ecran>
  );
}
