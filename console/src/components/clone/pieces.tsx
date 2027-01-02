"use client";

import { useRef } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ACCEPTE, adresseDocument, type CodePiece, estPhoto, metaDe, type PieceVue, sansExtension } from "@/lib/clone-pieces";
import { TC } from "@/lib/textes-clone";
import { apercuDocument } from "./apercu-document";
import { IconeClone } from "./icones";

// Les pièces jointes d'un message (lot H), comme la toile « Logiciel du clone » (Main : .joindre, .pj-plateau, .doc-msg, .vd) :
// le trombone de la barre de saisie, qui ouvre le choix de fichier du navigateur ; le plateau des pièces au-dessus du champ, qui
// défile dans sa largeur ; chaque pièce envoyée dans sa bulle, avec sa barre d'envoi ; son aperçu, qui s'ouvre d'un clic. Une
// image se montre elle-même (avant l'envoi, depuis le navigateur ; ensuite, le document que le clone en garde) ; un autre
// document, sa page dessinée. Les styles sont dans globals.css (.pj-*, .doc-*) ; ceux de l'aperçu, ici (il s'ouvre hors de la
// coquille).

/** Une pièce choisie, qui attend l'envoi : son fichier, son nom relu, sa taille, son image (src) et son propre refus. */
export type PieceChoisie = { k: string; fichier: File; nom: string; taille: number; src?: string; code: CodePiece | null };

/** La vignette d'une pièce : l'image elle-même quand on l'a, sinon sa page dessinée (la toile, apercuDoc). */
function vignette(p: { id?: number; nom: string; src?: string }): string {
  if (p.src) return p.src;
  if (p.id !== undefined && estPhoto(p.nom)) return adresseDocument(p.id);
  return apercuDocument({ nom: p.nom });
}

/** Une image du clone illisible (supprimée, la porte en panne) : sa page dessinée à la place, une fois. */
function sinonDessin(nom: string) {
  return (e: React.SyntheticEvent<HTMLImageElement>) => {
    const dessin = apercuDocument({ nom });
    if (e.currentTarget.getAttribute("src") !== dessin) e.currentTarget.src = dessin;
  };
}

/** Le trombone (la toile, .rond.joindre) et le choix de fichier du navigateur, filtré sur les types acceptés. */
export function BoutonJoindre({ choisir, avant }: { choisir: (fichiers: File[]) => void; /** Ce qui se prépare pendant que le titulaire choisit. */ avant?: () => void }) {
  const champ = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        type="button"
        aria-label={TC.pieces.joindre}
        title={TC.pieces.joindre}
        onClick={() => {
          avant?.();
          champ.current?.click();
        }}
        className="joindre grid size-10 flex-none place-items-center rounded-full border-0 bg-transparent text-c-texte-2 hover:bg-c-creux hover:text-c-texte"
      >
        <IconeClone nom="trombone" className="size-5" />
      </button>
      <input
        ref={champ}
        type="file"
        multiple
        accept={ACCEPTE}
        tabIndex={-1}
        aria-hidden
        className="sr-only"
        onChange={(e) => {
          const l = Array.from(e.target.files ?? []);
          // Le même fichier peut être choisi de nouveau après l'avoir retiré.
          e.target.value = "";
          if (l.length) choisir(l);
        }}
      />
    </>
  );
}

/** Une carte du plateau ; `refus` : ce qu'elle dit à la place de sa ligne. */
export type CartePlateau = { k: string; nom: string; taille: number; src?: string; refus: string | null };

/** Le plateau des pièces avant l'envoi : leur page, leur nom, leur genre et leur taille, ou leur refus ; chacune se retire. */
export function PlateauPieces({ pieces, retirer, dansGroupe = false }: { pieces: readonly CartePlateau[]; retirer: (k: string) => void; /** Dans un plateau qui porte déjà son nom. */ dansGroupe?: boolean }) {
  if (!pieces.length) return null;
  return (
    <div className="pj-plateau" role="list" aria-label={dansGroupe ? undefined : TC.pieces.plateau}>
      {pieces.map((p) => (
        <div key={p.k} className={p.refus ? "pj err" : "pj"} role="listitem">
          <span className="pj-ap">
            {/* eslint-disable-next-line @next/next/no-img-element -- une page dessinée en SVG, ou l'image choisie, déjà là */}
            <img src={apercuDocument({ nom: p.nom, src: p.src })} alt="" />
          </span>
          <span className="f-doc-txt">
            <b>{sansExtension(p.nom)}</b>
            <span className={p.refus ? "err" : undefined}>{p.refus ?? metaDe(p)}</span>
          </span>
          <button type="button" className="pj-x" aria-label={TC.pieces.retirer(sansExtension(p.nom))} onClick={() => retirer(p.k)}>
            <IconeClone nom="retirer" className="size-4" />
          </button>
        </div>
      ))}
    </div>
  );
}

