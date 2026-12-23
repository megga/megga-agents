"use client";

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { chercher, FAMILLES, LIMITES, milliers, POUR_VOUS } from "@/lib/clone-premiers-pas";
import { TC } from "@/lib/textes-clone";
import { Bouton, Ecran, Fa, LienDiscret, Pied } from "../onboarding/coquille";
import planche0 from "./outils/planche-0.webp";
import planche1 from "./outils/planche-1.webp";
import planche2 from "./outils/planche-2.webp";

// Vos outils (pré-production de l'onboarding K, écran 4, validée par Julien le 20.12.2026) : tout le catalogue des
// intégrations (la liste publique de notre fournisseur d'intégrations, sans son nom ni aucun fournisseur de modèles d'IA), à
// cocher, avec leurs logos officiels : une petite planche pour les familles (la première vue), deux grandes pour le reste ;
// une recherche, des familles. Rien ne se connecte ici, rien n'est coché d'avance : les outils cochés partent au clone avec
// les réponses. Le catalogue ne se charge qu'à cet écran, une fois par page.

const P = TC.premiersPas;

/** Une intégration du catalogue : son nom, son identifiant, et la place de son logo (planche p, case k de 30 par rang). */
export type Integration = { n: string; s: string; p?: number; k?: number };
/** Le nombre d'intégrations du catalogue (l'essai le vérifie) : le champ le dit dès l'arrivée, sans attendre le chargement. */
export const NOMBRE_INTEGRATIONS = 1737;
/** Les planches des logos, en cases de 64 px, 30 par rang : chacune ne se charge qu'à l'affichage d'un de ses logos. */
const PLANCHES = [planche0, planche1, planche2];
type Famille = keyof typeof FAMILLES | "pourVous" | "toutes";
/** L'ordre de la pré-production (FAMILLES). */
const ORDRE: Famille[] = ["pourVous", "messages", "agenda", "fichiers", "ventes", "compta", "reseaux", "organisation", "toutes"];

/** Le catalogue, chargé une fois pour toute la page ; un échec se réessaie au geste suivant. */
let catalogue: Integration[] | null = null;
let chargement: Promise<Integration[]> | null = null;
export function chargerCatalogue(): Promise<Integration[]> {
  if (catalogue) return Promise.resolve(catalogue);
  chargement ??= import("./outils/catalogue.json").then(
    (m) => (catalogue = m.default as Integration[]),
    (e: unknown) => {
      chargement = null;
      throw e;
    },
  );
  return chargement;
}

