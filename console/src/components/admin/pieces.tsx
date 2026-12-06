"use client";

import { Menu } from "@base-ui/react/menu";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Icone, type NomIcone } from "@/components/admin/icones";
import { TA } from "@/lib/admin/textes";

// Les pièces partagées des écrans de la console (toile Console MEGGA, console.css, partie HBoard ; classes dans admin.css) :
// la tête d'une page, la barre d'une liste (« Tous 44 », la recherche, les Filtres, le bouton principal à droite), le tableau
// dans sa carte et le menu « … » de ses lignes, la barre de pages, le panneau glissé à droite, le badge. Les écrans les
// composent ; aucun texte n'y est écrit en dur : chaque écran passe les siens (textes.ts).

/** Le bouton plein, au bleu de la toile (36 de haut, 12 de côté, 14 px), et le bouton second. */
export const BOUTON = "ko-btn";
export const BOUTON2 = "ko-btn2";

/** La tête d'une page : le titre en 46/54 sur toute la largeur, le nombre devant quand l'écran est une liste. */
export function TetePage({ titre, nombre, children }: { titre: string; nombre?: number; children?: React.ReactNode }) {
  return (
    <header className="ko-tete">
      <h1>
        {nombre !== undefined && <span className="ko-n">{nombre}</span>}
        <span>{titre}</span>
      </h1>
      {children && <div className="ml-auto flex items-center gap-2.5">{children}</div>}
    </header>
  );
}

/** La barre d'une liste : « Tous 44 » à gauche (si donné), les gestes à droite, le bouton principal en dernier. */
export function BarreListe({ tous, nombre, children }: { tous?: string; nombre?: number; children?: React.ReactNode }) {
  return (
    <div className="ke-barre">
      {tous !== undefined && (
        <h2 className="ke-toutes">
          {tous} {nombre !== undefined && <span>{nombre}</span>}
        </h2>
      )}
      <div className="ke-actions">{children}</div>
    </div>
  );
}

