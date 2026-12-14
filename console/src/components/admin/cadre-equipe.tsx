import { poppins } from "@/app/admin/police";
import { LogoMegga } from "@/components/admin/logo-megga";
import { ActiverDossiers } from "@/components/admin/rail-dossiers";

// Les écrans d'entrée de l'équipe de MEGGA (sa connexion, son code, l'invitation d'un membre), hors de la coquille de l'admin
// (toile Console MEGGA, Connexion.dc.html, 06.12.2026) : le logo en haut à gauche (64 de haut, 19 px), une fenêtre de 380 au
// plus au milieu (arrondie de 24, 28 de marge ; au téléphone, en haut, 48 au-dessus, 22 et 18 de marge), le titre centré, des
// champs de 40, le bouton plein de 36 à droite. Sans mascotte. Les couleurs et Poppins : .dossiers (globals.css), et
// ActiverDossiers pour ce qui s'ouvre en portail et le fond de la page, comme dans la coquille.

export function CadreEquipe({ children }: { children: React.ReactNode }) {
  return (
    <div className={`dossiers ${poppins.variable} @container flex min-h-dvh flex-col overflow-x-clip bg-bg text-ink`}>
      <ActiverDossiers classes={poppins.variable} />
      <header className="flex h-16 flex-none items-center px-7 @max-[700px]:px-5">
        <LogoMegga className="h-[19px] w-auto text-ink" />
      </header>
      <main className="flex flex-1 flex-col items-center justify-center px-4 pb-16 @max-[700px]:justify-start @max-[700px]:pt-12 @max-[700px]:pb-6">
        <div className="ko-entre flex w-full max-w-[380px] flex-col gap-[18px] rounded-[24px] bg-eleve p-7 shadow-[0_24px_48px_-16px_var(--ombre)] @max-[700px]:px-[18px] @max-[700px]:py-[22px]">
          {children}
        </div>
      </main>
    </div>
  );
}

/** Le titre de la fenêtre, centré (.kc-fen h1) : 18/24, graisse 600. */
export const TITRE_EQUIPE = "m-0 text-center text-[18px] leading-6 font-[600] tracking-[-0.2px] text-ink";
/** La phrase sous le titre, centrée comme lui (.kc-sous). */
export const SOUS_TITRE_EQUIPE = "m-0 -mt-2.5 text-center text-[13.5px] leading-5 text-muted-ink break-words";
/** Le nom d'un champ (.kc-etiq). */
export const ETIQUETTE_EQUIPE = "text-[12.5px] leading-[18px] font-[500] text-muted-ink";
/** Un champ plat (.ko-champ) : 40 de haut, arrondi 12, sur le gris des champs, sans contour ni anneau au focus. */
export const CHAMP_EQUIPE =
  "block h-10 w-full rounded-xl border-0 bg-champ px-3.5 text-[14px] text-ink outline-none placeholder:text-faint autofill:shadow-[inset_0_0_0_40px_var(--champ)] read-only:text-muted-ink";
/** Le champ d'un code (.kc-code) : 52 de haut, grands chiffres espacés, au milieu ; un code de secours en 20 (code.tsx). */
export const CODE_EQUIPE =
  "block h-[52px] w-full rounded-[14px] border-0 bg-champ pl-[.5em] text-center text-[24px] leading-none font-[500] tracking-[.5em] text-ink outline-none autofill:shadow-[inset_0_0_0_40px_var(--champ)]";
/** Le bouton plein (.ko-btn) : 36 de haut, 12 de côté, le bleu de la toile. */
export const BOUTON_EQUIPE =
  "flex h-9 flex-none items-center justify-center rounded-full bg-bleu px-3 text-[14px] font-[500] whitespace-nowrap text-on-bleu disabled:opacity-100";
/** Le bouton second (.ko-btn2) : aux mêmes mesures, sur la teinte des cartes ; au survol, mêlée d'encre. */
export const BOUTON2_EQUIPE =
  "flex h-9 flex-none items-center justify-center rounded-full bg-carte px-3 text-[14px] font-[500] whitespace-nowrap text-muted-ink transition-colors hover:bg-[color-mix(in_srgb,var(--carte)_88%,var(--ink))] hover:text-ink disabled:opacity-100";
/** Un lien discret, à gauche des boutons (.ko-lien). */
export const LIEN_EQUIPE = "text-[14px] font-[500] text-muted-ink hover:text-ink";

/** Le bas de la fenêtre (.ko-fin) : un lien à gauche s'il y en a un, les boutons à droite ; trop étroit, les boutons d'abord, le lien dessous. */
export function BasEquipe({ gauche, children }: { gauche?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap-reverse items-center justify-end gap-x-3 gap-y-3.5">
      {gauche && <div className="mr-auto">{gauche}</div>}
      {children}
    </div>
  );
}

/** « ou », entre deux façons de se connecter (.kc-ou). */
export function Ou({ texte }: { texte: string }) {
  return (
    <div className="-my-1 flex items-center gap-3 text-[12px] text-faint">
      <span className="h-(--fin) flex-1 bg-trait-plein" />
      {texte}
      <span className="h-(--fin) flex-1 bg-trait-plein" />
    </div>
  );
}

/** Une erreur sous les champs (.kc-erreur) : 13 px, graisse 500, le rouge des accents. */
export function ErreurEquipe({ texte }: { texte: string | null }) {
  return texte ? (
    <p role="alert" className="m-0 text-[13px] leading-5 font-[500] text-hb-rouge">
      {texte}
    </p>
  ) : null;
}

/**
 * Le contenu d'un bouton qui attend une réponse : le texte laisse sa place (le bouton garde sa largeur) à une roue qui tourne,
 * de la couleur du texte, pleine. etat : ce que lit un lecteur d'écran pendant l'attente (« Connexion en cours »…).
 */
export function EnAttente({ occupe, etat, children }: { occupe: boolean; etat?: string; children: React.ReactNode }) {
  return (
    <span className="grid place-items-center">
      <span className={"col-start-1 row-start-1" + (occupe ? " invisible" : "")} aria-hidden={occupe || undefined}>{children}</span>
      {occupe && (
        <>
          <svg aria-hidden viewBox="0 0 24 24" className="col-start-1 row-start-1 size-[18px] animate-spin motion-reduce:[animation-duration:2.4s]">
            <path d="M12 3a9 9 0 1 1-9 9" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
          </svg>
          <span className="sr-only">{etat ?? children}</span>
        </>
      )}
    </span>
  );
}
