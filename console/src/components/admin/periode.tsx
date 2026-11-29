import Link from "next/link";
import type { Jours } from "@/lib/admin/atelier";
import { TA } from "@/lib/admin/textes";

// Le choix de la période (24 heures, 7 jours, 30 jours, glissantes comme l'atelier les compte), en liens : la période passe
// par l'adresse (?jours=). chemin peut porter d'autres paramètres (?tri=), gardés.

const PERIODES: { jours: Jours; texte: string }[] = [
  { jours: 1, texte: TA.periode24h },
  { jours: 7, texte: TA.periode7j },
  { jours: 30, texte: TA.periode30j },
];

/** glisse : la pilule du logiciel du clone, posée sur une carte, l'actif en bleu (Vue d'ensemble en Dossiers, lot D2). */
export function ChoixPeriode({ jours, chemin, glisse = false }: { jours: Jours; chemin: string; glisse?: boolean }) {
  const vers = (j: Jours) => `${chemin}${chemin.includes("?") ? "&" : "?"}jours=${j}`;
  if (glisse) {
    return (
      <nav aria-label={TA.periode} className="flex w-fit max-w-full gap-1 rounded-[22px] bg-carte p-1">
        {PERIODES.map((p) => (
          <Link
            key={p.jours}
            href={vers(p.jours)}
            aria-current={p.jours === jours ? "page" : undefined}
            className="flex h-9 flex-none items-center rounded-full px-3.5 text-[14px] font-[500] whitespace-nowrap text-muted-ink transition-colors hover:text-ink aria-[current=page]:bg-bleu aria-[current=page]:text-on-bleu"
          >
            {p.texte}
          </Link>
        ))}
      </nav>
    );
  }
  return (
    <nav aria-label={TA.periode} className="trait flex w-fit max-w-full gap-0.5 rounded-full bg-bg p-0.5">
      {PERIODES.map((p) => (
        <Link
          key={p.jours}
          href={vers(p.jours)}
          aria-current={p.jours === jours ? "page" : undefined}
          className="rounded-full px-3 py-1 text-[13px] font-semibold whitespace-nowrap text-muted-ink hover:text-ink aria-[current=page]:bg-ink aria-[current=page]:text-bg"
        >
          {p.texte}
        </Link>
      ))}
    </nav>
  );
}
