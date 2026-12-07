import Link from "next/link";
import { LienIntention } from "@/components/admin/lien-en-route";
import { Icone, type NomIcone } from "@/components/admin/icones";
import { MarqueDossierOuvert, MarquePagePleine } from "@/components/admin/rail-dossiers";
import { initiale } from "@/components/console/avatar";
import { estAdressePhoto } from "@/lib/photo-adresse";

// Les pièces de la console Dossiers que le Journal et l'Équipe partagent (toile Console MEGGA, lot D4) : le visage rond d'un
// membre, une ligne de liste, le titre d'un groupe, le retour à la liste, le dossier (sa tête, son corps qui défile), un bloc
// de lignes « clé, valeur ». Large (1000 de cadre et plus) : liste et dossier côte à côte ; plus étroit, l'un ou l'autre.

/** Le titre d'un groupe de la liste (Membres, Invitations, Aujourd'hui…). */
export const GROUPE = "mx-3 mt-3 mb-1 flex-none text-[13px] font-[500] text-faint first:mt-0.5";

/** Le visage rond d'un membre : sa photo de la console, sinon son initiale, blanc sur l'encre. taille : 40 ou 60. */
export function Visage({ nom, image, grand = false }: { nom: string; image?: string | null; grand?: boolean }) {
  const forme = grand ? "size-[60px] text-[22px] @max-[700px]:size-12 @max-[700px]:text-[18px]" : "size-10 text-[15px]";
  if (estAdressePhoto(image)) {
    // Une photo de la console, déjà réduite : next/image passerait sans le cookie de session.
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={image!} alt="" className={"flex-none rounded-full bg-side object-cover " + forme} />;
  }
  return <span aria-hidden className={"grid flex-none place-items-center rounded-full bg-ink font-[600] text-bg " + forme}>{initiale(nom)}</span>;
}

/** L'icône d'une ligne qui n'est pas une personne (une invitation, un rôle), dans sa case. */
export function CaseIcone({ nom, grand = false }: { nom: NomIcone; grand?: boolean }) {
  return grand ? (
    <span aria-hidden className="grid size-[60px] flex-none place-items-center rounded-[18px] bg-bg text-muted-ink @max-[700px]:size-12">
      <Icone nom={nom} className="size-6" />
    </span>
  ) : (
    <span aria-hidden className="grid size-10 flex-none place-items-center rounded-full bg-(--k-sur) text-muted-ink group-hover:bg-[color-mix(in_srgb,var(--k-sur)_88%,var(--ink))] group-aria-[current=page]:bg-[color-mix(in_srgb,var(--k-sur)_88%,var(--ink))] @min-[1000px]:group-data-[defaut]:bg-[color-mix(in_srgb,var(--k-sur)_88%,var(--ink))]">
      <Icone nom={nom} />
    </span>
  );
}

/**
 * Une ligne de la liste, en lien. actif : l'élément de l'adresse ; parDefaut : celui qui s'ouvre d'office à côté de la liste
 * sur un grand cadre. sousClasse : la couleur de la précision (un refus).
 */
export function LigneDossier({ href, actif, parDefaut = false, gauche, nom, sous, sousClasse = "text-muted-ink", droite }: {
  href: string;
  actif: boolean;
  parDefaut?: boolean;
  gauche: React.ReactNode;
  nom: string;
  sous?: string;
  sousClasse?: string;
  droite?: string;
}) {
  // Préchargée à l'intention (survol, focus, doigt posé), pas dès l'affichage : une liste de 6 à 9 lignes ne lance plus autant de
  // requêtes à l'ouverture de sa section (mesure du 06.12.2026).
  return (
    <LienIntention
      href={href}
      scroll={false}
      aria-current={actif ? "page" : undefined}
      data-defaut={parDefaut ? "" : undefined}
      className="group flex min-h-[68px] flex-none items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition-colors hover:bg-(--k-sur) aria-[current=page]:bg-(--k-sur) @min-[1000px]:data-[defaut]:bg-(--k-sur) @max-[1000px]:aria-[current=page]:bg-transparent"
    >
      {gauche}
      <span className="flex min-w-0 flex-1 flex-col">
        <b className="truncate text-[15px] leading-[22px] font-[500] text-ink">{nom}</b>
        {sous && <span className={"truncate text-[13px] leading-[18px] " + sousClasse}>{sous}</span>}
      </span>
      {droite && <span className="flex-none text-[13px] text-faint tabular-nums">{droite}</span>}
    </LienIntention>
  );
}

