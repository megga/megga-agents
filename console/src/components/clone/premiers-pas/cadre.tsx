"use client";

import { poppins } from "@/app/admin/police";
import { LogoMegga } from "@/components/admin/logo-megga";
import { ActiverEntree } from "@/components/clone/entree-activer";
import { TITRE } from "@/components/clone/entree-styles";
import { IconeClone } from "@/components/clone/icones";
import { QUESTIONS } from "@/lib/clone-premiers-pas";
import { TC } from "@/lib/textes-clone";
import { Langue } from "./langue";
import type { Pose, Scene } from "./scenes";

// Le cadre de l'onboarding (toile « Logiciel du clone », page Onboarding ; onb.css et tel.css) : la DA de l'entrée, en sombre
// Graphite (Julien, 28.11.2026 : l'onboarding reste en sombre), le logo en haut à gauche, la barre de progression au milieu de
// l'en-tête, puis une carte au milieu de l'écran, avec la scène de la mascotte posée dessus. Un écran ne grandit jamais : chaque
// liste a sa hauteur et défile dedans. Le téléphone (moins de 700 px) reprend les mesures de la toile en 390 de large.
// Les rayons de 16 px de la toile s'écrivent rounded-[16px] : rounded-2xl vaut 21,6 px dans ce thème (globals.css, --radius-2xl).

/** La page : la palette de l'entrée (globals.css, .entree-clone), l'en-tête et la zone où la carte se centre. */
export function Cadre({ question, children }: { question: number | null; children: React.ReactNode }) {
  return (
    <div className={`entree-clone ${poppins.variable} relative flex min-h-dvh flex-col overflow-x-clip bg-bg text-muted-ink`}>
      <ActiverEntree classes={poppins.variable} />
      <header className="relative flex h-[72px] flex-none items-center px-10 max-[700px]:h-16 max-[700px]:px-5">
        <LogoMegga className="h-6 w-auto text-ink max-[700px]:h-5" />
        {question !== null && <Progression question={question} />}
        <Langue />
      </header>
      <main data-premiers-pas className="flex flex-1 items-center justify-center px-6 pb-10 max-[700px]:px-4 max-[700px]:pb-6">
        {children}
      </main>
    </div>
  );
}

/**
 * La barre fine de la progression, de la question 1 à la question 6 ; elle glisse d'une question à l'autre, et à l'arrivée
 * elle part de la question d'avant (la toile, --de).
 */
function Progression({ question }: { question: number }) {
  return (
    <div
      role="progressbar"
      aria-label={TC.premiersPas.question(question)}
      aria-valuemin={1}
      aria-valuemax={QUESTIONS}
      aria-valuenow={question}
      className="absolute top-1/2 left-1/2 h-1 w-[200px] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-[6px] bg-champ max-[700px]:w-[112px]"
    >
      <i
        className="block h-full rounded-[6px] bg-ink transition-[width] duration-600 ease-[cubic-bezier(.22,1,.36,1)] motion-reduce:transition-none starting:w-(--de)!"
        style={{ width: `${(question / QUESTIONS) * 100}%`, "--de": `${((question - 1) / QUESTIONS) * 100}%` } as React.CSSProperties}
      />
    </div>
  );
}

const px = (n: number | undefined, defaut: number) => `${n ?? defaut}px`;

/** Les mesures d'une scène, en variables CSS : celles de l'ordinateur, et celles du téléphone (suffixe t). */
function mesures(o: Pose | undefined, t: Pose | undefined): React.CSSProperties {
  return {
    "--socle": px(o?.socle, 132),
    "--socle-t": px(t?.socle, 85),
    "--pad": px(o?.carte, 28),
    "--pad-t": px(t?.carte, 22),
    "--haut": px(o?.haut, 27),
    "--haut-t": px(t?.haut, 19),
  } as React.CSSProperties;
}

/**
 * La carte d'une question : sa scène (la mascotte choisie, posée sur le bord haut), la flèche de retour, le titre, puis le
 * contenu. `large` : la carte de 780 px des écrans à grille (le choix du clone, les outils) ; `sansScene` : la carte collée en
 * haut de la zone, sans marge pour une mascotte (le choix du clone, l'avatar).
 */
export function Carte({ scene, large = false, sansScene = false, retour, titre, children }: {
  scene?: Scene;
  large?: boolean;
  sansScene?: boolean;
  retour?: () => void;
  titre: string;
  children: React.ReactNode;
}) {
  const o = scene?.ordi;
  const t = scene?.tel;
  return (
    <div
      className={`relative w-full ${large ? "max-w-[780px]" : "max-w-[560px]"} ${sansScene ? "" : "mt-(--socle) max-[700px]:mt-(--socle-t)"}`}
      style={mesures(o, t)}
    >
      {scene && o && t && (
        // eslint-disable-next-line @next/next/no-img-element -- une image fixe, déjà à sa taille ; décorative
        <img
          src={scene.image.src}
          alt=""
          aria-hidden
          draggable={false}
          width={o.l}
          height={Math.round((o.l * scene.image.height) / scene.image.width)}
          style={
            {
              "--l": `${o.l}px`,
              "--t": `${o.t}px`,
              "--d": o.d,
              "--g": o.g ?? "auto",
              "--lt": `${t.l}px`,
              "--tt": `${t.t}px`,
              "--dt": t.d,
              "--gt": t.g ?? "auto",
            } as React.CSSProperties
          }
          className="pointer-events-none absolute top-(--t) right-(--d) left-(--g) z-[2] h-auto w-(--l) max-w-none select-none max-[700px]:top-(--tt) max-[700px]:right-(--dt) max-[700px]:left-(--gt) max-[700px]:w-(--lt)"
        />
      )}
      <div className="relative flex flex-col gap-[22px] rounded-[16px] bg-eleve px-9 pt-(--pad) pb-8 max-[700px]:gap-[18px] max-[700px]:px-5 max-[700px]:pt-(--pad-t) max-[700px]:pb-6">
        {retour && (
          <button
            type="button"
            aria-label={TC.retour}
            onClick={retour}
            className="absolute top-(--haut) left-[22px] grid size-9 place-items-center rounded-full text-ink outline-none hover:bg-champ focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-ink max-[700px]:top-(--haut-t) max-[700px]:left-2"
          >
            <IconeClone nom="chevronGauche" className="size-[18px]" />
          </button>
        )}
        <h1 className={`${TITRE} outline-none max-[700px]:text-[24px] max-[700px]:leading-[30px] max-[700px]:tracking-[-0.6px] ${retour ? "pl-[34px] max-[700px]:pl-8" : ""}`}>{titre}</h1>
        {children}
      </div>
    </div>
  );
}

/**
 * La rangée des boutons, à droite : « Passer » (ou le geste second) juste à gauche du bouton plein (Julien et Thomas, 25.11) ;
 * `gauche` : une ligne discrète au bout gauche (« 4 choisis »). Sur téléphone, le bouton second prend la place qui reste.
 */
export function Boutons({ gauche, avant, children }: { gauche?: React.ReactNode; avant?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-2.5 max-[700px]:flex-nowrap max-[700px]:[&>button:not(:last-child)]:flex-1">
      {gauche && <span className="mr-auto">{gauche}</span>}
      {avant}
      {children}
    </div>
  );
}
