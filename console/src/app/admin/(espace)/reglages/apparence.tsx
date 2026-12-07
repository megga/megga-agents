"use client";

import { Bloc, HautBloc } from "@/components/admin/dossiers";
import { basculerTheme } from "@/components/admin/vague-theme";
import { T } from "@/lib/textes";
import { choisirTheme, THEMES, useTheme } from "./theme";

// Le thème de l'admin (lot D5), qui quitte le menu du compte : clair, sombre, ou comme l'appareil, en pilules comme le choix
// du logiciel ; un choix de réglage, appliqué au clic, sans question (règle de Julien du 26.11.2026). Au clavier, comme des
// boutons radio : un seul arrêt de tabulation, les flèches passent au suivant et le choisissent (lot D6). Au clic, la même
// vague que la bascule de la barre (vague-theme.ts), depuis la pilule ; pilules de la toile (32 de haut, 14 de côté, 13,5).
export function ChoixTheme() {
  const theme = useTheme();
  const arret = Math.max(0, THEMES.findIndex((t) => t.id === theme));
  function fleche(e: React.KeyboardEvent<HTMLButtonElement>, i: number) {
    const pas = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!pas) return;
    e.preventDefault();
    const j = (i + pas + THEMES.length) % THEMES.length;
    choisirTheme(THEMES[j].id);
    (e.currentTarget.parentElement?.children[j] as HTMLElement | undefined)?.focus();
  }
  return (
    <Bloc>
      <HautBloc titre={T.theme} />
      <div role="radiogroup" aria-label={T.theme} className="flex max-w-full flex-wrap gap-1 self-start rounded-[40px] bg-(--k-sur) p-1">
        {THEMES.map((t, i) => (
          <button
            key={t.texte}
            type="button"
            role="radio"
            aria-checked={theme !== undefined && theme === t.id}
            tabIndex={i === arret ? 0 : -1}
            onKeyDown={(e) => fleche(e, i)}
            onClick={(e) => basculerTheme(t.id, e.currentTarget)}
            className="flex h-8 flex-none items-center rounded-full px-3.5 text-[13.5px] font-[500] whitespace-nowrap text-muted-ink transition-colors not-aria-checked:hover:bg-[color-mix(in_srgb,var(--k-sur)_88%,var(--ink))] hover:text-ink aria-checked:bg-bleu aria-checked:text-on-marque"
          >
            {t.texte}
          </button>
        ))}
      </div>
    </Bloc>
  );
}