/** Le champ de recherche en pilule ; l'étiquette se lit aux lecteurs d'écran. */
export function ChampRecherche({ valeur, onChange, etiquette, indication }: {
  valeur: string;
  onChange: (v: string) => void;
  etiquette: string;
  indication?: string;
}) {
  return (
    <label className="ko-cherche">
      <Icone nom="chercher" className="size-[15px]" />
      <span className="sr-only">{etiquette}</span>
      <input type="search" autoComplete="off" spellCheck={false} placeholder={indication} value={valeur} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

export type GroupeFiltres = { cle: string; nom: string; choix: { cle: string; nom: string }[] };
export type ChoixFiltres = Record<string, string[]>;

/**
 * Le bouton Filtres et son panneau (toile, .kf-pan) : des groupes de pilules à cocher, Effacer à gauche, Appliquer à droite.
 * Le choix ne vaut qu'à Appliquer ; le nombre de filtres actifs se lit sur le bouton.
 */
export function Filtres({ groupes, choisis, onAppliquer, aGauche = false }: {
  groupes: GroupeFiltres[];
  choisis: ChoixFiltres;
  onAppliquer: (c: ChoixFiltres) => void;
  /** Le panneau s'ouvre vers la droite (le bouton à gauche de sa barre). */
  aGauche?: boolean;
}) {
  const [ouvert, setOuvert] = useState(false);
  const [brouillon, setBrouillon] = useState<ChoixFiltres>(choisis);
  const n = Object.values(choisis).reduce((s, l) => s + l.length, 0);
  useEffect(() => {
    if (!ouvert) return;
    const echap = (e: KeyboardEvent) => e.key === "Escape" && setOuvert(false);
    document.addEventListener("keydown", echap);
    return () => document.removeEventListener("keydown", echap);
  }, [ouvert]);
  const basculer = (g: string, c: string) =>
    setBrouillon((b) => {
      const l = b[g] ?? [];
      return { ...b, [g]: l.includes(c) ? l.filter((x) => x !== c) : [...l, c] };
    });
  return (
    <div className="ko-plus">
      <button
        type="button"
        className={BOUTON2}
        aria-expanded={ouvert}
        onClick={() => {
          setBrouillon(choisis);
          setOuvert((o) => !o);
        }}
      >
        <Icone nom="filtre" className="size-[15px]" />
        {TA.filtres}
        {n > 0 && <span className="kf-n">{n}</span>}
      </button>
      {ouvert && (
        <>
          <button type="button" className="ko-fond" aria-label={TA.fermerFiltres} tabIndex={-1} onClick={() => setOuvert(false)} />
          <div className={"kf-pan" + (aGauche ? " right-auto left-0" : "")} role="dialog" aria-label={TA.filtres}>
            {groupes.map((g) => (
              <div key={g.cle} className="kf-grp" role="group" aria-label={g.nom}>
                <span className="ko-et">{g.nom}</span>
                <div className="ko-pils">
                  {g.choix.map((c) => (
                    <button key={c.cle} type="button" className="ko-pil" aria-pressed={(brouillon[g.cle] ?? []).includes(c.cle)} onClick={() => basculer(g.cle, c.cle)}>
                      {c.nom}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            <div className="ko-fin">
              <button type="button" className="ko-lien ko-gauche" onClick={() => setBrouillon({})}>
                {TA.effacer}
              </button>
              <button
                type="button"
                className={BOUTON}
                onClick={() => {
                  onAppliquer(brouillon);
                  setOuvert(false);
                }}
              >
                {TA.appliquer}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/**
 * Le tableau dans sa carte (toile, .ke-table) : les titres de colonnes, puis les lignes de 64 qui défilent dans la carte.
 * colonnes : la grille CSS des colonnes (ordinateur), colonnesTel celle du téléphone ; une cellule marquée ke-tel-cache n'y
 * paraît pas.
 */
export function TableauCarte({ titres, colonnes, colonnesTel, vide, children }: {
  titres: React.ReactNode[];
  colonnes: string;
  colonnesTel?: string;
  /** Le texte d'une liste vide (« Aucun résultat »). */
  vide: string;
  children: React.ReactNode;
}) {
  const style = { "--ke-colonnes": colonnes, ...(colonnesTel ? { "--ke-colonnes-tel": colonnesTel } : {}) } as React.CSSProperties;
  const lignes = Array.isArray(children) ? children.flat().filter(Boolean) : children ? [children] : [];
  return (
    <div className="ke-table" style={style}>
      <div className="ke-th" role="presentation">
        {titres.map((t, i) => (
          <span key={i}>{t}</span>
        ))}
      </div>
      <div className="ke-lignes">{lignes.length ? children : <div className="ko-vide">{vide}</div>}</div>
    </div>
  );
}

/** Une ligne du tableau : ses cellules dans la grille de la carte. */
export function LigneTableau({ children }: { children: React.ReactNode }) {
  return <div className="ke-ligne">{children}</div>;
}

export type GesteLigne = { texte: string; icone: NomIcone; rouge?: boolean; faire: () => void } | "separation";

/** Le menu « … » d'une ligne (toile, .ko-menu) : visible au survol de la ligne, au clavier, et toujours au doigt. */
export function MenuLigne({ nom, gestes }: { nom: string; gestes: GesteLigne[] }) {
  return (
    <Menu.Root>
      <Menu.Trigger className="ko-rond" aria-label={nom}>
        <Icone nom="plusDe" className="size-[18px]" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner className="z-50 outline-none" align="end" sideOffset={6}>
          <Menu.Popup className="ko-menu">
            {gestes.map((g, i) =>
              g === "separation" ? (
                <Menu.Separator key={i} className="ko-sep" />
              ) : (
                <Menu.Item key={i} className={"ko-menu-geste" + (g.rouge ? " rouge" : "")} onClick={g.faire}>
                  <Icone nom={g.icone} className="size-[18px]" />
                  {g.texte}
                </Menu.Item>
              ),
            )}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

/**
 * La barre de pages (toile, Journal) : « Précédente » à gauche, « 2 sur 9 » au milieu, « Suivante » à droite. Les deux
 * adresses viennent toutes faites : une page serveur ne peut pas passer de fonction à ce composant du navigateur.
 */
export function BarrePages({ page, pages, precedente, suivante }: { page: number; pages: number; precedente: string; suivante: string }) {
  if (pages <= 1) return null;
  return (
    <nav className="ke-pages" aria-label={TA.pages}>
      {page > 1 && (
        <Link href={precedente} scroll={false} className={BOUTON2 + " ke-prec"}>
          {TA.precedente}
        </Link>
      )}
      <span className="ke-page-n">{TA.pageNSurN(page, pages)}</span>
      {page < pages && (
        <Link href={suivante} scroll={false} className={BOUTON2 + " ke-suiv"}>
          {TA.suivante}
        </Link>
      )}
    </nav>
  );
}

/** Le panneau glissé à droite (la fiche d'une ligne), sur son voile ; Échap ou le voile le ferment. */
export function PanneauDroit({ etiquette, onFermer, children }: { etiquette: string; onFermer: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const echap = (e: KeyboardEvent) => e.key === "Escape" && onFermer();
    document.addEventListener("keydown", echap);
    return () => document.removeEventListener("keydown", echap);
  }, [onFermer]);
  return (
    <>
      <button type="button" className="ko-glisse-voile" aria-label={TA.fermerDossier} tabIndex={-1} onClick={onFermer} />
      <section className="ko-panneau-droit" role="dialog" aria-modal="true" aria-label={etiquette}>
        {children}
      </section>
    </>
  );
}

/** Un badge plein sur sa surface (toile, .ko-badge) ; pour un état, EtatPlein (dossiers.tsx). */
export function Badge({ children }: { children: React.ReactNode }) {
  return <span className="ko-badge">{children}</span>;
}
