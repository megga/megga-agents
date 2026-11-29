import Link from "next/link";
import { Fleche } from "@/components/console/icones";
import { TC } from "@/lib/textes-clone";

/** Le haut d'un écran de l'espace du clone (lot C2.4) : le retour à la conversation, et le titre. */
export function EnTeteEcran({ titre, children }: { titre: string; children?: React.ReactNode }) {
  return (
    <header className="flex flex-none items-center gap-2 px-5 py-3 max-[760px]:px-3">
      <Link href="/clone" aria-label={TC.retour} title={TC.retour} className="grid size-10 flex-none place-items-center rounded-full text-muted-ink hover:bg-hover hover:text-ink">
        <Fleche className="size-[18px] -rotate-90" />
      </Link>
      <h1 className="m-0 min-w-0 flex-1 truncate text-[17px] font-extrabold tracking-[-0.01em]">{titre}</h1>
      {children}
    </header>
  );
}

/** Le corps d'un écran : une colonne lisible, qui défile ; large : deux colonnes sur ordinateur (Apprendre). */
export function CorpsEcran({ children, large = false }: { children: React.ReactNode; large?: boolean }) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-6 pt-4 pb-10 max-[760px]:px-3.5">
      <div className={`mx-auto flex flex-col gap-4 ${large ? "max-w-[1000px]" : "max-w-[760px]"}`}>{children}</div>
    </div>
  );
}
