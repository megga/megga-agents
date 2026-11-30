import Link from "next/link";
import { IconeClone } from "./icones";

// Le haut et le corps d'un écran du logiciel, dans la coquille (toile « Logiciel du clone » : .titre, .valider) : le titre en
// 28 px au-dessus de la colonne, 24 px sur un téléphone ; la navigation est dans la barre. Un sous-écran (l'activité, le
// changement d'e-mail) a au-dessus de son titre le retour vers l'écran d'où il vient, nommé comme lui (.c-retour).

const COLONNE = (large: boolean) => `mx-auto w-full ${large ? "max-w-[1000px]" : "max-w-[760px]"}`;

export function EnTeteEcran({ titre, retour, large = false, children }: {
  titre: string;
  /** Le sous-écran : l'écran parent, où mène le retour. */
  retour?: { href: string; nom: string };
  large?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <header className="flex-none px-8 pt-8 @max-[700px]:px-4 @max-[700px]:pt-3">
      <div className={`${COLONNE(large)} flex flex-col items-start gap-1.5`}>
        {retour && (
          <Link href={retour.href} className="-ml-2 flex h-9 items-center gap-1.5 rounded-[20px] pr-2.5 pl-1.5 text-[14px] font-medium text-c-texte-2 no-underline hover:bg-c-carte hover:text-c-texte">
            <IconeClone nom="chevronGauche" className="size-[18px]" />
            {retour.nom}
          </Link>
        )}
        <div className="flex w-full items-center gap-3">
          <h1 className="m-0 min-w-0 flex-1 text-[28px] leading-[35px] font-medium tracking-[-0.84px] text-balance text-c-texte @max-[700px]:text-[24px] @max-[700px]:leading-[30px]">{titre}</h1>
          {children}
        </div>
      </div>
    </header>
  );
}

/** Le corps d'un écran : une colonne lisible, qui défile dans sa hauteur (l'écran ne grandit jamais) ; large : Apprendre, Utilisation. */
export function CorpsEcran({ children, large = false }: { children: React.ReactNode; large?: boolean }) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-8 pt-5 pb-10 [scrollbar-color:var(--c-trait)_transparent] [scrollbar-width:thin] @max-[700px]:px-4 @max-[700px]:pt-3 @max-[700px]:pb-6">
      <div className={`${COLONNE(large)} flex flex-col gap-4`}>{children}</div>
    </div>
  );
}
