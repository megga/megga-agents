"use client";

import Link from "next/link";
import { useSelectedLayoutSegment } from "next/navigation";
import { Bandeau } from "@/components/admin/erreurs";
import { Icone, type NomIcone } from "@/components/admin/icones";
import { MarqueDossierOuvert, MarquePagePleine } from "@/components/admin/rail-dossiers";
import { TA } from "@/lib/admin/textes";

// La liste d'Argent (toile Console MEGGA, C-Argent) et la place du dossier, comme les Clients. Large (1000 de cadre et plus) :
// les deux côte à côte, le mois en cours ouvert d'abord. Plus étroit : la liste à l'arrivée, le dossier dès qu'un élément
// est choisi (avec son retour).

export type ElementArgent = { segment: "mois" | "forfaits" | "tarifs"; icone: NomIcone; nom: string; sous: string; droite?: string };

const GROUPE = "mx-3 mt-3 mb-1 flex-none text-[13px] font-[500] text-faint first:mt-0.5";

/** actif : l'élément de l'adresse ; parDefaut : le mois en cours, ouvert d'office à côté de la liste sur un grand cadre seulement. */
function Ligne({ e, actif, parDefaut }: { e: ElementArgent; actif: boolean; parDefaut: boolean }) {
  return (
    <Link
      href={`/admin/argent/${e.segment}`}
      aria-current={actif ? "page" : undefined}
      data-defaut={parDefaut ? "" : undefined}
      className="group flex flex-none items-center gap-3.5 rounded-[14px] px-3 py-[11px] text-left transition-colors hover:bg-carte aria-[current=page]:bg-champ @min-[1000px]:data-[defaut]:bg-champ @max-[1000px]:aria-[current=page]:bg-transparent"
    >
      <span aria-hidden className="grid size-10 flex-none place-items-center rounded-xl bg-carte text-muted-ink group-hover:bg-eleve group-aria-[current=page]:bg-eleve @min-[1000px]:group-data-[defaut]:bg-eleve">
        <Icone nom={e.icone} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <b className="truncate text-[15px] leading-[22px] font-[500] text-ink">{e.nom}</b>
        <span className="truncate text-[13px] leading-[18px] text-muted-ink">{e.sous}</span>
      </span>
      {e.droite && <span className="flex-none text-[14px] font-[500] text-ink tabular-nums">{e.droite}</span>}
    </Link>
  );
}

export function CadreArgent({ mois, catalogue, erreur, children }: {
  mois: ElementArgent[];
  catalogue: ElementArgent[];
  erreur: string | null;
  children: React.ReactNode;
}) {
  const segment = useSelectedLayoutSegment();
  // Sans élément dans l'adresse, le mois en cours est ouvert sur un grand cadre ; sur un petit, la liste seule.
  const ouvert = segment !== null;
  const Titre = ouvert ? "h2" : "h1";
  return (
    <div className="flex h-full min-h-0 w-full">
      <section aria-label={TA.argent} className={"flex min-h-0 w-[344px] flex-none flex-col gap-3 px-3 pt-[22px] pb-3 @max-[1000px]:w-full " + (ouvert ? "@max-[1000px]:hidden" : "")}>
        <div className="flex min-h-10 items-center gap-2 pr-1 pl-2.5 @max-[700px]:pr-[52px]">
          <Titre className="m-0 min-w-0 flex-1 truncate text-[28px] leading-[35px] font-[500] tracking-[-0.84px] text-ink @max-[700px]:text-[24px] @max-[700px]:leading-[30px]">{TA.argent}</Titre>
        </div>
        {erreur && <Bandeau>{erreur}</Bandeau>}
        <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto [scrollbar-width:thin]">
          {mois.length > 0 && <span className={GROUPE}>{TA.mois}</span>}
          {mois.map((e) => <Ligne key={e.segment} e={e} actif={segment === e.segment} parDefaut={!ouvert} />)}
          <span className={GROUPE}>{TA.catalogue}</span>
          {catalogue.map((e) => <Ligne key={e.segment} e={e} actif={segment === e.segment} parDefaut={false} />)}
        </div>
      </section>
      <div className={"flex min-h-0 min-w-0 flex-1 py-3 pr-3 @max-[1000px]:px-2 @max-[700px]:py-1.5 " + (ouvert ? "" : "@max-[1000px]:hidden")}>
        {ouvert && <MarqueDossierOuvert />}
        {children}
      </div>
      <MarquePagePleine />
    </div>
  );
}

/** Le retour à la liste, quand le cadre est trop étroit pour les montrer côte à côte. */
export function RetourArgent() {
  return (
    <Link href="/admin/argent" className="-mb-1.5 -ml-2 hidden h-[38px] flex-none items-center gap-0.5 self-start rounded-full pr-3 pl-0.5 text-[15px] font-[500] text-ink hover:bg-champ @max-[1000px]:flex">
      <Icone nom="gauche" />
      {TA.retourArgent}
    </Link>
  );
}

/**
 * L'atelier ne répond pas : la liste d'Argent le dit. Sur un cadre étroit, où elle s'efface devant le dossier ouvert, le
 * dossier le dit à sa place (jamais les deux à l'écran).
 */
export function SansAtelier({ message }: { message: string }) {
  return (
    <div className="hidden min-h-0 w-full flex-1 flex-col gap-3.5 rounded-3xl bg-carte px-3.5 pt-1.5 pb-4 text-ink @max-[1000px]:flex">
      <RetourArgent />
      <Bandeau>{message}</Bandeau>
    </div>
  );
}

/** Le dossier d'un élément d'Argent : le retour, la tête (l'icône, le nom, la précision, des gestes à droite), le corps qui défile. */
export function DossierArgent({ icone, nom, sous, niveau, actions, children }: {
  icone: NomIcone;
  nom: string;
  sous: string;
  /** h1 quand le dossier est l'élément de l'adresse ; h2 quand il s'ouvre d'office à côté de la liste. */
  niveau: "h1" | "h2";
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const Titre = niveau;
  return (
    <article aria-label={nom} className="kd-entre flex min-h-0 w-full flex-1 flex-col gap-[18px] rounded-3xl bg-carte px-7 pt-6 text-ink @max-[700px]:gap-3.5 @max-[700px]:px-3.5 @max-[700px]:pt-1.5">
      <RetourArgent />
      <header className="flex min-h-[60px] flex-wrap items-center gap-4 @max-[700px]:gap-3">
        <span aria-hidden className="grid size-[60px] flex-none place-items-center rounded-[18px] bg-bg text-muted-ink @max-[700px]:size-12">
          <Icone nom={icone} className="size-6" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          <Titre className="m-0 truncate text-[22px] leading-[28px] font-[500] tracking-[-0.5px] @max-[700px]:text-[19px] @max-[700px]:leading-[25px]">{nom}</Titre>
          <span className="text-[14px] leading-[20px] text-muted-ink">{sous}</span>
        </div>
        {actions && <div className="flex items-center gap-2 @max-[700px]:w-full">{actions}</div>}
      </header>
      <div className="-mx-7 flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-7 pb-7 [scrollbar-width:thin] *:flex-none @max-[700px]:-mx-3.5 @max-[700px]:px-3.5 @max-[700px]:pb-[18px]">
        {children}
      </div>
    </article>
  );
}
