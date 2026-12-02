"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef } from "react";
import { Icone, type NomIcone } from "@/components/admin/icones";
import { initiale } from "@/components/console/avatar";
import { Tete } from "@/components/console/tete";
import { actifSi, EnRoute, FournirBarre, useActif } from "@/components/admin/lien-en-route";
import { pageDe, sectionDe, type EntreeSection, type Section } from "@/lib/admin/sections";
import { TA } from "@/lib/admin/textes";
import { estAdressePhoto } from "@/lib/photo-adresse";

// Le rail de la console Dossiers (toile Console MEGGA, choix de Julien du 27.11.2026) : la tête, les cinq sections en icônes
// Iconly, l'engrenage des Réglages en bas (Mon compte, Apparence, Se déconnecter y sont ; plus de menu du compte, lot D5).
// Sous 700 de large, il devient la barre du bas (libellés sous les icônes) et le visage du membre, en haut à droite, mène aux
// Réglages. Les sections et leurs pages viennent du serveur (sectionsRail), bornées aux droits. Une section cliquée prend
// l'allure de l'active tout de suite (EnRoute, data-actif ; aria-current reste à la page affichée) ; les liens ne préchargent
// rien : les pages de l'admin se rendent à la demande (garde.ts).

const ICONES: Record<Section, NomIcone> = { clients: "clients", vue: "vue", argent: "argent", journal: "journal", equipe: "equipe", reglages: "reglages" };

const ENTREE =
  "grid size-[46px] flex-none place-items-center rounded-[14px] text-muted-ink transition-colors hover:bg-eleve hover:text-ink data-actif:bg-champ data-actif:text-ink";
/** Sur un téléphone, une section de la barre du bas : l'icône, son nom dessous. */
const BARRE =
  " @max-[700px]:flex @max-[700px]:size-auto @max-[700px]:min-w-0 @max-[700px]:flex-1 @max-[700px]:flex-col @max-[700px]:items-center @max-[700px]:justify-center @max-[700px]:gap-1 @max-[700px]:rounded-none @max-[700px]:hover:bg-transparent @max-[700px]:data-actif:bg-transparent";
/** Les Réglages, en bas du rail ; sur un téléphone, le visage en haut à droite les ouvre (cinq sections en bas). */
const REGLAGES = " mt-auto @max-[700px]:hidden";

/** La coquille est ouverte : les fenêtres et les menus en portail prennent aussi les couleurs et la police de l'admin. */
export function ActiverDossiers({ classes }: { classes: string }) {
  useEffect(() => {
    const racine = document.documentElement;
    const ajoutees = ["dossiers-actif", ...classes.split(/\s+/).filter(Boolean)];
    racine.classList.add(...ajoutees);
    return () => racine.classList.remove(...ajoutees);
  }, [classes]);
  return null;
}

/**
 * Une marque qu'une page pose pour la coquille, lue en CSS par `:has()`. Rendue par le serveur, elle vaut dès le premier
 * affichage. La console garde les pages quittées, cachées (cacheComponents, React Activity) : une page cachée arrête ses
 * effets, et la marque s'y retire, pour qu'une page quittée ne décide pas de l'allure de la suivante ; revenue à l'écran, elle
 * se repose. useLayoutEffect : avant que l'écran ne se peigne, sans une image de travers.
 */
function Marque({ nom }: { nom: "data-dossier-ouvert" | "data-page-pleine" }) {
  const marque = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const m = marque.current;
    m?.setAttribute(nom, "");
    return () => m?.removeAttribute(nom);
  }, [nom]);
  return <span ref={marque} hidden {...{ [nom]: "" }} />;
}

/** Un dossier ouvert : au téléphone, le visage du compte en haut à droite s'efface devant lui (globals.css ; toile, lot D6). */
export const MarqueDossierOuvert = () => <Marque nom="data-dossier-ouvert" />;

/** Une page qui prend toute la place (liste et dossier, ou le bento) : la coquille retire sa colonne centrée (layout). */
export const MarquePagePleine = () => <Marque nom="data-page-pleine" />;

