import Link from "next/link";
import { ICONES_SPECIALISTES } from "@/components/clone/icones-specialistes";
import { BOUTON, BOUTON2 } from "@/components/clone/styles";
import { auSens, type FicheMarketplace } from "@/lib/clone-marketplace";
import { specialiste } from "@/lib/clone-specialistes";
import { TC } from "@/lib/textes-clone";

// Un métier de la Marketplace : une ligne de la liste (la toile, .mpl-ligne), ou une carte de « Pour vous » (.mpl-u). Toute sa
// surface ouvre sa fiche ; « Ajouter » ou « Ouvrir » passe au-dessus.

const T = TC.marketplace;

/** Les agents du titulaire, vus de la Marketplace. */
export type Equipe = {
  /** Les métiers déjà dans l'équipe, et l'agent de chacun. */
  pris: ReadonlyMap<string, number>;
  /** La liste des agents est-elle lue ? Sans elle, rien ne dit qui est déjà dans l'équipe. */
  lue: boolean;
  /** Les métiers dont l'ajout est parti sans réponse claire. */
  douteux: ReadonlySet<string>;
  ajouter: (f: FicheMarketplace) => void;
};

/** L'icône 3D d'un métier, par son identifiant de catalogue. */
export const icone = (id: string) => {
  const s = specialiste(id);
  return s ? ICONES_SPECIALISTES[s.icone] : undefined;
};

export function Icone({ id, className }: { id: string; className: string }) {
  // eslint-disable-next-line @next/next/no-img-element -- une image fixe, petite, déjà à sa taille
  return <img src={icone(id)} alt="" loading="lazy" decoding="async" draggable={false} className={`flex-none object-contain select-none ${className}`} />;
}

/** « Ouvrir » (la conversation de l'agent) pour un métier déjà dans l'équipe, « Ajouter » pour les autres. */
export function Geste({ f, equipe: { pris, lue, douteux, ajouter }, className = "" }: { f: FicheMarketplace; equipe: Equipe; className?: string }) {
  const agent = pris.get(f.id);
  if (agent !== undefined)
    return (
      <Link href={`/clone/agents/${agent}`} data-ouvrir={f.id} aria-label={`${T.ouvrir} ${f.nom}`} className={`${BOUTON2} relative ${className}`}>
        {T.ouvrir}
      </Link>
    );
  return (
    <button type="button" onClick={() => ajouter(f)} disabled={!lue || douteux.has(f.id)} aria-label={`${T.ajouter} ${f.nom}`} className={`${BOUTON} relative ${className}`}>
      {T.ajouter}
    </button>
  );
}

type Props = {
  f: FicheMarketplace;
  /** Sa fiche est ouverte. */
  choisi: boolean;
  voir: (f: FicheMarketplace) => void;
  equipe: Equipe;
};

/** Un métier coupé par le bord de la liste y vient en entier : le focus lui reviendra. */
function Voir({ f, voir, className = "" }: Pick<Props, "f" | "voir"> & { className?: string }) {
  return (
    <button
      type="button"
      data-voir={f.id}
      aria-label={T.voir(f.nom)}
      onClick={(e) => {
        e.currentTarget.scrollIntoView({ block: "nearest" });
        voir(f);
      }}
      className={`absolute inset-0 rounded-[inherit] border-0 bg-transparent p-0 ${className}`}
    />
  );
}

const NOM = "text-[15px] leading-5 font-medium text-c-texte";
const PHRASE = "text-[13px] leading-[18px] text-c-texte-2 group-data-on/metier:text-[var(--c-texte-15)]";

/**
 * « Ajouter » dans une ligne, hors de la vue mais dans l'ordre de tabulation : il paraît au survol, au focus dans la ligne, ou
 * quand il le prend lui-même. Sans survol (un écran tactile), la fiche le porte.
 */
const DISCRET =
  "sr-only opacity-0 transition-opacity duration-[120ms] ease-out focus-within:not-sr-only focus-within:opacity-100 group-hover/metier:not-sr-only group-hover/metier:opacity-100 motion-reduce:transition-none [@media(hover:hover)]:group-focus-within/metier:not-sr-only [@media(hover:hover)]:group-focus-within/metier:opacity-100";

export function Ligne({ f, choisi, voir, equipe }: Props) {
  return (
    <li
      data-on={choisi ? "" : undefined}
      className="group/metier relative flex h-16 min-w-0 items-center gap-3 rounded-[12px] px-3 transition-colors duration-150 focus-within:bg-c-carte hover:bg-c-carte data-on:bg-c-choisi motion-reduce:transition-none"
    >
      <Voir f={f} voir={voir} className="focus-visible:-outline-offset-2" />
      <Icone id={f.id} className="size-9" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <b className={`truncate ${NOM}`}>{f.nom}</b>
        <span className={`truncate ${PHRASE}`}>{f.phrase}</span>
      </span>
      <span className={`flex flex-none ${equipe.pris.has(f.id) ? "" : DISCRET}`}>
        <Geste f={f} equipe={equipe} />
      </span>
    </li>
  );
}

/**
 * L'icône et le bouton tiennent la première rangée, le texte la seconde : les boutons des trois cartes sont à la même hauteur,
 * quelle que soit la longueur du texte. Au téléphone, tout tient sur une rangée, sauf sur un écran trop étroit pour un groupe de
 * mots (moins de 360 px).
 */
export function Carte({ f, choisi, voir, equipe }: Props) {
  return (
    <li
      data-on={choisi ? "" : undefined}
      className="group/metier relative grid min-w-0 grid-cols-[48px_minmax(0,1fr)_auto] content-start items-center gap-x-3 gap-y-2.5 rounded-[18px] bg-c-carte p-4 @max-[380px]/liste:gap-x-2 @max-[380px]/liste:px-3 transition-colors duration-150 focus-within:bg-c-survol hover:bg-c-survol data-on:bg-c-choisi motion-reduce:transition-none"
    >
      <Voir f={f} voir={voir} />
      <Icone id={f.id} className="col-start-1 row-start-1 size-12" />
      <span className="col-start-2 row-start-1 flex min-w-0 flex-col gap-0.5 text-balance @max-[350px]/liste:col-span-full @max-[350px]/liste:row-start-2 @min-[720px]/liste:col-span-full @min-[720px]/liste:row-start-2">
        <b className={`line-clamp-2 ${NOM}`}>{auSens(f.nom, "nom")}</b>
        <span className={`line-clamp-3 [overflow-wrap:anywhere] ${PHRASE}`}>{auSens(f.phrase, "carte")}</span>
      </span>
      <Geste f={f} equipe={equipe} className="col-start-3 row-start-1" />
    </li>
  );
}
