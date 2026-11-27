"use client";

import { useRouter } from "next/navigation";
import { Fragment, useState } from "react";
import { envoyer, refusDe } from "@/components/admin/envoyer";
import { Icone } from "@/components/admin/icones";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { TA } from "@/lib/admin/textes";

// Les gestes partagés des dossiers (toile Console MEGGA) : les boutons, les champs et les fenêtres comme ceux de la toile
// (.btn, .btn2, .fen), le « Changer » d'une ligne, le menu « … » d'une ligne ou d'une tête, et l'envoi d'un geste. Nés dans
// l'Équipe (lot D4), partagés depuis les Réglages et le dossier d'un client (lot D5).

/** Un bouton plein, au rouge de la mascotte (règle de Julien du 17.11.2026). */
export const PLEIN = "flex h-11 flex-none items-center justify-center rounded-full bg-marque px-5 text-[14px] font-[500] text-on-marque disabled:bg-champ disabled:text-faint";
/** Un bouton gris (.btn2). */
export const GRIS = "flex h-11 flex-none items-center justify-center rounded-full bg-champ px-5 text-[14px] font-[500] text-ink hover:bg-side";
/** Les mêmes, en petit (.kd-petit), sur une ligne ou dans le haut d'un bloc. */
export const PETIT_PLEIN = "flex h-9 flex-none items-center justify-center rounded-full bg-marque px-3.5 text-[13px] font-[500] text-on-marque disabled:bg-champ disabled:text-faint";
export const PETIT = "flex h-9 flex-none items-center justify-center rounded-full bg-champ px-3.5 text-[13px] font-[500] text-ink hover:bg-side disabled:text-faint";
/** Un champ de fenêtre. */
export const CHAMP = "h-[46px] w-full min-w-0 rounded-full bg-champ px-[18px] text-[15px] text-ink outline-none placeholder:text-faint";
/** Une fenêtre comme celles de la toile (.fen) : sur l'élevé, 28 de marge, le titre en 22 ; plus haute que l'écran, elle défile. */
export const FENETRE = "max-h-[calc(100dvh-2rem)] gap-[22px] overflow-y-auto rounded-2xl bg-eleve p-7 shadow-doux sm:max-w-[400px]";
export const TITRE = "text-[22px] leading-[28px] font-[500] tracking-[-0.6px]";
/** Un bouton gris de la tête d'un dossier (Retirer, Renommer, Supprimer), comme .btn2 de la toile. */
export const TETE = "flex h-11 flex-none items-center rounded-full bg-champ px-5 text-[14px] font-[500] hover:bg-side";

/**
 * Une fenêtre de la toile (.fen) : son titre, puis ce qu'elle porte (un formulaire et son bas). fige : elle ne se ferme ni par
 * Échap ni par un clic au-dehors (des codes de secours à noter ne doivent pas se perdre).
 */
export function Fenetre({ ouvert, onFermer, titre, fige = false, large = false, children }: {
  ouvert: boolean;
  onFermer: () => void;
  titre: string;
  fige?: boolean;
  /** Une fenêtre à plusieurs champs côte à côte (une règle d'alerte) : plus large. */
  large?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Dialog open={ouvert} disablePointerDismissal={fige} onOpenChange={(o) => !o && !fige && onFermer()}>
      <DialogContent showCloseButton={false} className={large ? FENETRE.replace("sm:max-w-[400px]", "sm:max-w-[560px]") : FENETRE}>
        <DialogTitle className={TITRE}>{titre}</DialogTitle>
        <DialogDescription className="sr-only">{titre}</DialogDescription>
        {children}
      </DialogContent>
    </Dialog>
  );
}

/** Un geste envoyé, la page relue ; un refus garde sa phrase pour l'écran. */
export function useGeste() {
  const router = useRouter();
  const [erreur, setErreur] = useState<string | null>(null);
  async function faire(url: string, methode: "POST" | "PUT" | "PATCH" | "DELETE", corps?: unknown, puis?: () => void) {
    setErreur(null);
    try {
      await envoyer(url, methode, corps);
      puis?.();
      router.refresh();
      return true;
    } catch (e) {
      setErreur(refusDe(e).erreur);
      return false;
    }
  }
  return { erreur, setErreur, faire, router };
}

