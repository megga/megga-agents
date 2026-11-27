"use client";

import { Bloc, HautBloc } from "@/components/admin/dossiers";
import { T } from "@/lib/textes";
import { choisirTheme, THEMES, useTheme } from "./theme";

// Le thème de l'admin (lot D5), qui quitte le menu du compte : clair, sombre, ou comme l'appareil, en pilules comme le choix
// du logiciel ; un choix de réglage, appliqué au clic, sans question (règle de Julien du 26.11.2026).
export function ChoixTheme() {
  const theme = useTheme();
  return (
    <Bloc>
      <HautBloc titre={T.theme} />
      <div role="radiogroup" aria-label={T.theme} className="flex max-w-full flex-wrap gap-1 self-start rounded-[22px] bg-carte p-1">
        {THEMES.map((t) => (
          <button
            key={t.texte}
            type="button"
            role="radio"
            aria-checked={theme !== undefined && theme === t.id}
            onClick={() => choisirTheme(t.id)}
            className="flex h-9 flex-none items-center rounded-full px-3 text-[14px] font-[500] whitespace-nowrap text-muted-ink transition-colors hover:text-ink aria-checked:bg-bleu aria-checked:text-on-marque"
          >
            {t.texte}
          </button>
        ))}
      </div>
    </Bloc>
  );
}
