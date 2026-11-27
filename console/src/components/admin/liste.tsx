"use client";

import { Select } from "@base-ui/react/select";
import { cn } from "cn";
import { Icone } from "@/components/admin/icones";
import { TA } from "@/lib/admin/textes";

// Nos listes dessinées (règle de Julien du 17.11.2026 : jamais la liste du système ; toile Console MEGGA, .kd-choix et
// .kd-menu, lot D6) : un bouton qui montre la valeur et sa flèche fine, puis nos éléments sans contour, celui qui est choisi en
// gras avec sa coche. La liste de Base UI les porte : le clavier (flèches, Entrée, Échap, les premières lettres), la place à
// l'écran (sous le bouton, au-dessus s'il manque de la place, jamais coupée par une fenêtre qui défile) et le nom pour les
// lecteurs d'écran. Une longue liste (les pays) défile dedans.

/** Un choix de la liste : sa valeur, son nom. */
export type Choix<T> = { valeur: T; nom: string };

/** Le bouton d'une liste dans une fenêtre (.fen) : comme ses champs (CHAMP), la flèche fine à droite. */
export const BOUTON_LISTE = "h-[46px] w-full min-w-0 rounded-full bg-champ-5 pr-4 pl-[18px] text-[15px] text-ink";

/** « Changer » au bout d'une ligne d'un dossier (.kd-choix) : la valeur est écrite sur la ligne, la liste s'ouvre dessous. */
const CHANGER = "flex h-9 flex-none items-center gap-1.5 rounded-full bg-carte pr-2.5 pl-3.5 text-[13px] font-[500] text-ink hover:bg-champ data-popup-open:bg-champ";

export function Liste<T extends string | null>({ choix, valeur, onChoix, nom, id, bouton = BOUTON_LISTE, changer = false, placeholder, desactive = false }: {
  choix: readonly Choix<T>[];
  valeur: T;
  onChoix: (v: T) => void;
  /** Le nom de la liste, quand aucune étiquette (`<label htmlFor={id}>`) ne la nomme. */
  nom?: string;
  /** L'identifiant du bouton, pour son étiquette. */
  id?: string;
  /** L'allure du bouton : celle des champs qui l'entourent (BOUTON_LISTE dans une fenêtre). */
  bouton?: string;
  /** « Changer » au bout d'une ligne, au lieu de la valeur. */
  changer?: boolean;
  /** Ce que dit le bouton tant que rien n'est choisi (valeur null). */
  placeholder?: string;
  desactive?: boolean;
}) {
  return (
    <Select.Root<T>
      items={choix.map((c) => ({ value: c.valeur, label: c.nom }))}
      value={valeur}
      onValueChange={(v) => onChoix(v as T)}
      disabled={desactive}
    >
      <Select.Trigger
        id={id}
        aria-label={nom}
        className={changer ? CHANGER : cn("flex items-center gap-2 text-left disabled:text-faint", bouton)}
      >
        {changer ? TA.changer : <Select.Value placeholder={placeholder} className="min-w-0 flex-1 truncate data-placeholder:text-faint" />}
        <Icone nom="droite" className="size-4 flex-none text-faint" />
      </Select.Trigger>
      <Select.Portal>
        <Select.Positioner alignItemWithTrigger={false} side="bottom" align={changer ? "end" : "start"} sideOffset={8} collisionPadding={8} className="z-50 outline-none">
          <Select.Popup
            className={
              "flex origin-(--transform-origin) flex-col rounded-2xl bg-flottant p-1.5 shadow-doux outline-none transition-[opacity,translate,scale] duration-200 ease-[cubic-bezier(.22,1,.36,1)] data-ending-style:opacity-0 data-starting-style:-translate-y-1.5 data-starting-style:scale-[.96] data-starting-style:opacity-0 motion-reduce:transition-none " +
              (changer ? "w-[240px]" : "w-[max(240px,var(--anchor-width))]")
            }
          >
            <Select.List className="flex max-h-[min(300px,var(--available-height))] flex-col gap-0.5 overflow-y-auto outline-none [scrollbar-width:thin]">
              {choix.map((c) => (
                <Select.Item
                  key={String(c.valeur)}
                  value={c.valeur}
                  className="flex min-h-10 flex-none cursor-default items-center gap-3 rounded-[10px] px-3 py-2 text-[14px] leading-5 text-ink outline-none select-none data-highlighted:bg-champ-5 aria-selected:font-[600]"
                >
                  <Select.ItemText className="min-w-0 flex-1">{c.nom}</Select.ItemText>
                  <Select.ItemIndicator className="flex-none">
                    <Icone nom="ok" className="size-4" />
                  </Select.ItemIndicator>
                </Select.Item>
              ))}
            </Select.List>
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  );
}
