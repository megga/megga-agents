import type { StaticImageData } from "next/image";
import { poppins } from "@/app/admin/police";
import { LogoMegga } from "@/components/admin/logo-megga";
import { ActiverEntree } from "./entree-activer";
import { TITRE } from "./entree-styles";
import securiteLumo from "./mascottes/securite-lumo.webp";
import securiteNilo from "./mascottes/securite-nilo.webp";

// Les écrans d'entrée des clients dans la nouvelle DA (toile « Logiciel du clone », page Connexion, 29.11.2026) : le fond
// Graphite #121416, le logo MEGGA en haut à gauche, une carte #1E2023 au milieu, une mascotte posée sur la carte et, sur grand
// écran, un compagnon à gauche, chaque scène avec ses deux mascottes (jamais la même pose d'un écran à l'autre). Sombre
// seulement (globals.css, .entree-clone). La tête GG (l'ancienne DA) n'y est plus. Les mascottes sont des images : rien pour
// les lecteurs d'écran.

export type Scene = "securite";

/** Les mesures propres d'une planche du téléphone, quand elle ne prend pas 62 % de l'ordinateur (T-Creation) ; `bas` est le bas de page. */
type Tel = { largeur: number; haut: number; droite: number; marge: number; bas: number };
type Haut = { image: StaticImageData; largeur: number; haut: number; droite: number; marge: number; tel?: Tel };
/** Les mesures de la toile (ordinateur) : la mascotte sur la carte, et le compagnon à gauche. */
const SCENES: Record<Scene, { haut?: Haut; compagnon?: { image: StaticImageData; largeur: number } }> = {
  securite: { haut: { image: securiteLumo, largeur: 250, haut: -216, droite: 8, marge: 250 }, compagnon: { image: securiteNilo, largeur: 245 } },
};

/** Sur un téléphone, les mascottes à 62 % de leur taille. */
const TEL = 0.62;

export function EntreeClone({ scene, titre, titreCentre = false, bas, serre = false, children }: {
  scene: Scene;
  /** Le titre dans la carte (la connexion n'en a pas). */
  titre?: string;
  /** Le titre au milieu de la carte (la toile, .t.centre-txt). */
  titreCentre?: boolean;
  /** La ligne sous la carte (« Pas encore de compte ? Créer mon compte »). */
  bas?: React.ReactNode;
  /** La carte serrée des formulaires longs. */
  serre?: boolean;
  children: React.ReactNode;
}) {
  const s = SCENES[scene];
  const h = s.haut;
  const t = h?.tel;
  const mesures = {
    "--marge": `${h?.marge ?? 0}px`,
    "--marge-tel": `${t?.marge ?? Math.round((h?.marge ?? 0) * TEL)}px`,
    "--bas-tel": `${t?.bas ?? 48}px`,
  } as React.CSSProperties;
  return (
    <div className={`entree-clone ${poppins.variable} relative flex min-h-dvh flex-col overflow-x-clip bg-bg text-ink`} style={mesures}>
      <ActiverEntree classes={poppins.variable} />
      <header className="flex h-[88px] flex-none items-center px-10 max-[700px]:h-[78px] max-[700px]:px-6">
        <LogoMegga className="h-[26px] w-auto text-ink max-[700px]:h-[22px]" />
      </header>
      <main className="flex flex-1 flex-col px-4 pt-6 pb-12 max-[700px]:pb-(--bas-tel)">
        <div className="m-auto w-full max-w-[440px]">
          <div className="relative mt-(--marge) max-[700px]:mt-(--marge-tel)">
            {h && (
              // eslint-disable-next-line @next/next/no-img-element -- une image fixe, déjà à sa taille
              <img
                src={h.image.src}
                alt=""
                aria-hidden
                width={h.largeur}
                height={Math.round((h.largeur * h.image.height) / h.image.width)}
                style={{ "--l": `${h.largeur}px`, "--t": `${h.haut}px`, "--d": `${h.droite}px`, "--lt": `${t?.largeur ?? Math.round(h.largeur * TEL)}px`, "--tt": `${t?.haut ?? Math.round(h.haut * TEL)}px`, "--dt": `${t?.droite ?? 8}px` } as React.CSSProperties}
                className="pointer-events-none absolute top-(--t) right-(--d) z-[2] h-auto w-(--l) select-none max-[700px]:top-(--tt) max-[700px]:right-(--dt) max-[700px]:w-(--lt)"
              />
            )}
            <div className={`relative z-[1] flex flex-col rounded-[16px] bg-eleve ${serre ? "gap-3.5 p-9 max-[480px]:p-7" : "gap-5 px-10 pt-11 pb-9 max-[480px]:px-7 max-[480px]:pt-9 max-[480px]:pb-7"}`}>
              {titre && <h1 className={titreCentre ? `${TITRE} text-center` : TITRE}>{titre}</h1>}
              {children}
            </div>
          </div>
          {bas && <p className="mt-5 mb-0 text-center text-[14px] leading-[26px] text-muted-ink">{bas}</p>}
        </div>
      </main>
      {s.compagnon && (
        // eslint-disable-next-line @next/next/no-img-element -- une image fixe, déjà à sa taille
        <img
          src={s.compagnon.image.src}
          alt=""
          aria-hidden
          width={s.compagnon.largeur}
          height={Math.round((s.compagnon.largeur * s.compagnon.image.height) / s.compagnon.image.width)}
          style={{ "--l": `${s.compagnon.largeur}px` } as React.CSSProperties}
          className="pointer-events-none absolute bottom-0 left-[max(24px,calc(50%-236px-var(--l)))] hidden h-auto w-(--l) select-none min-[1180px]:block"
        />
      )}
    </div>
  );
}