export function Outils({ choisis, basculer, passer, continuer }: {
  choisis: string[];
  basculer: (s: string) => void;
  passer: () => void;
  continuer: () => void;
}) {
  const [tout, setTout] = useState<Integration[]>(catalogue ?? []);
  const [souci, setSouci] = useState(false);
  const [q, setQ] = useState("");
  const [famille, setFamille] = useState<Famille>("pourVous");
  const familles = useRef<HTMLDivElement>(null);
  const champ = useRef<HTMLInputElement>(null);
  const [essai, setEssai] = useState(0);
  useEffect(() => {
    let vivant = true;
    chargerCatalogue().then(
      (c) => vivant && (setTout(c), setSouci(false)),
      () => vivant && setSouci(true),
    );
    return () => {
      vivant = false;
    };
  }, [essai]);

  // Un geste stable pour les tuiles mémoïsées : cocher n'en redessine qu'une, même dans « Toutes ».
  const geste = useRef(basculer);
  useLayoutEffect(() => {
    geste.current = basculer;
  });
  const cocher = useCallback((s: string) => geste.current(s), []);

  // La grille au clavier : un seul arrêt de Tab (la dernière tuile visée), les flèches pour circuler, comme les familles.
  const [actif, setActif] = useState<string | null>(null);
  const grille = useRef<HTMLDivElement>(null);

  // La police des noms, une fois chargée : la largeur de leurs mots se mesure alors au vrai (motLePlusLarge).
  const [police, setPolice] = useState<string | null>(null);
  useEffect(() => {
    let vivant = true;
    void document.fonts.ready.then(() => vivant && familles.current && setPolice(getComputedStyle(familles.current).fontFamily || null));
    return () => {
      vivant = false;
    };
  }, []);

  const parId = useMemo(() => new Map(tout.map((e) => [e.s, e])), [tout]);
  const recherche = q.trim() !== "";
  const vus = recherche
    ? chercher(tout, q)
    : famille === "toutes"
      ? tout
      : (famille === "pourVous" ? POUR_VOUS : FAMILLES[famille]).flatMap((s) => parId.get(s) ?? []);
  const plein = choisis.length >= LIMITES.outils;
  const vise = vus.some((e) => e.s === actif) ? actif : (vus[0]?.s ?? null);

  function clavierGrille(ev: React.KeyboardEvent) {
    if (ev.altKey || ev.ctrlKey || ev.metaKey) return;
    const colonnes = grille.current ? getComputedStyle(grille.current).gridTemplateColumns.split(" ").length : 4;
    const pas = ({ ArrowRight: 1, ArrowLeft: -1, ArrowDown: colonnes, ArrowUp: -colonnes } as Record<string, number>)[ev.key];
    const i = vus.findIndex((e) => e.s === vise);
    const j = pas !== undefined ? i + pas : ev.key === "Home" ? 0 : ev.key === "End" ? vus.length - 1 : null;
    if (j === null || i < 0) return;
    ev.preventDefault();
    // Au clavier, l'anneau du focus revient même après un clic (la classe « souris » de layout.tsx ne part qu'avec Tab).
    document.documentElement.classList.remove("souris");
    const s = vus[Math.max(0, Math.min(vus.length - 1, j))].s;
    setActif(s);
    grille.current?.querySelector<HTMLButtonElement>(`[data-outil="${CSS.escape(s)}"]`)?.focus();
  }

  // Un groupe de boutons radio : les flèches passent d'une famille à l'autre ; Tab n'entre que sur la famille choisie.
  function clavier(e: React.KeyboardEvent) {
    // Alt, Ctrl ou Cmd avec une flèche : le retour du navigateur, pas une famille.
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const pas = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!pas) return;
    e.preventDefault();
    // Au clavier, l'anneau du focus revient même après un clic (la classe « souris » de layout.tsx ne part qu'avec Tab).
    document.documentElement.classList.remove("souris");
    const f = ORDRE[(ORDRE.indexOf(famille) + pas + ORDRE.length) % ORDRE.length];
    setFamille(f);
    setQ("");
    familles.current?.querySelector<HTMLButtonElement>(`[data-famille="${f}"]`)?.focus();
  }

  const libelle = P.chercherParmi(milliers(NOMBRE_INTEGRATIONS));
  return (
    <Ecran
      titre={P.outilsTitre}
      pied={
        <Pied passer={<LienDiscret onClick={passer}>{TC.passer}</LienDiscret>}>
          <Bouton onClick={continuer}>{TC.continuer}</Bouton>
        </Pied>
      }
    >
      {/* La recherche de la pré-production (.in) : la loupe, le champ, et « Effacer » quand il y a une saisie. */}
      <div className="ob-in flex-none">
        <Fa nom="loupe" className="ob-loupe" />
        <input
          ref={champ}
          id="premiers-pas-outil"
          type="search"
          autoComplete="off"
          spellCheck={false}
          maxLength={60}
          placeholder={libelle}
          aria-label={libelle}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        {q !== "" && (
          <button
            type="button"
            className="ob-efface"
            aria-label={P.effacer}
            onClick={() => {
              setQ("");
              champ.current?.focus();
            }}
          >
            <Fa nom="croix" />
          </button>
        )}
      </div>
      <div ref={familles} role="radiogroup" aria-label={P.familles} onKeyDown={clavier} className="ob-familles">
        {ORDRE.map((f) => {
          const on = !recherche && famille === f;
          return (
            <button
              key={f}
              type="button"
              role="radio"
              aria-checked={on}
              data-famille={f}
              tabIndex={famille === f ? 0 : -1}
              onClick={() => {
                setFamille(f);
                setQ("");
              }}
              className="ob-puce"
            >
              {P.famille[f]}
            </button>
          );
        })}
      </div>
      {/* Toujours monté, pour que « Aucun résultat » soit annoncé quand il paraît. */}
      <p role="status" className="ob-cache">
        {!souci && tout.length > 0 && vus.length === 0 ? P.aucunResultat : ""}
      </p>
      {souci ? (
        <p role="status" className="ob-vide-res ob-haut gap-3">
          {TC.souci}
          <button
            type="button"
            className="ob-btn ob-second"
            onClick={() => {
              // Le bouton disparaît avec l'erreur : la main revient au champ de recherche.
              champ.current?.focus();
              setSouci(false);
              setEssai((n) => n + 1);
            }}
          >
            {TC.reessayer}
          </button>
        </p>
      ) : tout.length > 0 && vus.length === 0 ? (
        <p aria-hidden="true" className="ob-vide-res ob-haut">
          {P.aucunResultat}
        </p>
      ) : (
        <div ref={grille} role="group" aria-label={P.outilsTitre} onKeyDown={clavierGrille} className={`ob-outils${recherche ? " ob-filtre" : ""}`}>
          {vus.map((e) => (
            <Tuile
              key={e.s}
              e={e}
              on={choisis.includes(e.s)}
              eteinte={plein && !choisis.includes(e.s)}
              visee={e.s === vise}
              police={police}
              viser={setActif}
              basculer={cocher}
            />
          ))}
        </div>
      )}
    </Ecran>
  );
}