/** Le bas d'une fenêtre : Annuler à gauche du geste, le geste plein à droite ; un lien discret tout à gauche (gauche). */
export function Bas({ onAnnuler, bouton, pret = true, envoi = false, gauche }: { onAnnuler: () => void; bouton: string; pret?: boolean; envoi?: boolean; gauche?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap-reverse items-center justify-end gap-2.5">
      {gauche && <div className="mr-auto">{gauche}</div>}
      <button type="button" onClick={onAnnuler} className={GRIS}>{TA.annuler}</button>
      <button type="submit" disabled={!pret || envoi} className={PLEIN}>{bouton}</button>
    </div>
  );
}

/** « Changer » sur une ligne du dossier : un petit bouton et sa flèche fine (.kd-choix). */
export function BoutonChanger({ nom, onClick }: { nom: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={nom} onClick={onClick} className="flex h-9 flex-none items-center gap-1.5 rounded-full bg-carte pr-2.5 pl-3.5 text-[13px] font-[500] text-ink hover:bg-champ">
      {TA.changer}
      <Icone nom="droite" className="size-4 text-faint" />
    </button>
  );
}

/** La coche d'une case. */
export function Coche() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className="size-4">
      <path d="M6 12.5l4 4 8-9" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Une case à cocher dessinée (pas celle du système), son nom à droite. */
export function Case({ coche, onChange, children }: { coche: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <button type="button" role="checkbox" aria-checked={coche} onClick={() => onChange(!coche)} className="flex items-center gap-3 self-start text-left text-[14px] text-ink">
      <span aria-hidden className={"grid size-[22px] flex-none place-items-center rounded-[7px] " + (coche ? "bg-bleu text-on-bleu" : "bg-champ text-transparent")}>
        <Coche />
      </span>
      {children}
    </button>
  );
}

/** Un choix parmi quelques valeurs, en pilules (rôle, périmètre, fin d'accès). */
export function Pilules<T extends string>({ nom, valeurs, valeur, onChoix }: { nom: string; valeurs: { id: T; nom: string; eteint?: boolean }[]; valeur: T; onChoix: (v: T) => void }) {
  return (
    <div role="radiogroup" aria-label={nom} className="flex flex-wrap gap-2">
      {valeurs.map((v) => (
        <button
          key={v.id}
          type="button"
          role="radio"
          aria-checked={v.id === valeur}
          disabled={v.eteint}
          onClick={() => onChoix(v.id)}
          className="h-[38px] rounded-full bg-champ px-3.5 text-[13.5px] font-[500] text-ink hover:bg-hover aria-checked:bg-bleu aria-checked:text-on-bleu disabled:text-faint disabled:hover:bg-champ"
        >
          {v.nom}
        </button>
      ))}
    </div>
  );
}

/** Un élément du menu « … » : un geste, en rouge s'il coupe ou retire ; separe : un trait avant lui. */
export type ElementMenu = { texte: string; faire: () => void; rouge?: boolean; separe?: boolean };

/**
 * Le menu « … » d'une ligne ou d'une tête (toile, .kd-menu) : nos propres éléments, sans contour, ceux qui coupent en rouge
 * sous un trait. Un clic au-dehors ou Échap le ferme ; choisir un élément le ferme avant le geste.
 */
export function MenuPlus({ nom, elements }: { nom: string; elements: ElementMenu[] }) {
  const [ouvert, setOuvert] = useState(false);
  if (!elements.length) return null;
  return (
    <div className="relative flex-none" onKeyDown={(e) => e.key === "Escape" && setOuvert(false)}>
      <button
        type="button"
        aria-label={nom}
        title={nom}
        aria-haspopup="menu"
        aria-expanded={ouvert}
        onClick={() => setOuvert(!ouvert)}
        className="grid size-10 place-items-center rounded-full text-muted-ink hover:bg-champ hover:text-ink aria-expanded:bg-champ aria-expanded:text-ink"
      >
        <Icone nom="plusDe" />
      </button>
      {ouvert && (
        <>
          <button type="button" tabIndex={-1} aria-label={TA.fermer} onClick={() => setOuvert(false)} className="fixed inset-0 z-[24] cursor-default" />
          <div role="menu" aria-label={nom} className="kd-entre absolute top-11 right-0 z-[25] flex w-[260px] flex-col gap-0.5 rounded-2xl bg-eleve p-1.5 shadow-doux">
            {elements.map((x, i) => (
              <Fragment key={i}>
                {x.separe && <span aria-hidden className="mx-2.5 my-1 h-(--fin) flex-none bg-(--trait)" />}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOuvert(false);
                    x.faire();
                  }}
                  className={"flex min-h-10 flex-none items-center rounded-[10px] px-3 py-2 text-left text-[14px] hover:bg-champ " + (x.rouge ? "text-rouge" : "text-ink")}
                >
                  {x.texte}
                </button>
              </Fragment>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
