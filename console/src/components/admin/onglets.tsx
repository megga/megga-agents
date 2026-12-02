"use client";

import Link from "next/link";
import { actifSi, EnRoute, FournirBarre, useActif } from "@/components/admin/lien-en-route";

// Des onglets en liens, en pilules comme le choix qui glisse du logiciel du clone : chacun est une adresse, l'actif prend le
// bleu des boutons et il est marqué pour les lecteurs d'écran. Trop nombreux pour la largeur (les cinq d'un client sur un
// téléphone), ils restent sur une ligne qui défile du doigt, le dernier coupé au bord (toile, .kd-onglets-zone ; choix de
// Julien, lot D6). L'onglet cliqué prend le bleu tout de suite (EnRoute, data-actif) ; aria-current reste à la page affichée.
// Rien n'est préchargé : les pages de l'admin se rendent à la demande, et un lien préchargé ne dit pas qu'il est en route.

/** Les onglets qui portent une période (periode) la gardent : ?jours=1, 7 ou 30 de l'adresse ; autre chose n'est pas repris. */
export function avecPeriode(onglets: { href: string; texte: string; periode?: boolean }[], jours: string | null): { href: string; texte: string }[] {
  const garde = jours === "1" || jours === "7" || jours === "30";
  return onglets.map((o) => ({ href: o.periode && garde ? `${o.href}?jours=${jours}` : o.href, texte: o.texte }));
}

export function Onglets({ onglets, actif, nom, ref }: { onglets: { href: string; texte: string }[]; actif: string; nom?: string; ref?: React.Ref<HTMLElement> }) {
  const [montre, signaler] = useActif<string>(actif || null);
  return (
    <FournirBarre value={signaler}>
      <nav ref={ref} aria-label={nom} className="flex max-w-full gap-1 self-start overflow-x-auto rounded-[22px] bg-carte p-1 [scrollbar-width:none]">
        {onglets.map((o) => (
          <Link
            key={o.href}
            href={o.href}
            prefetch={false}
            aria-current={o.href === actif ? "page" : undefined}
            data-actif={actifSi(o.href === montre)}
            className="flex h-9 flex-none items-center rounded-full px-3.5 text-[14px] font-[500] whitespace-nowrap text-muted-ink transition-colors hover:text-ink data-actif:bg-bleu data-actif:text-on-marque"
          >
            <EnRoute cle={o.href} />
            {o.texte}
          </Link>
        ))}
      </nav>
    </FournirBarre>
  );
}
