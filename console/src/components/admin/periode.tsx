"use client";

import Link from "next/link";
import { actifSi, EnRoute, FournirBarre, useActif } from "@/components/admin/lien-en-route";
import type { Jours } from "@/lib/admin/atelier";
import { TA } from "@/lib/admin/textes";

// Le choix de la période (24 heures, 7 jours, 30 jours, glissantes comme l'atelier les compte), en liens : la période passe
// par l'adresse (?jours=). chemin peut porter d'autres paramètres (?tri=), gardés. La période cliquée prend l'allure de
// l'active tout de suite (EnRoute, data-actif) ; aria-current reste à la page affichée. Rien n'est préchargé.

const PERIODES: { jours: Jours; texte: string }[] = [
  { jours: 1, texte: TA.periode24h },
  { jours: 7, texte: TA.periode7j },
  { jours: 30, texte: TA.periode30j },
];

/** glisse : la pilule du logiciel du clone, posée sur une carte, l'actif en bleu (Vue d'ensemble en Dossiers, lot D2). */
export function ChoixPeriode({ jours, chemin, glisse = false }: { jours: Jours; chemin: string; glisse?: boolean }) {
  const vers = (j: Jours) => `${chemin}${chemin.includes("?") ? "&" : "?"}jours=${j}`;
  const [montre, signaler] = useActif<string>(String(jours));
  const lien = (p: (typeof PERIODES)[number], classe: string) => (
    <Link
      key={p.jours}
      href={vers(p.jours)}
      prefetch={false}
      aria-current={p.jours === jours ? "page" : undefined}
      data-actif={actifSi(String(p.jours) === montre)}
      className={classe}
    >
      <EnRoute cle={String(p.jours)} />
      {p.texte}
    </Link>
  );
  return (
    <FournirBarre value={signaler}>
      {glisse ? (
        <nav aria-label={TA.periode} className="flex w-fit max-w-full gap-1 rounded-[22px] bg-carte p-1">
          {PERIODES.map((p) =>
            lien(p, "flex h-9 flex-none items-center rounded-full px-3.5 text-[14px] font-[500] whitespace-nowrap text-muted-ink transition-colors hover:text-ink data-actif:bg-bleu data-actif:text-on-bleu"),
          )}
        </nav>
      ) : (
        <nav aria-label={TA.periode} className="trait flex w-fit max-w-full gap-0.5 rounded-full bg-bg p-0.5">
          {PERIODES.map((p) =>
            lien(p, "rounded-full px-3 py-1 text-[13px] font-semibold whitespace-nowrap text-muted-ink hover:text-ink data-actif:bg-ink data-actif:text-bg"),
          )}
        </nav>
      )}
    </FournirBarre>
  );
}
