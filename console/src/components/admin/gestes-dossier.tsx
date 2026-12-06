"use client";

import { Menu } from "@base-ui/react/menu";
import { useRouter } from "next/navigation";
import { createContext, Fragment, useContext, useState } from "react";
import { envoyer, refusDe } from "@/components/admin/envoyer";
import { Icone, type NomIcone } from "@/components/admin/icones";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { TA } from "@/lib/admin/textes";

// Les gestes partagés des dossiers (toile Console MEGGA) : les boutons, les champs et les fenêtres comme ceux de la toile
// (.btn, .btn2, .fen), le « Changer » d'une ligne, le menu « … » d'une ligne ou d'une tête, et l'envoi d'un geste. Nés dans
// l'Équipe (lot D4), partagés depuis les Réglages et le dossier d'un client (lot D5). Dans une fenêtre, un champ ou un bouton
// gris prend champ-5 (trait-plein au survol) ; ailleurs, un bouton gris passe à champ-survol au survol (lot D6).

const Dossiers = createContext(false);

/**
 * La coquille de l'admin : les fenêtres partagées (useDemande, Confirmation, SecretUnique) y prennent le style de la toile
 * (.fen). Hors de l'admin (le clone, l'espace client), elles gardent le leur : les couleurs de la toile n'existent que sous
 * .dossiers.
 */
export function FenetresDossiers({ children }: { children: React.ReactNode }) {
  return <Dossiers.Provider value>{children}</Dossiers.Provider>;
}

/** Vrai dans la coquille de l'admin. */
export const useStyleDossiers = () => useContext(Dossiers);

/**
 * Un bouton plein, au bleu de la toile (règle ferme de Julien du 29.11.2026 : plus jamais le rouge d'avant), aux mesures
 * communes (28.11.2026) : 36 px de haut, 12 px de côté, Poppins 500 en 14 px.
 */
export const PLEIN = "flex h-9 flex-none items-center justify-center rounded-full bg-bleu px-3 text-[14px] font-[500] whitespace-nowrap text-on-bleu disabled:bg-champ-5 disabled:text-faint";
/** Un bouton gris d'une fenêtre (.fen .ko-btn2), aux mêmes mesures. */
export const GRIS = "flex h-9 flex-none items-center justify-center rounded-full bg-champ-5 px-3 text-[14px] font-[500] whitespace-nowrap text-ink hover:bg-trait-plein disabled:text-faint";
/** Annuler, ou un geste discret à gauche du bas d'une fenêtre (.ko-lien) : un mot gris, sans fond. */
export const LIEN = "flex h-9 flex-none items-center text-[14px] font-[500] whitespace-nowrap text-muted-ink hover:text-ink disabled:text-faint";
/** Les mêmes sur une ligne ou dans le haut d'un bloc (.ko-btn2 sur une ligne) : aux mesures communes, sur l'aplat de la ligne. */
export const PETIT_PLEIN = "flex h-9 flex-none items-center justify-center rounded-full bg-bleu px-3 text-[14px] font-[500] whitespace-nowrap text-on-bleu disabled:bg-champ disabled:text-faint";
export const PETIT = "flex h-9 flex-none items-center justify-center rounded-full bg-champ px-3 text-[14px] font-[500] whitespace-nowrap text-ink hover:bg-champ-survol disabled:text-faint";
/** Un champ de fenêtre (.ko-champ) : 40 px, arrondi 12, sans anneau au focus (console, Julien 02.12.2026). */
export const CHAMP = "h-10 w-full min-w-0 rounded-xl bg-champ-5 px-3.5 text-[14px] text-ink outline-none placeholder:text-faint";
/** Le nom d'un champ, au-dessus de lui (.kr-champ label). */
export const ETIQUETTE = "text-[13px] leading-5 font-[500] text-muted-ink";
/**
 * Une fenêtre comme celles de la toile (.ko-fen) : 440 de large au plus, 28 de marge (22 et 18 au téléphone), arrondie de 24,
 * 20 entre ses parties ; plus haute que l'écran, elle défile.
 */
