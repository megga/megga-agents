"use client";

import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { Tete } from "@/components/console/tete";

// Le cadre d'un rail à entrées (l'ancien rail de l'admin, d'avant les Dossiers) : la tête de la mascotte, les entrées, le
// menu du compte en bas. Sous 760 px, les icônes seules. Il sert au menu de l'espace du client (components/console/rail-espace.tsx).

/** Un rail à entrées : la tête de la mascotte et son titre, les entrées (on : l'active), le menu du compte en bas. */
export function RailEntrees({ aria, titre, entrees, compte }: {
  aria: string;
  titre: string;
  entrees: { href: string; texte: string; Icone: LucideIcon; on: boolean }[];
  compte: React.ReactNode;
}) {
  return (
    <nav aria-label={aria} className="trait-r relative flex w-[304px] flex-none flex-col gap-2 overflow-y-auto bg-side pt-4 [scrollbar-width:none] max-[760px]:w-[76px]">
      <div className="flex flex-none items-center gap-3 px-[22px] pb-1 max-[760px]:justify-center max-[760px]:px-0">
        <Tete couleur={0} yeux={0} className="w-[46px] flex-none" />
        <b className="truncate text-[16px] font-extrabold tracking-[-0.01em] max-[760px]:hidden">{titre}</b>
      </div>
      <div className="flex w-full flex-none flex-col gap-0.5 px-2.5 max-[760px]:px-2">
        {entrees.map(({ href, texte, Icone, on }) => (
          <Link
            key={href}
            href={href}
            title={texte}
            aria-current={on ? "page" : undefined}
            className={
              "flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-[15px] max-[760px]:justify-center max-[760px]:px-0 " +
              (on ? "bg-bg font-extrabold text-ink shadow-doux" : "font-bold text-muted-ink hover:bg-hover hover:text-ink")
            }
          >
            <Icone aria-hidden className="size-5 flex-none" strokeWidth={1.9} />
            <span className="truncate max-[760px]:sr-only">{texte}</span>
          </Link>
        ))}
      </div>
      {compte}
    </nav>
  );
}
