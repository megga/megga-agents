import Link from "next/link";

// Des onglets en liens, en pilules comme le choix qui glisse du logiciel du clone : chacun est une adresse, l'actif prend le
// bleu des boutons et il est marqué pour les lecteurs d'écran. Trop nombreux pour la largeur (les cinq d'un client sur un
// téléphone), ils passent à la ligne : aucun ne se cache hors du cadre, sans barre pour le dire.

/** Les onglets qui portent une période (periode) la gardent : ?jours=1, 7 ou 30 de l'adresse ; autre chose n'est pas repris. */
export function avecPeriode(onglets: { href: string; texte: string; periode?: boolean }[], jours: string | null): { href: string; texte: string }[] {
  const garde = jours === "1" || jours === "7" || jours === "30";
  return onglets.map((o) => ({ href: o.periode && garde ? `${o.href}?jours=${jours}` : o.href, texte: o.texte }));
}

export function Onglets({ onglets, actif, nom }: { onglets: { href: string; texte: string }[]; actif: string; nom?: string }) {
  return (
    <nav aria-label={nom} className="flex max-w-full flex-wrap gap-1 self-start rounded-[22px] bg-carte p-1">
      {onglets.map((o) => (
        <Link
          key={o.href}
          href={o.href}
          aria-current={o.href === actif ? "page" : undefined}
          className="flex h-9 flex-none items-center rounded-full px-3.5 text-[14px] font-[500] whitespace-nowrap text-muted-ink transition-colors hover:text-ink aria-[current=page]:bg-bleu aria-[current=page]:text-on-marque"
        >
          {o.texte}
        </Link>
      ))}
    </nav>
  );
}