export const FENETRE = "max-h-[calc(100dvh-2rem)] gap-5 overflow-y-auto rounded-[24px] bg-eleve p-7 text-ink shadow-[0_24px_48px_-12px_var(--ombre)] sm:max-w-[440px] max-[700px]:rounded-[20px] max-[700px]:px-[18px] max-[700px]:py-[22px]";
/** Le titre d'une fenêtre, au milieu (titres centrés, Julien 02.12.2026). */
export const TITRE = "text-center text-[20px] leading-7 font-[600] tracking-[-0.3px]";
/** Ce qu'une fenêtre dit sous son titre (l'adresse où part un code), en gris. */
export const SOUS_TITRE = "-mt-3 text-[13px] leading-5 text-muted-ink";
/** Un bouton gris de la tête d'un dossier (Retirer, Renommer, Supprimer), comme .btn2 de la toile. */
export const TETE = "flex h-9 flex-none items-center rounded-full bg-champ px-3 text-[14px] font-[500] hover:bg-champ-survol";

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
      <DialogContent showCloseButton={false} className={large ? FENETRE.replace("sm:max-w-[440px]", "sm:max-w-[560px]") : FENETRE}>
        <DialogTitle className={TITRE}>{titre}</DialogTitle>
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

/** La rangée du bas d'une fenêtre : les boutons à droite (règle de Julien du 27.11.2026), le bouton du geste au-dessus s'il faut passer à la ligne. */
export const RANGEE_BAS = "flex flex-wrap-reverse items-center justify-end gap-x-3 gap-y-2";