/**
 * L'écran liste et dossier de la toile (ko-tete, ko-corps) : le titre en 46/54 sur toute la largeur, puis la liste de 440 dans
 * sa carte et le dossier à côté. Sur un cadre étroit, quand un élément est ouvert, le titre s'efface avec la liste. Ses
 * enfants : ListeDossiers et PlaceDossier, avec carte. droite : ce qui se range à droite du titre (les onglets du Journal).
 */
export function EcranDossiers({ titre, ouvert, droite, children }: { titre: string; ouvert: boolean; droite?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="ko-ecran">
      <MarquePagePleine />
      <header className={"ko-tete " + (ouvert ? "@max-[1000px]:hidden" : "")}>
        <h1>{titre}</h1>
        {droite && <div className="ko-tete-droite">{droite}</div>}
      </header>
      <div className="ko-corps @max-[1000px]:pt-0">{children}</div>
    </div>
  );
}

/**
 * La colonne de la liste. Dans un EcranDossiers (carte) : la carte de 440 de la toile, ses lignes qui défilent, son pied ; le
 * titre est celui de l'écran. Sinon (écrans pas encore migrés) : son titre (h1 quand rien n'est choisi), des gestes à droite,
 * le reste qui défile.
 */
export function ListeDossiers({ titre, niveau, ouvert, actions, haut, bas, carte = false, children }: {
  titre: string;
  niveau: "h1" | "h2";
  /** Un élément est dans l'adresse : sur un cadre étroit, la liste s'efface devant le dossier. */
  ouvert: boolean;
  actions?: React.ReactNode;
  /** Ce qui reste au-dessus de la liste qui défile (la recherche, la pilule, un bandeau). */
  haut?: React.ReactNode;
  /** Ce qui reste en bas de la colonne, sous la liste (Se déconnecter, dans les Réglages). */
  bas?: React.ReactNode;
  carte?: boolean;
  children: React.ReactNode;
}) {
  const Titre = niveau;
  if (carte) {
    return (
      <section aria-label={titre} className={"ko-maitre @max-[1000px]:w-full @max-[1000px]:flex-1 " + (ouvert ? "@max-[1000px]:hidden" : "")}>
        {(actions || haut) && (
          <div className="flex flex-none flex-col gap-3 px-4 pt-4">
            {actions && <div className="flex items-center justify-end gap-2">{actions}</div>}
            {haut}
          </div>
        )}
        <div className="ko-lignes">{children}</div>
        {bas && <div className="ko-maitre-bas">{bas}</div>}
      </section>
    );
  }
  return (
    <section aria-label={titre} className={"flex min-h-0 w-[344px] flex-none flex-col gap-3 px-3 pt-[22px] pb-3 @max-[1000px]:w-full " + (ouvert ? "@max-[1000px]:hidden" : "")}>
      <div className="flex min-h-10 items-center gap-2 pr-1 pl-2.5 @max-[700px]:pr-[52px]">
        <Titre className="m-0 min-w-0 flex-1 truncate text-[28px] leading-[35px] font-[500] tracking-[-0.84px] text-ink @max-[700px]:text-[24px] @max-[700px]:leading-[30px]">{titre}</Titre>
        {actions}
      </div>
      {haut}
      <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto [scrollbar-width:thin]">{children}</div>
      {bas && <div className="flex flex-none flex-col pt-1.5">{bas}</div>}
    </section>
  );
}

/**
 * La place du dossier, à droite de la liste ; sur un cadre étroit, elle ne se montre que si un élément est choisi. Ouverte, elle
 * le marque (MarqueDossierOuvert) : au téléphone, le visage du compte en haut à droite s'efface alors (lot D6).
 */