/**
 * Une intégration à cocher ; mémoïsée : « Toutes » en montre plus de mille sept cents. Éteinte (le plafond atteint), elle reste
 * atteignable au clavier (aria-disabled) : la grille garde son arrêt de Tab.
 */
const Tuile = memo(function Tuile({ e, on, eteinte, visee, police, viser, basculer }: {
  e: Integration;
  on: boolean;
  eteinte: boolean;
  /** La tuile où Tab entre dans la grille. */
  visee: boolean;
  /** La police chargée des noms, nulle avant. */
  police: string | null;
  viser: (s: string) => void;
  basculer: (s: string) => void;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      data-outil={e.s}
      // Le nom entier, d'un seul tenant : ses mots sont découpés en morceaux pour la mise en page.
      aria-label={e.n}
      aria-checked={on}
      aria-disabled={eteinte || undefined}
      tabIndex={visee ? 0 : -1}
      onFocus={() => viser(e.s)}
      onClick={() => !eteinte && basculer(e.s)}
      className="ob-outil"
    >
      <span className="ob-lg" aria-hidden>
        <Sprite e={e} taille={26} />
      </span>
      <span className="ob-nom" data-t={e.n} style={{ "--mot": motLePlusLarge(e.n, police) } as React.CSSProperties}>
        <span>
          {e.n.split(/\s+/).map((m, i) => (
            <span key={i}>
              {i > 0 && " "}
              {morceaux(m).map((x, j) => (
                <span key={j}>
                  {j > 0 && <wbr />}
                  <span className="ob-mot">{x}</span>
                </span>
              ))}
            </span>
          ))}
        </span>
      </span>
    </button>
  );
});

/**
 * Les logos qui paraissent plus petits que les autres à taille égale (Julien, 20.12.2026) : Zoom, une pastille dont le dessin
 * est plus étroit que sa case (Zoom Team Chat porte la même) ; Bigmailer, un dessin au trait, plus pâle. Agrandis pour
 * s'équilibrer à l'œil, la tuile ne change pas.
 */
const ECHELLE: Readonly<Record<string, number>> = { zoom: 1.32, zoom_chat: 1.32, bigmailer: 1.2 };

/**
 * Un mot coupé à ses majuscules intérieures (« CentralStationCRM » : Central, Station, CRM) : le seul endroit où il peut
 * passer à la ligne, quand il ne tient pas même à la petite taille (Julien, 20.12.2026). Sans majuscule intérieure, il reste
 * entier et finit par des points de suspension.
 */
const morceaux = (m: string) => m.split(/(?<=[a-z0-9])(?=[A-Z])/);

/**
 * La largeur du mot le plus large d'un nom, en em de Poppins 500 : la taille du nom en dépend, pour qu'aucun mot ne soit coupé.
 * Mesurée une fois par nom dès que la police est chargée ; avant, estimée à 0,62 em par signe.
 */
let toile: CanvasRenderingContext2D | null = null;
const largeurs = new Map<string, number>();
function motLePlusLarge(n: string, police: string | null): number {
  const mots = n.split(/\s+/);
  if (!police) return Math.max(1, ...mots.map((m) => [...m].length)) * 0.62;
  let l = largeurs.get(n);
  if (l === undefined) {
    toile ??= document.createElement("canvas").getContext("2d");
    if (!toile) return Math.max(1, ...mots.map((m) => [...m].length)) * 0.62;
    toile.font = `500 100px ${police}`;
    const t = toile;
    l = Math.max(0.5, ...mots.map((m) => t.measureText(m).width / 100));
    largeurs.set(n, l);
  }
  return l;
}

/** Le logo d'une intégration pris dans sa planche, sans cadre ; son initiale quand il n'en a pas. */
function Sprite({ e, taille: base }: { e: Integration; taille: number }) {
  const taille = Math.round(base * (ECHELLE[e.s] ?? 1));
  const planche = e.p === undefined ? undefined : PLANCHES[e.p];
  if (!planche || e.k === undefined) return <b className="text-[13px] font-[600] text-(--ob-encre)">{e.n.charAt(0).toUpperCase()}</b>;
  return (
    <i
      className="block bg-no-repeat"
      style={{
        width: taille,
        height: taille,
        backgroundImage: `url(${planche.src})`,
        backgroundSize: `${(planche.width / 64) * taille}px ${(planche.height / 64) * taille}px`,
        backgroundPosition: `-${(e.k % 30) * taille}px -${Math.floor(e.k / 30) * taille}px`,
      }}
    />
  );
}

/** Le logo officiel d'une intégration, pris dans sa planche ; son initiale quand il n'en a pas. Décoratif : le nom est écrit. */
export function Logo({ e, taille = 28 }: { e: Integration; taille?: number }) {
  return (
    <span className="grid size-[30px] flex-none place-items-center overflow-hidden rounded-[8px] bg-(--ob-carte)" aria-hidden>
      <Sprite e={e} taille={taille} />
    </span>
  );
}