/** Le bas d'une fenêtre (.ko-fin) : Annuler en mot gris à gauche du geste, le geste plein à droite ; un lien discret tout à gauche (gauche). */
export function Bas({ onAnnuler, bouton, pret = true, envoi = false, gauche }: { onAnnuler: () => void; bouton: string; pret?: boolean; envoi?: boolean; gauche?: React.ReactNode }) {
  return (
    <div className={RANGEE_BAS}>
      {gauche && <div className="mr-auto">{gauche}</div>}
      <button type="button" onClick={onAnnuler} className={LIEN}>{TA.annuler}</button>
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

/** Une case à cocher dessinée (pas celle du système), son nom à droite ; dans une fenêtre, sur champ-5 comme ses champs. */
export function Case({ coche, onChange, children }: { coche: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <button type="button" role="checkbox" aria-checked={coche} onClick={() => onChange(!coche)} className="flex items-center gap-3 self-start text-left text-[14px] text-ink">
      <span aria-hidden className={"grid size-[22px] flex-none place-items-center rounded-[7px] " + (coche ? "bg-bleu text-on-bleu" : "bg-champ-5 text-transparent")}>
        <Coche />
      </span>
      {children}
    </button>
  );
}

/**
 * Un choix parmi quelques valeurs, en pilules (rôle, périmètre, fin d'accès, la façon de créer). Au clavier, comme des boutons
 * radio : un seul arrêt de tabulation (le choisi), les flèches passent au suivant et le choisissent, Début et Fin au premier
 * et au dernier (lot D6).
 */
export function Pilules<T extends string>({ nom, valeurs, valeur, onChoix }: { nom: string; valeurs: { id: T; nom: string; eteint?: boolean }[]; valeur: T; onChoix: (v: T) => void }) {
  const choisi = valeurs.findIndex((v) => v.id === valeur && !v.eteint);
  const arret = choisi >= 0 ? choisi : valeurs.findIndex((v) => !v.eteint);
  /** La flèche : la pilule suivante (ou précédente) qui n'est pas éteinte, en boucle ; elle est choisie et prend le focus. */
  function fleche(e: React.KeyboardEvent<HTMLButtonElement>, i: number) {
    const bout = e.key === "Home" ? valeurs.length - 1 : e.key === "End" ? 0 : null; // la recherche part du bout opposé
    const pas = e.key === "ArrowRight" || e.key === "ArrowDown" || e.key === "Home" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" || e.key === "End" ? -1 : 0;
    if (!pas) return;
    e.preventDefault();
    const depart = bout ?? i;
    for (let k = 1; k <= valeurs.length; k++) {
      const j = (depart + pas * k + valeurs.length * k) % valeurs.length;
      if (valeurs[j].eteint) continue;
      onChoix(valeurs[j].id);
      (e.currentTarget.parentElement?.children[j] as HTMLElement | undefined)?.focus();
      return;
    }
  }
  return (
    <div role="radiogroup" aria-label={nom} className="flex flex-wrap gap-2">
      {valeurs.map((v, i) => (
        <button
          key={v.id}
          type="button"
          role="radio"
          aria-checked={v.id === valeur}
          disabled={v.eteint}
          tabIndex={i === arret ? 0 : -1}
          onKeyDown={(e) => fleche(e, i)}
          onClick={() => onChoix(v.id)}
          className="h-[38px] rounded-full bg-champ-5 px-3.5 text-[13.5px] font-[500] text-ink hover:bg-trait-plein aria-checked:bg-bleu aria-checked:text-on-bleu disabled:text-faint disabled:hover:bg-champ-5"
        >
          {v.nom}
        </button>
      ))}
    </div>
  );
}

/** Un élément du menu « … » : un geste, en rouge s'il coupe ou retire ; separe : un trait avant lui ; son icône devant. */
export type ElementMenu = { texte: string; faire: () => void; rouge?: boolean; separe?: boolean; icone?: NomIcone };

/**
 * Le menu « … » d'une ligne ou d'une tête (toile, .kd-menu) : nos propres éléments, sans contour, ceux qui coupent en rouge
 * sous un trait. Le menu de Base UI le porte : au clavier, et à sa place à l'écran (au téléphone, une ligne range ses gestes
 * à gauche : le menu ne sort plus de l'écran). Choisir un élément le ferme avant le geste.
 */
/**
 * survol : le « … » ne paraît qu'au survol de sa ligne (LigneBloc, group/ligne) ou au clavier, ouvert, et toujours sur un écran
 * tactile (toile, .kr-plus ; Julien 17.11.2026 : les petites actions au survol).
 */
const AU_SURVOL = "opacity-0 transition-opacity duration-150 group-hover/ligne:opacity-100 group-focus-within/ligne:opacity-100 focus-visible:opacity-100 data-popup-open:opacity-100 [@media(hover:none)]:opacity-100";

export function MenuPlus({ nom, elements, survol = false }: { nom: string; elements: ElementMenu[]; survol?: boolean }) {
  if (!elements.length) return null;
  return (
    <Menu.Root>
      <Menu.Trigger
        aria-label={nom}
        title={nom}
        className={"grid size-9 flex-none place-items-center rounded-xl text-muted-ink hover:bg-champ hover:text-ink data-popup-open:bg-champ data-popup-open:text-ink " + (survol ? AU_SURVOL : "")}
      >
        <Icone nom="plusDe" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner side="bottom" align="end" sideOffset={4} collisionPadding={8} className="z-50 outline-none">
          <Menu.Popup
            aria-label={nom}
            className="flex w-[260px] max-w-[calc(100vw-16px)] origin-(--transform-origin) flex-col gap-0.5 rounded-2xl bg-flottant p-1.5 shadow-doux outline-none transition-[opacity,translate,scale] duration-200 ease-[cubic-bezier(.22,1,.36,1)] data-ending-style:opacity-0 data-starting-style:-translate-y-1.5 data-starting-style:scale-[.96] data-starting-style:opacity-0 motion-reduce:transition-none"
          >
            {elements.map((x, i) => (
              <Fragment key={i}>
                {x.separe && <Menu.Separator className="mx-2.5 my-1 h-(--fin) flex-none bg-(--trait)" />}
                <Menu.Item
                  onClick={x.faire}
                  className={"flex min-h-10 flex-none cursor-default items-center gap-2.5 rounded-[10px] px-3 py-2 text-left text-[14px] outline-none select-none data-highlighted:bg-champ-5 " + (x.rouge ? "text-rouge" : "text-ink")}
                >
                  {x.icone && <Icone nom={x.icone} className={"size-[18px] " + (x.rouge ? "" : "text-faint")} />}
                  {x.texte}
                </Menu.Item>
              </Fragment>
            ))}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