export function RailDossiers({ entrees, nom, image }: { entrees: EntreeSection[]; nom: string; image: string | null }) {
  const chemin = usePathname();
  const ici = sectionDe(entrees, chemin)?.section ?? null;
  const [active, signaler] = useActif<Section>(ici);
  const reglages = entrees.find((e) => e.section === "reglages");
  return (
    <FournirBarre value={signaler}>
      <nav
        aria-label={TA.railAdmin}
        className="flex w-[76px] flex-none flex-col items-center gap-1.5 bg-side pt-4 pb-3.5 @max-[700px]:h-[68px] @max-[700px]:w-full @max-[700px]:flex-row @max-[700px]:items-stretch @max-[700px]:gap-0 @max-[700px]:px-0.5 @max-[700px]:py-0"
      >
        <span className="mb-3 flex-none @max-[700px]:hidden">
          <Tete couleur={0} yeux={0} className="w-[42px]" />
        </span>
        {entrees.map((e) => (
          <Link
            key={e.section}
            href={e.href}
            prefetch={false}
            aria-label={e.texte}
            title={e.texte}
            aria-current={ici === e.section ? "page" : undefined}
            data-actif={actifSi(active === e.section)}
            className={ENTREE + (e.section === "reglages" ? REGLAGES : BARRE)}
          >
            <EnRoute cle={e.section} />
            <Icone nom={ICONES[e.section]} className="size-6" />
            <span aria-hidden className={"hidden text-[10.5px] leading-[14px] font-[500] tracking-[-0.15px] whitespace-nowrap" + (e.section === "reglages" ? "" : " @max-[700px]:block")}>{e.texte}</span>
          </Link>
        ))}
        {/* Le compte au téléphone (toile, .kd-compte) : le visage du membre mène aux Réglages, sauf quand on y est déjà ; il
            s'efface devant un dossier ouvert (globals.css). */}
        {reglages && ici !== "reglages" && (
          <Link
            href={reglages.href}
            prefetch={false}
            aria-label={TA.reglages}
            title={TA.reglages}
            data-actif={actifSi(active === "reglages")}
            className="kd-compte absolute top-3.5 right-3.5 z-20 hidden size-[38px] place-items-center overflow-hidden rounded-xl bg-ink text-[15px] font-[600] text-bg data-actif:invisible @max-[700px]:grid"
          >
            <EnRoute cle="reglages" />
            {estAdressePhoto(image) ? (
              // Une photo de la console, déjà réduite : next/image passerait sans le cookie de session.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={image!} alt="" className="size-full object-cover" />
            ) : (
              <span aria-hidden>{initiale(nom)}</span>
            )}
          </Link>
        )}
      </nav>
    </FournirBarre>
  );
}

/**
 * Les autres pages d'une section qui en a plusieurs (pas encore fondues dans ses dossiers), en raccourcis au-dessus de la page :
 * jamais celle où l'on est, que son titre nomme déjà. Celle qu'on clique prend l'allure du survol jusqu'à l'arrivée.
 */
export function SousPages({ entrees }: { entrees: EntreeSection[] }) {
  const chemin = usePathname();
  const [enRoute, signaler] = useActif<string>(null);
  const e = sectionDe(entrees, chemin);
  const ici = e && pageDe(e, chemin);
  const autres = ici ? e.pages.filter((p) => p.href !== ici.href) : [];
  if (!autres.length) return null;
  return (
    <FournirBarre value={signaler}>
      <nav aria-label={TA.sousPages} className="flex flex-none flex-wrap gap-1.5 px-8 pt-5 @max-[700px]:px-4 @max-[700px]:pt-3 @max-[700px]:pr-[100px]">
        {autres.map((p) => (
          <Link
            key={p.href}
            href={p.href}
            prefetch={false}
            data-actif={actifSi(enRoute === p.href)}
            className="flex h-9 items-center rounded-full bg-carte px-3.5 text-[14px] font-[500] whitespace-nowrap text-muted-ink transition-colors hover:bg-champ hover:text-ink data-actif:bg-champ data-actif:text-ink"
          >
            <EnRoute cle={p.href} />
            {p.texte}
          </Link>
        ))}
      </nav>
    </FournirBarre>
  );
}