/**
 * Une pièce dans sa bulle : sa vignette, son nom, son genre et sa taille ; pendant l'envoi, sa barre. Un clic ouvre son aperçu
 * (la toile, .doc-ouvrir).
 */
export function PieceMessage({ piece, envoi, ouvrir }: { piece: Pick<PieceVue, "id" | "nom" | "taille" | "src">; envoi?: number; ouvrir?: () => void }) {
  return (
    <span className={estPhoto(piece.nom) ? "doc-msg photo" : "doc-msg"}>
      {ouvrir && <button type="button" className="doc-ouvrir" aria-label={TC.pieces.ouvrir(sansExtension(piece.nom))} onClick={ouvrir} />}
      <span className="doc-vue">
        {/* eslint-disable-next-line @next/next/no-img-element -- une page dessinée en SVG, ou l'image relayée par la console */}
        <img src={vignette(piece)} alt="" onError={sinonDessin(piece.nom)} />
      </span>
      <span className="doc-pied f-doc-txt">
        <b>{sansExtension(piece.nom)}</b>
        <span>{metaDe(piece)}</span>
      </span>
      {envoi !== undefined && envoi < 100 && (
        <span className="pj-barre" role="progressbar" aria-label={TC.pieces.envoi} aria-valuemin={0} aria-valuemax={100} aria-valuenow={envoi}>
          <i style={{ "--p": `${envoi}%` } as React.CSSProperties} />
        </span>
      )}
    </span>
  );
}

/**
 * L'aperçu d'une pièce (la toile, .fen.vd) : son nom et sa ligne, puis l'image, ou la page dessinée d'un document. Le voile
 * sans flou et la fenêtre pleine du logiciel (globals.css, html.logiciel-actif) ; Échap ou un clic sur le voile la ferment.
 */
export function ApercuPiece({ piece, ouvert, fermer }: { piece: PieceVue | null; ouvert: boolean; fermer: () => void }) {
  const photo = !!piece && estPhoto(piece.nom);
  return (
    <Dialog open={ouvert && !!piece} onOpenChange={(o) => !o && fermer()}>
      <DialogContent showCloseButton={false} className="flex w-[calc(100%-32px)] max-w-[560px] flex-col gap-[14px] rounded-2xl p-[18px] sm:max-w-[560px]">
        {piece && (
          <>
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 flex-col">
                <DialogTitle className="m-0 truncate text-[17px] leading-6 font-medium text-c-texte">{sansExtension(piece.nom)}</DialogTitle>
                <DialogDescription className="m-0 text-[13px] leading-[18px] text-c-texte-3">{metaDe(piece)}</DialogDescription>
              </div>
              <button
                type="button"
                aria-label={TC.pieces.fermerApercu}
                onClick={fermer}
                className="grid size-9 flex-none place-items-center rounded-full border-0 bg-transparent text-c-texte-3 outline-none hover:bg-c-creux hover:text-c-texte focus-visible:shadow-[0_0_0_1px_var(--c-accent)]"
              >
                <IconeClone nom="retirer" className="size-5" />
              </button>
            </div>
            <div className="flex max-h-[min(62vh,520px)] items-center justify-center overflow-hidden rounded-2xl bg-c-creux p-5">
              <div className={photo ? "flex aspect-[4/3] w-full overflow-hidden rounded-[10px] bg-[var(--c-blanc)]" : "flex aspect-[1/1.3] w-[min(100%,360px)] overflow-hidden rounded-[6px] bg-[var(--c-blanc)]"}>
                {/* eslint-disable-next-line @next/next/no-img-element -- une page dessinée en SVG, ou l'image relayée par la console */}
                <img src={vignette(piece)} alt="" onError={sinonDessin(piece.nom)} className={photo ? "block size-full object-cover" : "block size-full object-contain"} />
              </div>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