export function PlaceDossier({ ouvert, carte = false, children }: { ouvert: boolean; carte?: boolean; children: React.ReactNode }) {
  const place = carte ? "flex min-h-0 min-w-0 flex-1 " : "flex min-h-0 min-w-0 flex-1 py-3 pr-3 @max-[1000px]:px-2 @max-[700px]:py-1.5 ";
  return (
    <div className={place + (ouvert ? "" : "@max-[1000px]:hidden")}>
      {ouvert && <MarqueDossierOuvert />}
      {children}
    </div>
  );
}

/** Le dossier : le retour (cadre étroit), la tête (visage ou icône, nom, précision, gestes à droite), le corps qui défile. */
export function Dossier({ retour, retourTexte, visuel, nom, sous, niveau, actions, children }: {
  retour: string;
  retourTexte: string;
  visuel: React.ReactNode;
  nom: string;
  sous: string;
  /** h1 quand le dossier est l'élément de l'adresse ; h2 quand il s'ouvre d'office à côté de la liste. */
  niveau: "h1" | "h2";
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const Titre = niveau;
  return (
    <article aria-label={nom} className="kd-entre flex min-h-0 w-full flex-1 flex-col gap-4 rounded-3xl bg-hb-carte px-7 pt-7 text-ink [--k-sur:var(--c-hb-tuile)] @max-[700px]:gap-3.5 @max-[700px]:rounded-[20px] @max-[700px]:px-4 @max-[700px]:pt-3">
      <Link href={retour} scroll={false} className="-mb-1.5 -ml-2 hidden h-9 flex-none items-center gap-1 self-start rounded-lg pr-3 pl-1.5 text-[14px] font-[500] text-muted-ink hover:bg-(--k-sur) hover:text-ink @max-[1000px]:flex">
        <Icone nom="gauche" />
        {retourTexte}
      </Link>
      <header className="flex min-h-[60px] flex-wrap items-center gap-4 @max-[700px]:gap-3">
        {visuel}
        <div className="flex min-w-0 flex-1 flex-col">
          <Titre className="m-0 truncate text-[20px] leading-7 font-[600] tracking-[-0.3px]">{nom}</Titre>
          {sous && <span className="truncate text-[13px] leading-5 text-muted-ink">{sous}</span>}
        </div>
        {actions && <div className="flex items-center gap-2 @max-[700px]:w-full">{actions}</div>}
      </header>
      <div className="-mx-7 flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-7 pb-7 [scrollbar-width:thin] *:flex-none @max-[700px]:-mx-3.5 @max-[700px]:px-3.5 @max-[700px]:pb-[18px]">
        {children}
      </div>
    </article>
  );
}

/** Un bloc du dossier : une tuile de 20 dans la carte (blanche en clair) ; ses contrôles prennent la teinte d'en dessous. */
export function Bloc({ children, serre = false }: { children: React.ReactNode; serre?: boolean }) {
  return <div className={"flex min-w-0 flex-col rounded-[20px] bg-hb-tuile px-5 py-[18px] [--k-sur:var(--c-hb-sous)] @max-[700px]:p-4 " + (serre ? "gap-0.5" : "gap-2.5")}>{children}</div>;
}

/** Le haut d'un bloc (toile, .kd-bloc-haut) : son nom en petit, des gestes à droite. */
export function HautBloc({ titre, children }: { titre: string; children?: React.ReactNode }) {
  return (
    <div className="flex min-h-6 flex-wrap items-center justify-between gap-3">
      <span className="text-[13px] leading-[18px] font-[500] text-muted-ink">{titre}</span>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

/** La case d'icône d'une ligne de bloc (toile, .kd-ic) : 40 de côté, sur la carte. */
/** Un état en badge plein (toile, .ko-etat.ko-bon/.ko-souci/.ko-panne ; globals.css, .etat-plein) : jamais un mot en couleur seul. */
export type TonEtat = "bon" | "souci" | "panne" | "ecart" | "silence";
export function EtatPlein({ ton, children }: { ton: TonEtat; children: React.ReactNode }) {
  return <span className={"etat-plein etat-" + ton}>{children}</span>;
}

/** La case d'une ligne qui porte le vrai logo d'un service (Slack…), en couleurs, au lieu d'une icône. */
export function CaseLogo({ children }: { children: React.ReactNode }) {
  return (
    <span aria-hidden className="grid size-10 flex-none place-items-center rounded-xl bg-carte">
      {children}
    </span>
  );
}

export function CaseLigne({ nom, classe = "text-muted-ink" }: { nom: NomIcone; classe?: string }) {
  return (
    <span aria-hidden className={"grid size-10 flex-none place-items-center rounded-xl bg-carte " + classe}>
      <Icone nom={nom} />
    </span>
  );
}

/**
 * Une ligne d'un bloc (toile, .kd-l) : une icône ou un visage, le nom, sa précision, puis à droite un mot ou des gestes. Sur un
 * téléphone (cadre de moins de 700), le mot de droite passe sous la précision, pour laisser au texte la place qu'il faut et
 * garder les gestes sur la ligne ; les gestes passent dessous seulement quand ils sont trop larges.
 */
export function LigneBloc({ gauche, nom, sous, sousClasse = "text-muted-ink", droite, element = "div", children }: {
  gauche: React.ReactNode;
  /** Le nom de la ligne : un texte, ou des morceaux qui se coupent à leur place (une destination et son adresse). */
  nom: React.ReactNode;
  sous?: string;
  sousClasse?: string;
  /** Un mot à droite (une heure, un état), en petit. */
  droite?: React.ReactNode;
  /** span : la ligne est dans un bouton (elle s'ouvre d'un clic), qui ne porte que du texte. */
  element?: "div" | "span";
  /** Les gestes de la ligne, à droite. */
  children?: React.ReactNode;
}) {
  const Racine = element;
  return (
    <Racine className="group/ligne flex min-h-14 items-center gap-3.5 @max-[700px]:flex-wrap @max-[700px]:gap-3">
      {gauche}
      <span className="flex min-w-0 flex-1 flex-col @max-[700px]:min-w-[150px]">
        <b className="text-[15px] leading-[22px] font-[500] wrap-break-word text-ink">{nom}</b>
        {sous && <span className={"text-[13px] leading-[18px] wrap-break-word tabular-nums " + sousClasse}>{sous}</span>}
        {droite !== undefined && <span className="hidden text-[13px] leading-[18px] tabular-nums @max-[700px]:block">{droite}</span>}
      </span>
      {droite !== undefined && <span className="flex-none text-[13px] tabular-nums @max-[700px]:hidden">{droite}</span>}
      {children && <div className="flex flex-none items-center gap-2 @max-[700px]:max-w-full @max-[700px]:flex-wrap">{children}</div>}
    </Racine>
  );
}

/**
 * Une ligne « clé, valeur » d'un bloc, avec un geste facultatif à droite (Changer). ample : les lignes de l'Équipe, plus
 * hautes et à la colonne plus large, qui portent un geste (toile, .ce-kv) ; sinon celles du Journal (.cj-kv).
 */
export function CleValeur({ cle, children, geste, ample = false }: { cle: string; children: React.ReactNode; geste?: React.ReactNode; ample?: boolean }) {
  // Sur un téléphone (cadre de moins de 700), deux colonnes : le geste passe sous la valeur, qui garde toute sa largeur.
  const mesure = ample
    ? "min-h-11 grid-cols-[200px_minmax(0,1fr)_auto] @max-[700px]:grid-cols-[118px_minmax(0,1fr)]"
    : "min-h-[34px] grid-cols-[150px_minmax(0,1fr)_auto] @max-[700px]:grid-cols-[116px_minmax(0,1fr)]";
  return (
    <div className={"grid items-center gap-x-4 gap-y-1.5 text-[14px] @max-[700px]:gap-x-2.5 " + mesure}>
      <span className="text-muted-ink">{cle}</span>
      <span className="min-w-0 font-[500] wrap-break-word">{children}</span>
      {geste ? <div className="@max-[700px]:col-start-2 @max-[700px]:justify-self-start">{geste}</div> : <span className="@max-[700px]:hidden" />}
    </div>
  );
}
