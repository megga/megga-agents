import { poppins } from "@/app/admin/police";
import { LogoMegga } from "@/components/admin/logo-megga";
import brio from "@/components/admin/mascottes/brio-jumelles.webp";
import niloAgrippe from "@/components/admin/mascottes/nilo-agrippe.webp";
import niloOuma from "@/components/admin/mascottes/nilo-ouma-accueil.webp";
import { ActiverDossiers } from "@/components/admin/rail-dossiers";

// Les écrans d'entrée de l'équipe de MEGGA (sa connexion, son code, l'invitation d'un membre), hors de la coquille de l'admin,
// comme les écrans hors de l'app dans la maquette du logiciel : le logo MEGGA en haut à gauche, une fenêtre blanche au milieu,
// le titre centré, des champs plats, les boutons à droite. Les couleurs et Poppins : .dossiers (globals.css), et ActiverDossiers
// pour ce qui s'ouvre en portail et le fond de la page, comme dans la coquille. La tête GG
// (l'ancienne DA) n'y est plus.
// Les mascottes (toile Console MEGGA, page Entrée, 27.11.2026) : sur grand écran, Brio à ses jumelles à gauche de la fenêtre,
// Nilo et Ouma à droite, posés sur la même ligne ; plus étroit, Nilo seul, agrippé au haut de la fenêtre, qui descend pour lui
// laisser la place sous le logo. Des images, pas du texte : rien pour les lecteurs d'écran. Leur taille affichée est écrite
// d'après les fichiers (474×893, 574×893, 780×669), pour que la page ne bouge pas à leur arrivée.

export function CadreEquipe({ children }: { children: React.ReactNode }) {
  return (
    <div className={`dossiers ${poppins.variable} flex min-h-dvh flex-col overflow-x-clip bg-bg text-ink`}>
      <ActiverDossiers classes={poppins.variable} />
      <header className="flex h-[78px] flex-none items-center px-8 max-[700px]:h-16 max-[700px]:px-5">
        <LogoMegga className="h-5 w-auto text-ink" />
      </header>
      <main
        className="flex flex-1 flex-col items-center justify-start px-4 pt-[192px] pb-6 min-[1180px]:justify-center min-[1180px]:pt-0 min-[1180px]:pb-[78px]"
      >
        <div className="relative w-full max-w-[400px]">
          {/* eslint-disable-next-line @next/next/no-img-element -- une image fixe, déjà à sa taille */}
          <img
            src={brio.src}
            alt=""
            aria-hidden
            width={296}
            height={558}
            className="pointer-events-none absolute right-[calc(100%+16px)] bottom-[-78px] hidden h-auto w-[296px] select-none min-[1180px]:block"
          />
          {/* eslint-disable-next-line @next/next/no-img-element -- une image fixe, déjà à sa taille */}
          <img
            src={niloOuma.src}
            alt=""
            aria-hidden
            width={359}
            height={559}
            className="pointer-events-none absolute bottom-[-78px] left-[calc(100%+16px)] hidden h-auto w-[359px] select-none min-[1180px]:block"
          />
          {/* eslint-disable-next-line @next/next/no-img-element -- une image fixe, déjà à sa taille */}
          <img
            src={niloAgrippe.src}
            alt=""
            aria-hidden
            width={260}
            height={223}
            className="pointer-events-none absolute top-[-192px] left-1/2 z-[2] h-auto w-[260px] -translate-x-1/2 select-none min-[1180px]:hidden"
          />
          <div className="relative z-[1] flex w-full flex-col gap-[22px] rounded-2xl bg-eleve p-7 shadow-doux max-[480px]:px-5">{children}</div>
        </div>
      </main>
    </div>
  );
}

/** Le titre de la fenêtre, centré (Julien, 27.11.2026). */
export const TITRE_EQUIPE = "m-0 text-center text-[22px] leading-[28px] font-[500] tracking-[-0.6px] text-ink";
/** La phrase sous le titre, centrée comme lui. */
export const SOUS_TITRE_EQUIPE = "m-0 -mt-3.5 text-center text-[14.5px] leading-[22px] text-muted-ink break-words";
export const ETIQUETTE_EQUIPE = "text-[13px] leading-[18px] font-[500] text-muted-ink";
/** Un champ plat : le fond de la page dans la fenêtre, sans contour, comme les champs du logiciel. */
export const CHAMP_EQUIPE =
  "block h-11 w-full rounded-[10px] border-0 bg-bg px-3.5 text-[14.5px] text-ink outline-none placeholder:text-faint autofill:shadow-[inset_0_0_0_40px_var(--bg)] read-only:text-muted-ink";
/** Le champ d'un code : grands chiffres espacés, au milieu. */
export const CODE_EQUIPE =
  "block h-[58px] w-full rounded-[10px] border-0 bg-bg pl-[.5em] text-center text-[26px] leading-none font-[500] tracking-[.5em] text-ink outline-none autofill:shadow-[inset_0_0_0_40px_var(--bg)]";
/** Le bouton plein : le bleu du logiciel. */
export const BOUTON_EQUIPE = "h-11 rounded-full bg-bleu px-5 text-[14px] font-[500] text-on-bleu hover:bg-bleu/90 disabled:opacity-100";
/** Le bouton second : le gris des champs du logiciel. */
export const BOUTON2_EQUIPE =
  "h-11 rounded-full bg-champ px-5 text-[14px] font-[500] text-ink hover:bg-[color-mix(in_srgb,var(--champ),var(--ink)_6%)] disabled:opacity-100";
/** Un lien discret, à gauche des boutons (« Autre méthode » dans le logiciel). */
export const LIEN_EQUIPE = "text-[14px] font-[500] text-muted-ink hover:text-ink";

/** Le bas de la fenêtre : un lien à gauche s'il y en a un, les boutons à droite ; trop étroit, les boutons d'abord, le lien dessous. */
export function BasEquipe({ gauche, children }: { gauche?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap-reverse items-center justify-end gap-x-2.5 gap-y-4">
      {gauche && <div className="mr-auto">{gauche}</div>}
      {children}
    </div>
  );
}

/** « ou », entre deux façons de se connecter. */
export function Ou({ texte }: { texte: string }) {
  return (
    <div className="-my-1 flex items-center gap-3 text-[12.5px] text-faint">
      <span className="h-(--fin) flex-1 bg-trait-fort" />
      {texte}
      <span className="h-(--fin) flex-1 bg-trait-fort" />
    </div>
  );
}

export function ErreurEquipe({ texte }: { texte: string | null }) {
  return texte ? (
    <p role="alert" className="m-0 text-[13.5px] font-[500] text-marque">
      {texte}
    </p>
  ) : null;
}
